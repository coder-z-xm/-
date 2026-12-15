import { computed, ref } from 'vue'
import { activePaletteId, paletteAccent, PALETTES, registerPaletteSync } from './core/palette.js'

const STORAGE_KEY = 'zhixu-theme'
const SOURCE_KEY = 'zhixu-theme-source'
const AUTO_TIME_KEY = 'zhixu-theme-auto-time'
const AUTO_BATTERY_KEY = 'zhixu-theme-auto-battery'
const AUTO_LAST_KEY = 'zhixu-theme-auto-last'

// 低电量阈值（Battery API 的 level 是 0–1）
const LOW_BATTERY_LEVEL = 0.2
// 夜间时段：19:00 起，次日 07:00 止
const NIGHT_START_HOUR = 19
const NIGHT_END_HOUR = 7
// 页面可见时每分钟补查一次，覆盖跨过夜间边界但没有系统事件的场景
const CHECK_INTERVAL_MS = 60 * 1000

const TAB_ROUTES = [
	'pages/index/index',
	'pages/notes/notes',
	'pages/share/share',
	'pages/mine/mine'
]

// 全局共享的深浅色状态：页头切换后，所有页面实例同步更新
export const isDark = ref(false)

// 两个自动开关默认开启；读不到存储时按开启处理
export const autoTimeEnabled = ref(true)
export const autoBatteryEnabled = ref(true)

// 电量检测能力与当前电量（0–1，未知为 null）
export const batterySupported = ref(false)
export const batteryLevel = ref(null)

// 当前外观来源：自动规则或人工选择
export const themeSource = ref('manual')
// 自动规则命中的原因：night / battery / ''
export const autoReason = ref('')

const lastAutoDark = ref(false)
const systemPrefersDark = ref(false)

let watchersBound = false

function isH5() {
	return typeof window !== 'undefined' && typeof document !== 'undefined'
}

function readToggle(key) {
	const value = uni.getStorageSync(key)
	if (value === 'off' || value === false) return false
	return true
}

function isNightTime() {
	const hour = new Date().getHours()
	return hour >= NIGHT_START_HOUR || hour < NIGHT_END_HOUR
}

