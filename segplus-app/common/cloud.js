/**
 * Segplus 云端接口封装。
 *
 * 页面只调用这里，不直接碰 uniCloud.importObject：
 * - 统一 token 读写（localStorage / 内存兜底）；
 * - 把 { ok:false, code, message } 统一转成 CloudError；
 * - 未部署云对象、断网、未登录时给出可识别的错误码，本地阅读功能不受影响；
 * - 知序主应用已登录时，自动换取 Segplus 会话，不再要求单独注册 / 登录。
 */

import {
	readCloudSession as readZhixuSession, subscribeCloudSession as subscribeZhixuSession,
	cloudLogin as zhixuLogin, cloudRegister as zhixuRegister,
	cloudLogout as zhixuLogout, cloudUpdateProfile as zhixuUpdateProfile
} from '../../src/core/cloud.js'

const SESSION_KEY = 'segplus:cloud-session:v1'

// localStorage 不可用（隐私模式 / 配额满）时，至少让当前页面会话可用
let memorySession = null
let sessionKnown = false
let linkedSignature = ''
const sessionListeners = new Set()
const signature = () => {
	const session = readZhixuSession()
	return session ? JSON.stringify([session.user.uid, session.token, session.user.nickname, session.user.bio]) : ''
}
export function subscribeCloudSession(listener) {
	sessionListeners.add(listener)
	return () => sessionListeners.delete(listener)
}
function notifySession() {
	for (const listener of sessionListeners) listener(readCloudSession())
}
subscribeZhixuSession(() => {
	if (linkedSignature !== signature()) clearCloudSession()
})

export class CloudError extends Error {
	constructor(code, message, detail) {
		super(message || code || '云端请求失败')
		this.name = 'CloudError'
		this.code = code || 'CLOUD_ERROR'
		this.detail = detail || null
	}
}

function getStorage() {
	try {
		return typeof localStorage !== 'undefined' ? localStorage : null
	} catch (error) {
		return null
	}
}

// 只探测一次：CLI 构建的静态包没有注入服务空间，importObject 会返回 undefined
let cloudProbe = null

export function isCloudAvailable() {
	try {
		if (
			typeof uniCloud === 'undefined' ||
			!uniCloud ||
			typeof uniCloud.importObject !== 'function'
		) {
			return false
		}

		if (cloudProbe === null) {
			cloudProbe = Boolean(uniCloud.importObject('segplus-auth', { customUI: true }))
		}

		return cloudProbe
	} catch (error) {
		return false
	}
}

function normalizeSession(parsed) {
	if (!parsed || !parsed.token || !parsed.user || !parsed.user.uid) return null

	return {
		token: String(parsed.token),
		// 只允许与当前知序账号关联的会话；旧独立登录缓存不能继续使用。
		zhixuUid: parsed.zhixuUid ? String(parsed.zhixuUid) : '',
		user: {
			uid: String(parsed.user.uid),
			username: String(parsed.user.username || ''),
			nickname: String(parsed.user.nickname || parsed.user.username || 'Segplus 用户'),
			bio: String(parsed.user.bio || ''),
			createdAt: Number(parsed.user.createdAt) || 0
		}
	}
}

export function readCloudSession() {
	const zhixu = readZhixuSession()
	const usable = session => session?.zhixuUid && session.zhixuUid === zhixu?.user.uid ? session : null
	if (sessionKnown) return usable(memorySession)

	const storage = getStorage()
	if (!storage) return null

	try {
		const raw = storage.getItem(SESSION_KEY)
		if (!raw) return null

		memorySession = normalizeSession(JSON.parse(raw))
		return usable(memorySession)
	} catch (error) {
		return null
	}
}

export function saveCloudSession(session) {
	const normalized = normalizeSession(session)
	if (!normalized) return

	memorySession = normalized
	sessionKnown = true
	linkedSignature = signature()

	const storage = getStorage()
	try {
		storage?.setItem(SESSION_KEY, JSON.stringify(normalized))
	} catch (error) {
		console.warn('[segplus cloud] 保存登录状态失败', error)
	}
	notifySession()
}

