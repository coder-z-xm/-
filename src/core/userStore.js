/**
 * 身份接口：云端账号优先，本机身份兜底。
 *
 * - 云端账号：账号 + 密码，token 存 localStorage；昵称 / 简介可改，uid 作为笔记 ownerId。
 * - 本机身份：没有云服务空间时的旧模式，只在本地保存昵称，id 为 ZHIXU-XXXXXX。
 *
 * 页面只依赖 user / ensureUserLoaded / login / logout / cloudLogin / cloudRegister，
 * 不需要知道 token 与请求细节。
 */

import { reactive } from 'vue'
import { normalizeAvatar } from './avatar.js'
import {
	clearCloudSession,
	cloudLogin as requestCloudLogin,
	cloudLogout,
	cloudMe,
	cloudRegister as requestCloudRegister,
	cloudUpdateProfile,
	isCloudAvailable,
	readCloudSession,
	subscribeCloudSession
} from './cloud.js'

const STORAGE_KEY = 'zhixu:user:v1'

const emptyUser = () => ({
	loggedIn: false,
	cloud: false,
	name: '',
	account: '',
	username: '',
	bio: '',
	avatar: '',
	recoveryEmailHint: '',
	id: '',
	loginAt: 0
})

export const user = reactive(emptyUser())

let loaded = false
let refreshing = false
// 统一登录入口、Segplus 和跨标签页会话变化都更新同一份身份。
subscribeCloudSession(session => {
	if (session) {
		applyCloudSession(session)
		removeLocalIdentity()
	} else if (user.cloud) resetUser()
})

export function ensureUserLoaded() {
	if (loaded) return user
	loaded = true

	// 云端会话优先：有 token 就恢复缓存资料，再后台校验
	const session = readCloudSession()
	if (session) {
		applyCloudSession(session)
		refreshCloudUser()
		return user
	}

	try {
		if (typeof localStorage === 'undefined') return user

		const raw = localStorage.getItem(STORAGE_KEY)
		if (!raw) return user

		const saved = JSON.parse(raw)
		if (!saved || !saved.name) return user

		Object.assign(user, {
			loggedIn: true,
			cloud: false,
			name: String(saved.name),
			account: String(saved.account || ''),
			username: '',
			bio: String(saved.bio || ''),
			avatar: normalizeAvatar(saved.avatar),
			id: String(saved.id || createUserId(saved.name)),
			loginAt: Number(saved.loginAt) || Date.now()
		})
	} catch (error) {
		console.warn('[user] 读取本地身份失败', error)
	}

	return user
}

function applyCloudSession(session) {
	if (!session || !session.user) return

	Object.assign(user, {
		loggedIn: true,
		cloud: true,
		name: session.user.nickname || session.user.username || '知序用户',
		account: session.user.username || '',
		username: session.user.username || '',
		bio: session.user.bio || '',
		avatar: normalizeAvatar(session.user.avatar),
		recoveryEmailHint: session.user.recoveryEmailHint || '',
		id: session.user.uid,
		loginAt: Date.now()
	})
}

/** 后台校验 token；只有明确失效才退出，断网时保留缓存身份 */
async function refreshCloudUser() {
	if (refreshing) return
	refreshing = true
	const original = readCloudSession()
	const unchanged = () => readCloudSession()?.token === original?.token && readCloudSession()?.user.uid === original?.user.uid

	try {
		const remote = await cloudMe()
		const session = readCloudSession()
		if (session && unchanged()) applyCloudSession({ ...session, user: remote })
	} catch (error) {
		if (unchanged() && (
			error?.code === 'TOKEN_INVALID' ||
			error?.code === 'TOKEN_EXPIRED' ||
			error?.code === 'NO_SESSION' ||
			error?.code === 'ACCOUNT_NOT_FOUND'
		)) {
			clearCloudSession()
			resetUser()
			showToast('云端登录已过期，请重新登录')
		}
	} finally {
		refreshing = false
	}
}

/** 登录云端账号；失败时抛出 CloudError，由登录页显示 */
export async function cloudLogin({ username, password }) {
	const remote = await requestCloudLogin({ username, password })
	applyCloudSession({ token: readCloudSession()?.token || '', user: remote })
	// 云端身份替代本机身份，避免下次启动又读回旧的本机登录
	removeLocalIdentity()

	return user
}

/** 注册成功即登录 */
export async function cloudRegister({ username, password, nickname }) {
	const remote = await requestCloudRegister({ username, password, nickname })
	applyCloudSession({ token: readCloudSession()?.token || '', user: remote })
	removeLocalIdentity()

	return user
}

export async function updateCloudProfile({ nickname, bio, avatar }) {
	const remote = await cloudUpdateProfile({ nickname, bio, avatar })
	applyCloudSession({ token: readCloudSession()?.token || '', user: remote })
	return user
}

export function isCloudIdentity() {
	return Boolean(user.cloud)
}

export function cloudAvailable() {
	return isCloudAvailable()
}

/**
 * 登录 / 更新本机身份。
 * 云端账号登录后不再允许从本机表单覆盖身份，避免 ownerId 与 token 不一致。
 */
export function login(profile) {
	if (user.cloud) return null

	const name = String(profile?.name || '').trim()
	if (!name) return null

	// 本机身份优先：清掉可能残留的云端会话，避免下次启动被旧 token 覆盖
	clearCloudSession()

	Object.assign(user, {
		loggedIn: true,
		cloud: false,
		name,
		account: String(profile?.account || '').trim(),
		username: '',
		bio: String(profile?.bio || '').trim(),
		avatar: profile?.avatar === undefined ? user.avatar : normalizeAvatar(profile.avatar),
		id: user.loggedIn && user.id ? user.id : createUserId(name),
		loginAt: Date.now()
	})

	persist()
	return user
}

export function logout() {
	if (user.cloud) {
		// 内部会先清本地 token，再尽力通知服务端；断网不影响退出
		cloudLogout().catch(() => {})
	} else {
		clearCloudSession()
	}

	resetUser()
	removeLocalIdentity()
}

function resetUser() {
	Object.assign(user, emptyUser())
}

function removeLocalIdentity() {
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
				avatar: user.avatar,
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

function showToast(title) {
	try {
		if (typeof uni !== 'undefined' && typeof uni.showToast === 'function') {
			uni.showToast({ title, icon: 'none', duration: 2400 })
		}
	} catch (error) {
		// 页面还没 ready 时忽略
	}
}
