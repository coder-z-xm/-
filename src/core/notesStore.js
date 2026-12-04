/**
 * 笔记数据层：内存副本 + IndexedDB 主库 + localStorage 草稿对账。
 *
 * 页面只读这里的 reactive(notes)，写入统一走 saveNote。
 * 这样列表 / 首页 / 详情 / 编辑器共享同一份数据，不会出现各页面各读 demo 数据。
 */

import { reactive, watchEffect } from 'vue'
import { deleteNote as deleteNoteFromIdb, getAllNotes, putNote, isFallbackMode } from './idb.js'
import { readDraft, readAllDrafts, clearDraft } from './draft.js'
import { normalizeTitle, summaryFromContent } from './format.js'
import { isNoteDeleted, registerSyncHandlers, syncAdapter } from './sync.js'
import { cloudGetNote, cloudListMine, cloudListPublic, hasCloudSession, isCloudAvailable } from './cloud.js'
import { CLOUD_NOTE_ID_PATTERN, fromCloudNote, shouldAcceptRemote } from './cloudModel.js'
import { recordNoteVersion } from './noteHistory.js'
import { recordNoteActivity } from './activity.js'
import { normalizeFormulaCards } from './formulaCards.js'
import { ensureUserLoaded, user } from './userStore.js'
import { canEditNote, canReadNote } from './permissions.js'
import { forgetNote } from './socialStore.js'
import { notes as demoNotes } from '../data/demo.js'

const INSTALL_MARKER_KEY = 'zhixu:installed:v1'
const DEFAULT_COLORS = ['#e9efff', '#fff1df', '#e5f5ed', '#f3e8ff', '#ffe7e7']

/** IDB 不能克隆 Vue 响应式 Proxy；附件入参统一转普通对象 */
function cloneAttachments(list) {
	return Array.isArray(list) ? list.map(item => ({ ...item })) : []
}

/** 原始响应式数组；数据层内部使用，页面展示请用 visibleNotes */
export const notes = reactive([])

/**
 * 当前身份可读的笔记（响应式数组，页面可继续用 slice / filter / length）。
 * 退出 / 换账号后，上一账号缓存在本机的私有笔记会从这里消失；
 * 公开笔记与本机笔记（未登录云端时）仍然可见。
 */
export const visibleNotes = reactive([])

watchEffect(() => {
	const next = notes.filter(note => canReadNote(note))
	visibleNotes.splice(0, visibleNotes.length, ...next)
})

export const storeState = reactive({
	ready: false,
	loading: false,
	error: '',
	storage: 'indexeddb',
	warning: '',
	recoveryNotice: '',
	syncMode: syncAdapter.mode,
	cloud: false,
	syncing: false,
	syncError: '',
	lastSyncAt: 0
})

let loadPromise = null

/** 所有写操作串行执行，避免定时器和 flush 同时提交时互相插队 */
let writeChain = Promise.resolve()

export function ensureNotesLoaded() {
	if (!loadPromise) loadPromise = loadNotes()
	return loadPromise
}

async function loadNotes() {
	storeState.loading = true
	storeState.error = ''

	// 草稿恢复要用 canEditNote 判断归属，先把本地身份读出来
	ensureUserLoaded()

	try {
		const installed = hasInstallMarker()
		let list = await getAllNotes()

		if (list.length === 0) {
			if (installed) {
				// localStorage 标记还在，但 IDB 空了：大概率被浏览器清理过。
				// 不静默补示例数据，明确告诉用户「没有找到」。
				storeState.warning =
					'没有找到本地笔记。如果你之前有内容，可能是浏览器清理了站点数据，无法自动恢复。'
				showToast('本地笔记为空，可能被清理，请检查是否有备份')
			} else {
				list = await seedDemoNotes()
				markInstalled()
				showToast('已载入示例笔记；内容仅保存在本机')
			}
		} else {
			markInstalled()
		}

		replaceNotes(list.map(normalizeNote))
		await recoverDrafts()

		storeState.storage = isFallbackMode() ? 'localstorage' : 'indexeddb'

		// 有云端登录态时后台拉取；不阻塞首屏，失败也不影响本地使用
		if (hasCloudSession() && user.cloud) {
			storeState.cloud = true
			setTimeout(() => {
				syncNotesFromCloud().catch(() => {})
			}, 0)
		}
	} catch (error) {
		console.error('[notes] 初始化失败', error)
		storeState.error = error?.message || '本地存储初始化失败'
	} finally {
		storeState.loading = false
		storeState.ready = true
	}
}

