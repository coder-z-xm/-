import { CloudError, readCloudSession, isCloudAvailable } from './cloud.js'

export const SOCIAL_OUTBOX_PREFIX = 'zhixu:social-outbox:v1:'
const ID = /^[A-Za-z0-9_-]{6,64}$/
const KINDS = ['like', 'favorite', 'follow']
let cloudObject = null

export async function requestSocialCloud(method, payload, session = readCloudSession()) {
	if (!isCloudAvailable()) throw new CloudError('CLOUD_UNAVAILABLE', '当前环境未连接云服务空间')
	try {
		if (!cloudObject) cloudObject = uniCloud.importObject('zhixu-social', { customUI: true })
		const result = await cloudObject[method]({ ...payload, ...(session?.token ? { token: session.token } : {}) })
		if (!result?.ok) throw new CloudError(result?.code || 'CLOUD_ERROR', result?.message || '社交同步失败')
		return result
	} catch (error) {
		if (error instanceof CloudError) throw error
		const absent = /FUNCTION.*NOT.*FOUND|NOT_DEPLOY|not found|未部署/i.test(String(error?.code || '') + ' ' + String(error?.message || ''))
		throw new CloudError(absent ? 'CLOUD_NOT_DEPLOYED' : 'NETWORK_ERROR', absent ? '社交云对象尚未部署，操作保存在本机' : error?.message || '网络不可用，操作保存在本机')
	}
}

export function emptySocialSyncState() {
	return { syncing: false, pending: 0, status: 'local', message: '社交状态保存在本机', lastError: '', lastSyncedAt: 0 }
}

