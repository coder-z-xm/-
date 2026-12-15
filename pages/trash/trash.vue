<template>
	<view class="page page-trash" :class="[{ 'theme-dark': isDark }, paletteClass]">
		<app-header :back="true" />

		<view class="shell">
			<view class="page-head">
				<text class="eyebrow" lang="en">Trash · {{ pad(items.length) }} Items</text>
				<text class="page-title">回收站</text>
				<text class="title-english" lang="en">Let go. Begin again.</text>
				<text class="page-desc">
					删除笔记前，本机会先留一份完整快照，保留 {{ TRASH_RETENTION_DAYS }} 天、最多 {{ TRASH_LIMIT }} 条。
					快照只属于当前账号；恢复时以新 ID 保存为私有笔记，云端账号可按正常同步流程上传。回收站操作不会再次删除云端内容。
				</text>
			</view>

			<view v-if="state.error" class="trash-notice">
				<text class="notice-text">{{ state.error }}</text>
				<text class="notice-action" @click="refresh">重试</text>
			</view>

			<view v-if="state.loading && !items.length" class="trash-card is-placeholder">
				<text class="placeholder-text">正在读取回收站…</text>
			</view>

			<template v-else-if="items.length">
				<view class="trash-toolbar">
					<text class="toolbar-count">{{ accountLabel }} · {{ items.length }} / {{ TRASH_LIMIT }} 条</text>
					<text class="toolbar-clear" :class="{ 'is-disabled': state.busy }" @click="confirmClear">清空回收站</text>
				</view>

				<view class="trash-list">
					<view
						v-for="item in items"
						:key="item.id"
						class="trash-item"
						:class="{ 'is-busy': state.busy }"
						@contextmenu.prevent="confirmRemove(item)"
					>
						<view class="trash-main">
							<view class="trash-top">
								<text class="trash-cat">{{ item.category }}</text>
								<text class="trash-days" :class="{ 'is-soon': daysLeft(item) <= 3 }">
									剩余 {{ daysLeft(item) }} 天
								</text>
							</view>

							<text class="trash-title">{{ item.title }}</text>
							<text class="trash-desc">{{ item.summary }}</text>

							<view class="trash-meta">
								<text class="meta-tag">删除于 {{ formatUpdatedAt(item.trashedAt) }}</text>
								<text v-if="countOf(item.attachments)" class="meta-tag">附件 {{ countOf(item.attachments) }}</text>
								<text v-if="countOf(item.cards)" class="meta-tag">知识卡片 {{ countOf(item.cards) }}</text>
								<text v-if="countOf(item.tags)" class="meta-tag">标签 {{ countOf(item.tags) }}</text>
								<text v-if="item.wasPublished" class="meta-tag is-warn">曾公开 · 恢复后不公开</text>
								<text v-if="item.hadCloudCopy" class="meta-tag">曾有云端副本</text>
							</view>
						</view>

						<view class="trash-actions">
							<text class="trash-action is-restore" @click="restore(item)">恢复为新笔记</text>
							<text class="trash-action is-danger" @click="confirmRemove(item)">彻底删除</text>
						</view>
					</view>
				</view>
			</template>

			<view v-else class="trash-card trash-empty">
				<text class="empty-mark">↺</text>
				<text class="empty-title">回收站是空的</text>
				<text class="empty-desc">
					删除笔记时会自动存一份快照在这里，{{ TRASH_RETENTION_DAYS }} 天内可以恢复；换账号登录只会看到自己账号的快照。
				</text>
				<view class="btn btn-ghost empty-btn" @click="goNotes">去笔记仓库</view>
			</view>

			<view v-if="items.length" class="trash-tip">
				<text class="tip-title">恢复规则</text>
				<text class="tip-desc">
					恢复得到的是当前账号的一条新笔记：不沿用原 ID、不带原云端版本，默认不公开。
					只有笔记确实写进本机之后，回收站里的这条快照才会被移除；彻底删除只清本机快照，不会去云端删除任何内容。
				</text>
			</view>
		</view>
		<app-footer />
	</view>
</template>

<script setup>
import AppFooter from '../../components/app-footer/app-footer.vue'
import { computed, reactive, ref, watch } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { createNoteId, ensureNotesLoaded, getNoteById, saveNote } from '../../src/core/notesStore.js'
import { ensureUserLoaded, user } from '../../src/core/userStore.js'
import {
	TRASH_LIMIT,
	TRASH_RETENTION_DAYS,
	clearTrash,
	listTrash,
	removeTrash,
	trashScope,
	restoreTrash
} from '../../src/core/recycleBin.js'
import { formatUpdatedAt } from '../../src/core/format.js'
import { isDark } from '../../src/theme.js'
import { paletteClass } from '../../src/core/palette.js'
import AppHeader from '../../components/app-header/app-header.vue'

