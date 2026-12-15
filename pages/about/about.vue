<template>
	<view class="page page-about" :class="[{ 'theme-dark': isDark }, paletteClass]">
		<app-header :back="true" />

		<view class="shell">
			<view class="page-head">
				<text class="eyebrow" lang="en">About · v0.1</text>
				<text class="page-title">关于知序</text>
				<text class="title-english" lang="en">Small notes. Big worlds.</text>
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
					<text class="note-line">笔记先保存在本机；登录云端账号后，新建和修改的笔记才会在后台排队同步。</text>
					<text class="note-line">登录前已有的本机笔记不会自动上传，需要你在「我的 → 本机笔记迁移」逐条确认，原笔记始终保留。</text>
					<text class="note-line">云端功能能否使用以实际服务状态为准；未登录、断网或服务不可用时，本地功能照常可用。</text>
					<text class="note-line">附件原件保存在本机，同步笔记不会自动上传附件；云端附件可在笔记中单独管理。搜索与知识换肤在本机完成。</text>
				</view>
			</view>

			<view class="about-foot">
				<text class="about-foot-line">知序 · 记录生活，也记录成长</text>
				<text class="about-foot-line">Z H I X U &nbsp; N O T E S</text>
			</view>
		</view>
		<app-footer />
	</view>
</template>

<script setup>
import AppFooter from '../../components/app-footer/app-footer.vue'
import { isDark } from '../../src/theme.js'
import { paletteClass } from '../../src/core/palette.js'
import AppHeader from '../../components/app-header/app-header.vue'

const facts = [
	{ label: '前端', value: 'uni-app（Vue 3）+ Vite' },
	{ label: '后端', value: 'uniCloud · 云对象 + 云数据库' },
	{ label: '本机存储', value: 'IndexedDB 主库 + localStorage 草稿' },
	{ label: '登录', value: '自建 zhixu-users · scrypt + HMAC token' },
	{ label: '版本', value: 'v0.1 · 课程阶段版本' }
]

const features = [
	'本地优先笔记：自动保存、关闭草稿、自由分类',
	'云端账号与笔记：注册 / 登录 / 后台同步，作者权限在服务端校验',
	'本机笔记迁移：逐条确认后保存到当前账号，原本机笔记完整保留',
	'搜索：标题、正文、标签、分类、作者关键词',
	'知识换肤：四套配色 + 20 秒连续渐变轮播',
	'知识树：以笔记为一级枝的画布，可拖动整理、平移缩放、撤销重做',
	'知识热力图：按真实笔记统计的年度记录与知识点气泡',
	'交互式公式卡片：调参数时公式、曲线与周期一起变化',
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
	font-size: var(--type-h4-size);
	font-weight: var(--type-h4-weight);
	line-height: var(--type-h4-line);
	letter-spacing: var(--type-h4-track);
}

.about-sub {
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: var(--type-p2-size);
	letter-spacing: var(--type-p2-track);
	line-height: var(--type-p2-line);
	font-weight: var(--type-p2-weight);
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
	font-size: var(--type-meta-size);
	letter-spacing: var(--type-meta-track);
	text-transform: uppercase;
	line-height: var(--type-meta-line);
	font-weight: var(--type-meta-weight);
}

.fact-value {
	color: var(--ink);
	font-size: var(--type-p2-size);
	line-height: var(--type-p2-line);
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

.feature {
	display: flex;
	gap: 10px;
	padding: 10px 20px;
}

.feature-dot {
	color: var(--blue);
	font-weight: 500;
}

.feature-text {
	color: var(--muted);
	font-size: var(--type-p2-size);
	line-height: var(--type-p2-line);
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

.note-card {
	padding: 10px 20px;
}

.note-line {
	display: block;
	padding: 7px 0;
	color: var(--muted);
	font-size: var(--type-p2-size);
	line-height: var(--type-p2-line);
	border-bottom: 1px solid var(--line);
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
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
	font-size: var(--type-caption-size);
	letter-spacing: var(--type-caption-track);
	line-height: var(--type-caption-line);
	font-weight: var(--type-caption-weight);
}
</style>
