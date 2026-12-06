/**
 * 本地优先 + 云端同步。
 *
 * 写入顺序：IndexedDB 先落库 → 入 outbox → 后台按顺序推送。
 * - 未登录 / 未部署云函数：push 直接跳过，本地功能不受影响。
 * - 断网：outbox 留在 localStorage，下次启动或下一次保存继续推。
 * - localStorage 写失败（配额 / 存储损坏）：条目保留在内存队列继续重试，
 *   push 如实返回 persisted:false，绝不把「只在内存」当成已持久化；
 *   持久化失败不抛错、不阻断本地笔记的正常读写。
 * - 队列满时拒绝新 save，不淘汰任何旧 save/delete；同 uid+id 的更新可原位替换。
 *   删除意图允许临时超过容量。被拒绝的新内容仍在 IDB，容量释放后可重试。
 * - 冲突：update 带 baseVersion；远端时间更晚则采用远端，本地更晚才用新版本号重试（最多 2 次）。
 *
 * sync.js 不直接 import notesStore（避免循环依赖），
 * 由 notesStore 注册 getNote / applyCloudNote 两个回调。
 */

import { reactive } from 'vue'
import {
	cloudCreateNote,
	cloudRemoveNote,
	cloudPurgeDeletedNoteFiles,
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
const BLOCKED_KEY = 'zhixu:sync-blocked:v1'
const MAX_QUEUE = 100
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
	lastSyncedAt: 0,
	// 本机存储写入失败时的用户可读原因；写入恢复成功后清空。空字符串 = 持久化正常。
	persistError: '',
	// 兼容字段：因容量被拒绝、尚未重新排队的 uid+id 数量；不会淘汰旧条目。
	dropped: 0
})

let queueReadSucceeded = false
let queue = readQueue()
let queuePersisted = queueReadSucceeded
const durableEntries = new Map(queue.map(item => [entryKey(item), entryFingerprint(item)]))
let tombstones = readTombstones()
let flushPromise = null
let flushTimer = null
const invalidNotified = new Set()

// 持久化失败 / 容量拒绝时的状态标记：
// - tombstoneDirty：删除标记没能写进 localStorage，等下一次持久化成功后补写；
// - droppedSinceSync：容量拒绝记录（uid+id → updatedAt），恢复排队后才销账。
let tombstoneDirty = false
let persistNotification = ''
const droppedSinceSync = readBlockedSaves()
for (const item of queue) {
	if (item.type === 'delete' && !tombstones.has(item.id)) { tombstones.add(item.id); tombstoneDirty = true }
}

const uidOf = value => String(value == null ? '' : value)

function blockedKey(uid, id) { return JSON.stringify([String(uid || ''), String(id || '')]) }
function entryKey(item) { return JSON.stringify([String(item?.uid || ''), String(item?.id || ''), item?.type || 'save']) }
function entryFingerprint(item) { try { return JSON.stringify(item) } catch { return '' } }
function itemIsPersisted(item) {
	const fingerprint = entryFingerprint(item)
	if (!fingerprint || durableEntries.get(entryKey(item)) !== fingerprint) return false
	try {
		const storage = getStorage()
		if (!storage) return false
		const stored = JSON.parse(storage.getItem(QUEUE_KEY) || 'null')
		return Array.isArray(stored) && stored.some(entry => entryKey(entry) === entryKey(item) && entryFingerprint(entry) === fingerprint)
	} catch { return false }
}

