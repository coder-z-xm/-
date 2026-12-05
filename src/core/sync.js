/**
 * 本地优先 + 云端同步。
 *
 * 写入顺序：IndexedDB 先落库 → 入 outbox → 后台按顺序推送。
 * - 未登录 / 未部署云函数：push 直接跳过，本地功能不受影响。
 * - 断网：outbox 留在 localStorage，下次启动或下一次保存继续推。
 * - 冲突：update 带 baseVersion；远端时间更晚则采用远端，本地更晚才用新版本号重试（最多 2 次）。
 *
 * sync.js 不直接 import notesStore（避免循环依赖），
 * 由 notesStore 注册 getNote / applyCloudNote 两个回调。
 */

import { reactive } from 'vue'
import {
	cloudCreateNote,
	cloudRemoveNote,
	cloudUpdateNote,
	hasCloudSession
} from './cloud.js'
import {
	CLOUD_NOTE_ID_PATTERN,
	fromCloudNote,
	toCloudPayload,
	validateCloudNote
} from './cloudModel.js'
import { user } from './userStore.js'

const QUEUE_KEY = 'zhixu:sync-queue:v1'
const TOMBSTONE_KEY = 'zhixu:deleted-ids:v1'
const MAX_QUEUE = 100
const MAX_TOMBSTONES = 200
const FLUSH_DELAY = 800
const MAX_ATTEMPTS = 2

export const SYNC_MODE = 'local-first-cloud'

export const syncState = reactive({
	mode: SYNC_MODE,
	pending: 0,
	// 队列成员的轻量指纹；页面 computed 读取它即可在出队 / 入队时自动重算。
	pendingIds: [],
	syncing: false,
	lastError: '',
	lastSyncedAt: 0
})

let queue = readQueue()
let tombstones = readTombstones()
let flushPromise = null
let flushTimer = null
const invalidNotified = new Set()

const handlers = {
	getNote: null,
	applyCloudNote: null,
	applyCloudMeta: null,
	remoteMissing: null,
	notify: null
}

export function registerSyncHandlers(next = {}) {
	if (typeof next.getNote === 'function') handlers.getNote = next.getNote
	if (typeof next.applyCloudNote === 'function') handlers.applyCloudNote = next.applyCloudNote
	if (typeof next.applyCloudMeta === 'function') handlers.applyCloudMeta = next.applyCloudMeta
	if (typeof next.remoteMissing === 'function') handlers.remoteMissing = next.remoteMissing
	if (typeof next.notify === 'function') handlers.notify = next.notify
}