const DAY_MS = 86400000

const items = ref([])
const state = reactive({ loading: false, busy: false, error: '' })
let identityEpoch = 0
let refreshEpoch = 0

watch(() => trashScope(identity()), () => {
	identityEpoch += 1
	refreshEpoch += 1
	items.value = []
	state.loading = false
	state.busy = false
	state.error = ''
	refresh()
}, { flush: 'sync' })

onShow(() => {
	ensureUserLoaded()
	ensureNotesLoaded()
	refresh()
})

/** 回收站按账号隔离，身份只从 userStore 取，页面不关心 ownerId 细节 */
function identity() {
	ensureUserLoaded()

	return { loggedIn: user.loggedIn, cloud: user.cloud, id: user.id }
}

const accountLabel = computed(() => {
	const id = String(user.id || '')
	if (user.cloud && id) return '云端账号 ' + id.slice(0, 8)
	if (id) return '本机身份 ' + id.slice(0, 8)

	return '本机访客'
})

async function refresh() {
	const request = ++refreshEpoch
	const context = operationContext()
	state.loading = true
	state.error = ''

	try {
		const entries = await listTrash(context.identity, { isCurrent: context.isCurrent })
		if (request === refreshEpoch && context.isCurrent()) items.value = entries
	} catch (error) {
		// 读取失败不编造内容，页面保留提示让用户重试
		if (request === refreshEpoch && context.isCurrent()) {
			state.error = error?.message || '回收站读取失败'
			items.value = []
		}
	} finally {
		if (request === refreshEpoch && context.isCurrent()) state.loading = false
	}
}

function operationContext() {
	const captured = identity()
	const scope = trashScope(captured)
	const epoch = identityEpoch
	return { identity: captured, isCurrent: () => epoch === identityEpoch && scope === trashScope(identity()) }
}

function pad(value) {
	return value < 10 ? '0' + value : String(value)
}

function countOf(list) {
	return Array.isArray(list) ? list.length : 0
}

function daysLeft(item) {
	const expiresAt = Number(item.expiresAt) || 0

	return Math.max(0, Math.ceil((expiresAt - Date.now()) / DAY_MS))
}

function restore(item) {
	if (state.busy) return
	return performRestore(item)
}

async function performRestore(item, context = operationContext()) {
	if (state.busy || !context.isCurrent()) return
	state.busy = true

	try {
		const result = await restoreTrash(item.id, context.identity, { saveNote, createId: createNoteId, getNoteById, isCurrent: context.isCurrent })
		if (!context.isCurrent()) return

		toast(
			result.removed
				? '已恢复为新笔记，可在笔记仓库继续编辑'
				: '笔记已恢复，但回收站条目没清掉，可稍后再点一次彻底删除'
		)
	} catch (error) {
		if (context.isCurrent()) toast(error?.message || '恢复失败，快照仍然保留在回收站')
	} finally {
		if (context.isCurrent()) { state.busy = false; await refresh() }
	}
}

function confirmRemove(item) {
	if (state.busy) return
	const context = operationContext()

	uni.showModal({
		title: '彻底删除',
		content: `「${item.title}」的本机快照会被清掉，无法再恢复。笔记本身已经删除，这里不影响云端。`,
		confirmText: '彻底删除',
		confirmColor: '#b42318',
		success(result) {
			if (!result.confirm) return
			if (!context.isCurrent()) { toast('账号已切换，请重新操作'); return }

			// 不要把 async 函数直接当 success 回调：uni 会等返回值，弹窗迟迟不关
			performRemove(item, context)
		}
	})
}

async function performRemove(item, context = operationContext()) {
	if (state.busy || !context.isCurrent()) return
	state.busy = true

	try {
		const removed = await removeTrash(item.id, context.identity, { isCurrent: context.isCurrent })
		if (context.isCurrent()) toast(removed ? '已彻底删除' : '这条快照已经不在了，可能刚被自动清理')
	} catch (error) {
		if (context.isCurrent()) toast(error?.message || '删除失败，快照仍然保留')
	} finally {
		if (context.isCurrent()) { state.busy = false; await refresh() }
	}
}

function confirmClear() {
	if (state.busy || !items.value.length) return
	const context = operationContext()

	uni.showModal({
		title: '清空回收站',
		content: `当前账号的 ${items.value.length} 条快照都会清掉，无法再恢复。不会触发任何云端删除。`,
		confirmText: '清空',
		confirmColor: '#b42318',
		success(result) {
			if (!result.confirm) return
			if (!context.isCurrent()) { toast('账号已切换，请重新操作'); return }

			performClear(context)
		}
	})
}

