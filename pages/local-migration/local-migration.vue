<template>
	<view class="page page-migration" :class="[{ 'theme-dark': isDark }, paletteClass]">
		<app-header :back="true" />

		<view class="shell">
			<view class="page-head">
				<text class="eyebrow" lang="en">Local Note Migration · {{ pad(rows.length) }} Notes</text>
				<text class="page-title">本机笔记迁移</text>
				<text class="title-english" lang="en">Carry your thoughts onward.</text>
				<text class="page-desc">
					登录云端账号后，本机笔记不会自动加入账号。需要你在这里逐条确认，把内容保存为当前账号的私有副本；
					原本机笔记会完整保留，副本默认不公开。
				</text>
			</view>

			<view class="migrate-notice">
				<text class="notice-title">共享设备请先确认归属</text>
				<text class="notice-desc">
					这些本机笔记可能来自登录前的你，也可能来自同一台设备的其他人。只有确认内容属于当前账号（{{ accountLabel }}）时才保存；
					保存不会删除原笔记，也不会读取其他云账号的笔记。
				</text>
			</view>

			<view v-if="!user.cloud" class="migrate-card migrate-empty">
				<text class="empty-mark">☁</text>
				<text class="empty-title">请先登录云端账号</text>
				<text class="empty-desc">只有登录云端账号后，才需要把本机笔记保存到你的账号；未登录时不会展示本机笔记标题。</text>
				<view class="btn btn-ghost empty-btn" @click="goLogin">去登录</view>
			</view>

			<template v-else>
				<view v-if="!rows.length" class="migrate-card migrate-empty">
					<text class="empty-mark">✓</text>
					<text class="empty-title">没有等待迁移的本机笔记</text>
					<text class="empty-desc">当前账号下已经没有等待迁移的本机笔记。本页不会读取其他账号的笔记。</text>
				</view>

				<template v-else>
					<view class="migrate-toolbar">
						<text class="toolbar-count">{{ accountLabel }} · {{ rows.length }} 条本机笔记</text>
						<text class="toolbar-hint">逐条确认，不会自动迁移全部</text>
					</view>

					<view class="migrate-list">
						<view
							v-for="item in rows"
							:key="item.note.id"
							class="migrate-item"
							:class="{ 'is-busy': busy[item.note.id] || confirming[item.note.id] }"
						>
							<view class="item-top">
								<text class="item-cat">{{ item.note.category || '未分类' }}</text>
								<text class="status-chip" :class="'status-' + item.status">{{ statusLabel(item.status) }}</text>
							</view>

							<text class="item-title">{{ item.note.title }}</text>
							<text class="item-summary">{{ item.note.summary || '还没有正文' }}</text>

							<view class="item-meta">
								<text class="meta-tag">更新于 {{ formatUpdatedAt(item.note.updatedAt) }}</text>
								<text v-if="countOf(item.note.attachments)" class="meta-tag">附件 {{ countOf(item.note.attachments) }}</text>
								<text v-if="countOf(item.note.cards)" class="meta-tag">知识卡片 {{ countOf(item.note.cards) }}</text>
								<text v-if="countOf(item.note.tags)" class="meta-tag">标签 {{ countOf(item.note.tags) }}</text>
							</view>

							<text v-if="item.copy" class="item-copy-id">
								当前账号已保存这份笔记
							</text>

							<view class="item-actions">
								<text
									v-if="item.copy"
									class="action-link"
									@click="openCopy(item.copy)"
								>
									打开这份笔记
								</text>
								<view
									class="btn item-btn"
									:class="[item.status === 'none' ? 'btn-primary' : 'btn-ghost', (busy[item.note.id] || confirming[item.note.id]) ? 'is-disabled' : '']"
									@click="onMigrate(item)"
								>
									{{ busy[item.note.id] ? '正在同步…' : confirming[item.note.id] ? '等待确认…' : actionLabel(item.status) }}
								</view>
							</view>
						</view>
					</view>

					<view class="migrate-tip">
						<text class="tip-title">状态说明</text>
						<text class="tip-desc">
							仅本机：还没有保存到当前账号；等待同步：已在当前账号下建好私有副本，正在等待同步；
							已同步：云端已保存。等待同步时请保持登录；失败可以再点一次继续同步，不会重复复制。
							原本机笔记始终保留。
						</text>
					</view>
				</template>
			</template>
		</view>
		<app-footer />
	</view>
