/**
 * 本机回收站：删除笔记前留一份完整快照，按账号隔离。
 *
 * 设计取舍：
 * - 只用 idb 已有的 meta 表（getMeta / setMeta），一个账号一个 key：
 *   `zhixu:trash:v1:<scope>`，scope = `cloud:<uid>` / `local:<id>` / `local:guest`。
 *   别人的快照天然在别的 key 里；读取时再按 ownerId 过滤一次，
 *   即使存储被手工篡改也不会把别人的正文读出来。
 * - 快照保留正文 / 附件 / 未来的 cards 字段：附件与卡片走 JSON 深拷贝，
 *   既保证 Vue 响应式 Proxy 能进 IDB，也让快照与当前笔记彻底脱钩。
 * - 30 天保留期与 50 条上限只在「写」的时候清理；listTrash 只过滤过期项、不写库，
 *   看一眼回收站不会因为存储故障报错。
 * - 所有操作串行执行，避免同账号连续删两条时后一次读到老列表把前一次覆盖掉。
 * - 写完立刻回读校验：setMeta 静默失败（配额满 / 隐私模式 / 事务中止）时抛错，
 *   调用方不能假装「已删除」。快照没落库，删除入口就必须中止删除。
 * - 只碰本机，不调用任何云端删除；云端删除仍由 notesStore 的 outbox 负责。
 * - 恢复一律作为「新 ID 的副本」写回：清 cloudVersion、synced false、published false，
 *   避免把已经撤回的公开内容又自动公开出去。只有 saveNote 成功才移除回收站项。
 */

import { getMeta, setMeta } from './idb.js'
import { normalizeTitle, summaryFromContent } from './format.js'

export const TRASH_KEY_PREFIX = 'zhixu:trash:v1:'
export const TRASH_RETENTION_DAYS = 30
export const TRASH_LIMIT = 50

const DAY_MS = 86400000
const TITLE_MAX = 120

// 存储接缝：默认用 idb 的 meta 表；测试可以注入替身验证「写入静默失败」。
let storage = { get: getMeta, set: setMeta }

/** 同一账号上的操作串行，失败照样抛给调用方 */
let chain = Promise.resolve()

function serialize(task) {
	const run = chain.then(task, task)
	chain = run.catch(() => {})
	return run
}

function fail(code, message) {
	const error = new Error(message)
	error.code = code
	return error
}

function safeText(value) {
	if (typeof value === 'string') return value
	if (value === null || value === undefined) return ''
	if (typeof value === 'number' || typeof value === 'boolean') return String(value)
	return ''
}

/** Vue 响应式 Proxy / 未来的嵌套字段都不能直接进 IDB，统一转普通 JSON 值 */
function plainClone(value, fallback = []) {
	try {
		const cloned = JSON.parse(JSON.stringify(value ?? null))
		return Array.isArray(cloned) ? cloned : fallback
	} catch (error) {
		console.warn('[recycleBin] 快照字段无法序列化，已按空列表处理', error)
		return fallback
	}
}

/**
 * 账号作用域。云端账号拿不到 uid 时返回空串：
 * 这种状态下无法保证隔离，宁可拒绝写入，也不能把快照落进一个共享 key。
 */
export function trashScope(identity) {
	const current = identity || {}
	const id = safeText(current.id).trim()

	if (current.cloud) return current.loggedIn === false || !id ? '' : `cloud:${id}`

	return id ? `local:${id}` : 'local:guest'
}

function requireScope(identity) {
	const scope = trashScope(identity)
	if (!scope) throw fail('invalid-identity', '无法确定当前账号，回收站操作已取消')

	return scope
}

function keyFor(scope) {
	return TRASH_KEY_PREFIX + encodeURIComponent(scope)
}

/** 与 permissions.canEditNote 同语义：别人的笔记不能塞进我的回收站 */
function canTrashNote(note, identity) {
	const owner = safeText(note?.ownerId) || 'local'
	if (owner === 'demo-other') return false
	if (owner === 'local') return true

	const current = identity || {}

	return current.loggedIn !== false && Boolean(safeText(current.id)) && owner === safeText(current.id)
}

/** 读取过滤：即使别人的 ownerId 混进了我的 key，也不返回内容 */
function canSeeEntry(entry, identity) {
	if (entry.ownerId === 'demo-other') return false
	if (entry.ownerId === 'local') return true

	const id = safeText((identity || {}).id).trim()

	return Boolean(id) && entry.ownerId === id
}

function isFresh(entry, now) {
	return Number(entry.expiresAt) > now
}