export const syncAdapter = {
	mode: SYNC_MODE,

	/** 入队并安排一次后台推送；调用方不需要等待 */
	async push(note) {
		if (!canSync() || !note || !note.id) {
			return { ok: false, skipped: true, reason: 'cloud-sync-not-ready' }
		}

		if (note.ownerId === 'demo-other') {
			return { ok: false, skipped: true, reason: 'read-only-note' }
		}
		// 登录云端后，本机（ownerId === 'local'）笔记不再隐式上云。
		// 需要用户通过 notesStore.migrateLocalNoteToCloud 明确认领后再推送。
		if (user.cloud && note.ownerId === 'local') {
			return { ok: false, skipped: true, reason: 'local-not-claimed' }
		}
		if (note.ownerId !== 'local' && note.ownerId !== user.id) {
			return { ok: false, skipped: true, reason: 'read-only-note' }
		}

		// 示例 / 旧数据可能带 n1、n3 这类短 ID；云端要求 6–64 位。
		// 直接留在本机，不上云，也不弹「笔记 ID 不合法」。
		if (!CLOUD_NOTE_ID_PATTERN.test(String(note.id))) {
			return { ok: false, skipped: true, reason: 'invalid-note-id' }
		}

		// 云端有字段上限；本地照常保存，超出时只提示、不静默截断
		const validation = validateCloudNote(note)
		if (!validation.ok) {
			syncState.lastError = validation.message
			if (!invalidNotified.has(note.id)) {
				invalidNotified.add(note.id)
				notify(validation.message)
			}
			return { ok: false, skipped: true, reason: 'invalid-cloud-note' }
		}

		invalidNotified.delete(note.id)
		enqueue(note)
		scheduleFlush()

		return { ok: true, queued: true }
	},

	/**
	 * 删除笔记：本地删完后调用。
	 * cloud 为 true 时写 tombstone 并排队云端删除；否则只清掉同 id 的待推送保存。
	 */
	async remove(id, { cloud = true } = {}) {
		if (!id) return { ok: false, reason: 'missing-id' }

		const hadSave = queue.some(item => item.id === id && (item.type || 'save') === 'save')
		queue = queue.filter(item => item.id !== id)

		if (cloud) {
			markTombstone(id)
			queue.push({
				type: 'delete',
				id,
				uid: user.id,
				queuedAt: Date.now(),
				attempts: 0
			})
		} else {
			clearTombstone(id)
		}

		persistQueue()
		if (cloud && canSync()) scheduleFlush()

		return { ok: true, queued: Boolean(cloud), discardedSave: hadSave }
	},

	/** 只丢弃某个 id 的待推送保存（本机笔记删除时用） */
	discard(id) {
		if (!id) return
		queue = queue.filter(item => item.id !== id)
		persistQueue()
	},

	/**
	 * 按当前账号 + note id 查询真实 outbox，供迁移页判断「是否仍在等待同步」。
	 * 只读；不根据旧笔记快照推断状态。删除 / 永久失败出队后会如实返回 queued:false。
	 */
	pendingFor(id, uid = user.id) {
		// 读取响应式依赖：队列变化时驱动迁移页 computed 重新计算。
		void syncState.pendingIds
		const noteId = String(id || '')
		const owner = String(uid || '')
		if (!noteId) return { queued: false }

		const item = queue.find(
			entry =>
				entry &&
				entry.id === noteId &&
				(entry.type || 'save') === 'save' &&
				(!owner || entry.uid === owner)
		)
		if (!item) return { queued: false }

		return {
			queued: true,
			uid: item.uid,
			type: 'save',
			updatedAt: Number(item.updatedAt) || 0,
			baseVersion: Number(item.baseVersion) || 0
		}
	},

	/** 拉取由 notesStore 直接调用 cloudListMine / cloudListPublic，这里保留接口形状 */
	async pull() {
		return { ok: false, notes: [], skipped: true, reason: 'use notesStore.syncNotesFromCloud' }
	},

	async flush() {
		return flushQueue()
	},

	clear() {
		queue = []
		persistQueue()
	}
}

function canSync() {
	return Boolean(user.cloud && hasCloudSession())
}

function getStorage() {
	try {
		return typeof localStorage !== 'undefined' ? localStorage : null
	} catch (error) {
		return null
	}
}

function readQueue() {
	const storage = getStorage()
	if (!storage) return []

	try {
		const raw = storage.getItem(QUEUE_KEY)
		const parsed = raw ? JSON.parse(raw) : []
		if (!Array.isArray(parsed)) return []

		return parsed.filter(
			item =>
				item &&
				typeof item.id === 'string' &&
				(item.type === 'delete' || item.payload)
		)
	} catch (error) {
		return []
	}
}

function readTombstones() {
	const storage = getStorage()
	if (!storage) return new Set()

	try {
		const raw = storage.getItem(TOMBSTONE_KEY)
		const parsed = raw ? JSON.parse(raw) : []
		if (!Array.isArray(parsed)) return new Set()

		return new Set(parsed.filter(id => typeof id === 'string'))
	} catch (error) {
		return new Set()
	}
}

function persistTombstones() {
	const storage = getStorage()
	if (!storage) return

	try {
		const list = Array.from(tombstones).slice(-MAX_TOMBSTONES)
		if (!list.length) storage.removeItem(TOMBSTONE_KEY)
		else storage.setItem(TOMBSTONE_KEY, JSON.stringify(list))
	} catch (error) {
		console.warn('[sync] 保存删除标记失败', error)
	}
}