function replaceNotes(list) {
	notes.splice(0, notes.length, ...list)
	sortNotes()
}

function sortNotes() {
	notes.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
}

/** 把 demo 数据 / 旧格式统一成当前数据模型 */
function normalizeNote(raw) {
	const content = String(raw.content ?? raw.summary ?? '')
	const updatedAt = Number(raw.updatedAt)
	const id = raw.id || raw._id

	// 旧数据没有 ownerId：n1 / n2 是演示里的别人笔记，其余视为本机笔记
	const ownerId = raw.ownerId || (id === 'n1' || id === 'n2' ? 'demo-other' : 'local')

	return {
		id,
		ownerId,
		title: normalizeTitle(raw.title),
		content,
		summary: raw.summary || summaryFromContent(content),
		category: raw.category || '未分类',
		tags: Array.isArray(raw.tags) ? raw.tags.filter(Boolean) : [],
		attachments: cloneAttachments(raw.attachments),
		cards: normalizeFormulaCards(raw.cards),
		published: Boolean(raw.published ?? raw.shared),
		author: raw.author || '我',
		color: raw.color || DEFAULT_COLORS[0],
		createdAt: Number(raw.createdAt) || updatedAt || Date.now(),
		updatedAt: updatedAt || Date.now(),
		savedAt: Number(raw.savedAt) || updatedAt || Date.now(),
		revision: Number(raw.revision) || 1,
		cloudVersion: Number(raw.cloudVersion) || 0,
		synced: Boolean(raw.synced),
		dirty: false
	}
}

function atDay(hour, minute, daysAgo) {
	const date = new Date()
	date.setDate(date.getDate() - daysAgo)
	date.setHours(hour, minute, 0, 0)
	return date.getTime()
}

function buildSeedNotes() {
	const seedTimes = [atDay(9, 20, 0), atDay(20, 10, 1), atDay(18, 0, 8)]

	return demoNotes.map((note, index) => {
		const updatedAt = seedTimes[index] || Date.now() - index * 86400000
		const content =
			note.content ||
			`${note.summary}\n\n这是一条示例笔记，正文已经保存在浏览器本地。可以回到编辑页继续补充。`

		return {
			id: note._id,
			// n1 / n2 代表共享广场里别人的笔记；n3 是「我」的示例笔记
			ownerId: note._id === 'n3' ? 'local' : 'demo-other',
			title: note.title,
			content,
			summary: note.summary || summaryFromContent(content),
			category: note.category,
			tags: note.tags || [],
			attachments: [],
			published: Boolean(note.shared),
			author: note.author || '我',
			color: note.color || DEFAULT_COLORS[index % DEFAULT_COLORS.length],
			createdAt: updatedAt - 3600000,
			updatedAt,
			revision: 1,
			dirty: false
		}
	})
}

async function seedDemoNotes() {
	const saved = []

	// 逐条写入，保证 revision 从 1 开始；preserveUpdatedAt 保留示例笔记的时间层次。
	for (const seed of buildSeedNotes()) {
		saved.push(await putNote(seed, { preserveUpdatedAt: true }))
	}

	return saved
}

function hasInstallMarker() {
	try {
		return typeof localStorage !== 'undefined' && Boolean(localStorage.getItem(INSTALL_MARKER_KEY))
	} catch (error) {
		return false
	}
}

function markInstalled() {
	try {
		if (typeof localStorage !== 'undefined' && !localStorage.getItem(INSTALL_MARKER_KEY)) {
			localStorage.setItem(INSTALL_MARKER_KEY, String(Date.now()))
		}
	} catch (error) {
		// 隐私模式下写不了，忽略；不影响主流程
	}
}

/**
 * 启动对账。
 *
 * 规则（OJ 代码框级别）：
 * - 草稿和 IDB 内容一致 → 清草稿，不打扰用户。
 * - 草稿更新（时间更新，或基于同一 revision 且内容不同）→ 恢复草稿。
 * - IDB 更新（草稿基于旧 revision，且时间更早）→ IDB 胜出，丢弃草稿。
 */
async function recoverDrafts() {
	const drafts = readAllDrafts()
	let recovered = 0

	for (const draft of drafts) {
		if (!draft || !draft.id) continue

		if (!draft.dirty) {
			clearDraft(draft.id)
			continue
		}

		if (await recoverOne(draft)) recovered += 1
	}

	if (recovered > 0) {
		storeState.recoveryNotice =
			recovered > 1 ? `已恢复 ${recovered} 条上次未保存的草稿` : '已恢复上次未保存的内容'
		showToast(storeState.recoveryNotice)
	}
}

