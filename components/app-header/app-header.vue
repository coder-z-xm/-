<template>
	<view class="app-header" :class="{ 'header-dark': isDark }">
		<view class="header-shell">
			<!-- 返回按钮固定在左上角 -->
			<button v-if="active !== 'home'" type="button" class="back" @click="goBack">← 返回</button>

			<!-- 品牌区：点击回首页 -->
			<view class="brand" @click="go('/pages/index/index')">
				<view class="brand-seal">知</view>
				<view class="brand-copy">
					<text class="brand-name">知序</text>
					<text class="brand-sub">ZHIXU NOTES</text>
				</view>
			</view>

			<!-- 桌面端导航；移动端交给原生 tabBar -->
			<view class="nav" v-if="!back" role="navigation" aria-label="主导航">
				<button
					v-for="item in navs"
					:key="item.key"
					type="button"
					class="nav-link"
					:class="{ 'is-active': active === item.key }"
					:aria-current="active === item.key ? 'page' : null"
					@click="go(item.url)"
				>
					{{ item.label }}
				</button>
			</view>

			<view class="actions">
				<button v-if="dueReviewCount" class="review-badge" :aria-label="dueReviewCount + ' 篇笔记待复习'" @click="openReviewQueue">复习 · {{ dueReviewCount }}</button>
				<text v-if="status" class="save-status">{{ status }}</text>
				<view class="utility-tabs" role="group" aria-label="鼠标效果与深浅切换">
					<!-- #ifdef H5 -->
					<button type="button" class="pointer-toggle" data-pointer-effects="off" :title="effectHint" :aria-label="effectHint" @click="cyclePointerEffect">
						<text class="pointer-prefix">鼠标 · </text><text>{{ effectLabel }}</text>
					</button>
					<!-- #endif -->
					<button type="button" class="theme-toggle" :aria-label="isDark ? '切换为浅色' : '切换为深色'" :aria-pressed="String(isDark)" @click="toggleTheme">{{ isDark ? '☀' : '☾' }}</button>
				</view>
				<button v-if="action && action !== '新建笔记'" type="button" class="action" @click="emit('action')">{{ action }}</button>
			</view>
		</view>
	</view>
</template>

<script setup>
import { computed, onMounted } from 'vue'
import { isDark, syncTabBar, toggleTheme } from '../../src/theme.js'
import { cyclePointerEffect, POINTER_EFFECT_LABELS, pointerEffectMode, pointerEffectState } from '../../src/core/pointerEffects.js'
import { observeTabNavigation, previousTabRoute, recordTabRoute } from '../../src/core/navigation.js'
import { dueReviewCount, openReviewQueue } from '../../src/core/reviewStore.js'

const effectLabel = computed(() => POINTER_EFFECT_LABELS[pointerEffectMode.value])
const effectHint = computed(() => {
	const modes = ['none', 'ripple', 'trail']
	const next = modes[(modes.indexOf(pointerEffectMode.value) + 1) % modes.length]
	const note = pointerEffectState.storageWarning || pointerEffectState.reason
	return `鼠标特效：${effectLabel.value}。点击切换为${POINTER_EFFECT_LABELS[next]}${note ? '。' + note : ''}`
})

const props = defineProps({
	active: {
		type: String,
		default: ''
	},
	action: {
		type: String,
		default: ''
	},
	back: {
		type: Boolean,
		default: false
	},
	// 页面可接管返回：返回 true 表示已处理，不再执行默认回退
	backHook: {
		type: Function,
		default: null
	},
	// 编辑器用：右上角显示「保存中… / 已保存 3 秒前」
	status: {
		type: String,
		default: ''
	}
})

const emit = defineEmits(['action'])

const navs = [
	{ key: 'home', label: '首页', url: '/pages/index/index' },
	{ key: 'notes', label: '笔记', url: '/pages/notes/notes' },
	{ key: 'share', label: '共享', url: '/pages/share/share' },
	{ key: 'mine', label: '我的', url: '/pages/mine/mine' }
]

// 页面挂载后同步一次 tabBar，避免冷启动时 tabBar 还是浅色
onMounted(() => {
	syncTabBar(isDark.value)
	const pages = getCurrentPages()
	observeTabNavigation(pages[pages.length - 1]?.route)
})

function go(url) {
	recordTabRoute(url)
	uni.switchTab({ url })
}

function goBack() {
	if (typeof props.backHook === 'function' && props.backHook() === true) return
	const pages = getCurrentPages()

	if (pages.length > 1) {
		uni.navigateBack()
		return
	}

	uni.switchTab({ url: previousTabRoute() })
}
</script>

