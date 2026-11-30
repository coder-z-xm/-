/**
 * 本地身份接口。
 *
 * 本轮没有云端账号体系，登录状态只存在本机 localStorage，不保存密码、不上传。
 * 页面只依赖 user / ensureUserLoaded / login / logout；后续接 uni-id 或云函数时，
 * 把 login / logout 内部换成真实请求即可，登录页和「我的」页不用改。
 */

import { reactive } from 'vue'

const STORAGE_KEY = 'zhixu:user:v1'

const emptyUser = () => ({
	loggedIn: false,
	name: '',
	account: '',
	bio: '',
	id: '',
	loginAt: 0
})

export const user = reactive(emptyUser())

let loaded = false

export function ensureUserLoaded() {
	if (loaded) return user
	loaded = true

	try {
		if (typeof localStorage === 'undefined') return user

		const raw = localStorage.getItem(STORAGE_KEY)
		if (!raw) return user

		const saved = JSON.parse(raw)
		if (!saved || !saved.name) return user

		Object.assign(user, {
			loggedIn: true,
			name: String(saved.name),
			account: String(saved.account || ''),
			bio: String(saved.bio || ''),
			id: String(saved.id || createUserId(saved.name)),
			loginAt: Number(saved.loginAt) || Date.now()
		})
	} catch (error) {
		console.warn('[user] 读取本地身份失败', error)
	}

	return user
}

/**
 * 登录 / 更新本地身份。
 * 已登录时保留原 id，只更新昵称与账号；退出后重新登录会生成新 id。
 */
export function login(profile) {
	const name = String(profile?.name || '').trim()
	if (!name) return null

	Object.assign(user, {
		loggedIn: true,
		name,
		account: String(profile?.account || '').trim(),
		bio: String(profile?.bio || '').trim(),
		id: user.loggedIn && user.id ? user.id : createUserId(name),
		loginAt: Date.now()
	})

	persist()
	return user
}

export function logout() {
	Object.assign(user, emptyUser())

	try {
		if (typeof localStorage !== 'undefined') localStorage.removeItem(STORAGE_KEY)
	} catch (error) {
		console.warn('[user] 清除本地身份失败', error)
	}
}

function persist() {
	try {
		if (typeof localStorage === 'undefined') return

		localStorage.setItem(
			STORAGE_KEY,
			JSON.stringify({
				name: user.name,
				account: user.account,
				bio: user.bio,
				id: user.id,
				loginAt: user.loginAt
			})
		)
	} catch (error) {
		// 隐私模式 / 配额满：保留内存态即可
		console.warn('[user] 保存本地身份失败', error)
	}
}

function createUserId(name) {
	const seed = `${name}-${Date.now()}-${Math.random()}`
	let hash = 0

	for (let index = 0; index < seed.length; index += 1) {
		hash = (hash << 5) - hash + seed.charCodeAt(index)
		hash |= 0
	}

	const code = Math.abs(hash).toString(36).toUpperCase().padStart(6, '0').slice(0, 6)
	return `ZHIXU-${code}`
}