/** 捕获 uid/token/epoch；旧请求完成后不能修改新账号的状态或队列。 */
export function createSocialSynchronizer({
	identity = () => ({}), session = () => null, storage = () => null,
	readLocal = () => ({}), applyRemote = () => {}, request = requestSocialCloud,
	onState = () => {}, setTimer = setTimeout, clearTimer = clearTimeout
} = {}) {
	let current = null, epoch = 0, revision = 0, timer = null
	const validItem = item => item && KINDS.includes(item.kind) && ID.test(String(item.targetId || '')) && typeof item.active === 'boolean'
	const keyOf = item => `${item.kind}:${item.targetId}`
	const tokenContext = () => {
		const user = identity(), saved = session()
		return user.cloud && user.loggedIn && user.id && saved?.token && saved.user?.uid === user.id
			? { uid: user.id, token: saved.token } : null
	}
	const isCurrent = context => {
		const latest = tokenContext()
		return current === context && context.epoch === epoch && latest?.uid === context.uid && latest.token === context.token
	}
	function publish(context, patch = {}) {
		if (context && !isCurrent(context)) return
		const warning = context?.storageError && context.queue.size
		onState({ pending: context?.queue.size || 0, ...patch, ...(warning ? { message: `${patch.message || '社交操作待同步'}；队列仅保留在本次会话，请勿关闭并检查本机存储空间` } : {}) })
	}
	function persist(context) {
		try {
			const target = storage()
			if (!target) throw new Error('本机存储不可用')
			target.setItem(SOCIAL_OUTBOX_PREFIX + context.uid, JSON.stringify({ seeded: true, items: [...context.queue.values()] }))
			context.storageError = ''
			return true
		} catch (error) {
			context.storageError = error.message
			publish(context, { status: 'storage-error', lastError: error.message, message: '本机存储写入失败' })
			return false
		}
	}
	function add(context, kind, targetId, active) {
		const item = { kind, targetId, active, revision: `${Date.now()}-${++revision}` }
		context.queue.set(keyOf(item), item)
	}
	function activate() {
		const selected = tokenContext()
		if (!selected) {
			if (current) { current = null; epoch += 1 }
			if (timer) { clearTimer(timer); timer = null }
			publish(null, { ...emptySocialSyncState() })
			return null
		}
		if (current?.uid === selected.uid && current.token === selected.token) return current
		if (timer) { clearTimer(timer); timer = null }
		const context = { ...selected, epoch: ++epoch, queue: new Map(), ids: new Set(), running: null }
		current = context
		let saved = null
		try {
			const raw = storage()?.getItem(SOCIAL_OUTBOX_PREFIX + context.uid)
			saved = raw ? JSON.parse(raw) : null
		} catch (error) {
			publish(context, { lastError: error.message, message: '待同步队列读取失败，本机状态仍保留' })
		}
		if (Array.isArray(saved?.items)) saved.items.filter(validItem).forEach(item => context.queue.set(keyOf(item), { ...item }))
		if (!saved?.seeded) {
			// 首次启用云社交时迁入原有云账号的本机选择；不会认领游客或其他账号的数据。
			const local = readLocal()
			for (const [field, kind] of [['liked', 'like'], ['favorites', 'favorite']]) {
				Object.keys(local[field] || {}).filter(id => local[field][id] && ID.test(id)).forEach(id => add(context, kind, id, true))
			}
			Object.keys(local.follows || {}).filter(key => local.follows[key] && key.startsWith('uid:') && ID.test(key.slice(4))).forEach(key => add(context, 'follow', key.slice(4), true))
			persist(context)
		}
		publish(context, { ...emptySocialSyncState(), status: 'ready', pending: context.queue.size, message: context.queue.size ? `${context.queue.size} 项社交操作待同步` : '云端社交状态待刷新' })
		return context
	}
	function schedule(delay = 350) {
		const context = activate()
		if (!context) return
		if (timer) clearTimer(timer)
		timer = setTimer(() => { timer = null; sync().catch(() => {}) }, delay)
	}
	function enqueue(kind, targetId, active) {
		const context = activate()
		if (!context || !validItem({ kind, targetId, active })) return false
		add(context, kind, targetId, active)
		const durable = persist(context)
		if (durable) publish(context, { status: 'pending', message: `${context.queue.size} 项社交操作待同步` })
		schedule()
		return true
	}
	function describeError(error, context) {
		context.failed = true
		const code = error?.code || 'NETWORK_ERROR'
		const message = code === 'CLOUD_NOT_DEPLOYED' ? '社交云对象尚未部署，操作保存在本机'
			: code === 'CLOUD_UNAVAILABLE' ? '当前环境未连接云服务，社交操作保存在本机'
			: ['TOKEN_EXPIRED', 'TOKEN_INVALID', 'NO_SESSION', 'ACCOUNT_NOT_FOUND'].includes(code) ? '云端登录已失效，社交操作保留等待重新登录'
			: error?.message || '社交同步失败，待同步操作已保留'
		publish(context, { status: code === 'CLOUD_NOT_DEPLOYED' ? 'not-deployed' : 'error', syncing: false, lastError: message, message: `${message}${context.queue.size ? `（待同步 ${context.queue.size} 项）` : ''}` })
	}
	async function run(context) {
		publish(context, { syncing: true, status: 'syncing', lastError: '', message: '正在同步社交状态…' })
		let firstError = null
		try {
			const attempted = new Set()
			let processed = 0
			while (isCurrent(context) && processed < 100) {
				const item = [...context.queue.values()].find(entry => !attempted.has(entry.revision))
				if (!item) break
				attempted.add(item.revision); processed += 1
				try {
					await request('set', { kind: item.kind, targetId: item.targetId, active: item.active }, context)
					if (!isCurrent(context)) return { ok: false, reason: 'session-changed' }
					if (context.queue.get(keyOf(item))?.revision === item.revision) context.queue.delete(keyOf(item))
					persist(context)
				} catch (error) {
					if (!isCurrent(context)) return { ok: false, reason: 'session-changed' }
					firstError ||= error
					// 目标尚未上云或已撤回时保留该意图，继续尝试其他目标；网络与鉴权错误停止。
					if (!['NOT_AVAILABLE', 'INVALID_PARAM'].includes(error?.code)) throw error
				}
			}
			const entries = []
			let skip = 0
			for (let page = 0; page < 100; page += 1) {
				const result = await request('listMine', { limit: 100, skip }, context)
				if (!isCurrent(context)) return { ok: false, reason: 'session-changed' }
				if (!Array.isArray(result.entries)) throw new CloudError('INVALID_RESPONSE', '社交云端返回了不完整的数据')
				entries.push(...result.entries.filter(validItem))
				if (!result.hasMore) break
				if (!Number.isInteger(result.nextSkip) || result.nextSkip <= skip || page === 99) throw new CloudError('INCOMPLETE_SNAPSHOT', '社交记录尚未完整拉取，本机选择已保留')
				skip = result.nextSkip
			}
			const local = readLocal()
			for (const id of [...Object.keys(local.likes || {}), ...entries.filter(item => item.kind === 'like').map(item => item.targetId)]) {
				if (ID.test(id)) context.ids.add(id)
			}
			const counts = Object.create(null), counted = new Set()
			while (true) {
				const batch = [...context.ids].filter(id => !counted.has(id)).slice(0, 50)
				if (!batch.length) break
				const result = await request('counts', { noteIds: batch }, context)
				if (!isCurrent(context)) return { ok: false, reason: 'session-changed' }
				Object.assign(counts, result.counts || {})
				batch.forEach(id => counted.add(id))
			}
			if (!isCurrent(context)) return { ok: false, reason: 'session-changed' }
			applyRemote(entries, counts, [...context.queue.values()])
			if (firstError) { describeError(firstError, context); return { ok: false, pending: context.queue.size, error: firstError } }
			publish(context, { syncing: false, status: context.queue.size ? 'pending' : 'synced', lastError: '', lastSyncedAt: Date.now(), message: context.queue.size ? `${context.queue.size} 项社交操作待同步` : '点赞、收藏与关注已同步' })
			return { ok: true, pending: context.queue.size }
		} catch (error) {
			if (isCurrent(context)) describeError(error, context)
			return { ok: false, error, pending: context.queue.size }
		} finally {
			if (isCurrent(context)) {
				context.running = null
				if (!firstError && context.queue.size && !timer) {
					// 只有请求期间产生的新操作继续自动发；失败时等待回连或手动重试。
					if (!context.failed) schedule()
				}
			}
		}
	}
	function sync(noteIds = []) {
		const context = activate()
		if (!context) return Promise.resolve({ ok: false, reason: 'local-only' })
		if (timer) { clearTimer(timer); timer = null }
		for (const id of noteIds) if (typeof id === 'string' && ID.test(id)) context.ids.add(id)
		if (context.running) return context.running
		context.failed = false
		context.running = run(context)
		return context.running
	}
	return { activate, enqueue, sync, schedule }
}