async function performClear(context = operationContext()) {
	if (state.busy || !context.isCurrent()) return
	state.busy = true

	try {
		const cleared = await clearTrash(context.identity, { isCurrent: context.isCurrent })
		if (context.isCurrent()) toast(cleared ? `已清空 ${cleared} 条快照` : '回收站已经是空的')
	} catch (error) {
		if (context.isCurrent()) toast(error?.message || '清空失败，快照仍然保留')
	} finally {
		if (context.isCurrent()) { state.busy = false; await refresh() }
	}
}

function goNotes() {
	uni.switchTab({ url: '/pages/notes/notes' })
}

function toast(title) {
	uni.showToast({ title, icon: 'none', duration: 2400 })
}
</script>

<style scoped>
.trash-notice {
	display: flex;
	align-items: center;
	gap: 12px;
	margin-bottom: 16px;
	padding: 12px 16px;
	background: var(--warn-soft, rgba(180, 35, 24, 0.08));
	border: 1px solid var(--warn-line, rgba(180, 35, 24, 0.24));
	border-radius: var(--r-md);
}

.notice-text {
	flex: 1;
	color: var(--danger, var(--clay));
	font-size: var(--type-caption-size);
	line-height: var(--type-caption-line);
	letter-spacing: var(--type-caption-track);
	font-weight: var(--type-caption-weight);
}

.notice-action {
	flex-shrink: 0;
	color: var(--blue);
	font-family: var(--font-mono);
	font-size: var(--type-cta-size);
	letter-spacing: var(--type-cta-track);
	cursor: pointer;
	line-height: var(--type-cta-line);
	font-weight: var(--type-cta-weight);
}

.trash-toolbar {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
	margin-bottom: 12px;
	padding: 0 4px;
}

.toolbar-count {
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: var(--type-meta-size);
	letter-spacing: var(--type-meta-track);
	line-height: var(--type-meta-line);
	font-weight: var(--type-meta-weight);
}

