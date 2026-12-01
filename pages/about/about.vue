<template>
	<view class="page page-about" :class="[{ 'theme-dark': isDark }, paletteClass]">
		<app-header :back="true" />

		<view class="shell">
			<view class="page-head">
				<text class="eyebrow">About · v0.1</text>
				<text class="page-title">关于知序</text>
				<text class="page-desc">把零散的笔记，整理成可以继续生长的知识。</text>
			</view>

			<view class="about-hero">
				<text class="about-mark">知</text>
				<view class="about-hero-copy">
					<text class="about-name">知序 · 笔记管理系统</text>
					<text class="about-sub">ZHIXU NOTES · 课程期末大作业 2026</text>
				</view>
			</view>

			<view class="group">
				<text class="eyebrow group-title">技术栈</text>

				<view class="group-card">
					<view class="fact" v-for="item in facts" :key="item.label">
						<text class="fact-label">{{ item.label }}</text>
						<text class="fact-value">{{ item.value }}</text>
					</view>
				</view>
			</view>

			<view class="group">
				<text class="eyebrow group-title">已实现</text>

				<view class="group-card">
					<view class="feature" v-for="item in features" :key="item">
						<text class="feature-dot">·</text>
						<text class="feature-text">{{ item }}</text>
					</view>
				</view>
			</view>

			<view class="group">
				<text class="eyebrow group-title">数据说明</text>

				<view class="group-card note-card">
					<text class="note-line">笔记先保存在本机 IndexedDB，登录云端账号后在后台推送到云数据库。</text>
					<text class="note-line">未登录、断网或云函数未部署时，本地功能仍然可用。</text>
					<text class="note-line">附件（PDF / 图片）目前只保存在本机，不参与云端同步。</text>
					<text class="note-line">搜索与知识换肤在本机完成，不会上传笔记内容用于分析。</text>
				</view>
			</view>

			<view class="about-foot">
				<text class="about-foot-line">知序 · 记录生活，也记录成长</text>
				<text class="about-foot-line">Z H I X U &nbsp; N O T E S</text>
			</view>
		</view>
	</view>
</template>

<script setup>
import { isDark } from '../../src/theme.js'
import { paletteClass } from '../../src/core/palette.js'
import AppHeader from '../../components/app-header/app-header.vue'

const facts = [
	{ label: '前端', value: 'uni-app（Vue 3）+ Vite' },
	{ label: '后端', value: 'uniCloud 阿里云 · 云对象 + 云数据库' },
	{ label: '本机存储', value: 'IndexedDB 主库 + localStorage 草稿' },
	{ label: '登录', value: '自建 zhixu-users · scrypt + HMAC token' },
	{ label: '版本', value: 'v0.1 · 课程阶段版本' }
]

const features = [
	'本地优先笔记：自动保存、关闭草稿、自由分类',
	'云端账号与笔记 CRUD：注册 / 登录 / 同步 / 服务端权限',
	'搜索：标题、正文、标签、分类、作者关键词',
	'知识换肤：四套配色 + 20 秒连续渐变轮播',
	'知识树：分类枝 + 笔记块拖拽归位',
	'知识热力图与交互知识卡片原型',
	'本地文件导入：PDF / MD / PNG / JPG',
	'导出：Markdown 下载与打印 / PDF',
	'分享管理：查看公开笔记、复制链接、取消公开'
]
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
	color: var(--muted);
	font-size: 14px;
	line-height: 1.7;
}

.about-hero {
	display: flex;
	align-items: center;
	gap: 20px;
	padding: 28px;
	background: linear-gradient(135deg, var(--blue-wash) 0%, var(--surface-top) 75%);
	border: 1px solid var(--surface-border);
	border-radius: var(--r-lg);
	box-shadow: var(--shadow-sm), var(--edge-highlight);
}

.about-mark {
	display: flex;
	align-items: center;
	justify-content: center;
	width: 58px;
	height: 58px;
	background: linear-gradient(155deg, var(--seal-top) 0%, var(--seal-mid) 55%, var(--seal-bottom) 100%);
	border-radius: var(--r-md);
	box-shadow:
		inset 0 1px 0 rgba(255, 255, 255, 0.3),
		inset 0 -1px 0 rgba(0, 0, 0, 0.22),
		0 12px 24px -12px var(--blue-glow);
	color: var(--on-dark);
	font-family: var(--font-display);
	font-size: 28px;
}

.about-hero-copy {
	display: flex;
	flex-direction: column;
	gap: 7px;
}

.about-name {
	font-family: var(--font-display);
	font-size: 22px;
	font-weight: 600;
}

.about-sub {
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: 9px;
	letter-spacing: 0.1em;
}

.group {
	margin-top: 30px;
}

.group-title {
	display: block;
	margin-bottom: 10px;
}

.group-card {
	padding: 6px 0;
	background: linear-gradient(180deg, var(--surface-top) 0%, var(--surface-bottom) 100%);
	border: 1px solid var(--surface-border);
	border-radius: var(--r-md);
	box-shadow: var(--shadow-sm), var(--edge-highlight);
}

.fact {
	display: flex;
	align-items: baseline;
	gap: 20px;
	padding: 13px 20px;
	border-bottom: 1px solid var(--line);
}

.fact:last-child {
	border-bottom: 0;
}

.fact-label {
	flex-shrink: 0;
	width: 64px;
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: 9px;
	letter-spacing: 0.08em;
	text-transform: uppercase;
}

.fact-value {
	color: var(--ink);
	font-size: 12px;
	line-height: 1.6;
}

.feature {
	display: flex;
	gap: 10px;
	padding: 10px 20px;
}

.feature-dot {
	color: var(--blue);
	font-weight: 700;
}

.feature-text {
	color: var(--muted);
	font-size: 12px;
	line-height: 1.65;
}

.note-card {
	padding: 10px 20px;
}

.note-line {
	display: block;
	padding: 7px 0;
	color: var(--muted);
	font-size: 12px;
	line-height: 1.7;
	border-bottom: 1px solid var(--line);
}

.note-line:last-child {
	border-bottom: 0;
}

.about-foot {
	display: flex;
	flex-direction: column;
	gap: 8px;
	align-items: center;
	padding: 64px 0 24px;
	text-align: center;
}

.about-foot-line {
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: 9px;
	letter-spacing: 0.14em;
}
</style>
