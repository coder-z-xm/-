<template>
	<view class="page page-qrcode" :class="[{ 'theme-dark': isDark }, paletteClass]">
		<app-header :back="true" />

		<view class="shell">
			<view class="page-head">
				<text class="eyebrow">Share · QR</text>
				<text class="page-title">分享二维码</text>
				<text class="page-desc">
					已同步的公开笔记使用云端链接，长文也能扫码阅读；本机短笔记使用内容快照。接收者无需登录，站点地址需能从手机访问。
				</text>
			</view>

			<!-- 短内容：可生成二维码 -->
			<view v-if="note && qr && qr.ok" class="qr-card">
				<view class="qr-frame" @click="zoom = true">
					<image class="qr-image" :src="qrImage" mode="aspectFit" />
				</view>
				<text class="qr-hint">点击二维码可放大；B 手机需要能访问上面这个 H5 地址</text>
				<text class="qr-meta">{{ qr.mode === 'cloud' ? '云端链接：再次打开时校验公开状态，支持长文与已保存的知识卡片。' : '内容快照：正文随二维码传入，不会跟随原文更新或撤回。' }}</text>

				<view class="qr-link-box">
					<text class="qr-link">{{ qr.link }}</text>
					<text class="qr-copy" @click="copyLink">复制</text>
				</view>

				<view v-if="localWarning" class="qr-warning">
					当前是 localhost / 127.0.0.1 地址，B 手机扫码打不开。请部署到 HTTPS 或改用局域网 IP 后再生成。
				</view>

				<view class="actions">
					<view class="btn btn-primary" @click="copyLink">复制链接</view>
					<view class="btn btn-ghost" @click="saveQr">保存二维码</view>
					<view class="btn btn-ghost" @click="shareSystem">系统分享</view>
				</view>

				<text class="qr-meta">
					{{ qr.modules }} × {{ qr.modules }} 模块 · 链接 {{ qr.bytes }} 字节
				</text>
			</view>

			<!-- 长内容：不生成二维码 -->
			<view v-else-if="note" class="qr-card qr-long">
				<text class="qr-long-title">内容较长，不生成二维码</text>
				<text class="qr-long-desc">
					当前正文超过二维码可可靠承载的长度（链接上限约 {{ limit }} 字节，二维码会太密、手机难扫）。
					可先公开并完成云端同步，再生成长文链接二维码；也可以使用系统分享或复制全文。
				</text>

				<view class="actions">
					<view class="btn btn-primary" @click="shareSystem">系统分享</view>
					<view class="btn btn-ghost" @click="copyText">复制全文</view>
				</view>

				<text class="qr-meta">长内容仍可用「导出 Markdown / 打印 PDF」分享。</text>
			</view>

			<!-- 笔记不存在 -->
			<view v-else-if="loadingRemote" class="empty">
				<text class="empty-title">载入中…</text>
				<text class="empty-desc">正在从云端读取这条笔记。</text>
			</view>

			<view v-else-if="storeState.ready" class="empty">
				<text class="empty-mark">◌</text>
				<text class="empty-title">找不到这条笔记</text>
				<text class="empty-desc">它可能已被删除，或链接不完整。</text>
				<view class="btn btn-ghost empty-btn" @click="goNotes">返回笔记仓库</view>
			</view>

			<view v-else class="empty">
				<text class="empty-title">载入中…</text>
			</view>
		</view>

		<!-- 放大二维码 -->
		<view v-if="zoom && qrImage" class="qr-zoom" @click="zoom = false">
			<image class="qr-zoom-image" :src="qrImage" mode="aspectFit" />
			<text class="qr-zoom-close">点击任意处关闭</text>
		</view>
		<app-footer />
	</view>
</template>

