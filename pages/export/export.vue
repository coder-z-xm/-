<template>
	<view class="page page-export" :class="[{ 'theme-dark': isDark }, paletteClass]">
		<app-header :back="true" />

		<view class="shell">
			<view class="page-head">
				<text class="eyebrow" lang="en">Export · {{ pad(exportable.length) }} Notes</text>
				<text class="page-title">导出到本地</text>
				<text class="title-english" lang="en">Keep what matters.</text>
				<text class="page-desc">
					Markdown 直接下载；PDF 通过浏览器打印窗口「另存为 PDF」。附件只保存在本机，不随文件导出。
				</text>
			</view>

			<!-- 全部导出 -->
			<view v-if="exportable.length" class="bulk">
				<view class="bulk-copy">
					<text class="bulk-title">全部导出</text>
					<text class="bulk-desc">
						当前 {{ exportable.length }} 条笔记合并为一个 Markdown，或一份可打印的文档。
					</text>
				</view>

				<view class="bulk-actions">
					<view class="btn btn-primary" @click="exportAll">Markdown</view>
					<view class="btn btn-ghost" @click="printAll">打印 / PDF</view>
				</view>
			</view>

			<!-- 单篇 -->
			<view v-if="exportable.length" class="export-list">
				<view v-for="note in exportable" :key="note.id" class="export-item" @contextmenu.prevent="requestNoteDelete(note)">
					<view class="export-main">
						<view class="export-top">
							<text class="export-cat">{{ note.category }}</text>
							<text class="export-date">{{ formatUpdatedAt(note.updatedAt) }}</text>
						</view>
						<text class="export-title">{{ note.title }}</text>
						<text class="export-desc">{{ note.summary }}</text>
					</view>

					<view class="export-actions">
						<text class="export-action" @click="exportOne(note)">MD</text>
						<text class="export-action" @click="printOne(note)">PDF</text>
						<note-actions :note="note" compact />
					</view>
				</view>
			</view>

			<view v-else class="empty">
				<text class="empty-mark">↓</text>
				<text class="empty-title">还没有可导出的笔记</text>
				<text class="empty-desc">先写一条笔记，或登录云端账号同步已有笔记。</text>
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
import { ensureNotesLoaded, visibleNotes as notes } from '../../src/core/notesStore.js'
import { canEditNote } from '../../src/core/permissions.js'
import {
	exportAllMarkdown,
	exportNoteMarkdown,
	noteToMarkdown,
	notesToMarkdown,
	printNotes
} from '../../src/core/export.js'
import { formatUpdatedAt } from '../../src/core/format.js'
import { isDark } from '../../src/theme.js'
import { paletteClass } from '../../src/core/palette.js'
import AppHeader from '../../components/app-header/app-header.vue'
import NoteActions from '../../components/note-actions/note-actions.vue'
import { noteMetrics } from '../../src/core/noteMetricsStore.js'
import { recordWebActivity } from '../../src/core/webActivity.js'

onShow(() => {
	ensureNotesLoaded()
})

// 只导出自己有编辑权的笔记，避免把共享广场里别人的公开笔记混进个人备份
const exportable = computed(() => notes.filter(canEditNote))

function pad(value) {
	return value < 10 ? '0' + value : String(value)
}

function toast(title) {
	uni.showToast({ title, icon: 'none', duration: 2200 })
}

function copyFallback(content, label) {
	uni.setClipboardData({
		data: content,
		success() {
			toast(`当前平台不支持下载，已复制${label}`)
		}
	})
}

function exportAll() {
	const result = exportAllMarkdown(exportable.value, '知序笔记导出')
	if (result.ok) {
		exportable.value.forEach(note => {
			noteMetrics.record(note, 'download').catch(() => {})
			recordWebActivity('download', { targetId: note.id, title: note.title })
		})
		toast('已开始下载 Markdown')
	}

	if (!result.ok && result.reason !== 'empty') {
		copyFallback(notesToMarkdown(exportable.value, '知序笔记导出'), ' Markdown')
	}
}

function printAll() {
	const result = printNotes(exportable.value, '知序笔记')
	if (result.ok) return

	toast(result.reason === 'popup-blocked' ? '浏览器拦截了打印窗口，请允许弹窗' : '当前平台不支持打印')
}

function exportOne(note) {
	const result = exportNoteMarkdown(note)
	if (result.ok) {
		noteMetrics.record(note, 'download').catch(() => {})
		recordWebActivity('download', { targetId: note.id, title: note.title })
		toast('已开始下载')
		return
	}

	copyFallback(noteToMarkdown(note), ' Markdown')
}

