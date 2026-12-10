<template>
	<view class="app-header">
		<view class="header-shell">
			<!-- 返回按钮固定在左上角 -->
			<text v-if="active !== 'home'" class="back" role="button" tabindex="0" @click="goBack" @keydown.enter.prevent="goBack">← 返回</text>

			<!-- 品牌区：点击回首页 -->
			<view class="brand" @click="go('/pages/index/index')">
				<view class="brand-seal">知</view>
				<view class="brand-copy">
					<text class="brand-name">知序</text>
					<text class="brand-sub">ZHIXU NOTES</text>
				</view>
			</view>

			<!-- 桌面端导航；移动端交给原生 tabBar -->
			<view class="nav" v-if="!back">
				<text
					v-for="item in navs"
					:key="item.key"
					class="nav-link"
					:class="{ 'is-active': active === item.key }"
					@click="go(item.url)"
				>
					{{ item.label }}
				</text>
			</view>

			<view class="actions">
				<text v-if="status" class="save-status">{{ status }}</text>
				<!-- #ifdef H5 -->
				<button class="pointer-toggle" data-pointer-effects="off" :title="effectHint" :aria-label="effectHint" @click="cyclePointerEffect">
					<text class="pointer-prefix">鼠标 · </text><text>{{ effectLabel }}</text>
				</button>
				<!-- #endif -->
				<text class="theme-toggle" @click="toggleTheme">{{ isDark ? '☀' : '☾' }}</text>
				<text v-if="action" class="action" @click="emit('action')">{{ action }}</text>
			</view>
		</view>
	</view>
</template>

<script setup>
import { computed, onMounted } from 'vue'
import { isDark, syncTabBar, toggleTheme } from '../../src/theme.js'
import { cyclePointerEffect, POINTER_EFFECT_LABELS, pointerEffectMode, pointerEffectState } from '../../src/core/pointerEffects.js'
import { observeTabNavigation, previousTabRoute, recordTabRoute } from '../../src/core/navigation.js'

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
.app-header {
	position: sticky;
	top: 0;
	z-index: 30;
	padding-top: calc(var(--status-bar-height, 0px) + env(safe-area-inset-top, 0px));
	background: var(--glass-bg);
	border-bottom: 1px solid var(--glass-border);
	box-shadow: 0 16px 40px -34px var(--shadow-color), inset 0 -1px 0 var(--line);
	backdrop-filter: blur(20px) saturate(150%);
	-webkit-backdrop-filter: blur(20px) saturate(150%);
}

.header-shell {
	display: flex;
	align-items: center;
	gap: 24px;
	width: 100%;
	max-width: 1120px;
	height: 68px;
	margin: 0 auto;
	padding-right: 28px;
	/* 宽屏保持品牌与正文左缘对齐；窄桌面才向右让出左上角返回按钮 */
	padding-left: max(28px, calc(86px - max(0px, (100vw - 1120px) / 2)));
}

/* 品牌 */
.brand {
	display: flex;
	align-items: center;
	gap: 10px;
	cursor: pointer;
}

.brand-seal {
	display: flex;
	align-items: center;
	justify-content: center;
	width: 34px;
	height: 34px;
	background: linear-gradient(155deg, var(--seal-top) 0%, var(--seal-mid) 55%, var(--seal-bottom) 100%);
	color: var(--on-dark);
	border-radius: var(--r-sm);
	box-shadow:
		inset 0 1px 0 rgba(255, 255, 255, 0.3),
		inset 0 -1px 0 rgba(0, 0, 0, 0.22),
		0 6px 14px -6px var(--blue-glow);
	font-family: var(--font-display);
	font-size: 18px;
	line-height: 1;
}

.brand-copy {
	display: flex;
	flex-direction: column;
	gap: 3px;
}

.brand-name {
	font-size: 15px;
	font-weight: 600;
	line-height: 1;
	letter-spacing: 0.04em;
}

.brand-sub {
	font-family: var(--font-mono);
	font-size: 8px;
	line-height: 1;
	letter-spacing: 0.16em;
	color: var(--faint);
}

/* 导航 */
.nav {
	display: flex;
	align-items: center;
	gap: 4px;
	margin-left: auto;
}

.nav-link {
	padding: 8px 12px;
	border-radius: var(--r-sm);
	font-size: 12px;
	color: var(--muted);
	cursor: pointer;
	transition: background-color 0.2s ease, color 0.2s ease;
}

.nav-link.is-active {
	background: linear-gradient(180deg, var(--nav-active-top) 0%, var(--nav-active-bottom) 100%);
	color: var(--blue);
	font-weight: 600;
	box-shadow: inset 0 1px 0 var(--surface-highlight), 0 1px 2px var(--shadow-color);
}

