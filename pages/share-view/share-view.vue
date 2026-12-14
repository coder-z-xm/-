<template>
	<view class="page page-share-view" :class="[{ 'theme-dark': isDark }, paletteClass]">
		<app-header :back="true" />

		<view class="shell">
			<!-- 分享内容 -->
			<view v-if="note" class="article">
				<view class="article-head">
					<view class="article-meta">
						<text class="article-category">{{ note.category }}</text>
						<text class="article-dot">·</text>
						<text class="article-date">{{ formatExportTime(note.updatedAt) }}</text>
					</view>

					<text class="article-title">{{ note.title }}</text>
					<note-metrics v-if="note.id" :note="note" record-view />

					<view class="article-byline">
						<view class="byline-avatar">{{ note.author.slice(0, 1) }}</view>
						<text class="byline-name">{{ note.author }}</text>
						<text class="byline-sep">/</text>
						<text class="byline-tag">只读分享</text>
					</view>
				</view>

				<view class="article-rule"></view>

				<view class="article-body">
					<text v-if="note.cards && note.cards.length" class="shared-card-hint">可以试调参数，调整不会改变原笔记。</text>
					<note-document :content="note.content || note.summary" :cards="note.cards || []" @update-card="updateCard(note.cards.findIndex(card => card.id === $event.id), $event)" />
				</view>

				<note-attachments v-if="cloudId" :note="note" :editable="false" />

				<view class="article-end">
					<text class="article-end-mark">知</text>
					<text class="article-end-text">{{ cloudId ? '云端公开笔记 · 未保存到本机' : '内容快照 · 不随原文更新或撤回 · 未保存到本机' }}</text>
				</view>

				<view class="actions">
					<view class="btn btn-primary" @click="copyContent">复制全文</view>
					<view class="btn btn-ghost" @click="openApp">打开知序</view>
				</view>
			</view>

			<!-- 无效链接 -->
			<view v-else class="empty">
				<text class="empty-mark">◌</text>
				<text class="empty-title">{{ loading ? '正在读取分享笔记…' : errorTitle }}</text>
				<text class="empty-desc">{{ errorDescription }}</text>
				<view class="btn btn-ghost empty-btn" @click="openApp">打开知序</view>
			</view>
		</view>
		<app-footer />
	</view>
</template>

<script setup>
import AppFooter from '../../components/app-footer/app-footer.vue'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { onHide, onLoad, onShow, onUnload } from '@dcloudio/uni-app'
import { decodeNotePayload, noteShareText } from '../../src/core/qrshare.js'
import { noteBody, formatExportTime } from '../../src/core/export.js'
import { isDark } from '../../src/theme.js'
import { paletteClass } from '../../src/core/palette.js'
import AppHeader from '../../components/app-header/app-header.vue'
import NoteDocument from '../../components/note-document/note-document.vue'
import NoteMetrics from '../../components/note-metrics/note-metrics.vue'
import NoteAttachments from '../../components/note-attachments/note-attachments.vue'
import { cloudGetNote } from '../../src/core/cloud.js'
import { CLOUD_NOTE_ID_PATTERN, fromCloudNote } from '../../src/core/cloudModel.js'
import { ensureUserLoaded, user } from '../../src/core/userStore.js'

const CLOUD_RECHECK_INTERVAL_MS = 30000
const CLOUD_REQUEST_TIMEOUT_MS = 15000
const CANCELLED_REQUEST = Symbol('share-request-cancelled')

const note = ref(null)
const cloudId = ref('')
const loading = ref(false)
const errorTitle = ref('链接不完整或已损坏')
const errorDescription = ref('请让分享者重新生成二维码，或使用 Markdown / PDF 导出。')
const identityKey = computed(() => `${user.cloud ? 'cloud' : 'local'}:${user.loggedIn ? 'in' : 'out'}:${user.id || ''}`)
let loaded = false
let pageVisible = false
let disposed = false
let epoch = 0
let recheckTimer = null
let activeRequest = null
let acceptedCards = new Map()
let visibilityBound = false

onLoad(options => {
	if (disposed) return
	invalidateCloudState(true)
	loaded = true
	errorTitle.value = '链接不完整或已损坏'
	errorDescription.value = '请让分享者重新生成二维码，或使用 Markdown / PDF 导出。'
	cloudId.value = options?.id ? safeDecode(options.id) : ''
	if (cloudId.value) {
		loading.value = CLOUD_NOTE_ID_PATTERN.test(cloudId.value)
		if (pageVisible) loadCloudShare()
		return
	}
	const decoded = decodeNotePayload(options?.d ? safeDecode(options.d) : '')
	if (decoded) note.value = decoded
})

onShow(() => {
	if (disposed) return
	if (cloudId.value) ensureUserLoaded()
	pageVisible = true
	if (cloudId.value) loadCloudShare()
})
onHide(() => { pageVisible = false; invalidateCloudState(Boolean(cloudId.value)) })
onUnload(dispose)
onBeforeUnmount(dispose)
onMounted(() => {
	if (typeof document === 'undefined' || visibilityBound) return
	document.addEventListener('visibilitychange', handleDocumentVisibility)
	visibilityBound = true
})
watch([cloudId, identityKey], handleScopeChange, { flush: 'sync' })

