/**
 * 云端接口封装。
 *
 * 页面 / 数据层只调用这里，不直接碰 uniCloud.importObject：
 * - 统一 token 读写；
 * - 统一把 { ok:false, code } 转成 CloudError；
 * - 未部署云函数、断网、未登录时给出可识别的错误码，本地模式继续可用。
 */

const SESSION_KEY = 'zhixu:cloud-session:v1'

// localStorage 不可用（隐私模式 / 配额满）时，至少让当前页面会话可用
let memorySession = null
let sessionKnown = false
let sessionRevision = 0
const sessionListeners = new Set()
export function subscribeCloudSession(listener) {
	sessionListeners.add(listener)
	return () => sessionListeners.delete(listener)
}
function notifySession() {
	for (const listener of sessionListeners) listener(readCloudSession())
}
if (typeof window !== 'undefined') window.addEventListener('storage', event => {
	if (event.key === SESSION_KEY || event.key === null) {
		sessionRevision++
		memorySession = null
		sessionKnown = false
		notifySession()
	}
})
function assertSession(session) {
	const current = readCloudSession()
	if (current?.token !== session.token || current?.user.uid !== session.user.uid) {
		throw new CloudError('SESSION_CHANGED', '账号已变化，请重新操作')
	}
}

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

export function isCloudAvailable() {
	try {
		return (
			typeof uniCloud !== 'undefined' &&
			uniCloud &&
			typeof uniCloud.importObject === 'function'
		)
	} catch (error) {
		return false
	}
}

function normalizeSession(parsed) {
	if (!parsed || !parsed.token || !parsed.user || !parsed.user.uid) return null

	return {
		token: String(parsed.token),
		user: {
			uid: String(parsed.user.uid),
			username: String(parsed.user.username || ''),
			nickname: String(parsed.user.nickname || parsed.user.username || '知序用户'),
			bio: String(parsed.user.bio || ''),
			avatar: typeof parsed.user.avatar === 'string' && parsed.user.avatar.length <= 87408 ? parsed.user.avatar : '',
			recoveryEmailHint: typeof parsed.user.recoveryEmailHint === 'string' ? parsed.user.recoveryEmailHint.slice(0, 254) : '',
			createdAt: Number(parsed.user.createdAt) || 0
		}
	}
}

export function readCloudSession() {
	if (sessionKnown) return memorySession

	const storage = getStorage()
	if (!storage) return null

	try {
		const raw = storage.getItem(SESSION_KEY)
		if (!raw) return null

		return normalizeSession(JSON.parse(raw))
	} catch (error) {
		return null
	}
}

export function saveCloudSession(session) {
	const normalized = normalizeSession(session)
	if (!normalized) return

	memorySession = normalized
	sessionKnown = true
	sessionRevision++

	const storage = getStorage()
	try {
		storage?.setItem(SESSION_KEY, JSON.stringify(normalized))
	} catch (error) {
		console.warn('[cloud] 保存登录状态失败', error)
	}
	notifySession()
}

export function clearCloudSession() {
	sessionRevision++
	memorySession = null
	sessionKnown = true

	const storage = getStorage()
	try {
		storage?.removeItem(SESSION_KEY)
	} catch (error) {
		// 忽略：内存态已清空
	}
	notifySession()
}

export function hasCloudSession() {
	return Boolean(readCloudSession())
}

let authInstance = null
let notesInstance = null
let filesInstance = null

function getCloudModule() {
	if (!isCloudAvailable()) {
		throw new CloudError('CLOUD_UNAVAILABLE', '当前环境未连接云服务空间')
	}

	return uniCloud
}

function getAuth() {
	if (!authInstance) {
		authInstance = getCloudModule().importObject('zhixu-auth', { customUI: true })
	}

	return authInstance
}

function getNotes() {
	if (!notesInstance) {
		notesInstance = getCloudModule().importObject('zhixu-notes', { customUI: true })
	}

	return notesInstance
}

async function invoke(instance, method, payload) {
	let result

	try {
		result = await instance[method](payload || {})
	} catch (error) {
		throw new CloudError(
			error?.code === 'CLOUD_FUNCTION_NOT_FOUND' ? 'CLOUD_NOT_DEPLOYED' : 'NETWORK_ERROR',
			error?.message || '云端请求失败，请检查网络或云函数是否已部署'
		)
	}

	if (!result || result.ok !== true) {
		throw new CloudError(
			result?.code || 'CLOUD_ERROR',
			result?.message || '云端请求失败',
			result
		)
	}

	return result
}

function requireSession() {
	const session = readCloudSession()
	if (!session) throw new CloudError('NO_SESSION', '请先登录云端账号')

	return session
}

export async function cloudRegister({ username, password, nickname }) {
	const result = await invoke(getAuth(), 'register', { username, password, nickname })
	saveCloudSession({ token: result.token, user: result.user })
	return result.user
}

export async function cloudLogin({ username, password }) {
	const result = await invoke(getAuth(), 'login', { username, password })
	saveCloudSession({ token: result.token, user: result.user })
	return result.user
}

export async function requestEmailCode({ username, email, purpose }) {
	const session = purpose === 'bind' ? requireSession() : null
	const result = await invoke(getAuth(), 'requestEmailCode', { username, email, purpose, ...(session ? { token: session.token } : {}) })
	if (session) assertSession(session)
	return result
}

