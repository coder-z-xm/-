<template>
	<view class="page page-settings" :class="[{ 'theme-dark': isDark }, paletteClass]">
		<app-header :back="true" />

		<view class="shell">
			<view class="page-head">
				<text class="eyebrow">Settings · Help</text>
				<text class="page-title">设置与帮助</text>
				<text class="page-desc">外观、数据与同步状态，以及几条使用说明。</text>
			</view>

			<!-- 外观 -->
			<view class="group">
				<text class="eyebrow group-title">Appearance</text>

				<view class="group-card">
					<view class="row">
						<view class="row-copy">
							<text class="row-title">深色模式</text>
							<text class="row-desc">纸感底色与文字灰阶一起切换；自动规则在「我的」页设置。</text>
						</view>

						<switch :checked="isDark" :color="currentAccent(isDark)" @change="onThemeChange" />
					</view>

					<view class="row" @click="goMine">
						<view class="row-copy">
							<text class="row-title">知识换肤</text>
							<text class="row-desc">
								当前：{{ paletteMode === 'auto' ? '自动轮播' : '手动' }} ·
								{{ paletteInfo.name }}
							</text>
						</view>

						<text class="row-action">去切换</text>
						<text class="row-arrow">→</text>
					</view>
				</view>
			</view>

			<!-- 数据 -->
			<view class="group">
				<text class="eyebrow group-title">Data & Sync</text>

				<view class="group-card">
					<view class="row">
						<view class="row-copy">
							<text class="row-title">本机存储</text>
							<text class="row-desc">{{ storageLabel }}</text>
						</view>
					</view>

					<view class="row">
						<view class="row-copy">
							<text class="row-title">当前身份</text>
							<text class="row-desc">{{ identityLabel }}</text>
						</view>
					</view>

					<view class="row" @click="syncNow">
						<view class="row-copy">
							<text class="row-title">云端同步</text>
							<text class="row-desc">{{ syncLabel }}</text>
						</view>

						<text class="row-action">{{ user.cloud ? '立即同步' : '去登录' }}</text>
						<text class="row-arrow">→</text>
					</view>
				</view>
			</view>

			<!-- 使用说明 -->
			<view class="group">
				<text class="eyebrow group-title">Help</text>

				<view class="group-card help-card">
					<view v-for="tip in tips" :key="tip.title" class="tip">
						<text class="tip-index">{{ tip.index }}</text>
						<view class="row-copy">
							<text class="tip-title">{{ tip.title }}</text>
							<text class="tip-desc">{{ tip.desc }}</text>
						</view>
					</view>
				</view>
			</view>

			<view class="group">
				<view class="group-card">
					<view class="row" @click="goAbout">
						<view class="row-copy">
							<text class="row-title">关于知序</text>
							<text class="row-desc">版本信息、技术栈与数据说明。</text>
						</view>

						<text class="row-action">v0.1</text>
						<text class="row-arrow">→</text>
					</view>
				</view>
			</view>
		</view>
		<app-footer />
	</view>
</template>

<script setup>
import AppFooter from '../../components/app-footer/app-footer.vue'
import { computed } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { ensureNotesLoaded, storeState, syncNotesFromCloud } from '../../src/core/notesStore.js'
import { ensureUserLoaded, user } from '../../src/core/userStore.js'
import { isDark, toggleTheme } from '../../src/theme.js'
import { currentAccent, paletteClass, paletteInfo, paletteMode } from '../../src/core/palette.js'
import AppHeader from '../../components/app-header/app-header.vue'

const tips = [
	{
		index: '01',
		title: '搜索',
		desc: '笔记页输入关键词即过滤标题、正文、标签、分类与作者；多个词用空格分隔。'
	},
	{
		index: '02',
		title: '知识块',
		desc: '知识树里每篇笔记是一根一级枝：拖动它可以调整位置，拖动空白处平移画布，还能缩放、撤销和重做。'
	},
	{
		index: '03',
		title: '保存与草稿',
		desc: '编辑过程中会自动保存在本机，关闭页面时还会留一份草稿兜底。'
	},
	{
		index: '04',
		title: '导出',
		desc: '详情页可以导出 Markdown，或打开打印窗口另存 PDF；导出内容里会列出附件名称，附件本体仍留在本机。'
	},
	{
		index: '05',
		title: '本机笔记迁移',
		desc: '登录云端账号后，原有本机笔记不会自动上传；到「我的 → 本机笔记迁移」逐条确认才会保存到你的账号，原笔记完整保留。'
	}
]

