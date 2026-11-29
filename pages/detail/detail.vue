<template>
	<view class="page page-detail" :class="{ 'theme-dark': isDark }">
		<app-header :back="true" action="编辑" @action="edit" />

		<view class="shell">
			<!-- 正文 -->
			<view class="article" v-if="note">
				<view class="article-head">
					<view class="article-meta">
						<text class="article-category">{{ note.category }}</text>
						<text class="article-dot">·</text>
						<text class="article-date">{{ note.updatedAt }}</text>
					</view>

					<text class="article-title">{{ note.title }}</text>

					<view class="article-byline">
						<view class="byline-avatar">{{ note.author.slice(0, 1) }}</view>
						<text class="byline-name">{{ note.author }}</text>
						<text class="byline-sep">/</text>
						<text class="byline-tags">{{ note.tags.map(tag => '#' + tag).join('　') }}</text>
					</view>
				</view>

				<view class="article-rule"></view>

				<view class="article-body">
					<text class="article-lead">{{ note.summary }}</text>
					<text class="article-text">
						每一个值得记下来的想法，都可以从这里开始。后续可继续补充文字、图片和附件内容。
					</text>
				</view>

				<view class="article-end">
					<text class="article-end-mark">知</text>
					<text class="article-end-text">收录于「{{ note.category }}」</text>
				</view>
			</view>

			<!-- 空态 -->
			<view class="article-empty" v-else>
				<text class="empty-title">找不到这条笔记</text>
				<text class="empty-desc">它可能已被删除，或者链接不完整。</text>
				<view class="btn btn-ghost empty-btn" @click="goNotes">返回笔记仓库</view>
			</view>
		</view>

		<!-- 底部工具条 -->
		<view class="toolbar" v-if="note">
			<text class="toolbar-item" @click="edit">✎ 编辑</text>
			<text class="toolbar-item" @click="share">↗ 分享</text>
			<text class="toolbar-item" @click="ai">✧ AI 整理</text>
		</view>
	</view>
</template>