function markTombstone(id) {
	const value = String(id || '')
	if (!value) return

	tombstones.add(value)
	persistTombstones()
}

function clearTombstone(id) {
	tombstones.delete(String(id || ''))
	persistTombstones()
}

/** 合并云端笔记时跳过尚未完成云端删除的 id，避免删掉又冒出来 */
export function isNoteDeleted(id) {
	return tombstones.has(String(id || ''))
}

function persistQueue() {
	const storage = getStorage()
	if (!storage) return

	try {
		if (!queue.length) storage.removeItem(QUEUE_KEY)
		else storage.setItem(QUEUE_KEY, JSON.stringify(queue))
	} catch (error) {
		console.warn('[sync] 保存待同步队列失败', error)
	}

	syncPendingState()
}

/** 把队列长度与成员指纹同步到响应式状态，供页面 computed 依赖。 */
function syncPendingState() {
	syncState.pending = queue.length
	// 整体赋新数组（而不是原地 splice）：computed 读取的是这个属性，
	// 只有替换引用才能可靠触发重算，即使队列长度恰好没变。
	syncState.pendingIds = queue.map(
		item => `${item.uid || ''}:${item.id || ''}:${item.type || 'save'}`
	)
}

function enqueue(note) {
	if (!note || !note.id) return

	// demo 数据与别人的笔记不进队列
	if (note.ownerId === 'demo-other') return

	const item = {
		type: 'save',
		id: note.id,
		uid: user.id,
		updatedAt: Number(note.updatedAt) || Date.now(),
		baseVersion: Number(note.cloudVersion) || 0,
		attempts: 0,
		payload: toCloudPayload(note)
	}

	// 同 id 又被保存，说明不是删除状态（例如恢复 / 重建），清掉 tombstone
	if (tombstones.has(item.id)) {
		tombstones.delete(item.id)
		persistTombstones()
	}

	const index = queue.findIndex(entry => entry.id === item.id)
	if (index >= 0) queue.splice(index, 1, item)
	else queue.push(item)

	trimQueue()
	persistQueue()
}

/** 只移除「同一类型且同一份或更旧」的条目，避免把推送期间新入队的更新 / 删除删掉 */
function removeIfSame(item) {
	const index = queue.findIndex(entry => entry.id === item.id)
	if (index < 0) return

	const current = queue[index]
	const currentType = current.type || 'save'
	const itemType = item.type || 'save'

	if (currentType !== itemType) return

	if (itemType === 'delete' || Number(current.updatedAt) <= Number(item.updatedAt)) {
		queue.splice(index, 1)
		persistQueue()
	}
}

/**
 * 队列超限时优先保留删除操作：
 * 保存失败的内容还在本机，删除操作一旦丢了，云端副本可能永远留着。
 */
function trimQueue() {
	if (queue.length <= MAX_QUEUE) return

	const deletes = queue.filter(item => item.type === 'delete')
	const saves = queue.filter(item => item.type !== 'delete')
	const keepSaves = Math.max(0, MAX_QUEUE - deletes.length)
	const dropped = saves.length > keepSaves ? saves.length - keepSaves : 0

	if (dropped > 0) {
		notify(`待同步队列已满，较早的 ${dropped} 条保存未推送；本地内容仍保留`)
	}

	queue = [...deletes, ...saves.slice(-keepSaves)]
}

function scheduleFlush(delay = FLUSH_DELAY) {
	if (typeof setTimeout !== 'function') return

	if (flushTimer) clearTimeout(flushTimer)
	flushTimer = setTimeout(() => {
		flushTimer = null
		flushQueue().catch(error => console.warn('[sync] 后台推送失败', error))
	}, delay)
}

export async function flushQueue() {
	if (flushPromise) return flushPromise
	if (!canSync()) return { ok: false, reason: 'no-session' }
	if (!queue.length) return { ok: true, pushed: 0 }

	flushPromise = runFlush().finally(() => {
		flushPromise = null
	})

	return flushPromise
}