onShow(() => {
	ensureNotesLoaded()
	ensureUserLoaded()
})

const storageLabel = computed(() =>
	storeState.storage === 'localstorage'
		? '备用本机存储（主存储当前不可用）'
		: '本机主存储 + 关闭页面时的草稿备份'
)

const identityLabel = computed(() => {
	if (!user.loggedIn) return '未登录 · 本机浏览'
	if (user.cloud) return `云端账号 · ${user.account}`
	return `本机身份 · ${user.name}`
})

const syncLabel = computed(() => {
	if (!user.cloud) return '笔记始终先存本机；登录云端账号后才会在后台排队同步，本机原有笔记不会被自动上传。'
	if (storeState.syncing) return '正在同步…'
	if (storeState.syncError) return storeState.syncError
	if (storeState.lastSyncAt) return `上次同步 ${formatClock(storeState.lastSyncAt)}`
	return '尚未同步'
})

function formatClock(timestamp) {
	const date = new Date(timestamp)
	const pad = value => (value < 10 ? '0' + value : String(value))
	return `${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function onThemeChange(event) {
	const next = Boolean(event?.detail?.value)
	if (next !== isDark.value) toggleTheme()
}

function goMine() {
	uni.switchTab({ url: '/pages/mine/mine' })
}

function goAbout() {
	uni.navigateTo({ url: '/pages/about/about' })
}

async function syncNow() {
	if (!user.cloud) {
		uni.navigateTo({ url: '/pages/login/login' })
		return
	}

	if (storeState.syncing) return

	const result = await syncNotesFromCloud()
	uni.showToast({
		title: result.ok ? '云端已同步' : '同步失败，请稍后重试',
		icon: 'none'
	})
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
	color: var(--muted);
	font-size: 14px;
	line-height: 1.7;
}

.group {
	margin-top: 32px;
}

.group-title {
	display: block;
	margin-bottom: 10px;
}

.group-card {
	overflow: hidden;
	background: linear-gradient(180deg, var(--surface-top) 0%, var(--surface-bottom) 100%);
	border: 1px solid var(--surface-border);
	border-radius: var(--r-md);
	box-shadow: var(--shadow-sm), var(--edge-highlight);
}

.row {
	display: flex;
	align-items: center;
	gap: 16px;
	padding: 18px 20px;
	border-bottom: 1px solid var(--line);
	cursor: pointer;
}

.row:last-child {
	border-bottom: 0;
}

.row-copy {
	display: flex;
	flex-direction: column;
	gap: 5px;
	flex: 1;
	min-width: 0;
}

.row-title {
	color: var(--ink);
	font-size: 14px;
	font-weight: 600;
}

.row-desc {
	color: var(--muted);
	font-size: 11px;
	line-height: 1.65;
}

.row-action {
	flex-shrink: 0;
	color: var(--blue);
	font-size: 11px;
}

.row-arrow {
	flex-shrink: 0;
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: 11px;
}

.help-card {
	padding: 6px 0;
}

.tip {
	display: flex;
	gap: 14px;
	padding: 14px 20px;
	border-bottom: 1px solid var(--line);
}

.tip:last-child {
	border-bottom: 0;
}

.tip-index {
	flex-shrink: 0;
	color: var(--blue);
	font-family: var(--font-mono);
	font-size: 10px;
	letter-spacing: 0.08em;
}

.tip-title {
	color: var(--ink);
	font-size: 13px;
	font-weight: 600;
}

.tip-desc {
	color: var(--muted);
	font-size: 11px;
	line-height: 1.65;
}
</style>