.toolbar-clear {
	padding: 8px 12px;
	border: 1px solid var(--line-strong);
	border-radius: var(--r-sm);
	background: linear-gradient(180deg, var(--surface-top) 0%, var(--surface-bottom) 100%);
	color: var(--danger, var(--clay));
	font-size: var(--type-p2-size);
	cursor: pointer;
	transition: background 0.2s ease, transform 0.2s ease;
	line-height: var(--type-p2-line);
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

.toolbar-clear.is-disabled {
	opacity: 0.5;
	pointer-events: none;
}

.trash-list {
	display: flex;
	flex-direction: column;
	gap: 12px;
}

.trash-item {
	display: flex;
	align-items: flex-start;
	gap: 18px;
	padding: 20px 22px;
	background: linear-gradient(180deg, var(--surface-top) 0%, var(--surface-bottom) 100%);
	border: 1px solid var(--surface-border);
	border-radius: var(--r-md);
	box-shadow: var(--shadow-sm), var(--edge-highlight);
	transition: transform 0.2s ease, box-shadow 0.2s ease, opacity 0.2s ease;
}

.trash-item.is-busy {
	opacity: 0.6;
}

.trash-main {
	display: flex;
	flex-direction: column;
	gap: 8px;
	flex: 1;
	min-width: 0;
}

.trash-top {
	display: flex;
	align-items: center;
	gap: 10px;
}

.trash-cat {
	padding: 3px 9px;
	border-radius: var(--r-pill, 999px);
	background: var(--blue-wash);
	color: var(--blue);
	font-size: var(--type-p2-size);
	letter-spacing: var(--type-p2-track);
	line-height: var(--type-p2-line);
	font-weight: var(--type-p2-weight);
}

.trash-days {
	font-family: var(--font-mono);
	font-size: var(--type-p2-size);
	letter-spacing: var(--type-p2-track);
	color: var(--faint);
	line-height: var(--type-p2-line);
	font-weight: var(--type-p2-weight);
}

.trash-days.is-soon {
	color: var(--danger, var(--clay));
}

.trash-title {
	font-family: var(--font-display);
	font-size: var(--type-h4-size);
	font-weight: var(--type-h4-weight);
	line-height: var(--type-h4-line);
	word-break: break-word;
	letter-spacing: var(--type-h4-track);
}

.trash-desc {
	color: var(--muted);
	font-size: var(--type-p2-size);
	line-height: var(--type-p2-line);
	display: -webkit-box;
	-webkit-box-orient: vertical;
	-webkit-line-clamp: 2;
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

.trash-meta {
	display: flex;
	flex-wrap: wrap;
	gap: 8px;
	margin-top: 2px;
}

.meta-tag {
	padding: 4px 8px;
	border: 1px solid var(--line);
	border-radius: var(--r-sm);
	background: var(--card);
	color: var(--muted);
	font-family: var(--font-mono);
	font-size: var(--type-meta-size);
	letter-spacing: var(--type-meta-track);
	line-height: var(--type-meta-line);
	font-weight: var(--type-meta-weight);
}

.meta-tag.is-warn {
	border-color: var(--warn-line);
	color: var(--warn, #b45309);
}

.trash-actions {
	display: flex;
	flex-direction: column;
	align-items: flex-end;
	gap: 8px;
	flex-shrink: 0;
}

.trash-action {
	padding: 8px 12px;
	border: 1px solid var(--line-strong);
	border-radius: var(--r-sm);
	background: linear-gradient(180deg, var(--surface-top) 0%, var(--surface-bottom) 100%);
	font-size: var(--type-cta-size);
	color: var(--ink);
	white-space: nowrap;
	cursor: pointer;
	transition: background 0.2s ease, border-color 0.2s ease, transform 0.2s ease;
	line-height: var(--type-cta-line);
	letter-spacing: var(--type-cta-track);
	font-weight: var(--type-cta-weight);
}

.trash-action.is-restore {
	border-color: var(--frame-strong, var(--line-strong));
	background: linear-gradient(180deg, var(--fill-top) 0%, var(--fill-bottom) 100%);
	color: var(--onfill);
}

.trash-action.is-danger {
	color: var(--danger, var(--clay));
}

.is-busy .trash-action {
	pointer-events: none;
	opacity: 0.6;
}

.trash-card {
	display: flex;
	flex-direction: column;
	align-items: center;
	padding: 72px 24px;
	text-align: center;
	background: linear-gradient(180deg, var(--surface-top) 0%, var(--surface-bottom) 100%);
	border: 1px solid var(--surface-border);
	border-radius: var(--r-md);
	box-shadow: var(--shadow-sm), var(--edge-highlight);
}

.trash-card.is-placeholder {
	padding: 40px 24px;
}

.placeholder-text {
	color: var(--muted);
	font-size: var(--type-p2-size);
	line-height: var(--type-p2-line);
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

.empty-mark {
	color: var(--blue);
	font-size: 34px;
	line-height: 1;
}

.empty-title {
	margin-top: 16px;
	font-family: var(--font-display);
	font-size: var(--type-h4-size);
	font-weight: var(--type-h4-weight);
	line-height: var(--type-h4-line);
	letter-spacing: var(--type-h4-track);
}

.empty-desc {
	margin-top: 8px;
	max-width: 460px;
	color: var(--muted);
	font-size: var(--type-p2-size);
	line-height: var(--type-p2-line);
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

.empty-btn {
	margin-top: 24px;
}

.trash-tip {
	margin-top: 20px;
	padding: 16px 18px;
	background: var(--card);
	border: 1px solid var(--line);
	border-radius: var(--r-md);
}

.tip-title {
	display: block;
	margin-bottom: 6px;
	font-family: var(--font-mono);
	font-size: var(--type-h5-size);
	letter-spacing: var(--type-h5-track);
	text-transform: uppercase;
	color: var(--faint);
	line-height: var(--type-h5-line);
	font-weight: var(--type-h5-weight);
}

.tip-desc {
	display: block;
	color: var(--muted);
	font-size: var(--type-p2-size);
	line-height: var(--type-p2-line);
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

@media (hover: hover) {
	.trash-item:hover {
		transform: translateY(-2px);
		box-shadow: var(--shadow-md), var(--edge-highlight);
	}

	.trash-action:hover,
	.toolbar-clear:hover {
		background: var(--card);
		transform: translateY(-1px);
	}

	.trash-action.is-restore:hover {
		background: linear-gradient(180deg, var(--fill-top-hover) 0%, var(--fill-bottom-hover) 100%);
	}
}

@media (max-width: 899px) {
	.trash-item {
		flex-direction: column;
		align-items: stretch;
		gap: 14px;
		padding: 18px;
	}

	.trash-actions {
		flex-direction: row;
		align-items: center;
		justify-content: flex-end;
	}

	.trash-desc {
		-webkit-line-clamp: 3;
	}
}

@media (prefers-reduced-motion: reduce) {
	.trash-item,
	.trash-action,
	.toolbar-clear {
		transition: none !important;
	}
}
</style>