function normalizeEntry(raw, scope) {
	if (!raw || typeof raw !== 'object') return null

	const id = safeText(raw.id)
	const noteId = safeText(raw.noteId)
	const trashedAt = Number(raw.trashedAt)
	if (!id || !noteId || !Number.isFinite(trashedAt) || trashedAt <= 0) return null
	if (safeText(raw.scope) && safeText(raw.scope) !== scope) return null

	const content = safeText(raw.content)

	return {
		id,
		noteId,
		ownerId: safeText(raw.ownerId) || 'local',
		scope,
		title: normalizeTitle(raw.title).slice(0, TITLE_MAX),
		summary: safeText(raw.summary) || summaryFromContent(content),
		content,
		category: safeText(raw.category) || '未分类',
		tags: Array.isArray(raw.tags) ? raw.tags.map(safeText).filter(Boolean).slice(0, 32) : [],
		attachments: plainClone(raw.attachments),
		cards: plainClone(raw.cards),
		color: safeText(raw.color),
		author: safeText(raw.author) || '我',
		createdAt: Number(raw.createdAt) || 0,
		updatedAt: Number(raw.updatedAt) || 0,
		trashedAt,
		expiresAt: Number(raw.expiresAt) || trashedAt + TRASH_RETENTION_DAYS * DAY_MS,
		wasPublished: Boolean(raw.wasPublished ?? raw.published),
		hadCloudCopy: Boolean(raw.hadCloudCopy)
	}
}

async function readEntries(scope) {
	const raw = await storage.get(keyFor(scope))

	return Array.isArray(raw)
		? raw.map(entry => normalizeEntry(entry, scope)).filter(Boolean)
		: []
}

/** 30 天过期 + 50 条上限，新的排前面 */
function prune(entries, now = Date.now()) {
	return entries
		.filter(entry => isFresh(entry, now))
		.sort((a, b) => b.trashedAt - a.trashedAt)
		.slice(0, TRASH_LIMIT)
}

/**
 * 写入并回读校验。
 * 失败必须抛出去：调用方（删除入口）据此决定要不要真的删笔记。
 */
async function writeEntries(scope, entries) {
	const key = keyFor(scope)

	try {
		await storage.set(key, entries)
	} catch (error) {
		throw fail('storage-unavailable', `回收站写入失败：${error?.message || '本机存储不可用'}`)
	}

	let saved
	try {
		saved = await storage.get(key)
	} catch (error) {
		saved = undefined
	}

	const expected = entries.map(entry => entry.id).join('|')
	const actual = (Array.isArray(saved) ? saved : []).map(entry => safeText(entry?.id)).join('|')

	if (actual !== expected) {
		throw fail(
			'storage-unavailable',
			'回收站写入没有生效，可能是浏览器清理了站点数据或本机存储已写满'
		)
	}

	return entries
}

function createTrashId(now) {
	return `t_${now.toString(36)}_${Math.random().toString(36).slice(2, 10)}`
}

function buildEntry(note, identity, scope, now = Date.now()) {
	const noteId = safeText(note?.id)
	if (!noteId) throw fail('invalid-note', '这条笔记缺少 ID，回收快照未保存')

	const ownerId = safeText(note.ownerId) || 'local'
	if (!canTrashNote(note, identity)) {
		throw fail('forbidden', '当前账号没有这条笔记的删除权限，回收快照未保存')
	}

	const content = safeText(note.content)

	return {
		id: createTrashId(now),
		noteId,
		ownerId,
		scope,
		title: normalizeTitle(note.title).slice(0, TITLE_MAX),
		summary: safeText(note.summary) || summaryFromContent(content),
		content,
		category: safeText(note.category) || '未分类',
		tags: Array.isArray(note.tags) ? note.tags.map(safeText).filter(Boolean).slice(0, 32) : [],
		attachments: plainClone(note.attachments),
		cards: plainClone(note.cards),
		color: safeText(note.color),
		author: safeText(note.author) || '我',
		createdAt: Number(note.createdAt) || 0,
		updatedAt: Number(note.updatedAt) || 0,
		trashedAt: now,
		expiresAt: now + TRASH_RETENTION_DAYS * DAY_MS,
		// 只作展示：恢复时永远不自动重新公开
		wasPublished: Boolean(note.published),
		hadCloudCopy: Number(note.cloudVersion) > 0 || (ownerId !== 'local' && ownerId !== 'demo-other')
	}
}

/** 内部删除：restoreTrash 已经在链上，不能再调用被 serialize 包过的公开方法 */
async function dropEntry(scope, identity, id) {
	const entries = await readEntries(scope)
	const target = entries.find(entry => entry.id === safeText(id))
	if (!target || !canSeeEntry(target, identity)) return false

	await writeEntries(scope, entries.filter(entry => entry.id !== target.id))

	return true
}

/**
 * 保存一条删除快照。
 * 成功返回快照条目；写入失败或权限不足直接抛错 —— 调用方必须中止删除流程。
 */
