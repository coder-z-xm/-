import { ref } from 'vue'
import { activePaletteId, paletteAccent, registerPaletteSync } from './core/palette.js'

const STORAGE_KEY = 'zhixu-theme'
const TAB_ROUTES = [
	'pages/index/index',
	'pages/notes/notes',
	'pages/share/share',
	'pages/mine/mine'
]

// 全局共享的深浅色状态：页头切换后，所有页面实例同步更新
export const isDark = ref(false)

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
			color: dark ? '#a994b8' : '#8c8c87',
			selectedColor: paletteAccent(activePaletteId.value, dark),
			backgroundColor: dark ? '#0b0910' : '#fbfbfa',
			borderStyle: dark ? 'black' : 'white'
		})
	} catch (error) {
		// 页面切换瞬间可能找不到 tabBar，忽略即可
	}
}

function syncDocument(dark) {
	// #ifdef H5
	const background = dark ? '#0b0910' : '#ececea'

	document.documentElement.style.backgroundColor = background
	document.body.style.backgroundColor = background
	// #endif
}

export function applyTheme(dark) {
	isDark.value = dark
	uni.setStorageSync(STORAGE_KEY, dark ? 'dark' : 'light')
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

	applyTheme(!isDark.value)
}

export function initTheme() {
	const saved = uni.getStorageSync(STORAGE_KEY)

	applyTheme(saved === 'dark')
}

// 换肤后同步原生 tabBar 与 H5 文档底色；页面内的 CSS 变量由 paletteClass 驱动
registerPaletteSync(() => {
	syncTabBar(isDark.value)
	syncDocument(isDark.value)
})
