<template>
	<view class="page page-manage" :class="[{ 'theme-dark': isDark }, paletteClass]">
		<app-header :back="true" />

		<view class="shell">
			<view class="page-head">
				<text class="eyebrow">Shared · {{ pad(sharedNotes.length) }} Notes</text>
				<text class="page-title">分享管理</text>
				<text class="page-desc">
					这里列出已经公开的笔记。取消公开只会从共享广场移除，笔记本身不会被删除。
				</text>
			</view>

			<view v-if="sharedNotes.length" class="manage-list">
				<view v-for="note in sharedNotes" :key="note.id" class="manage-item" @contextmenu.prevent="requestNoteDelete(note)">
					<view class="manage-main">
						<view class="manage-top">
							<text class="manage-cat">{{ note.category }}</text>
							<text class="manage-date">{{ formatUpdatedAt(note.updatedAt) }}</text>
						</view>
						<text class="manage-title">{{ note.title }}</text>
						<text class="manage-desc">{{ note.summary }}</text>
						<text class="manage-author">作者 · {{ note.author }}</text>
					</view>

					<view class="manage-actions">
						<text class="manage-action" @click="openNote(note.id)">查看</text>
						<text class="manage-action" @click="copyLink(note)">复制链接</text>
						<text
							v-if="canEditNote(note)"
							class="manage-action is-danger"
							@click="unpublish(note)"
						>取消公开</text>
						<note-actions :note="note" compact />
					</view>
				</view>
			</view>

			<view v-else class="empty">
				<text class="empty-mark">↗</text>
				<text class="empty-title">还没有公开的笔记</text>
				<text class="empty-desc">在编辑页打开「公开分享」，笔记就会出现在共享广场和这里。</text>
				<view class="btn btn-ghost empty-btn" @click="goNotes">去笔记仓库</view>
			</view>
		</view>
		<app-footer />
	</view>
</template>

<script setup>
import AppFooter from '../../components/app-footer/app-footer.vue'
import { requestNoteDelete } from '../../src/core/noteActions.js'
import { computed } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { ensureNotesLoaded, saveNote, visibleNotes as notes } from '../../src/core/notesStore.js'
import { canEditNote } from '../../src/core/permissions.js'
import { copyNoteLink } from '../../src/core/share.js'
import { recordWebActivity } from '../../src/core/webActivity.js'
import { formatUpdatedAt } from '../../src/core/format.js'
import { isDark } from '../../src/theme.js'
import { paletteClass } from '../../src/core/palette.js'
import AppHeader from '../../components/app-header/app-header.vue'
import NoteActions from '../../components/note-actions/note-actions.vue'

onShow(() => {
	ensureNotesLoaded()
})

const sharedNotes = computed(() => notes.filter(note => note.published))

function pad(value) {
	return value < 10 ? '0' + value : String(value)
}

function openNote(id) {
	uni.navigateTo({ url: '/pages/detail/detail?id=' + encodeURIComponent(id) })
}

function copyLink(note) {
	copyNoteLink(note.id)
	recordWebActivity('share', { targetId: note.id, title: note.title })
}

function unpublish(note) {
	uni.showModal({
		title: '取消公开',
		content: '取消后这条笔记会从共享广场移除，本机内容保留。',
		confirmColor: '#b45309',
		success(result) {
			if (!result.confirm) return

			// 不要把 async 函数直接当 success 回调：uni 会等返回值，弹窗迟迟不关
			performUnpublish(note)
		}
	})
}

async function performUnpublish(note) {
	try {
		await saveNote({ ...note, published: false })
		uni.showToast({ title: '已取消公开', icon: 'none' })
	} catch (error) {
		uni.showToast({ title: error?.message || '操作失败，请重试', icon: 'none' })
	}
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
	margin-top: 12px;
	max-width: 640px;
	color: var(--muted);
	font-size: 14px;
	line-height: 1.75;
}

.manage-list {
	display: flex;
	flex-direction: column;
	gap: 12px;
}

.manage-item {
	display: flex;
	align-items: center;
	gap: 18px;
	padding: 20px 22px;
	background: linear-gradient(180deg, var(--surface-top) 0%, var(--surface-bottom) 100%);
	border: 1px solid var(--surface-border);
	border-radius: var(--r-md);
	box-shadow: var(--shadow-sm), var(--edge-highlight);
}

.manage-main {
	display: flex;
	flex-direction: column;
	gap: 6px;
	flex: 1;
	min-width: 0;
}

.manage-top {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
}

.manage-cat {
	color: var(--blue);
	font-family: var(--font-mono);
	font-size: 9px;
	letter-spacing: 0.08em;
	text-transform: uppercase;
}

.manage-date {
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: 9px;
}

.manage-title {
	overflow: hidden;
	color: var(--ink);
	font-size: 16px;
	font-weight: 600;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.manage-desc {
	overflow: hidden;
	color: var(--muted);
	font-size: 12px;
	line-height: 1.6;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.manage-author {
	color: var(--faint);
	font-size: 10px;
}

.manage-actions {
	display: flex;
	flex-direction: column;
	flex-shrink: 0;
	gap: 8px;
}

.manage-action {
	padding: 7px 12px;
	background: var(--surface-top);
	border: 1px solid var(--surface-border);
	border-radius: var(--r-sm);
	color: var(--muted);
	font-size: 11px;
	cursor: pointer;
	text-align: center;
	transition: color 0.2s ease, border-color 0.2s ease;
}

.manage-action:hover {
	border-color: var(--blue);
	color: var(--blue);
}

.manage-action.is-danger {
	color: var(--clay);
}

.manage-action.is-danger:hover {
	border-color: var(--clay);
	color: var(--clay);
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

@media (max-width: 640px) {
	.manage-item {
		align-items: flex-start;
	}

	.manage-desc {
		white-space: normal;
	}

	.manage-actions {
		flex-direction: row;
		flex-wrap: wrap;
		justify-content: flex-end;
	}
}
</style>
