import { ref } from 'vue'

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
			selectedColor: dark ? '#e0709f' : '#6b57ff',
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
	applyTheme(!isDark.value)
}

export function initTheme() {
	const saved = uni.getStorageSync(STORAGE_KEY)

	applyTheme(saved === 'dark')
}