async function recoverOne(draft) {
	const existing = notes.find(note => note.id === draft.id)
	const rawTitle = String(draft.title || '').trim()
	const rawContent = String(draft.content || '').trim()
	const draftHasAttachments = Array.isArray(draft.attachments) && draft.attachments.length > 0
	const draftHasCards = normalizeFormulaCards(draft.cards).length > 0

	// 新笔记且没有文字也没有附件：没有恢复价值
	if (!existing && !rawTitle && !rawContent && !draftHasAttachments && !draftHasCards) {
		clearDraft(draft.id)
		return false
	}

	if (existing && draftMatchesNote(draft, existing)) {
		clearDraft(draft.id)
		return false
	}

	// 没有编辑权的笔记不恢复草稿，避免绕过 UI 改别人的内容；
	// 草稿先保留，等作者登录后下次启动再恢复。
	if (existing && !canEditNote(existing)) return false

	const draftOwnerId =
		draft.ownerId || (draft.id === 'n1' || draft.id === 'n2' ? 'demo-other' : 'local')

	// 没有对应笔记、且草稿声称是别人笔记：不凭空创建
	if (!existing && draftOwnerId === 'demo-other') return false
	if (!existing && (!canEditNote({ ownerId: draftOwnerId }) || draftOwnerId === 'local' && user.cloud)) return false

	const draftNewer = Number(draft.updatedAt || 0) > Number(existing?.updatedAt || 0)
	const sameVersion = Number(draft.baseRevision || 0) >= Number(existing?.revision || 0)

	// 草稿基于旧 revision，且时间也更早：IDB 已经更新，草稿淘汰
	if (existing && !draftNewer && !sameVersion) {
		clearDraft(draft.id)
		return false
	}

	const payload = {
		...(existing || {}),
		id: draft.id,
		ownerId: existing?.ownerId || draftOwnerId,
		title: normalizeTitle(draft.title),
		content: String(draft.content ?? ''),
		summary: summaryFromContent(draft.content || ''),
		category: draft.category || existing?.category || '未分类',
		tags: Array.isArray(draft.tags) ? draft.tags : existing?.tags || [],
		attachments: cloneAttachments(
			Array.isArray(draft.attachments) ? draft.attachments : existing?.attachments
		),
		cards: normalizeFormulaCards(draft.cards || existing?.cards),
		published: Boolean(draft.published),
		author: draft.author || existing?.author || '我',
		color: draft.color || existing?.color || DEFAULT_COLORS[0],
		createdAt: existing?.createdAt || draft.createdAt || Date.now(),
		updatedAt: Number(draft.updatedAt) || Date.now()
	}

	// 保留草稿的内容时间，避免恢复后又被旧快照的提交时间「反超」
	const saved = await putNote(payload, { preserveUpdatedAt: true })
	upsertMemory(saved)
	clearDraft(saved.id)
	return true
}

function draftMatchesNote(draft, note) {
	return (
		normalizeTitle(draft.title) === note.title &&
		String(draft.content ?? '') === String(note.content ?? '') &&
		(draft.category || '') === (note.category || '') &&
		JSON.stringify(draft.tags || []) === JSON.stringify(note.tags || []) &&
		attachmentSignature(draft.attachments) === attachmentSignature(note.attachments) &&
		Boolean(draft.published) === Boolean(note.published)
		&& JSON.stringify(draft.cards || []) === JSON.stringify(note.cards || [])
	)
}

function attachmentSignature(list) {
	if (!Array.isArray(list)) return '[]'

	return JSON.stringify(
		list.map(item => ({
			id: item.id,
			name: item.name,
			size: item.size,
			kind: item.kind
		}))
	)
}

function upsertMemory(saved) {
	const index = notes.findIndex(note => note.id === saved.id)

	if (index >= 0) notes.splice(index, 1, saved)
	else notes.unshift(saved)

	sortNotes()
}

export function getNoteById(id) {
	if (!id) return null
	return notes.find(note => note.id === id) || null
}

/**
 * 保存一条笔记。
 * 调用方可以高频调用；这里用 Promise 链串行化，最终 revision 由 IDB 事务内部决定。
 */
export function saveNote(snapshot) {
	const identity = identityKey()
	const task = writeChain.then(() => {
		if (identityKey() !== identity) throw new Error('账号已切换，草稿已保留，请重新打开笔记')
		return commitNote(snapshot, identity)
	})
	writeChain = task.catch(() => {})
	return task
}