function printOne(note) {
	const result = printNotes([note], note.title)
	if (result.ok) return

	toast(result.reason === 'popup-blocked' ? '浏览器拦截了打印窗口，请允许弹窗' : '当前平台不支持打印')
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
	font-size: var(--type-h1-size);
	font-weight: var(--type-h1-weight);
	line-height: var(--type-h1-line);
	letter-spacing: var(--type-h1-track);
}

.page-desc {
	display: block;
	margin-top: 12px;
	max-width: 640px;
	color: var(--muted);
	font-size: var(--type-p1-size);
	line-height: var(--type-p1-line);
	letter-spacing: var(--type-p1-track);
	font-weight: var(--type-p1-weight);
}

/* 全部导出 */
.bulk {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 24px;
	padding: 24px;
	margin-bottom: 22px;
	background: linear-gradient(135deg, var(--blue-wash) 0%, var(--surface-top) 70%);
	border: 1px solid var(--surface-border);
	border-radius: var(--r-lg);
	box-shadow: var(--shadow-sm), var(--edge-highlight);
}

.bulk-copy {
	display: flex;
	flex-direction: column;
	gap: 6px;
	min-width: 0;
}

.bulk-title {
	font-family: var(--font-display);
	font-size: var(--type-h4-size);
	font-weight: var(--type-h4-weight);
	line-height: var(--type-h4-line);
	letter-spacing: var(--type-h4-track);
}

.bulk-desc {
	color: var(--muted);
	font-size: var(--type-p2-size);
	line-height: var(--type-p2-line);
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

.bulk-actions {
	display: flex;
	flex-shrink: 0;
	gap: 10px;
}

/* 单篇列表 */
.export-list {
	display: flex;
	flex-direction: column;
	gap: 12px;
}

.export-item {
	display: flex;
	align-items: center;
	gap: 18px;
	padding: 18px 20px;
	background: linear-gradient(180deg, var(--surface-top) 0%, var(--surface-bottom) 100%);
	border: 1px solid var(--surface-border);
	border-radius: var(--r-md);
	box-shadow: var(--shadow-sm), var(--edge-highlight);
}

.export-main {
	display: flex;
	flex-direction: column;
	gap: 6px;
	flex: 1;
	min-width: 0;
}

.export-top {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
}

.export-cat {
	color: var(--blue);
	font-family: var(--font-mono);
	font-size: var(--type-p2-size);
	letter-spacing: var(--type-p2-track);
	text-transform: uppercase;
	line-height: var(--type-p2-line);
	font-weight: var(--type-p2-weight);
}

.export-date {
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: var(--type-meta-size);
	line-height: var(--type-meta-line);
	letter-spacing: var(--type-meta-track);
	font-weight: var(--type-meta-weight);
}

.export-title {
	overflow: hidden;
	color: var(--ink);
	font-size: var(--type-h4-size);
	font-weight: var(--type-h4-weight);
	text-overflow: ellipsis;
	white-space: nowrap;
	line-height: var(--type-h4-line);
	letter-spacing: var(--type-h4-track);
}

.export-desc {
	overflow: hidden;
	color: var(--muted);
	font-size: var(--type-p2-size);
	line-height: var(--type-p2-line);
	text-overflow: ellipsis;
	white-space: nowrap;
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

.export-actions {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	flex-shrink: 0;
	gap: 8px;
}

.export-action {
	padding: 8px 12px;
	background: var(--surface-top);
	border: 1px solid var(--surface-border);
	border-radius: var(--r-sm);
	color: var(--muted);
	font-family: var(--font-mono);
	font-size: var(--type-cta-size);
	letter-spacing: var(--type-cta-track);
	cursor: pointer;
	transition: color 0.2s ease, border-color 0.2s ease;
	line-height: var(--type-cta-line);
	font-weight: var(--type-cta-weight);
}

.export-action:hover {
	border-color: var(--blue);
	color: var(--blue);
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

@media (max-width: 640px) {
	.bulk {
		flex-direction: column;
		align-items: flex-start;
	}

	.bulk-actions {
		width: 100%;
	}

	.bulk-actions .btn {
		flex: 1;
		text-align: center;
	}

	.export-item {
		align-items: flex-start;
	}

	.export-desc {
		white-space: normal;
	}
}
</style>