export function trashNote(note, identity) {
	return serialize(async () => {
		const scope = requireScope(identity)
		const now = Date.now()
		const entry = buildEntry(note, identity, scope, now)
		const kept = prune(await readEntries(scope), now)

		// 同一条笔记只保留最新的一份快照，避免连点删除产生重复条目
		const next = [entry, ...kept.filter(item => item.noteId !== entry.noteId)].slice(0, TRASH_LIMIT)

		await writeEntries(scope, next)

		return { ...entry }
	})
}

/** 当前账号可见、且还在保留期内的快照（只读，不写库） */
export function listTrash(identity) {
	return serialize(async () => {
		const scope = trashScope(identity)
		if (!scope) return []

		const now = Date.now()

		return (await readEntries(scope)).filter(
			entry => canSeeEntry(entry, identity) && isFresh(entry, now)
		)
	})
}

/** 彻底删除一条快照：返回是否真的删掉；写失败抛错 */
export function removeTrash(id, identity) {
	return serialize(async () => {
		const scope = requireScope(identity)

		return dropEntry(scope, identity, id)
	})
}

/** 清空当前账号的回收站，返回清掉的条数；写失败抛错 */
export function clearTrash(identity) {
	return serialize(async () => {
		const scope = requireScope(identity)
		const entries = await readEntries(scope)
		const mine = entries.filter(entry => canSeeEntry(entry, identity))
		if (!mine.length) return 0

		await writeEntries(scope, [])

		return mine.length
	})
}

function createRestoreNoteId() {
	try {
		if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
			return crypto.randomUUID()
		}
	} catch (error) {
		// 继续走时间戳兜底
	}

	return 'n_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8)
}

/**
 * 恢复载荷：新 ID 的本地副本。
 * - cloudVersion 归零、synced false：不让它冒充云端那份文档；
 * - published false：已撤回的公开内容不会因为恢复又被公开出去；
 * - ownerId：云端账号用当前 uid，其余用 'local'。
 */
export function prepareRestore(entry, identity, options = {}) {
	if (!entry || !entry.id) throw fail('invalid-entry', '快照数据不完整，无法恢复')

	const current = identity || {}
	const now = Number(options.now) || Date.now()
	const createId = typeof options.createId === 'function' ? options.createId : createRestoreNoteId

	return {
		id: createId(),
		ownerId:
			current.cloud && current.loggedIn !== false && safeText(current.id)
				? safeText(current.id)
				: 'local',
		title: normalizeTitle(entry.title),
		content: safeText(entry.content),
		summary: safeText(entry.summary) || summaryFromContent(entry.content),
		category: safeText(entry.category) || '未分类',
		tags: Array.isArray(entry.tags) ? entry.tags.map(safeText).filter(Boolean) : [],
		attachments: plainClone(entry.attachments),
		cards: plainClone(entry.cards),
		color: safeText(entry.color),
		author: safeText(entry.author) || '我',
		published: false,
		synced: false,
		cloudVersion: 0,
		createdAt: Number(entry.createdAt) || now,
		updatedAt: now
	}
}

/**
 * 恢复为新笔记。saveNote 由页面从 notesStore 注入，
 * 只有它真的保存成功，才移除回收站条目。
 */
export function restoreTrash(id, identity, deps = {}) {
	return serialize(async () => {
		const saveNote = deps.saveNote
		if (typeof saveNote !== 'function') {
			throw fail('missing-dependency', '恢复需要先接入 notesStore.saveNote')
		}

		const scope = requireScope(identity)
		const now = Date.now()
		const entries = await readEntries(scope)
		const target = entries.find(entry => entry.id === safeText(id))

		if (!target) throw fail('not-found', `快照不存在，或已超过 ${TRASH_RETENTION_DAYS} 天保留期`)
		if (!canSeeEntry(target, identity)) throw fail('forbidden', '这份快照不属于当前账号')
		if (!isFresh(target, now)) throw fail('expired', `快照已超过 ${TRASH_RETENTION_DAYS} 天保留期`)

		// saveNote 抛错时什么都不动，快照继续留在回收站里
		const saved = await saveNote(
			prepareRestore(target, identity, { createId: deps.createId, now })
		)

		if (!saved) throw fail('empty-note', '这条快照没有可恢复的内容，仍保留在回收站')

		let removed = true

		try {
			removed = await dropEntry(scope, identity, target.id)
		} catch (error) {
			// 笔记副本已经落库，只是回收站条目没清掉：不能算恢复失败
			console.warn('[recycleBin] 恢复后清理回收站条目失败', error)
			removed = false
		}

		return { ok: true, note: saved, entry: target, removed }
	})
}

/** 测试接缝：替换 / 还原底层 meta 读写。页面不要调用。 */
export function configureRecycleBinStorage(adapter) {
	const previous = storage

	storage = {
		get: typeof adapter?.get === 'function' ? adapter.get : getMeta,
		set: typeof adapter?.set === 'function' ? adapter.set : setMeta
	}

	return () => {
		storage = previous
	}
}