<script setup>
import AppFooter from '../../components/app-footer/app-footer.vue'
import { computed, ref } from 'vue'
import { onLoad, onShow } from '@dcloudio/uni-app'
import { ensureNotesLoaded, storeState, visibleNotes as notes } from '../../src/core/notesStore.js'
import { cloudGetNote } from '../../src/core/cloud.js'
import { fromCloudNote } from '../../src/core/cloudModel.js'
import { canReadNote } from '../../src/core/permissions.js'
import {
	buildQrShare,
	MAX_QR_LINK_BYTES,
	noteShareText,
	svgToDataUri,
	svgToPngDataUrl,
	systemShare
} from '../../src/core/qrshare.js'
import { downloadDataUrl, downloadTextFile, safeFileName } from '../../src/core/export.js'
import { recordWebActivity } from '../../src/core/webActivity.js'
import { isDark } from '../../src/theme.js'
import { paletteClass } from '../../src/core/palette.js'
import AppHeader from '../../components/app-header/app-header.vue'

const id = ref('')
const zoom = ref(false)
const remoteNote = ref(null)
const loadingRemote = ref(false)
const limit = MAX_QR_LINK_BYTES

onLoad(async options => {
	id.value = options?.id ? safeDecode(options.id) : ''
	await ensureNotesLoaded()
	await loadRemoteIfNeeded()
})

onShow(() => {
	ensureNotesLoaded()
	loadRemoteIfNeeded()
})

const note = computed(() => {
	return notes.find(item => item.id === id.value) || remoteNote.value || null
})

/** 详情链接可能是从云端按 ID 打开的，本机没有缓存时也要能生成二维码 */
async function loadRemoteIfNeeded() {
	if (!storeState.ready || !id.value || loadingRemote.value || remoteNote.value) return
	if (notes.some(item => item.id === id.value)) return

	loadingRemote.value = true

	try {
		const remote = await cloudGetNote(id.value)
		const mapped = fromCloudNote(remote)
		if (mapped && canReadNote(mapped)) remoteNote.value = mapped
	} catch (error) {
		// 未部署 / 无权限 / 不存在：保持空态，不阻塞页面
	} finally {
		loadingRemote.value = false
	}
}
const qr = computed(() => (note.value ? buildQrShare(note.value) : null))
const qrImage = computed(() => (qr.value?.ok ? svgToDataUri(qr.value.svg) : ''))

const localWarning = computed(() =>
	Boolean(
		qr.value?.link &&
			/^(https?:\/\/)?(localhost|127\.0\.0\.1|0\.0\.0\.0)(:|\/|$)/i.test(qr.value.link)
	)
)

function safeDecode(value) {
	try {
		return decodeURIComponent(value)
	} catch (error) {
		return value
	}
}

function toast(title) {
	uni.showToast({ title, icon: 'none', duration: 2200 })
}

function copyLink() {
	if (!qr.value?.ok) return

	uni.setClipboardData({
		data: qr.value.link,
		success() {
			if (note.value) recordWebActivity('share', { targetId: note.value.id, title: note.value.title })
			toast('分享链接已复制')
		}
	})
}

function copyText() {
	if (!note.value) return

	uni.setClipboardData({
		data: noteShareText(note.value),
		success() {
			recordWebActivity('share', { targetId: note.value.id, title: note.value.title })
			toast('已复制全文，可粘贴到微信 / QQ')
		}
	})
}

async function saveQr() {
	if (!qr.value?.ok || !note.value) return

	const filename = `${safeFileName(note.value.title)}-二维码`

	// 优先 PNG；canvas 不可用时退回 SVG
	const png = await svgToPngDataUrl(qr.value.svg, 720)
	if (png) {
		const result = downloadDataUrl(`${filename}.png`, png)
		if (result.ok) {
			toast('已开始下载二维码')
			return
		}
	}

	const svgResult = downloadTextFile(`${filename}.svg`, qr.value.svg, 'image/svg+xml')
	if (svgResult.ok) {
		toast('已开始下载二维码（SVG）')
		return
	}

	copyLink()
}

async function shareSystem() {
	if (!note.value) return

	const result = await systemShare(note.value)

	if (result.ok) {
		toast('已打开系统分享')
		return
	}

	if (result.reason === 'cancelled') return

	copyText()
}

function goNotes() {
	uni.switchTab({ url: '/pages/notes/notes' })
}
</script>

<style scoped>
.page-head {
	padding: 48px 0 28px;
}