export function clearCloudSession() {
	memorySession = null
	sessionKnown = true
	linkedSignature = ''

	const storage = getStorage()
	try {
		storage?.removeItem(SESSION_KEY)
	} catch (error) {
		// 忽略：内存态已清空
	}
	notifySession()
}

/* ---------------- 知序账号联动 ---------------- */

/** 知序主应用是否已在当前浏览器登录 */
export function hasZhixuSession() {
	const session = readZhixuSession()
	return Boolean(session && session.token)
}

// 并发调用只发起一次「知序 token 换 Segplus 会话」请求
let attachPromise = null
let attachSignature = ''

/**
 * 确保有可用的 Segplus 会话：
 * 知序是唯一身份来源。旧独立缓存不再使用；换号、退出或资料修改后重新关联。
 * 每次异步交换校验发起时的账号，失败返回 null，不回退到其他账号。
 */
export async function ensureCloudSession() {
	const current = readCloudSession()
	const zhixu = readZhixuSession()
	const zhixuUid = zhixu && zhixu.user && zhixu.user.uid ? String(zhixu.user.uid) : ''

	const key = signature()
	if (current && linkedSignature === key) return current
	if (current || memorySession) clearCloudSession()
	if (!zhixuUid || !zhixu.token) return null
	if (!attachPromise || attachSignature !== key) {
		attachSignature = key
		const pending = (async () => {
			try {
				const result = await invoke(getAuth(), 'loginWithZhixu', { token: zhixu.token })
				if (signature() !== key) return null
				if (!result.token || result.user?.uid !== 'zx_' + zhixuUid) return null
				saveCloudSession({ token: result.token, user: result.user, zhixuUid })
				return readCloudSession()
			} catch (error) {
				return null
			} finally {
				if (attachSignature === key) attachPromise = null
			}
		})()
		attachPromise = pending
	}

	return attachPromise
}

let authInstance = null
let libInstance = null
let shareInstance = null

function getCloudModule() {
	if (!isCloudAvailable()) {
		throw new CloudError(
			'CLOUD_UNAVAILABLE',
			'当前环境未连接云服务空间：请在 HBuilderX 中运行并关联 uniCloud 空间'
		)
	}

	return uniCloud
}

function instantiate(name) {
	const instance = getCloudModule().importObject(name, { customUI: true })
	if (!instance || typeof instance !== 'object') {
		throw new CloudError(
			'CLOUD_UNAVAILABLE',
			'云服务空间未注入：请在 HBuilderX 中运行并关联 uniCloud 空间'
		)
	}
	return instance
}

function getAuth() {
	if (!authInstance) authInstance = instantiate('segplus-auth')
	return authInstance
}

function getLib() {
	if (!libInstance) libInstance = instantiate('segplus-lib')
	return libInstance
}

function getShare() {
	if (!shareInstance) shareInstance = instantiate('segplus-share')
	return shareInstance
}

async function invoke(instance, method, payload) {
	let result
	const identity = signature()

	try {
		result = await instance[method](payload || {})
	} catch (error) {
		const upstream = error && (error.code || error.errCode)
		throw new CloudError(
			upstream === 'CLOUD_FUNCTION_NOT_FOUND' ? 'CLOUD_NOT_DEPLOYED' : 'NETWORK_ERROR',
			(error && error.message) || '云端请求失败，请检查网络或云对象是否已部署'
		)
	}
	if (payload?.token && signature() !== identity) throw new CloudError('SESSION_CHANGED', '知序账号已变化，请重新操作')

	if (!result || result.ok !== true) {
		if (payload?.token === readCloudSession()?.token && result && (result.code === 'TOKEN_INVALID' || result.code === 'TOKEN_EXPIRED')) {
			clearCloudSession()
		}
		throw new CloudError(
			(result && result.code) || 'CLOUD_ERROR',
			(result && result.message) || '云端请求失败',
			result
		)
	}

	return result
}

async function requireSession() {
	const session = await ensureCloudSession()
	if (!session) throw new CloudError('NO_SESSION', hasZhixuSession() ? '账号同步失败，请检查连接后重试' : '请先登录知序账号')

	return session
}