async function commitNote(snapshot, identity) {
	const rawTitle = String(snapshot.title || '').trim()
	const rawContent = String(snapshot.content || '').trim()
	const hasAttachments =
		Array.isArray(snapshot.attachments) && snapshot.attachments.length > 0

	// 没有文字也没有附件才不入库，避免列表里出现空条目
	if (!rawTitle && !rawContent && !hasAttachments && !normalizeFormulaCards(snapshot.cards).length) return null

	// 数据层兜底：即使有页面绕过按钮直接调用 saveNote，也不能改别人的笔记
	const existing = snapshot.id ? notes.find(note => note.id === snapshot.id) : null
	if (existing && !canEditNote(existing)) {
		throw new Error('没有编辑权限')
	}
	if (existing) await recordNoteVersion(existing)
	if (identityKey() !== identity) throw new Error('账号已切换，草稿已保留，请重新打开笔记')

	const payload = {
		...snapshot,
		id: snapshot.id || createNoteId(),
		// 已有笔记的归属和作者不可通过编辑器改写
		ownerId: existing ? existing.ownerId : user.cloud && user.id ? user.id : 'local',
		title: normalizeTitle(snapshot.title),
		content: String(snapshot.content ?? ''),
		summary: summaryFromContent(snapshot.content || snapshot.summary || ''),
		category: snapshot.category || '未分类',
		// 调用方可能直接传响应式 note，tags 还是 Proxy；转成普通字符串数组再进 IDB
		tags: Array.isArray(snapshot.tags) ? snapshot.tags.map(tag => String(tag)) : [],
		attachments: cloneAttachments(snapshot.attachments),
		cards: normalizeFormulaCards(snapshot.cards || existing?.cards),
		published: Boolean(snapshot.published),
		author: existing?.author || snapshot.author || '我',
		color: snapshot.color || DEFAULT_COLORS[0],
		createdAt: existing?.createdAt || snapshot.createdAt || Date.now(),
		// 云端版本必须沿用，否则每次保存都会退化成「新建」，触发 ID 冲突
		cloudVersion: existing?.cloudVersion || Number(snapshot.cloudVersion) || 0,
		synced: false
	}

	const saved = await putNote(payload)
	upsertMemory(saved)
	recordNoteActivity(saved, user)

	// 只有草稿和刚提交的内容完全一致时才清；否则可能是提交期间又写入了更新的草稿。
	const draft = readDraft()
	if (draft && draft.id === saved.id && draftMatchesNote(draft, saved)) {
		clearDraft(saved.id)
	}

	// 本地已落库；云端由 outbox 在后台推送，失败不影响本次保存
	syncAdapter.push(saved).catch(() => {})

	return saved
}

/**
 * 手动 / 启动时拉取云端笔记。
 *
 * 合并规则：
 * - 云端有、本地没有 → 落库并加入列表；
 * - 两边都有 → 按 updatedAt + cloudVersion 判断，远端更新则覆盖内容，但保留本机附件与配色；
 * - 本地更新 → 入 outbox 等推送。
 *
 * 共享广场的公开笔记也会合并进来，ownerId 是作者 uid，前端只读。
 */
let syncPromise = null

export function syncNotesFromCloud() {
	if (syncPromise) return syncPromise
	if (!hasCloudSession() || !user.cloud) {
		return Promise.resolve({ ok: false, reason: 'no-cloud-session' })
	}

	syncPromise = runCloudSync().finally(() => {
		syncPromise = null
	})

	return syncPromise
}

/** 按 hasMore 循环拉取，避免新设备只能看到第一页 */
async function fetchAllPages(fetcher, pageSize, maxPages) {
	const all = []
	let skip = 0

	for (let page = 0; page < maxPages; page += 1) {
		const result = await fetcher({ limit: pageSize, skip })
		const batch = Array.isArray(result?.notes) ? result.notes : []

		all.push(...batch)
		if (!result?.hasMore || !batch.length) break

		skip += batch.length
	}

	return all
}