/* 右侧操作 */
.actions {
	display: flex;
	align-items: center;
	gap: 14px;
	margin-left: auto;
}

.save-status {
	flex-shrink: 0;
	color: var(--muted);
	font-family: var(--font-mono);
	font-size: 9px;
	letter-spacing: 0.04em;
	white-space: nowrap;
}

.pointer-toggle {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	flex-shrink: 0;
	min-width: 92px;
	height: 30px;
	margin: 0;
	padding: 0 10px;
	border: 1px solid var(--line-strong);
	border-radius: 16px;
	background: var(--card);
	color: var(--muted);
	font-family: var(--font-mono);
	font-size: 10px;
	line-height: 1;
	white-space: nowrap;
	cursor: pointer;
	transition: color 160ms ease, background 160ms ease;
}

.pointer-toggle::after { border: none; }
.pointer-toggle:hover { background: var(--blue-wash); color: var(--blue); }
.pointer-toggle:focus-visible { outline: 2px solid var(--blue); outline-offset: 3px; }

@media (hover: none), (pointer: coarse) {
	.pointer-toggle { display: none; }
}

@media (max-width: 600px) {
	.pointer-toggle { min-width: 56px; padding: 0 8px; }
	.pointer-prefix { display: none; }
}

.action {
	padding: 9px 14px;
	border: 1px solid var(--line-strong);
	border-radius: var(--r-sm);
	background: linear-gradient(180deg, var(--surface-top) 0%, var(--surface-bottom) 100%);
	box-shadow: var(--shadow-xs), var(--edge-highlight);
	font-family: var(--font-mono);
	font-size: 9px;
	letter-spacing: 0.12em;
	color: var(--ink);
	cursor: pointer;
	transition: background 0.2s ease, border-color 0.2s ease, box-shadow 0.2s ease, transform 0.2s ease;
}

.theme-toggle {
	display: flex;
	align-items: center;
	justify-content: center;
	width: 30px;
	height: 30px;
	flex-shrink: 0;
	border: 1px solid var(--line-strong);
	border-radius: 50%;
	background: linear-gradient(180deg, var(--surface-top) 0%, var(--surface-bottom) 100%);
	box-shadow: var(--shadow-xs), var(--edge-highlight);
	color: var(--ink);
	font-size: 14px;
	line-height: 1;
	cursor: pointer;
	transition: transform 0.3s cubic-bezier(0.22, 1, 0.36, 1), background 0.2s ease, box-shadow 0.2s ease;
}

.back {
	position: absolute;
	left: 12px;
	top: calc(var(--status-bar-height, 0px) + env(safe-area-inset-top, 0px) + 19px);
	z-index: 2;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	flex-shrink: 0;
	height: 30px;
	padding: 0 12px;
	border: 1px solid var(--line-strong);
	border-radius: var(--r-sm);
	background: linear-gradient(180deg, var(--surface-top) 0%, var(--surface-bottom) 100%);
	box-shadow: var(--shadow-xs), var(--edge-highlight);
	color: var(--muted);
	font-size: 12px;
	line-height: 1;
	cursor: pointer;
	transition: color 0.2s ease, border-color 0.2s ease, background 0.2s ease, box-shadow 0.2s ease, transform 0.2s ease;
}

.back:focus-visible {
	outline: 2px solid var(--blue);
	outline-offset: 3px;
}

@media (hover: hover) {
	.back:hover {
		border-color: var(--blue);
		color: var(--blue);
		transform: translateY(-1px);
		box-shadow: var(--shadow-sm), var(--edge-highlight);
	}
}

@media (max-width: 899px) {
	.back {
		top: calc(var(--status-bar-height, 0px) + env(safe-area-inset-top, 0px) + 16px);
		height: 28px;
		padding: 0 10px;
	}
}

@media (hover: hover) {
	.nav-link:hover {
		background: var(--hover-strong);
		color: var(--ink);
	}

	.action:hover {
		background: var(--card);
		transform: translateY(-1px);
		box-shadow: var(--shadow-sm), var(--edge-highlight);
	}

	.theme-toggle:hover {
		transform: rotate(12deg) scale(1.04);
		box-shadow: var(--shadow-sm), var(--edge-highlight);
	}
}

@media (prefers-reduced-transparency: reduce) {
	.app-header {
		background: var(--paper);
		backdrop-filter: none;
		-webkit-backdrop-filter: none;
	}
}

@media (max-width: 899px) {
	.header-shell {
		height: 60px;
		padding: 0 20px 0 96px;
		gap: 14px;
	}

	.nav {
		display: none;
	}

	.brand-sub {
		display: none;
	}

	.save-status {
		max-width: 96px;
		overflow: hidden;
		text-overflow: ellipsis;
	}
}
</style>