</template>

<script setup>
import AppFooter from '../../components/app-footer/app-footer.vue'
import { computed, reactive } from 'vue'
import { onHide, onShow, onUnload } from '@dcloudio/uni-app'
import {
	ensureNotesLoaded,
	getNoteById,
	listLocalNotesForMigration,
	migrateLocalNoteToCloud,
	migrationStatusFor
} from '../../src/core/notesStore.js'
import { ensureUserLoaded, user } from '../../src/core/userStore.js'
import { formatUpdatedAt } from '../../src/core/format.js'
import { isDark } from '../../src/theme.js'
import { paletteClass } from '../../src/core/palette.js'
import AppHeader from '../../components/app-header/app-header.vue'

const busy = reactive({})
const confirming = reactive({})

// 每次隐藏 / 卸载都推进代次：之前弹出的确认框回调随即作废。
let pageEpoch = 0
let modalOpenFor = ''

onShow(() => {
	ensureUserLoaded()
	ensureNotesLoaded()
})

onHide(invalidatePending)
onUnload(invalidatePending)

function invalidatePending() {
	pageEpoch += 1
	modalOpenFor = ''
	for (const key of Object.keys(confirming)) delete confirming[key]
}

function pad(value) {
	return value < 10 ? '0' + value : String(value)
}

function countOf(list) {
	return Array.isArray(list) ? list.length : 0
}

const accountLabel = computed(() => {
	if (!user.cloud || !user.id) return '未登录云端'
	return user.name ? `账号 ${user.name}` : '当前账号'
})

const rows = computed(() => {
	let list = []
	try {
		list = listLocalNotesForMigration()
	} catch (error) {
		return []
	}

	return [...list]
		.sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0))
		.map(note => {
			const info = user.cloud ? migrationStatusFor(note.id) : { status: 'none', copy: null }
			return { note, status: info.status, copy: info.copy }
		})
})

function statusLabel(status) {
	if (status === 'cloud') return '已同步'
	if (status === 'queued' || status === 'local') return '等待同步'
	return '仅本机'
}

function actionLabel(status) {
	if (status === 'cloud') return '打开已同步的笔记'
	if (status === 'queued' || status === 'local') return '继续同步'
	return '保存到当前账号'
}

function identityToken() {
	return user.cloud && user.id ? `cloud:${user.id}` : `local:${user.id || ''}`
}

function tokenStillValid(identity, epoch) {
	return epoch === pageEpoch && identity === identityToken()
}

function goLogin() {
	uni.navigateTo({ url: '/pages/login/login' })
}

function openCopy(copy) {
	const id = String(copy?.id || '')
	if (!id || !user.cloud || !user.id) return
	// 只允许打开当前账号自己的副本；旧账号 / 已删除的副本一律不跳转。
	if (String(copy.ownerId || '') !== String(user.id)) return

	const current = getNoteById(id)
	if (!current || String(current.ownerId || '') !== String(user.id)) return

	uni.navigateTo({ url: `/pages/detail/detail?id=${encodeURIComponent(id)}` })
}

function finishConfirm(id) {
	if (modalOpenFor === id) modalOpenFor = ''
	delete confirming[id]
}