export async function cloudBindEmail({ email, code, challengeId }) {
	const session = requireSession()
	const result = await invoke(getAuth(), 'bindEmail', { token: session.token, email, code, challengeId })
	assertSession(session)
	saveCloudSession({ token: session.token, user: result.user })
	return result.user
}

export async function cloudResetPassword({ username, email, code, challengeId, password }) {
	return invoke(getAuth(), 'resetPassword', { username, email, code, challengeId, password })
}

/** 启动时验证缓存的 token；失败时抛错，由 userStore 决定是否清会话 */
export async function cloudMe() {
	const session = requireSession()
	const revision = sessionRevision
	const result = await invoke(getAuth(), 'me', { token: session.token })
	assertSession(session)
	// A profile save can finish while the startup refresh is still in flight.
	if (revision !== sessionRevision) return readCloudSession().user
	saveCloudSession({ token: session.token, user: result.user })
	return result.user
}

export async function cloudUpdateProfile({ nickname, bio, avatar }) {
	const session = requireSession()
	const result = await invoke(getAuth(), 'updateProfile', {
		token: session.token,
		nickname,
		bio,
		...(avatar === undefined ? {} : { avatar })
	})
	assertSession(session)
	if (avatar !== undefined && (result.user?.avatar || '') !== avatar) {
		throw new CloudError('AVATAR_SAVE_FAILED', '头像未保存成功，请稍后重试')
	}
	saveCloudSession({ token: session.token, user: result.user })
	return result.user
}

/** 先清本地 token 再尽力通知服务端；即使断网也不影响退出 */
export async function cloudLogout() {
	const session = readCloudSession()
	clearCloudSession()

	if (!session) return

	try {
		await invoke(getAuth(), 'logout', { token: session.token })
	} catch (error) {
		// 退出以本地为准，服务端失败不阻塞
	}
}

export async function cloudListMine({ limit, skip } = {}) {
	const session = requireSession()
	const result = await invoke(getNotes(), 'listMine', {
		token: session.token,
		limit,
		skip
	})

	return { notes: result.notes || [], hasMore: Boolean(result.hasMore) }
}

export async function cloudListPublic({ limit, skip } = {}) {
	const session=readCloudSession()
	const result = await invoke(getNotes(), 'listPublic', { limit, skip,...(session?.token?{token:session.token}:{}) })
	return { notes: result.notes || [], hasMore: Boolean(result.hasMore),nextSkip:result.nextSkip }
}
export async function cloudVisibilityInfo(){
	const instance=getNotes()
	if(typeof instance.visibilityInfo!=='function')throw new CloudError('CLOUD_NOT_DEPLOYED','可见范围服务需要更新部署，设置尚未更改')
	const result=await invoke(instance,'visibilityInfo',{})
	if(result.version!==1)throw new CloudError('CLOUD_NOT_DEPLOYED','可见范围服务版本尚未就绪')
	return result
}

export async function cloudGetNote(id) {
	const session = readCloudSession()
	const payload = { id }
	if (session) payload.token = session.token

	const result = await invoke(getNotes(), 'get', payload)
	return result.note
}

/**
 * 注意：入参已经是 `toCloudPayload` 处理后的云端字段（shared / title...）。
 * 这里不能再转换一次，否则 `shared` 会被当成 `published` 读取，公开状态丢失。
 */
export async function cloudCreateNote(payload) {
	const session = requireSession()
	const result = await invoke(getNotes(), 'create', {
		token: session.token,
		note: payload
	})

	return result.note
}

export async function cloudUpdateNote(id, payload, baseVersion) {
	const session = requireSession()
	const result = await invoke(getNotes(), 'update', {
		token: session.token,
		id,
		patch: payload,
		baseVersion
	})

	return result.note
}

export async function cloudRemoveNote(id) {
	const session = requireSession()
	const result = await invoke(getNotes(), 'remove', { token: session.token, id })
	return result.id
}

/** Cleanup is a separate, retryable phase after the note itself has been deleted. */
export async function cloudPurgeDeletedNoteFiles(noteId, { limit = 20 } = {}) {
	if (!/^[A-Za-z0-9_-]{6,64}$/.test(String(noteId || '')) || !Number.isInteger(limit) || limit < 1 || limit > 100) {
		throw new CloudError('INVALID_PARAM', '附件清理参数无效')
	}
	const session = requireSession()
	const uid = session.user.uid, token = session.token
	if (!filesInstance) filesInstance = getCloudModule().importObject('zhixu-files', { customUI: true })
	if (typeof filesInstance?.purgeDeletedNoteFiles !== 'function') throw new CloudError('CLOUD_NOT_DEPLOYED', '附件清理服务尚未部署，清理任务已保留')
	const result = await invoke(filesInstance, 'purgeDeletedNoteFiles', { token, noteId, limit })
	const current = readCloudSession()
	if (current?.user?.uid !== uid || current.token !== token) throw new CloudError('SESSION_CHANGED', '账号已变化，旧附件清理结果不再应用')
	const names = ['filesRemoved', 'sessionsRemoved', 'partsRemoved', 'locksRemoved', 'cleanupRecordsRemoved', 'pending']
	if (result.noteId !== noteId || typeof result.aborted !== 'boolean' || typeof result.hasMore !== 'boolean' ||
		names.some(name => !Number.isSafeInteger(result[name]) || result[name] < 0)) {
		throw new CloudError('INVALID_RESPONSE', '附件清理结果不完整，任务保留以便重试')
	}
	return { noteId, aborted: result.aborted, hasMore: result.hasMore, ...Object.fromEntries(names.map(name => [name, result[name]])) }
}