/* ---------------- 账号 ---------------- */

export async function cloudRegister({ username, password, nickname }) {
	await zhixuRegister({ username, password, nickname })
	return (await requireSession()).user
}

export async function cloudLogin({ username, password }) {
	await zhixuLogin({ username, password })
	return (await requireSession()).user
}

/** 用本地 token 换最新资料，顺便验证 token 是否仍有效 */
export async function cloudMe() {
	const session = await requireSession()
	const result = await invoke(getAuth(), 'me', { token: session.token })
	saveCloudSession({ ...session, user: result.user })
	return result.user
}

export async function cloudUpdateProfile({ nickname, bio }) {
	await zhixuUpdateProfile({ nickname, bio })
	return (await requireSession()).user
}

/** 先清本地 token 再尽力通知服务端；断网也不影响退出 */
export async function cloudLogout() {
	const session = readCloudSession()
	clearCloudSession()
	const logout = zhixuLogout()

	if (!session) return logout

	try {
		await invoke(getAuth(), 'logout', { token: session.token })
	} catch (error) {
		// 退出以本地为准，服务端失败不阻塞
	}
	await logout
}

/* ---------------- 云端代码库 ---------------- */

export async function cloudListProjects({ limit } = {}) {
	const session = await requireSession()
	const result = await invoke(getLib(), 'listProjects', { token: session.token, limit })
	return {
		projects: result.projects || [],
		maxProjects: Number(result.maxProjects) || 0
	}
}

export async function cloudCreateProject({ name }) {
	const session = await requireSession()
	const result = await invoke(getLib(), 'createProject', { token: session.token, name })
	return result.project
}

export async function cloudRenameProject({ projectId, name }) {
	const session = await requireSession()
	const result = await invoke(getLib(), 'renameProject', {
		token: session.token,
		projectId,
		name
	})
	return result.project
}

export async function cloudDeleteProject({ projectId }) {
	const session = await requireSession()
	return invoke(getLib(), 'deleteProject', { token: session.token, projectId })
}

/** 只返回文件元数据，不含 content */
export async function cloudListFiles({ projectId }) {
	const session = await requireSession()
	const result = await invoke(getLib(), 'listFiles', { token: session.token, projectId })
	return {
		project: result.project,
		files: result.files || []
	}
}

export async function cloudGetFile({ fileId }) {
	const session = await requireSession()
	const result = await invoke(getLib(), 'getFile', { token: session.token, fileId })
	return result.file
}

/**
 * 批量保存（单次 ≤ 40 个文件 / 384KB）。
 * 同一路径重复保存是幂等 upsert；不传 baseVersion 表示直接覆盖。
 */
export async function cloudSaveFiles({ projectId, files }) {
	const session = await requireSession()
	return invoke(getLib(), 'saveFiles', {
		token: session.token,
		projectId,
		files
	})
}

export async function cloudDeleteFiles({ projectId, fileIds }) {
	const session = await requireSession()
	return invoke(getLib(), 'deleteFiles', { token: session.token, projectId, fileIds })
}

/* ---------------- 只读分享 ---------------- */

export async function cloudCreateShare({ projectId, expiresInDays }) {
	const session = await requireSession()
	const result = await invoke(getShare(), 'createShare', {
		token: session.token,
		projectId,
		expiresInDays
	})
	return result.share
}

export async function cloudListShares() {
	const session = await requireSession()
	const result = await invoke(getShare(), 'listMine', { token: session.token })
	return result.shares || []
}

export async function cloudRevokeShare({ shareId }) {
	const session = await requireSession()
	return invoke(getShare(), 'revoke', { token: session.token, shareId })
}

/** 公开接口：不需要登录，凭 shareId 打开 */
export async function cloudOpenShare({ shareId }) {
	const result = await invoke(getShare(), 'open', { shareId })
	return {
		share: result.share,
		project: result.project,
		files: result.files || []
	}
}

export async function cloudReadShareFile({ shareId, fileId }) {
	const result = await invoke(getShare(), 'readFile', { shareId, fileId })
	return result.file
}
