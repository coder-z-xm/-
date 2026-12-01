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

					<view class="article-byline">
						<view class="byline-avatar">{{ note.author.slice(0, 1) }}</view>
						<text class="byline-name">{{ note.author }}</text>
						<text class="byline-sep">/</text>
						<text class="byline-tag">只读分享</text>
					</view>
				</view>

				<view class="article-rule"></view>

				<view class="article-body">
					<text v-if="note.summary" class="article-lead">{{ note.summary }}</text>
					<text v-if="body" class="article-text">{{ body }}</text>
				</view>

				<view class="article-end">
					<text class="article-end-mark">知</text>
					<text class="article-end-text">内容随二维码传入，未保存到本机</text>
				</view>

				<view class="actions">
					<view class="btn btn-primary" @click="copyContent">复制全文</view>
					<view class="btn btn-ghost" @click="openApp">打开知序</view>
				</view>
			</view>

			<!-- 无效链接 -->
			<view v-else class="empty">
				<text class="empty-mark">◌</text>
				<text class="empty-title">链接不完整或已损坏</text>
				<text class="empty-desc">请让分享者重新生成二维码，或使用 Markdown / PDF 导出。</text>
				<view class="btn btn-ghost empty-btn" @click="openApp">打开知序</view>
			</view>
		</view>
	</view>
</template>

<script setup>
import { computed, ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { decodeNotePayload, noteShareText } from '../../src/core/qrshare.js'
import { noteBody, formatExportTime } from '../../src/core/export.js'
import { isDark } from '../../src/theme.js'
import { paletteClass } from '../../src/core/palette.js'
import AppHeader from '../../components/app-header/app-header.vue'

const note = ref(null)

onLoad(options => {
	const decoded = decodeNotePayload(options?.d ? safeDecode(options.d) : '')
	if (decoded) note.value = decoded
})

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
	font-size: 10px;
	letter-spacing: 0.06em;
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
	font-size: clamp(28px, 5vw, 40px);
	font-weight: 600;
	line-height: 1.3;
	letter-spacing: -0.02em;
}

.article-byline {
	display: flex;
	align-items: center;
	gap: 8px;
	margin-top: 18px;
	color: var(--muted);
	font-size: 12px;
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
	font-weight: 600;
}

.byline-sep {
	color: var(--faint);
}

.byline-tag {
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: 10px;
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
	font-size: 15px;
	line-height: 1.9;
}

.article-text {
	color: var(--ink);
	font-size: 15px;
	line-height: 1.95;
	white-space: pre-wrap;
	word-break: break-word;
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
	font-size: 9px;
	letter-spacing: 0.08em;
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
	font-size: 24px;
	font-weight: 600;
}

.empty-desc {
	margin-top: 10px;
	color: var(--muted);
	font-size: 13px;
	line-height: 1.7;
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