async function runCloudSync() {
	storeState.syncing = true
	storeState.syncError = ''
	const identity = identityKey()

	try {
		const [mine, shared] = await Promise.all([
			fetchAllPages(cloudListMine, 100, 10),
			fetchAllPages(cloudListPublic, 50, 5).catch(() => [])
		])

		// 拉取期间退出 / 换账号：不要把上一账号的内容合并回本机页面
		if (!hasCloudSession() || !user.cloud || identityKey() !== identity) {
			return { ok: false, reason: 'session-changed' }
		}

		await mergeCloudNotes([...mine, ...shared])
		if (identityKey() !== identity) return { ok: false, reason: 'session-changed' }
		// 列表可能分页截断，不能凭“本页没有”判定删除；对缺失缓存逐条确认。
		const received = new Set([...mine, ...shared].map(note => note.id))
		const missing = notes.filter(note => Number(note.cloudVersion) > 0 && canReadNote(note) && !received.has(note.id))
		for (let offset = 0; offset < missing.length; offset += 4) {
			if (identityKey() !== identity) return { ok: false, reason: 'session-changed' }
			await Promise.all(missing.slice(offset, offset + 4).map(note => refreshNoteFromCloud(note.id).catch(() => {})))
		}
		await queueUnsyncedNotes()
		await syncAdapter.flush()

		storeState.cloud = true
		storeState.lastSyncAt = Date.now()

		return { ok: true, synced: mine.length, shared: shared.length }
	} catch (error) {
		console.warn('[notes] 云端同步失败', error)
		storeState.syncError = error?.message || '云端同步失败'
		return { ok: false, error }
	} finally {
		storeState.syncing = false
	}
}

async function mergeCloudNotes(list) {
	const seen = new Set()

	for (const raw of list) {
		const remote = fromCloudNote(raw)
		if (!remote || seen.has(remote.id)) continue
		seen.add(remote.id)

		// 本机刚删除、云端删除还没推成功：不要把它重新合并回来
		if (isNoteDeleted(remote.id)) continue

		const local = getNoteById(remote.id)

		if (!local) {
			await persistCloudNote(remote, null)
			continue
		}

		if (shouldAcceptRemote(local, remote)) {
			if (!local.synced && canEditNote(local)) await recordNoteVersion(local, 'conflict')
			await persistCloudNote(remote, local)
			continue
		}

		if (Number(local.updatedAt) > Number(remote.updatedAt)) {
			// 本地更新：交给 outbox，不在这里阻塞
			await syncAdapter.push(local)
		}
	}
}

async function persistCloudNote(remote, local) {
	const merged = normalizeNote({
		...remote,
		id: remote.id,
		// 附件与配色只在本机有意义，远端覆盖正文时保留
		attachments: local?.attachments || [],
		cards: remote.cards === undefined ? local?.cards || [] : remote.cards,
		color: local?.color || DEFAULT_COLORS[0],
		createdAt: local?.createdAt || remote.createdAt
	})

	const saved = await putNote(merged, { preserveUpdatedAt: true })
	upsertMemory(saved)

	return saved
}

/** 登录后把本机笔记（ownerId === 'local'）补传到云端；已同步的不重复入队 */
async function queueUnsyncedNotes() {
	const candidates = notes.filter(
		note => canEditNote(note) && note.ownerId !== 'demo-other' && (!note.cloudVersion || !note.synced)
	)

	for (const note of candidates) {
		await syncAdapter.push(note)
	}
}

/**
 * 只合并云端元信息（归属 / 作者 / 版本），保留本地更新的正文。
 * 用于「创建 / 更新请求在途时用户又改了内容」的场景，避免旧正文覆盖新正文。
 */
async function applyCloudMetaToLocal(remoteDoc, localId) {
	const remote = fromCloudNote(remoteDoc)
	const existing = getNoteById(localId || remote?.id)
	if (!remote || !existing) return

	const saved = await putNote(
		{
			...existing,
			// existing 来自响应式数组，tags / attachments 是 Proxy，不能直接进 IDB
			tags: Array.isArray(existing.tags) ? existing.tags.map(tag => String(tag)) : [],
			attachments: cloneAttachments(existing.attachments),
			ownerId: remote.ownerId || existing.ownerId,
			author: remote.author || existing.author,
			cloudVersion: remote.cloudVersion,
			synced: true
		},
		{ preserveUpdatedAt: true }
	)

	upsertMemory(saved)
	return saved
}

/** sync.js 推送成功后回写 owner / 作者 / 云端版本 */
async function applyCloudNoteToLocal(remoteDoc, localId) {
	const remote = fromCloudNote(remoteDoc)
	if (!remote) return

	const targetId = remote.id || localId
	if (isNoteDeleted(targetId)) return
	const existing = getNoteById(targetId) || (localId ? getNoteById(localId) : null)
	if (!existing && !remote.title && !remote.content) return

	await persistCloudNote({ ...remote, id: targetId }, existing)
}