<script setup>
import { computed, ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { notes } from '../../src/data/demo.js'
import { isDark } from '../../src/theme.js'
import AppHeader from '../../components/app-header/app-header.vue'

const id = ref('')

onLoad(options => {
	id.value = options.id || ''
})

const note = computed(() => notes.find(item => item._id === id.value))

function edit() {
	uni.navigateTo({ url: '/pages/editor/editor?id=' + id.value })
}

function share() {
	uni.showToast({ title: '分享功能待接入', icon: 'none' })
}

function ai() {
	uni.showToast({ title: 'AI 功能预留中', icon: 'none' })
}

function goNotes() {
	uni.switchTab({ url: '/pages/notes/notes' })
}
</script>

<style scoped>
.page-detail {
	padding-bottom: 140px;
}

/* 文章容器：一张浮起的纸 */
.article {
	max-width: 760px;
	margin: 32px auto 0;
	padding: 40px 24px 36px;
	background: linear-gradient(180deg, var(--panel-top) 0%, var(--panel-bottom) 100%);
	border: 1px solid var(--surface-border);
	border-radius: var(--r-lg);
	box-shadow: var(--shadow-lg), var(--edge-highlight);
}

.article-meta {
	display: flex;
	align-items: center;
	gap: 10px;
}

.article-category {
	padding: 4px 8px;
	background: linear-gradient(180deg, var(--tint-top) 0%, var(--tint-bottom) 100%);
	border-radius: var(--r-sm);
	box-shadow: inset 0 1px 0 var(--surface-highlight);
	color: var(--blue);
	font-size: 10px;
	letter-spacing: 0.04em;
}

.article-dot {
	color: var(--faint);
	font-family: var(--font-mono);
}

.article-date {
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: 9px;
	letter-spacing: 0.08em;
	text-transform: uppercase;
}

.article-title {
	display: block;
	margin-top: 20px;
	font-family: var(--font-display);
	font-size: clamp(30px, 6vw, 46px);
	font-weight: 600;
	line-height: 1.25;
	letter-spacing: -0.03em;
}

/* 作者信息 */
.article-byline {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 9px;
	margin-top: 22px;
}

.byline-avatar {
	display: flex;
	align-items: center;
	justify-content: center;
	width: 28px;
	height: 28px;
	background: linear-gradient(160deg, var(--tint-soft-top) 0%, var(--tint-soft-bottom) 100%);
	border-radius: var(--r-sm);
	box-shadow: inset 0 1px 0 var(--surface-highlight), 0 4px 10px -7px var(--blue-glow);
	color: var(--blue);
	font-family: var(--font-display);
	font-size: 12px;
	line-height: 1;
}

.byline-name {
	font-size: 12px;
	font-weight: 500;
}

.byline-sep {
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: 10px;
}

.byline-tags {
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: 9px;
	letter-spacing: 0.06em;
}

.article-rule {
	height: 1px;
	margin: 34px 0;
	background: linear-gradient(90deg, rgba(18, 18, 17, 0) 0%, var(--line-strong) 18%, var(--line) 82%, rgba(18, 18, 17, 0) 100%);
}

/* 正文排版 */
.article-body {
	display: flex;
	flex-direction: column;
	gap: 26px;
}

.article-lead {
	display: block;
	color: var(--ink-2);
	font-size: 17px;
	line-height: 2;
	letter-spacing: 0.01em;
}

.article-text {
	display: block;
	color: var(--muted);
	font-size: 15px;
	line-height: 2.1;
	white-space: pre-wrap;
}

/* 文末 */
.article-end {
	display: flex;
	align-items: center;
	gap: 10px;
	margin-top: 56px;
	padding-top: 22px;
	border-top: 1px solid var(--line);
}

.article-end-mark {
	display: flex;
	align-items: center;
	justify-content: center;
	width: 26px;
	height: 26px;
	background: linear-gradient(155deg, var(--seal-top) 0%, var(--seal-mid) 55%, var(--seal-bottom) 100%);
	border-radius: var(--r-sm);
	box-shadow:
		inset 0 1px 0 rgba(255, 255, 255, 0.3),
		inset 0 -1px 0 rgba(0, 0, 0, 0.22),
		0 6px 12px -7px var(--blue-glow);
	color: var(--on-dark);
	font-family: var(--font-display);
	font-size: 13px;
	line-height: 1;
}

.article-end-text {
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: 9px;
	letter-spacing: 0.08em;
}

/* 空态 */
.article-empty {
	display: flex;
	flex-direction: column;
	align-items: center;
	max-width: 420px;
	margin: 0 auto;
	padding: 100px 20px;
	text-align: center;
}

.empty-title {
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

/* 底部工具条 */
.toolbar {
	position: fixed;
	left: 50%;
	bottom: calc(18px + env(safe-area-inset-bottom, 0px));
	z-index: 20;
	display: flex;
	align-items: center;
	justify-content: space-around;
	width: calc(100% - 40px);
	max-width: 520px;
	padding: 9px;
	background: var(--glass-bg);
	border: 1px solid var(--glass-border);
	border-radius: var(--r-md);
	box-shadow:
		var(--shadow-lg),
		var(--edge-highlight);
	backdrop-filter: blur(20px) saturate(150%);
	-webkit-backdrop-filter: blur(20px) saturate(150%);
	transform: translateX(-50%);
}

.toolbar-item {
	padding: 9px 14px;
	color: var(--muted);
	font-size: 12px;
	cursor: pointer;
	transition: color 0.2s ease, background-color 0.2s ease;
}

@media (hover: hover) {
	.toolbar-item:hover {
		background: var(--hover-strong);
		border-radius: var(--r-sm);
		color: var(--blue);
	}
}

@media (min-width: 900px) {
	.article {
		margin-top: 52px;
		padding: 56px 52px 48px;
	}

	.toolbar {
		bottom: 28px;
	}
}
</style>