async function runFlush() {
	syncState.syncing = true
	syncState.lastError = ''

	let pushed = 0
	let failed = false
	const snapshot = queue.slice()

	try {
		for (const item of snapshot) {
			// 旧版本队列可能没有 uid；不能把来源不明的内容用当前账号 token 回放。
			// 本地笔记仍在 IDB，确实属于当前身份的内容会由新的保存 / 明确迁移重新入队。
			if (!item.uid) {
				removeIfSame(item)
				continue
			}

			// 换账号后，旧账号的待推送内容保留在队列里，等原账号登录再继续
			if (!user.cloud || !user.id || item.uid !== user.id) {
				continue
			}

			// 旧版本可能已经把 n1 / n3 这类短 ID 入队；直接清掉，避免继续弹云端错误
			if (!CLOUD_NOTE_ID_PATTERN.test(String(item.id))) {
				removeIfSame(item)
				continue
			}

			if ((item.type || 'save') === 'delete') {
				const result = await flushDelete(item)
				if (result === 'stop') {
					failed = true
					break
				}
				pushed += 1
				continue
			}

			const local = handlers.getNote ? handlers.getNote(item.id) : null
			if (!local) {
				removeIfSame(item)
				continue
			}

			// 入队之后本地又改过：用最新内容替换当前条目
			if (Number(local.updatedAt) > Number(item.updatedAt)) {
				enqueue(local)
				continue
			}

			let remote = null
			try {
				remote =
					item.baseVersion > 0
						? await cloudUpdateNote(item.id, item.payload, item.baseVersion)
						: await cloudCreateNote(item.payload)

				// 请求期间退出 / 切换账号：不要把这批内容回写到当前身份下
				if (!user.cloud || !user.id || user.id !== item.uid) {
					continue
				}

				// 等待网络期间可能有更新的保存；有就不回写旧正文，只合并云端元信息后再排队
				const latest = handlers.getNote ? handlers.getNote(item.id) : null

				if (latest && Number(latest.updatedAt) > Number(item.updatedAt)) {
					if (handlers.applyCloudMeta) await handlers.applyCloudMeta(remote, item.id)
					const refreshed = handlers.getNote ? handlers.getNote(item.id) : latest
					enqueue(refreshed || latest)
					removeIfSame(item)
					scheduleFlush(200)
					continue
				}

				// 云端已成功，但本地回写可能失败。只有回写成功后才移除队列并计入 pushed，
				// 否则保留条目重试；重试时用服务端版本走 update，避免重复 create。
				if (handlers.applyCloudNote) await handlers.applyCloudNote(remote, item.id)
				removeIfSame(item)
				pushed += 1
			} catch (error) {
				// create / update 已经在服务端成功、只是本地回写失败：
				// 记住服务端版本，下一次重试走 update（create 本身也由服务端幂等兜底）。
				if (remote) rememberRemoteVersion(item, remote, local)
				const handled = await handlePushError(error, item, local)
				if (handled === 'stop') {
					failed = true
					break
				}
			}
		}
	} finally {
		// 无论 handler 是否抛错，都必须复位，避免 UI 永久显示「同步中」
		syncState.syncing = false
		syncPendingState()
		if (failed) syncState.lastError = syncState.lastError || '部分笔记未能同步，稍后重试'
	}

	if (!failed && !queue.length) syncState.lastSyncedAt = Date.now()

	const result = { ok: !failed, pushed, pending: queue.length }
	if (failed) result.reason = syncState.lastError || 'flush-failed'
	return result
}

/** 远端已成功但本地回写失败时，把服务端版本写进队列，重试走 update 而不是再 create。 */
function rememberRemoteVersion(item, remote, local) {
	const version = Number(remote?.cloudVersion) || 0
	if (!version) return
	const index = queue.findIndex(entry => entry.id === item.id && (entry.type || 'save') === 'save')
	if (index < 0) return

	queue[index] = {
		...queue[index],
		baseVersion: version,
		payload: toCloudPayload(local),
		attempts: 0
	}
	persistQueue()
}