function documentHidden() {
	return typeof document !== 'undefined' && (document.hidden === true || document.visibilityState === 'hidden')
}
function canRequest() {
	return loaded && pageVisible && !disposed && !documentHidden() && CLOUD_NOTE_ID_PATTERN.test(cloudId.value)
}
function isCurrent(request) {
	return canRequest() && activeRequest === request && epoch === request.epoch && cloudId.value === request.id && identityKey.value === request.identity
}
function clearRecheck() {
	if (recheckTimer !== null) clearTimeout(recheckTimer)
	recheckTimer = null
}
function invalidateCloudState(clearContent) {
	epoch += 1
	clearRecheck()
	const request = activeRequest
	activeRequest = null
	request?.cancel()
	loading.value = false
	if (clearContent) { note.value = null; acceptedCards = new Map() }
}
function scheduleRecheck() {
	clearRecheck()
	if (!canRequest()) return
	recheckTimer = setTimeout(() => { recheckTimer = null; loadCloudShare() }, CLOUD_RECHECK_INTERVAL_MS)
}
function handleScopeChange(nextScope, previousScope) {
	// Inline payloads are offline snapshots and never acquire a cloud polling loop.
	if (!cloudId.value) { invalidateCloudState(Boolean(previousScope?.[0])); return }
	invalidateCloudState(true)
	if (!canRequest()) return
	const scope = epoch
	loading.value = true
	// Batch the fields changed by userStore's Object.assign into one fresh request.
	Promise.resolve().then(() => { if (scope === epoch && canRequest()) loadCloudShare() })
}
function handleDocumentVisibility() {
	if (documentHidden()) invalidateCloudState(Boolean(cloudId.value))
	else if (cloudId.value && pageVisible) loadCloudShare()
}
function dispose() {
	if (disposed) return
	disposed = true
	pageVisible = false
	invalidateCloudState(Boolean(cloudId.value))
	if (visibilityBound && typeof document !== 'undefined') document.removeEventListener('visibilitychange', handleDocumentVisibility)
	visibilityBound = false
}
function acceptPublicNote(remote) {
	const experiments = new Map((note.value?.cards || []).map(card => [card.id, card]))
	const incoming = Array.isArray(remote.cards) ? remote.cards : []
	const cards = incoming.map(card => acceptedCards.get(card.id) === JSON.stringify(card) && experiments.has(card.id) ? experiments.get(card.id) : card)
	acceptedCards = new Map(incoming.map(card => [card.id, JSON.stringify(card)]))
	note.value = { ...remote, cards }
}
function loadCloudShare() {
	if (!canRequest()) return Promise.resolve(null)
	if (activeRequest && isCurrent(activeRequest)) return activeRequest.promise
	clearRecheck()
	loading.value = true
	const request = { id: cloudId.value, identity: identityKey.value, epoch: ++epoch, cancel: null, promise: null }
	let deadline = null
	const cancelled = new Promise(resolve => { request.cancel = () => { if (deadline !== null) clearTimeout(deadline); deadline = null; resolve(CANCELLED_REQUEST) } })
	const timeout = new Promise((resolve, reject) => {
		deadline = setTimeout(() => { const error = new Error('share-request-timeout'); error.code = 'TIMEOUT'; reject(error) }, CLOUD_REQUEST_TIMEOUT_MS)
	})
	activeRequest = request
	request.promise = (async () => {
		try {
			const raw = await Promise.race([Promise.resolve().then(() => isCurrent(request) ? cloudGetNote(request.id) : CANCELLED_REQUEST), timeout, cancelled])
			if (raw === CANCELLED_REQUEST || !isCurrent(request)) return null
			const remote = fromCloudNote(raw)
			if (!remote || remote.id !== request.id) throw new Error('invalid-share-response')
			// The author's token may read private notes; ID shares still require explicit public status.
			if (raw.published !== true) {
				note.value = null; acceptedCards = new Map()
				errorTitle.value = '分享已取消或笔记已删除'
				errorDescription.value = '请联系作者确认这篇笔记的公开状态。'
				return null
			}
			acceptPublicNote(remote)
			return note.value
		} catch (error) {
			if (!isCurrent(request)) return null
			note.value = null; acceptedCards = new Map()
			const revoked = ['NOT_FOUND', 'FORBIDDEN'].includes(error?.code)
			errorTitle.value = revoked ? '分享已取消或笔记已删除' : '暂时无法读取分享'
			errorDescription.value = revoked ? '请联系作者确认这篇笔记的公开状态。' : '暂时无法验证公开状态，内容已隐藏；请检查网络，页面会自动重试。'
			return null
		} finally {
			if (deadline !== null) clearTimeout(deadline)
			if (activeRequest === request) {
				activeRequest = null
				loading.value = false
				scheduleRecheck()
			}
		}
	})()
	return request.promise
}