.page-title {
	display: block;
	margin-top: 10px;
	font-family: var(--font-display);
	font-size: clamp(30px, 6vw, 44px);
	font-weight: 600;
	line-height: 1.2;
	letter-spacing: -0.03em;
}

.page-desc {
	display: block;
	max-width: 640px;
	margin-top: 12px;
	color: var(--muted);
	font-size: 14px;
	line-height: 1.75;
}

.qr-card {
	display: flex;
	flex-direction: column;
	align-items: center;
	padding: 32px 24px;
	background: linear-gradient(180deg, var(--surface-top) 0%, var(--surface-bottom) 100%);
	border: 1px solid var(--surface-border);
	border-radius: var(--r-lg);
	box-shadow: var(--shadow-md), var(--edge-highlight);
}

.qr-frame {
	display: flex;
	align-items: center;
	justify-content: center;
	padding: 14px;
	background: #ffffff;
	border: 1px solid rgba(0, 0, 0, 0.08);
	border-radius: var(--r-md);
	cursor: zoom-in;
}

.qr-image {
	width: 300px;
	height: 300px;
}

.qr-hint {
	margin-top: 12px;
	color: var(--faint);
	font-size: 11px;
}

.qr-link-box {
	display: flex;
	align-items: center;
	gap: 12px;
	width: 100%;
	max-width: 560px;
	margin-top: 20px;
	padding: 12px 14px;
	background: var(--surface-top);
	border: 1px solid var(--surface-border);
	border-radius: var(--r-sm);
}

.qr-link {
	flex: 1;
	min-width: 0;
	overflow: hidden;
	color: var(--muted);
	font-family: var(--font-mono);
	font-size: 10px;
	line-height: 1.5;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.qr-copy {
	flex-shrink: 0;
	color: var(--blue);
	font-size: 11px;
	cursor: pointer;
}

.qr-warning {
	width: 100%;
	max-width: 560px;
	margin-top: 14px;
	padding: 12px 14px;
	background: rgba(180, 83, 9, 0.08);
	border: 1px solid rgba(180, 83, 9, 0.25);
	border-radius: var(--r-sm);
	color: var(--clay);
	font-size: 11px;
	line-height: 1.7;
}

.actions {
	display: flex;
	flex-wrap: wrap;
	justify-content: center;
	gap: 10px;
	margin-top: 24px;
}

.qr-meta {
	margin-top: 16px;
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: 9px;
	letter-spacing: 0.06em;
}

/* 长内容 */
.qr-long {
	align-items: flex-start;
	max-width: 720px;
	margin: 0 auto;
}

.qr-long-title {
	font-family: var(--font-display);
	font-size: 22px;
	font-weight: 600;
}

.qr-long-desc {
	margin-top: 12px;
	color: var(--muted);
	font-size: 13px;
	line-height: 1.8;
}

.qr-long .actions {
	justify-content: flex-start;
}

/* 放大层 */
.qr-zoom {
	position: fixed;
	inset: 0;
	z-index: 100;
	display: flex;
	flex-direction: column;
	align-items: center;
	justify-content: center;
	gap: 16px;
	padding: 24px;
	background: rgba(8, 8, 12, 0.86);
	backdrop-filter: blur(8px);
}

.qr-zoom-image {
	width: min(88vw, 560px);
	height: min(88vw, 560px);
	padding: 16px;
	background: #ffffff;
	border-radius: 12px;
}

.qr-zoom-close {
	color: rgba(255, 255, 255, 0.7);
	font-size: 12px;
}

/* 空态 */
.empty {
	display: flex;
	flex-direction: column;
	align-items: center;
	padding: 90px 20px;
	text-align: center;
}

.empty-mark {
	color: var(--faint);
	font-size: 34px;
}

.empty-title {
	margin-top: 14px;
	font-family: var(--font-display);
	font-size: 24px;
	font-weight: 600;
}

.empty-desc {
	margin-top: 10px;
	color: var(--muted);
	font-size: 13px;
}

.empty-btn {
	margin-top: 24px;
}

@media (max-width: 520px) {
	.qr-image {
		width: 240px;
		height: 240px;
	}
}
</style>