function onMigrate(item) {
	if (!item || !item.note) return
	const id = String(item.note.id || '')
	// 弹框未结束时忽略新的点击；推送中也不再重复触发确认。
	if (!id || busy[id] || confirming[id] || modalOpenFor) return

	// 已同步：按钮只负责打开当前账号副本
	if (item.status === 'cloud') {
		openCopy(item.copy)
		return
	}

	if (!user.cloud) {
		uni.showToast({ title: '请先登录云端账号', icon: 'none' })
		return
	}

	// 必须在弹框前捕获身份和页面代次；回调只认这一个令牌。
	const identity = identityToken()
	const epoch = pageEpoch
	const retry = item.status !== 'none'

	confirming[id] = true
	modalOpenFor = id

	uni.showModal({
		title: retry ? '继续同步这份笔记？' : '保存到当前账号？',
		content: `将把「${truncate(item.note.title)}」保存到${accountLabel.value}。原本机笔记会完整保留，副本默认不公开。共享设备请再次确认这条内容属于当前账号。`,
		confirmText: retry ? '继续同步' : '保存',
		success(result) {
			finishConfirm(id)
			if (!result || !result.confirm) return
			// 弹框期间切号 / 页面隐藏或卸载：这次确认立即作废。
			if (!tokenStillValid(identity, epoch)) return
			runMigration(id, identity, epoch)
		},
		fail() {
			finishConfirm(id)
		}
	})
}

async function runMigration(sourceId, identity, epoch) {
	const id = String(sourceId || '')
	if (!id || busy[id]) return

	const expectedIdentity = identity || identityToken()
	const expectedEpoch = typeof epoch === 'number' ? epoch : pageEpoch
	if (!tokenStillValid(expectedIdentity, expectedEpoch)) return

	busy[id] = true

	try {
		const result = await migrateLocalNoteToCloud(id)

		// 账号已切换 / 页面已离开：丢弃本次结果提示，页面会随 user 变化重新计算
		if (!tokenStillValid(expectedIdentity, expectedEpoch)) return

		toastResult(result)
	} catch (error) {
		if (tokenStillValid(expectedIdentity, expectedEpoch)) {
			uni.showToast({ title: error?.message || '同步失败，原笔记仍然保留', icon: 'none' })
		}
	} finally {
		delete busy[id]
	}
}

function toastResult(result) {
	if (!result || result.ok === false) {
		uni.showToast({ title: failureText(result), icon: 'none', duration: 3200 })
		return
	}

	if (result.status === 'cloud') {
		uni.showToast({ title: result.duplicate ? '这份笔记已经同步' : '已同步', icon: 'none' })
		return
	}

	if (result.status === 'queued') {
		uni.showToast({ title: '已保存到当前账号，正在等待同步', icon: 'none', duration: 2800 })
		return
	}

	// 兜底：绝不把仅本机的副本说成已同步
	uni.showToast({ title: '已保存到本机，尚未同步，可再点一次继续同步', icon: 'none', duration: 3000 })
}

function failureText(result) {
	const reason = result?.reason
	if (reason === 'no-cloud-session') return '请先登录云端账号'
	if (reason === 'not-local') return '这份笔记不属于本机，不能保存到当前账号'
	if (reason === 'not-found') return '找不到这条笔记'
	if (reason === 'storage-failed') return '本机保存失败，没有创建副本，原笔记仍保留'
	if (reason === 'session-changed') return '账号已切换，操作已取消；原笔记仍保留'
	if (reason === 'source-changed') return '原笔记已经变化，请返回后重试'
	if (reason === 'invalid-source') return '本机笔记内容无法完整复制，原笔记仍保留'
	if (reason === 'missing-id') return '找不到这条笔记'

	const pushReason = result?.push?.reason
	if (pushReason === 'invalid-cloud-note') return '内容超出可同步的大小，副本已留在本机，可精简后重试'
	if (pushReason === 'invalid-note-id') return '这份笔记暂时无法同步，请稍后重试'
	if (pushReason === 'cloud-sync-not-ready') return '云端未连接，副本已留在本机，可稍后重试'
	if (pushReason === 'push-failed') return '同步未成功，副本已留在本机，可再点一次继续同步'
	if (pushReason === 'persist-failed') return '副本已留在本机，待同步记录暂未保存，请保留页面并稍后重试'
	if (pushReason === 'queue-full') return '待同步笔记较多，请先完成一次同步，再重试这份本机副本'

	return '尚未同步，副本已留在本机，可再点一次继续同步'
}