async function flushDelete(item) {
	try {
		await cloudRemoveNote(item.id)
		removeIfSame(item)
		clearTombstone(item.id)
		return 'continue'
	} catch (error) {
		const code = error?.code || 'CLOUD_ERROR'

		// 云端已经没有这条：删除目的已达成
		if (code === 'NOT_FOUND') {
			removeIfSame(item)
			clearTombstone(item.id)
			return 'continue'
		}

		if (code === 'FORBIDDEN' || code === 'ID_CONFLICT') {
			removeIfSame(item)
			clearTombstone(item.id)
			syncState.lastError = error.message
			notify('没有权限删除云端笔记')
			return 'continue'
		}

		if (
			code === 'TOKEN_INVALID' ||
			code === 'TOKEN_EXPIRED' ||
			code === 'NO_SESSION' ||
			code === 'ACCOUNT_NOT_FOUND'
		) {
			syncState.lastError = '云端登录已失效，请重新登录'
			notify('云端登录已失效，请重新登录')
			return 'stop'
		}

		// 网络 / 未部署 / 数据库错误：保留删除队列与 tombstone，下次再试
		syncState.lastError = error?.message || '云端删除失败，稍后重试'
		return 'stop'
	}
}

async function handlePushError(error, item, local) {
	const code = error?.code || 'CLOUD_ERROR'

	if (code === 'VERSION_CONFLICT') {
		const remoteDoc = error.detail?.note
		const remote = fromCloudNote(remoteDoc)
		const attempts = (Number(item.attempts) || 0) + 1
		const index = queue.findIndex(entry => entry.id === item.id)

		// 云端时间更新（另一台设备刚改过）：直接采用远端，不覆盖
		if (remote && Number(remote.updatedAt) > Number(local.updatedAt)) {
			// 先应用远端元信息，成功后才移除队列；回写失败时保留条目重试。
			if (handlers.applyCloudNote) await handlers.applyCloudNote(remoteDoc, item.id)
			removeIfSame(item)
			notify('云端有更新的版本，已载入远端内容')
			return 'continue'
		}

		if (attempts <= MAX_ATTEMPTS && index >= 0) {
			// 用服务端最新版本号再试一次；保留 attempts，避免无限重试
			queue[index] = {
				...queue[index],
				baseVersion: Number(remote?.cloudVersion) || 0,
				payload: toCloudPayload(local),
				attempts
			}
			persistQueue()
			scheduleFlush(200)
			return 'continue'
		}

		// 多次冲突后远端获胜，避免本地反复覆盖；回写成功后才移除队列。
		if (remoteDoc && handlers.applyCloudNote) await handlers.applyCloudNote(remoteDoc, item.id)
		removeIfSame(item)
		notify('云端有更新，已载入远端版本')
		return 'continue'
	}

	if (code === 'NOT_FOUND') {
		// 禁止用旧 ID 重建另一台设备已删除的笔记；本机修改另存私有副本。
		removeIfSame(item)
		if (handlers.remoteMissing) await handlers.remoteMissing(local)
		return 'continue'
	}

	if (code === 'FORBIDDEN' || code === 'ID_CONFLICT') {
		removeIfSame(item)
		syncState.lastError = error.message
		return 'continue'
	}

	// 数据本身超限 / 不合法：重试也不会成功，丢弃队列但保留本机内容
	if (code === 'CONTENT_TOO_LONG' || code === 'FIELD_TOO_LONG' || code === 'INVALID_PARAM') {
		removeIfSame(item)
		syncState.lastError = error.message
		notify(error.message)
		return 'continue'
	}

	if (
		code === 'TOKEN_INVALID' ||
		code === 'TOKEN_EXPIRED' ||
		code === 'NO_SESSION' ||
		code === 'ACCOUNT_NOT_FOUND'
	) {
		syncState.lastError = '云端登录已失效，请重新登录'
		notify('云端登录已失效，请重新登录')
		return 'stop'
	}

	// 网络 / 未部署 / 数据库错误：保留队列，等下次启动或保存再试
	syncState.lastError = error?.message || '云端同步失败，稍后重试'
	return 'stop'
}

function notify(message) {
	if (handlers.notify) handlers.notify(message)
}

syncPendingState()