function readBlockedSaves() {
	try {
		const raw = getStorage()?.getItem(BLOCKED_KEY)
		const entries = raw ? JSON.parse(raw) : []
		return new Map(Array.isArray(entries) ? entries.filter(item => item && typeof item.uid === 'string' && typeof item.id === 'string')
			.map(item => [blockedKey(item.uid, item.id), { uid: item.uid, id: item.id, updatedAt: Number(item.updatedAt) || 0 }]) : [])
	} catch { return new Map() }
}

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
		const queued = enqueue(note)
		scheduleFlush()

		// 「入队成功」只代表进入了内存待同步队列；localStorage 写失败时必须如实
		// 报 failed 并保留内存条目继续重试，绝不把「只在内存」当成已持久化成功。
		if (!queued.inQueue) {
			return {
				ok: false,
				queued: false,
				persisted: false,
				reason: 'queue-full',
				dropped: queued.dropped
			}
		}
		if (!queued.persisted) {
			return {
				ok: false,
				queued: true,
				persisted: false,
				reason: 'persist-failed',
				dropped: queued.dropped
			}
		}

		return { ok: true, queued: true, persisted: true, dropped: queued.dropped }
	},

	/**
	 * 删除笔记：本地删完后调用。
	 * cloud 为 true 时写 tombstone 并排队云端删除；否则只清掉同 id 的待推送保存。
	 */
	async remove(id, { cloud = true, uid: requestedUid = user.id } = {}) {
		if (!id) return { ok: false, reason: 'missing-id' }

		const noteId = String(id)
		// The note layer captures this owner before awaiting its local delete. A later
		// account switch must not attribute the old account's deletion to the new one.
		const uid = uidOf(requestedUid)

		// 只清当前账号的同 id 条目：换号后，其他账号的待推送内容不能被顺手丢掉。
		const hadSave = queue.some(
			item => item && item.id === noteId && (item.type || 'save') === 'save' && uidOf(item.uid) === uid
		)
		queue = queue.filter(item => !(item && item.id === noteId && uidOf(item.uid) === uid))

		if (cloud) {
			markTombstone(noteId)
			queue.unshift({
				type: 'delete',
				id: noteId,
				uid,
				queuedAt: Date.now(),
				attempts: 0
			})
		} else {
			clearTombstone(noteId)
		}

		// 当前账号已改为删除意图，不再等待同 uid+id 的新保存排队。
		if (droppedSinceSync.delete(blockedKey(uid, noteId))) syncDroppedState()

		const persisted = persistQueue()
		if (cloud && canSync()) scheduleFlush()

		return { ok: true, queued: Boolean(cloud), discardedSave: hadSave, persisted }
	},

	/** 只丢弃当前账号某个 id 的待推送条目（本机笔记 / 迁移副本撤销时用） */
	discard(id) {
		const noteId = String(id || '')
		if (!noteId) return { ok: true, persisted: persistQueue(), removed: 0 }

		const uid = uidOf(user.id)
		const before = queue.length
		queue = queue.filter(item => !(item && item.id === noteId && uidOf(item.uid) === uid))
		const removed = before - queue.length

		if (droppedSinceSync.delete(blockedKey(uid, noteId))) syncDroppedState()

		return { ok: true, persisted: persistQueue(), removed }
	},

	/**
	 * 按当前账号 + note id 查询真实 outbox，供迁移页判断「是否仍在等待同步」。
	 * 只读；不根据旧笔记快照推断状态。删除 / 永久失败出队后会如实返回 queued:false。
	 */
	pendingFor(id, uid = user.id) {
		// 读取响应式依赖：队列变化时驱动迁移页 computed 重新计算。
		void syncState.pendingIds
		void syncState.persistError
		const noteId = String(id || '')
		const owner = String(uid || '')
		if (!noteId) return { queued: false, persisted: false }

		const item = queue.find(
			entry =>
				entry &&
				entry.id === noteId &&
				(entry.type || 'save') === 'save' &&
				uidOf(entry.uid) === owner
		)
		if (!item) return { queued: false, persisted: false }

		return {
			queued: true,
			persisted: itemIsPersisted(item),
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
		const uid = uidOf(user.id)
		queue = queue.filter(item => uidOf(item.uid) !== uid)
		for (const [key, item] of droppedSinceSync) if (item.uid === uid) droppedSinceSync.delete(key)
		syncDroppedState()
		return { ok: true, persisted: persistQueue() }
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
		queueReadSucceeded = true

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
	if (!storage) { tombstoneDirty = true; warnPersistFailure('删除标记'); return false }

	try {
		const list = Array.from(tombstones)
		if (!list.length) storage.removeItem(TOMBSTONE_KEY)
		else storage.setItem(TOMBSTONE_KEY, JSON.stringify(list))
		const actual = storage.getItem(TOMBSTONE_KEY)
		if (list.length ? actual !== JSON.stringify(list) : actual != null) throw new Error('删除标记未实际写入')
		tombstoneDirty = false
		return true
	} catch (error) {
		// 删除标记写失败：内存里仍然生效（isNoteDeleted 照常拦截），
		// 标记 dirty 后由下一次成功的 persistQueue 补写；不抛错、不阻断本地使用。
		tombstoneDirty = true
		console.warn('[sync] 保存删除标记失败', error)
		warnPersistFailure('删除标记')
		return false
	}
}

/** 持久化失败的统一出口：设置 persistError 并避免同一原因连续刷提示。 */
function warnPersistFailure(what) {
	const message = `本机存储写入失败，${what}暂时只保留在内存中；请勿关闭页面，后续同步会重试`
	syncState.persistError = message
	if (handlers.notify && persistNotification !== message) {
		notify(message)
		persistNotification = message
	}
}

function markTombstone(id) {
	const value = String(id || '')
	if (!value) return

	tombstones.add(value)
	persistTombstones()
}

function clearTombstone(id) {
	if (queue.some(item => item && item.id === String(id || '') && item.type === 'delete')) return
	tombstones.delete(String(id || ''))
	persistTombstones()
}

/** 合并云端笔记时跳过尚未完成云端删除的 id，避免删掉又冒出来 */
export function isNoteDeleted(id) {
	return tombstones.has(String(id || ''))
}

/**
 * 把内存队列写进 localStorage。
 * 返回 true = 已持久化；false = 写失败（配额 / 存储损坏），内存队列保留待重试。
 * 任何情况下不抛错：持久化失败不能阻断本地笔记的正常读写。
 */
function persistQueue() {
	const storage = getStorage()
	let persisted = false, blockedPersisted = false
	try {
		if (!storage) throw new Error('当前环境没有可用的 localStorage')
		const encoded = JSON.stringify(queue)
		if (!queue.length) storage.removeItem(QUEUE_KEY)
		else storage.setItem(QUEUE_KEY, encoded)
		const actual = storage.getItem(QUEUE_KEY)
		if (queue.length ? actual !== encoded : actual != null) throw new Error('待同步队列未实际写入')
		durableEntries.clear()
		for (const item of queue) durableEntries.set(entryKey(item), entryFingerprint(item))
		persisted = true
	} catch (error) {
		console.warn('[sync] 保存待同步队列失败', error)
	}
	queuePersisted = persisted
	try {
		if (!storage) throw new Error('当前环境没有可用的 localStorage')
		const blocked = JSON.stringify([...droppedSinceSync.values()])
		if (droppedSinceSync.size) storage.setItem(BLOCKED_KEY, blocked)
		else storage.removeItem(BLOCKED_KEY)
		const actual = storage.getItem(BLOCKED_KEY)
		if (droppedSinceSync.size ? actual !== blocked : actual != null) throw new Error('容量阻塞记录未实际写入')
		blockedPersisted = true
	} catch (error) {
		if (persisted) warnPersistFailure('容量阻塞记录')
	}
	if (tombstoneDirty) persistTombstones()
	if (persisted && blockedPersisted && !tombstoneDirty) { syncState.persistError = ''; persistNotification = '' }
	else if (!persisted) warnPersistFailure('待同步队列')
	syncPendingState()
	return persisted && blockedPersisted && !tombstoneDirty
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

/** 容量拒绝记录按 uid+id 计数；旧字段 dropped 保留兼容。 */
function syncDroppedState() {
	syncState.dropped = droppedSinceSync.size
}

/** 被拒绝的新保存可靠入队后，仅为同 uid+id 销账。 */
function noteDroppedRequeued(item) {
	const key = blockedKey(item?.uid, item?.id)
	if (!key || !droppedSinceSync.has(key)) return false

	if ((Number(item.updatedAt) || 0) >= (Number(droppedSinceSync.get(key)?.updatedAt) || 0)) {
		droppedSinceSync.delete(key)
		syncDroppedState()
		return true
	}
	return false
}

function enqueue(note) {
	if (!note || !note.id) return { inQueue: false, persisted: true, dropped: 0 }

	// demo 数据与别人的笔记不进队列
	if (note.ownerId === 'demo-other') return { inQueue: false, persisted: true, dropped: 0 }

	const item = {
		type: 'save',
		id: String(note.id),
		uid: user.id,
		updatedAt: Number(note.updatedAt) || Date.now(),
		baseVersion: Number(note.cloudVersion) || 0,
		attempts: 0,
		payload: toCloudPayload(note)
	}

	// 去重按 uid + id：换号后，其他账号的同 id 条目不能被覆盖或清掉。
	const index = queue.findIndex(
		entry => entry && entry.id === item.id && uidOf(entry.uid) === uidOf(item.uid)
	)
	if (index < 0 && queue.length >= MAX_QUEUE) {
		const key = blockedKey(item.uid, item.id)
		const previous = droppedSinceSync.get(key)
		droppedSinceSync.set(key, { uid: uidOf(item.uid), id: item.id, updatedAt: Math.max(Number(previous?.updatedAt) || 0, item.updatedAt) })
		syncDroppedState()
		syncState.lastError = `待同步队列已满（上限 ${MAX_QUEUE} 条），本次新保存未排队；内容仍在本机，请同步释放容量后重试`
		if (!previous) notify(syncState.lastError)
		persistQueue()
		return { inQueue: false, persisted: false, dropped: droppedSinceSync.size }
	}
	if (index >= 0) queue.splice(index, 1, item)
	else queue.push(item)
	// 只解除当前保存对应的删除标记；其他账号的同 ID 删除意图仍保留。
	if (tombstones.has(item.id) && !queue.some(entry => entry.id === item.id && entry.type === 'delete')) {
		tombstones.delete(item.id)
		persistTombstones()
	}

	// 入内存不等于可靠排队；确认落盘后才解除此前的容量阻塞。
	let persisted = persistQueue()
	if (persisted && noteDroppedRequeued(item)) persisted = persistQueue()

	return { inQueue: true, persisted, dropped: droppedSinceSync.size }
}

/**
 * 只移除「同一账号、同一类型且同一份或更旧」的条目，避免把推送期间新入队的更新 / 删除删掉。
 * 旧版本队列里没有 uid 的条目只能匹配同样没有 uid 的条目，不能挤掉新账号的记录。
 */
function removeIfSame(item) {
	const noteId = String((item && item.id) || '')
	const itemType = (item && item.type) || 'save'
	const itemUid = uidOf(item && item.uid)

	const index = queue.findIndex(
		entry =>
			entry &&
			entry.id === noteId &&
			(entry.type || 'save') === itemType &&
			uidOf(entry.uid) === itemUid
	)
	if (index < 0) return

	const current = queue[index]

	if (itemType === 'delete' || Number(current.updatedAt) <= Number(item.updatedAt)) {
		queue.splice(index, 1)
		persistQueue()
	}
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
	if (!queue.length) {
		const persisted = persistQueue()
		const blocked = [...droppedSinceSync.values()].some(item => item.uid === uidOf(user.id))
		return { ok: persisted && !blocked, pushed: 0, pending: 0, persisted, dropped: droppedSinceSync.size,
			...(!persisted ? { reason: 'persist-failed' } : blocked ? { reason: 'queue-full' } : {}) }
	}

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
	let persisted = false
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
				if (result === 'deferred') { failed = true; continue }
				if (result === 'superseded') continue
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
				noteDroppedRequeued(item)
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
		persisted = persistQueue()
		if (!persisted) { failed = true; syncState.lastError = syncState.persistError || '待同步队列尚未可靠保存' }
		// 永久拒绝虽然会出队，但不能因此宣称成功完成了同步。
		if (syncState.lastError) failed = true
		if (failed) syncState.lastError = syncState.lastError || '部分笔记未能同步，稍后重试'
		// 推完已接纳条目后，仍保留未能排队的新保存提示。
		if (!failed && droppedSinceSync.size) {
			syncState.lastError =
				syncState.lastError ||
				`队列容量阻塞，${droppedSinceSync.size} 条新保存尚未排队；内容仍在本机，请释放容量后重试`
		}
	}

	// 任一容量阻塞或持久化失败都不能推进全局「上次完成同步」时间。
	if (!failed && persisted && queuePersisted && !queue.length && !droppedSinceSync.size) syncState.lastSyncedAt = Date.now()

	const blocked = [...droppedSinceSync.values()].some(item => item.uid === uidOf(user.id))
	const result = { ok: !failed && !blocked, pushed, pending: queue.length, persisted, dropped: droppedSinceSync.size }
	if (failed) result.reason = syncState.lastError || 'flush-failed'
	else if (blocked) result.reason = 'queue-full'
	return result
}

/** 远端已成功但本地回写失败时，把服务端版本写进队列，重试走 update 而不是再 create。 */
function rememberRemoteVersion(item, remote, local) {
	const version = Number(remote?.cloudVersion) || 0
	if (!version) return
	const index = queue.findIndex(
		entry =>
			entry &&
			entry.id === item.id &&
			(entry.type || 'save') === 'save' &&
			uidOf(entry.uid) === uidOf(item.uid)
	)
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
	let active = item
	try {
		if (item.cleanupPhase !== 'files') {
			try { await cloudRemoveNote(item.id) } catch (error) {
				if (error?.code !== 'NOT_FOUND') throw error
			}
			if (!user.cloud || user.id !== item.uid) return 'stop'
			const index = queue.indexOf(item)
			if (index < 0) return 'superseded'
			active = { ...item, cleanupPhase: 'files' }
			queue[index] = active
			persistQueue()
		}
		let cleanup
		try {
			cleanup = await cloudPurgeDeletedNoteFiles(active.id)
		} catch (error) {
			if (!user.cloud || user.id !== active.uid || error?.code === 'SESSION_CHANGED') return 'stop'
			if (!queue.includes(active)) return 'superseded'
			if (['TOKEN_INVALID', 'TOKEN_EXPIRED', 'NO_SESSION', 'ACCOUNT_NOT_FOUND'].includes(error?.code)) throw error
			syncState.lastError = ['CLOUD_NOT_DEPLOYED', 'STORAGE_NOT_CONFIGURED', 'CLOUD_UNAVAILABLE'].includes(error?.code)
				? '笔记已从云端删除，附件清理服务尚未启用；清理任务已保留'
				: '笔记已从云端删除，附件清理暂未完成；任务已保留，请稍后同步重试'
			return 'deferred'
		}
		if (!user.cloud || user.id !== active.uid) return 'stop'
		if (!queue.includes(active)) return 'superseded'
		if (cleanup.aborted || cleanup.pending > 0 || cleanup.hasMore) {
			syncState.lastError = cleanup.aborted
				? '目标笔记已重新出现，附件清理已停止；请重新同步确认'
				: '笔记已从云端删除，附件仍在分批清理；请稍后同步重试'
			return 'deferred'
		}
		removeIfSame(active)
		if (!queue.some(entry => entry.id === active.id && entry.type === 'delete')) clearTombstone(active.id)
		return 'continue'
	} catch (error) {
		const code = error?.code || 'CLOUD_ERROR'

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
		const index = queue.findIndex(
			entry =>
				entry &&
				entry.id === item.id &&
				(entry.type || 'save') === 'save' &&
				uidOf(entry.uid) === uidOf(item.uid)
		)

		// 云端时间更新（另一台设备刚改过）：直接采用远端，不覆盖
		if (remote && Number(remote.updatedAt) > Number(local.updatedAt)) {
			// 先应用远端元信息，成功后才移除队列；回写失败时保留条目重试。
			if (handlers.applyCloudNote) await handlers.applyCloudNote(remoteDoc, item.id)
			noteDroppedRequeued(item)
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
		noteDroppedRequeued(item)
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
	try { if (handlers.notify) handlers.notify(message) }
	catch (error) { console.warn('[sync] 状态提示失败', error) }
}

syncPendingState()
syncDroppedState()
if (!queueReadSucceeded) warnPersistFailure('待同步队列')