function identityKey() {
	return user.cloud && user.id ? `cloud:${user.id}` : `local:${user.id || ''}`
}

/** 云端明确删掉的本地修改另存为私有副本，避免把原 ID 重新发布。 */
async function handleRemoteMissing(note) {
	const current = getNoteById(note?.id)
	if (!current) return null
	let recovered = null
	if (canEditNote(current) && !current.synced) {
		await recordNoteVersion(current, 'remote-deleted')
		recovered = await putNote({
			...JSON.parse(JSON.stringify(current)), id: createNoteId(),
			title: `${current.title}（恢复副本）`, published: false,
			ownerId: user.cloud && user.id ? user.id : 'local',
			cloudVersion: 0, synced: false, updatedAt: Date.now()
		})
		upsertMemory(recovered)
	}
	await deleteNoteFromIdb(current.id)
	const index = notes.findIndex(item => item.id === current.id)
	if (index >= 0) notes.splice(index, 1)
	syncAdapter.discard(current.id)
	clearDraft(current.id)
	if (recovered) {
		syncAdapter.push(recovered).catch(() => {})
		showToast('原笔记已在云端删除，本机修改已另存为私有副本')
	}
	return recovered
}

const refreshRequests = new Map()
/** 有缓存时也校验服务端状态；断网保留缓存，明确撤回/删除才失效。 */
export function refreshNoteFromCloud(id) {
	if (!id || !CLOUD_NOTE_ID_PATTERN.test(String(id)) || !isCloudAvailable()) return Promise.resolve(null)
	const key = `${identityKey()}:${id}`
	if (refreshRequests.has(key)) return refreshRequests.get(key)
	const identity = identityKey()
	const task = (async () => {
		try {
			const raw = await cloudGetNote(id)
			if (identityKey() !== identity) return null
			const remote = fromCloudNote(raw)
			const local = getNoteById(id)
			if (!remote) return null
			if (!local || local.synced || !canEditNote(local)) return await persistCloudNote(remote, local)
			return local
		} catch (error) {
			if (identityKey() === identity && (error?.code === 'NOT_FOUND' || error?.code === 'FORBIDDEN')) {
				await handleRemoteMissing(getNoteById(id))
			}
			throw error
		}
	})().finally(() => refreshRequests.delete(key))
	refreshRequests.set(key, task)
	return task
}

/**
 * 删除笔记：先删本地 IDB 与内存，再排队云端删除。
 * 有云端副本时写 tombstone，避免下一次拉取又被合并回来。
 */
export async function deleteNote(id) {
	if (!id) return { ok: false, reason: 'missing-id' }

	const existing = getNoteById(id)
	if (!existing) return { ok: false, reason: 'not-found' }
	if (!canEditNote(existing)) return { ok: false, reason: 'forbidden' }

	await deleteNoteFromIdb(id)

	const index = notes.findIndex(note => note.id === id)
	if (index >= 0) notes.splice(index, 1)

	clearDraft(id)

	const hasCloudCopy = existing.ownerId !== 'local' || Number(existing.cloudVersion) > 0
	await syncAdapter.remove(id, { cloud: hasCloudCopy })

	// 点赞 / 收藏等本机状态一并清掉
	forgetNote(id)

	return { ok: true }
}

registerSyncHandlers({
	getNote: getNoteById,
	applyCloudNote: applyCloudNoteToLocal,
	applyCloudMeta: applyCloudMetaToLocal,
	remoteMissing: handleRemoteMissing,
	notify: showToast
})

export function createNoteId() {
	try {
		if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
			return crypto.randomUUID()
		}
	} catch (error) {
		// 忽略，走时间戳兜底
	}

	return 'n_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8)
}

/** 新建笔记：先把 id 带进 URL，刷新后仍能找回同一条 */
export function openNewNote() {
	const id = createNoteId()
	const url = `/pages/editor/editor?id=${encodeURIComponent(id)}&new=1`

	try {
		if (typeof uni !== 'undefined' && typeof uni.navigateTo === 'function') {
			uni.navigateTo({ url })
			return
		}
	} catch (error) {
		// 继续走浏览器兜底
	}

	if (typeof window !== 'undefined') {
		window.location.href = url
	}
}

function showToast(title) {
	try {
		if (typeof uni !== 'undefined' && typeof uni.showToast === 'function') {
			uni.showToast({
				title,
				icon: 'none',
				duration: 2400
			})
		}
	} catch (error) {
		// 页面还没 ready 时忽略
	}
}