function truncate(title) {
	const value = String(title || '未命名笔记')
	return value.length > 18 ? `${value.slice(0, 18)}…` : value
}
</script>

<style scoped>
.page-head {
	padding: 48px 0 24px;
}

.page-title {
	display: block;
	margin-top: 10px;
	font-family: var(--font-display);
	font-size: var(--type-h1-size);
	font-weight: var(--type-h1-weight);
	line-height: var(--type-h1-line);
	letter-spacing: var(--type-h1-track);
}

.page-desc {
	display: block;
	margin-top: 12px;
	color: var(--muted);
	font-size: var(--type-p1-size);
	line-height: var(--type-p1-line);
	letter-spacing: var(--type-p1-track);
	font-weight: var(--type-p1-weight);
}

.migrate-notice {
	padding: 18px 20px;
	background: linear-gradient(180deg, var(--surface-top) 0%, var(--surface-bottom) 100%);
	border: 1px solid var(--surface-border);
	border-left: 3px solid var(--blue);
	border-radius: var(--r-md);
	box-shadow: var(--shadow-xs), var(--edge-highlight);
}

.notice-title {
	display: block;
	font-size: var(--type-h5-size);
	font-weight: var(--type-h5-weight);
	color: var(--ink);
	line-height: var(--type-h5-line);
	letter-spacing: var(--type-h5-track);
}

.notice-desc {
	display: block;
	margin-top: 6px;
	color: var(--muted);
	font-size: var(--type-caption-size);
	line-height: var(--type-caption-line);
	letter-spacing: var(--type-caption-track);
	font-weight: var(--type-caption-weight);
}

.migrate-card {
	margin-top: 22px;
	padding: 24px;
	background: linear-gradient(180deg, var(--surface-top) 0%, var(--surface-bottom) 100%);
	border: 1px solid var(--surface-border);
	border-radius: var(--r-md);
	box-shadow: var(--shadow-sm), var(--edge-highlight);
}

.migrate-empty {
	display: flex;
	flex-direction: column;
	align-items: flex-start;
	gap: 10px;
}

.empty-mark {
	font-family: var(--font-mono);
	font-size: 22px;
	color: var(--blue);
}

.empty-title {
	font-size: var(--type-h4-size);
	font-weight: var(--type-h4-weight);
	line-height: var(--type-h4-line);
	letter-spacing: var(--type-h4-track);
}