function isTabPage() {
	if (typeof getCurrentPages !== 'function') return false

	const pages = getCurrentPages()
	const current = pages[pages.length - 1]
	const route = current && (current.route || current.$page?.fullPath?.replace(/^\//, '').split('?')[0])

	return TAB_ROUTES.includes(route)
}

export function syncTabBar(dark) {
	// 详情 / 编辑页没有 tabBar，跳过，避免 uni 在控制台报错
	if (!isTabPage()) return

	try {
		uni.setTabBarStyle({
			color: paletteChrome(dark).muted,
			selectedColor: paletteAccent(activePaletteId.value, dark),
			backgroundColor: paletteChrome(dark).background,
			borderStyle: dark ? 'black' : 'white'
		})
	} catch (error) {
		// 页面切换瞬间可能找不到 tabBar，忽略即可
	}
}

// 原生 tabBar 不能读取 CSS 变量；数值与 App.vue 的现有四套皮肤保持一致。
function paletteChrome(dark) {
	if (!dark) return { background: '#ececea', muted: '#6e6e75' }
	return {
		indigo: { background: '#0b0910', muted: '#a994b8' },
		moss: { background: '#0a100c', muted: '#a3b8ab' },
		coral: { background: '#0f0910', muted: '#bfa2b0' },
		amber: { background: '#0f0b06', muted: '#c0ac8b' }
	}[activePaletteId.value]
}

function syncDocument(dark) {
	// #ifdef H5
	if (typeof document === 'undefined') return
	const root = document.documentElement
	// picker 会被 uni-app 移到 uni-app / body 下；根节点也必须持有完整皮肤。
	root.classList.toggle('theme-dark', dark)
	PALETTES.forEach(palette => root.classList.toggle('palette-' + palette.id, palette.id === activePaletteId.value))
	root.style.colorScheme = dark ? 'dark' : 'light'
	root.style.backgroundColor = dark ? '#000000' : '#ffffff'
	if (document.body) document.body.style.backgroundColor = dark ? '#000000' : '#ffffff'
	const icons = dark ? {
		'site-favicon': new URL('../static/brand/favicon.ico', import.meta.url).href,
		'site-favicon-32': new URL('../static/brand/zhixu-32.png', import.meta.url).href,
		'site-favicon-192': new URL('../static/brand/zhixu-192.png', import.meta.url).href,
		'site-touch-icon': new URL('../static/brand/zhixu-180.png', import.meta.url).href
	} : {
		'site-favicon': new URL('../static/brand/favicon-light.ico', import.meta.url).href,
		'site-favicon-32': new URL('../static/brand/zhixu-light-32.png', import.meta.url).href,
		'site-favicon-192': new URL('../static/brand/zhixu-light-192.png', import.meta.url).href,
		'site-touch-icon': new URL('../static/brand/zhixu-light-180.png', import.meta.url).href
	}
	for (const [id, href] of Object.entries(icons)) {
		const link = document.getElementById(id)
		if (link && link.href !== href) link.href = href
	}
	// #endif
}

export function applyTheme(dark, source = 'manual') {
	isDark.value = dark
	themeSource.value = source
	uni.setStorageSync(STORAGE_KEY, dark ? 'dark' : 'light')
	uni.setStorageSync(SOURCE_KEY, source)
	syncTabBar(dark)
	syncDocument(dark)
}

export function toggleTheme() {
	// #ifdef H5
	// 自动轮播时颜色过渡是 20s；手动切深浅主题临时缩短，避免等太久
	if (typeof document !== 'undefined') {
		document.documentElement.classList.add('zhixu-theme-switching')
		setTimeout(() => {
			document.documentElement.classList.remove('zhixu-theme-switching')
		}, 900)
	}
	// #endif

	applyTheme(!isDark.value, 'manual')
}

function computeAutoDark() {
	const night = autoTimeEnabled.value && (isNightTime() || systemPrefersDark.value)
	const lowBattery =
		autoBatteryEnabled.value &&
		batterySupported.value &&
		batteryLevel.value !== null &&
		batteryLevel.value < LOW_BATTERY_LEVEL

	if (lowBattery) return { autoDark: true, reason: 'battery' }
	if (night) return { autoDark: true, reason: 'night' }
	return { autoDark: false, reason: '' }
}

function refreshAutoFlags() {
	const { autoDark, reason } = computeAutoDark()
	const changed = autoDark !== lastAutoDark.value

	lastAutoDark.value = autoDark
	autoReason.value = autoDark ? reason : ''
	// 只在状态变化时写存储，避免每分钟轮询都同步写 localStorage
	if (changed) uni.setStorageSync(AUTO_LAST_KEY, autoDark ? 'on' : 'off')

	return { autoDark, reason }
}

function applyAutoDark() {
	// 已经是深色时不再重写来源，保留用户原先的人工选择
	if (!isDark.value) applyTheme(true, 'auto')
}

function applyAutoLight() {
	// 只有当前深色确实由自动规则产生时才恢复浅色
	if (isDark.value && themeSource.value === 'auto') applyTheme(false, 'auto')
}

/**
 * 按当前时间 / 系统偏好 / 电量评估自动深浅色。
 * 只在自动条件发生「状态变化」时覆盖人工选择，避免定时检查把用户刚切回的颜色又改掉。
 */
export function evaluateAutoTheme() {
	const previous = lastAutoDark.value
	const { autoDark } = refreshAutoFlags()

	if (autoDark === previous) return

	if (autoDark) {
		applyAutoDark()
		return
	}

	applyAutoLight()
}

export function setAutoTime(enabled) {
	const next = Boolean(enabled)

	autoTimeEnabled.value = next
	uni.setStorageSync(AUTO_TIME_KEY, next ? 'on' : 'off')

	const { autoDark, reason } = refreshAutoFlags()

	// 打开且当前确实是夜间条件：立即应用并交给自动规则；
	// 打开但当前没有自动条件：也交给自动规则，下一次夜间边界才能接管
	// 关闭且已无任何自动条件时，保留当前外观并转为人工选择，避免下次检查又跳回去
	if (next && reason === 'night') applyTheme(true, 'auto')
	else if (next && !reason && themeSource.value === 'manual') applyTheme(isDark.value, 'auto')
	else if (!next && !autoDark && themeSource.value === 'auto') applyTheme(isDark.value, 'manual')
}

export function setAutoBattery(enabled) {
	const next = Boolean(enabled)

	autoBatteryEnabled.value = next
	uni.setStorageSync(AUTO_BATTERY_KEY, next ? 'on' : 'off')

	const { autoDark, reason } = refreshAutoFlags()

	// 打开且当前确实低电量：立即应用并交给自动规则；
	// 打开但当前没有自动条件：也交给自动规则，下一次低电量才能接管
	// 关闭且已无任何自动条件时，保留当前外观并转为人工选择
	if (next && reason === 'battery') applyTheme(true, 'auto')
	else if (next && !reason && themeSource.value === 'manual') applyTheme(isDark.value, 'auto')
	else if (!next && !autoDark && themeSource.value === 'auto') applyTheme(isDark.value, 'manual')
}

function bindSystemTheme() {
	if (!isH5() || typeof window.matchMedia !== 'function') return

	try {
		const query = window.matchMedia('(prefers-color-scheme: dark)')
		systemPrefersDark.value = Boolean(query.matches)

		const handler = event => {
			systemPrefersDark.value = Boolean(event.matches)
			evaluateAutoTheme()
		}

		if (typeof query.addEventListener === 'function') query.addEventListener('change', handler)
		else if (typeof query.addListener === 'function') query.addListener(handler)
	} catch (error) {
		systemPrefersDark.value = false
	}
}

function bindBattery() {
	if (!isH5() || typeof navigator === 'undefined' || typeof navigator.getBattery !== 'function') {
		batterySupported.value = false
		return
	}

	navigator.getBattery()
		.then(manager => {
			const update = () => {
				batteryLevel.value = typeof manager.level === 'number' ? manager.level : null
				evaluateAutoTheme()
			}

			batterySupported.value = true
			batteryLevel.value = typeof manager.level === 'number' ? manager.level : null

			if (typeof manager.addEventListener === 'function') {
				manager.addEventListener('levelchange', update)
				manager.addEventListener('chargingchange', update)
			}

			evaluateAutoTheme()
		})
		.catch(() => {
			batterySupported.value = false
			batteryLevel.value = null
		})
}

function bindAutoWatchers() {
	if (!isH5() || watchersBound) return
	watchersBound = true

	bindSystemTheme()
	bindBattery()

	document.addEventListener('visibilitychange', () => {
		if (document.visibilityState === 'visible') evaluateAutoTheme()
	})

	if (typeof window.setInterval === 'function') {
		window.setInterval(() => {
			if (document.visibilityState === 'hidden') return
			evaluateAutoTheme()
		}, CHECK_INTERVAL_MS)
	}
}

export function initTheme() {
	const saved = uni.getStorageSync(STORAGE_KEY)

	autoTimeEnabled.value = readToggle(AUTO_TIME_KEY)
	autoBatteryEnabled.value = readToggle(AUTO_BATTERY_KEY)
	themeSource.value = uni.getStorageSync(SOURCE_KEY) === 'auto' ? 'auto' : 'manual'
	lastAutoDark.value = uni.getStorageSync(AUTO_LAST_KEY) === 'on'

	applyTheme(saved === 'dark', themeSource.value)
	bindAutoWatchers()

	// 首轮评估：时间 / 系统偏好可同步判断，电量等异步拿到后再补一轮
	evaluateAutoTheme()
}

// 供页面与设置入口展示：当前为什么是深色 / 浅色
export const autoStatus = computed(() => {
	if (themeSource.value === 'manual') {
		return isDark.value ? '深色 · 手动' : '浅色 · 手动'
	}

	if (!isDark.value) return '浅色 · 自动规则未触发'

	if (autoReason.value === 'battery') {
		const percent = batteryLevel.value === null ? '' : `（${Math.round(batteryLevel.value * 100)}%）`
		return `深色 · 低电量${percent}`
	}

	return '深色 · 夜间自动'
})

// 换肤后同步原生 tabBar 与 H5 文档底色；页面内的 CSS 变量由 paletteClass 驱动
registerPaletteSync(() => {
	syncTabBar(isDark.value)
	syncDocument(isDark.value)
})