function updateCard(index, card) {
	if (note.value) note.value = { ...note.value, cards: note.value.cards.map((item, i) => i === index ? card : item) }
}

const body = computed(() => (note.value ? noteBody(note.value) : ''))

function safeDecode(value) {
	try {
		return decodeURIComponent(value)
	} catch (error) {
		return value
	}
}

function copyContent() {
	if (!note.value) return

	uni.setClipboardData({
		data: noteShareText(note.value),
		success() {
			uni.showToast({ title: '已复制全文', icon: 'none' })
		}
	})
}

function openApp() {
	uni.switchTab({ url: '/pages/index/index' })
}
</script>

<style scoped>
.shared-cards { display: grid; gap: 18px; margin: 28px 0; }
.shared-card-hint { color: var(--muted); font-size: var(--type-caption-size); line-height: var(--type-caption-line); letter-spacing: var(--type-caption-track); font-weight: var(--type-caption-weight); }
.shell {
	max-width: 820px;
}

.article {
	margin-top: 36px;
	padding: 36px 32px 42px;
	background: linear-gradient(180deg, var(--surface-top) 0%, var(--surface-bottom) 100%);
	border: 1px solid var(--surface-border);
	border-radius: var(--r-lg);
	box-shadow: var(--shadow-md), var(--edge-highlight);
}

.article-meta {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px;
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: var(--type-meta-size);
	letter-spacing: var(--type-meta-track);
	line-height: var(--type-meta-line);
	font-weight: var(--type-meta-weight);
}

.article-category {
	color: var(--blue);
	text-transform: uppercase;
}

.article-dot {
	color: var(--faint);
}

.article-title {
	display: block;
	margin-top: 16px;
	font-family: var(--font-display);
	font-size: var(--type-h1-size);
	font-weight: var(--type-h1-weight);
	line-height: var(--type-h1-line);
	letter-spacing: var(--type-h1-track);
}

.article-byline {
	display: flex;
	align-items: center;
	gap: 8px;
	margin-top: 18px;
	color: var(--muted);
	font-size: var(--type-p2-size);
	line-height: var(--type-p2-line);
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

.byline-avatar {
	display: flex;
	align-items: center;
	justify-content: center;
	width: 26px;
	height: 26px;
	background: var(--blue-wash);
	border-radius: 50%;
	color: var(--blue);
	font-family: var(--font-display);
	font-size: 12px;
	font-weight: 500;
}

.byline-sep {
	color: var(--faint);
}

.byline-tag {
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: var(--type-meta-size);
	line-height: var(--type-meta-line);
	letter-spacing: var(--type-meta-track);
	font-weight: var(--type-meta-weight);
}

.article-rule {
	height: 1px;
	margin: 26px 0;
	background: var(--line);
}

.article-body {
	display: flex;
	flex-direction: column;
	gap: 22px;
}

.article-lead {
	color: var(--muted);
	font-size: var(--type-p1-size);
	line-height: var(--type-p1-line);
	letter-spacing: var(--type-p1-track);
	font-weight: var(--type-p1-weight);
}

.article-text {
	color: var(--ink);
	font-size: var(--type-p1-size);
	line-height: var(--type-p1-line);
	white-space: pre-wrap;
	word-break: break-word;
	letter-spacing: var(--type-p1-track);
	font-weight: var(--type-p1-weight);
}

.article-end {
	display: flex;
	align-items: center;
	gap: 10px;
	margin-top: 48px;
	padding-top: 20px;
	border-top: 1px solid var(--line);
}

.article-end-mark {
	display: flex;
	align-items: center;
	justify-content: center;
	width: 24px;
	height: 24px;
	background: linear-gradient(155deg, var(--seal-top) 0%, var(--seal-mid) 55%, var(--seal-bottom) 100%);
	border-radius: var(--r-sm);
	color: var(--on-dark);
	font-family: var(--font-display);
	font-size: 12px;
}

.article-end-text {
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: var(--type-p2-size);
	letter-spacing: var(--type-p2-track);
	line-height: var(--type-p2-line);
	font-weight: var(--type-p2-weight);
}

.actions {
	display: flex;
	flex-wrap: wrap;
	gap: 10px;
	margin-top: 26px;
}

/* 无效链接 */
.empty {
	display: flex;
	flex-direction: column;
	align-items: center;
	max-width: 480px;
	margin: 0 auto;
	padding: 110px 20px;
	text-align: center;
}

.empty-mark {
	color: var(--faint);
	font-size: 36px;
}

.empty-title {
	margin-top: 14px;
	font-family: var(--font-display);
	font-size: var(--type-h4-size);
	font-weight: var(--type-h4-weight);
	line-height: var(--type-h4-line);
	letter-spacing: var(--type-h4-track);
}

.empty-desc {
	margin-top: 10px;
	color: var(--muted);
	font-size: var(--type-p2-size);
	line-height: var(--type-p2-line);
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

.empty-btn {
	margin-top: 24px;
}

@media (max-width: 520px) {
	.article {
		margin-top: 22px;
		padding: 26px 20px 32px;
	}
}
</style>