<style scoped>
/* OpenAI 标栏：独立导航胶囊、独立工具胶囊和独立返回按钮。 */
.app-header {
	--header-bg: #ffffff;
	--header-ink: #000000;
	--header-line: #00000033;
	--header-selected: #0000001f;
	--header-hover: #00000033;
	position: sticky;
	top: 0;
	z-index: 30;
	padding-top: calc(var(--status-bar-height, 0px) + env(safe-area-inset-top, 0px));
	background: var(--header-bg);
	color: var(--header-ink);
}
.app-header.header-dark {
	--header-bg: #000000;
	--header-ink: #ffffff;
	--header-line: #ffffff33;
	--header-selected: #ffffff1f;
	--header-hover: #ffffff33;
}
.header-shell {
	display: flex;
	align-items: center;
	gap: 24px;
	box-sizing: border-box;
	width: 100%;
	max-width: 1120px;
	height: 68px;
	margin: 0 auto;
	padding-right: 28px;
	padding-left: max(28px, calc(86px - max(0px, (100vw - 1120px) / 2)));
}
.brand { display: flex; align-items: center; gap: 10px; cursor: pointer; flex-shrink: 0; }
.brand-seal {
	display: flex;
	align-items: center;
	justify-content: center;
	width: 34px;
	height: 34px;
	background: linear-gradient(155deg, var(--seal-top) 0%, var(--seal-mid) 55%, var(--seal-bottom) 100%);
	color: var(--on-dark);
	border-radius: var(--r-sm);
	box-shadow: inset 0 1px 0 rgba(255,255,255,.3), inset 0 -1px 0 rgba(0,0,0,.22), 0 6px 14px -6px var(--blue-glow);
	font-family: var(--font-display);
	font-size: 18px;
	line-height: 1;
}
.brand-copy { display: flex; flex-direction: column; gap: 3px; }
.brand-name { font-size: var(--type-h5-size); font-weight: var(--type-h5-weight); line-height: var(--type-h5-line); letter-spacing: var(--type-h5-track); }
.brand-sub { font-family: var(--font-mono); font-size: var(--type-nav-header-size); line-height: var(--type-nav-header-line); letter-spacing: var(--type-nav-header-track); color: var(--faint); font-weight: var(--type-nav-header-weight); }
.nav, .utility-tabs {
	display: inline-flex;
	align-items: center;
	flex-shrink: 0;
	gap: 8px;
	padding: 4px;
	border: 1px solid var(--header-line);
	border-radius: 9999px;
	background: var(--header-bg);
}
.nav { margin-left: auto; }
.nav-link, .pointer-toggle, .theme-toggle, .back, .action {
	appearance: none;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	flex-shrink: 0;
	box-sizing: border-box;
	min-height: 40px;
	margin: 0;
	padding: 12px 16px;
	border: 0;
	border-radius: 9999px;
	outline: 0;
	background: transparent;
	box-shadow: none;
	color: var(--header-ink);
	font-family: var(--font-sans);
	font-size: var(--type-nav-header-size);
	font-weight: var(--type-nav-header-weight);
	line-height: var(--type-nav-header-line);
	letter-spacing: var(--type-nav-header-track);
	white-space: nowrap;
	cursor: pointer;
	transition: background-color .3s cubic-bezier(.6,0,.4,1), color .3s cubic-bezier(.6,0,.4,1);
}
.nav-link::after, .pointer-toggle::after, .theme-toggle::after, .back::after, .action::after { border: 0; }
.nav-link.is-active { background: var(--header-selected); }
.actions { display: flex; align-items: center; gap: 12px; margin-left: auto; min-width: 0; }
.save-status { flex-shrink: 0; color: var(--muted); font-family: var(--font-mono); font-size: var(--type-meta-size); letter-spacing: var(--type-meta-track); white-space: nowrap; line-height: var(--type-meta-line); font-weight: var(--type-meta-weight); }
.pointer-toggle { min-width: 92px; }
.theme-toggle { width: 40px; padding: 0; font-size: 18px; line-height: 1; }
.action { border: 1px solid var(--header-line); }
.back {
	position: absolute;
	left: 12px;
	top: calc(var(--status-bar-height, 0px) + env(safe-area-inset-top, 0px) + 14px);
	z-index: 2;
	border: 1px solid var(--header-line);
	background: var(--header-bg);
}
@media (hover: hover) {
	.nav-link:hover, .pointer-toggle:hover, .theme-toggle:hover, .back:hover, .action:hover { background: var(--header-hover); }
}
.app-header :is(.nav-link, .pointer-toggle, .theme-toggle, .back, .action):focus-visible {
	outline: 2px solid var(--header-ink);
	outline-offset: 2px;
}
@media (hover: none), (pointer: coarse) { .pointer-toggle { display: none; } }
@media (max-width: 899px) {
	.header-shell { height: 60px; padding: 0 20px 0 96px; gap: 14px; }
	.back { top: calc(var(--status-bar-height, 0px) + env(safe-area-inset-top, 0px) + 10px); }
	.nav, .brand-sub { display: none; }
	.save-status { max-width: 96px; overflow: hidden; text-overflow: ellipsis; }
}
@media (max-width: 600px) {
	.pointer-toggle { min-width: 56px; padding: 12px 10px; }
	.pointer-prefix { display: none; }
	.actions { gap: 8px; }
}
@media (prefers-reduced-motion: reduce) {
	.nav-link, .pointer-toggle, .theme-toggle, .back, .action { transition: none; }
}

.review-badge{margin:0;padding:6px 10px;border:1px solid var(--blue-line);border-radius:999px;background:var(--blue-wash);color:var(--blue);font-size:11px;line-height:18px;white-space:nowrap}.review-badge::after{border:0}
</style>