.empty-desc {
	color: var(--muted);
	font-size: var(--type-p2-size);
	line-height: var(--type-p2-line);
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

.empty-btn {
	margin-top: 6px;
}

.migrate-toolbar {
	display: flex;
	align-items: baseline;
	justify-content: space-between;
	gap: 12px;
	margin-top: 24px;
}

.toolbar-count {
	font-family: var(--font-mono);
	font-size: var(--type-meta-size);
	letter-spacing: var(--type-meta-track);
	color: var(--faint);
	line-height: var(--type-meta-line);
	font-weight: var(--type-meta-weight);
}

.toolbar-hint {
	font-size: var(--type-caption-size);
	color: var(--faint);
	line-height: var(--type-caption-line);
	letter-spacing: var(--type-caption-track);
	font-weight: var(--type-caption-weight);
}

.migrate-list {
	display: flex;
	flex-direction: column;
	gap: 12px;
	margin-top: 14px;
}

.migrate-item {
	padding: 20px;
	background: linear-gradient(180deg, var(--surface-top) 0%, var(--surface-bottom) 100%);
	border: 1px solid var(--surface-border);
	border-radius: var(--r-md);
	box-shadow: var(--shadow-sm), var(--edge-highlight);
	transition: opacity 0.2s ease, transform 0.2s ease;
}

.migrate-item.is-busy {
	opacity: 0.7;
}

.item-top {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
}

.item-cat {
	font-family: var(--font-mono);
	font-size: var(--type-p2-size);
	letter-spacing: var(--type-p2-track);
	color: var(--faint);
	line-height: var(--type-p2-line);
	font-weight: var(--type-p2-weight);
}

.status-chip {
	flex-shrink: 0;
	padding: 4px 9px;
	border: 1px solid var(--line);
	border-radius: 999px;
	font-family: var(--font-mono);
	font-size: var(--type-meta-size);
	letter-spacing: var(--type-meta-track);
	color: var(--muted);
	line-height: var(--type-meta-line);
	font-weight: var(--type-meta-weight);
}

.status-chip.status-none {
	color: var(--muted);
}

.status-chip.status-local {
	border-color: var(--blue-line);
	color: var(--blue);
}

.status-chip.status-queued {
	border-color: var(--blue-line);
	color: var(--blue-bright);
}

.status-chip.status-cloud {
	border-color: var(--line-strong);
	color: var(--ink);
}

.item-title {
	display: block;
	margin-top: 10px;
	font-size: var(--type-h4-size);
	font-weight: var(--type-h4-weight);
	line-height: var(--type-h4-line);
	letter-spacing: var(--type-h4-track);
}

.item-summary {
	display: block;
	margin-top: 6px;
	color: var(--muted);
	font-size: var(--type-p2-size);
	line-height: var(--type-p2-line);
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

.item-meta {
	display: flex;
	flex-wrap: wrap;
	gap: 8px;
	margin-top: 12px;
}

.meta-tag {
	padding: 4px 8px;
	border: 1px solid var(--line);
	border-radius: var(--r-sm);
	font-family: var(--font-mono);
	font-size: var(--type-meta-size);
	color: var(--faint);
	line-height: var(--type-meta-line);
	letter-spacing: var(--type-meta-track);
	font-weight: var(--type-meta-weight);
}

.item-copy-id {
	display: block;
	margin-top: 10px;
	font-family: var(--font-mono);
	font-size: var(--type-p2-size);
	letter-spacing: var(--type-p2-track);
	color: var(--faint);
	word-break: break-all;
	line-height: var(--type-p2-line);
	font-weight: var(--type-p2-weight);
}

.item-actions {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 14px;
	margin-top: 16px;
	padding-top: 14px;
	border-top: 1px solid var(--line);
}

.action-link {
	color: var(--blue);
	font-size: var(--type-cta-size);
	cursor: pointer;
	line-height: var(--type-cta-line);
	letter-spacing: var(--type-cta-track);
	font-weight: var(--type-cta-weight);
}

.item-btn {
	min-height: 38px;
	padding: 0 16px;
	font-size: var(--type-cta-size);
	line-height: var(--type-cta-line);
	letter-spacing: var(--type-cta-track);
	font-weight: var(--type-cta-weight);
}

.item-btn.is-disabled {
	opacity: 0.6;
	pointer-events: none;
}

.migrate-tip {
	margin-top: 24px;
	padding: 18px 20px;
	border: 1px solid var(--line);
	border-radius: var(--r-md);
}

.tip-title {
	display: block;
	font-size: var(--type-h5-size);
	font-weight: var(--type-h5-weight);
	line-height: var(--type-h5-line);
	letter-spacing: var(--type-h5-track);
}

.tip-desc {
	display: block;
	margin-top: 6px;
	color: var(--muted);
	font-size: var(--type-p2-size);
	line-height: var(--type-p2-line);
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

@media (hover: hover) {
	.migrate-item:hover {
		transform: translateY(-1px);
		box-shadow: var(--shadow-md), var(--edge-highlight);
	}
}

@media (min-width: 900px) {
	.page-head {
		padding-top: 64px;
	}

	.migrate-item {
		padding: 24px;
	}
}
</style>
