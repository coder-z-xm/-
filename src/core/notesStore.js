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
import { recordNoteVersion, reassignNoteHistory, copyNoteHistory } from './noteHistory.js'
import { trashNote } from './recycleBin.js'
import { recordNoteActivity } from './activity.js'
import { recordWebActivity } from './webActivity.js'
import { normalizeFormulaCards } from './formulaCards.js'
import { ensureUserLoaded, user } from './userStore.js'
import { canEditNote, canReadNote } from './permissions.js'
import { forgetNote } from './socialStore.js'
import { notes as demoNotes } from '../data/demo.js'

const INSTALL_MARKER_KEY = 'zhixu:installed:v1'
const DEFAULT_COLORS = ['#e9efff', '#fff1df', '#e5f5ed', '#f3e8ff', '#ffe7e7']

/**
 * IDB 不能克隆 Vue 响应式 Proxy；附件及其嵌套的 upload 描述都要转普通对象。
 * 只浅拷贝顶层会让 upload 仍是 Proxy，put() 会抛 DataCloneError。
 */
function cloneAttachments(list) {
	return Array.isArray(list)
		? list.map(item => {
			if (!item || typeof item !== 'object') return item
			const copy = { ...item }
			if (item.upload && typeof item.upload === 'object') copy.upload = { ...item.upload }
			return copy
		})
		: []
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

/**
 * 删除代次：保存与删除共享同一个串行化域。
 *
 * saveNote 在入队时记住代次，commitNote 在每个 await 后复查；deleteNote 立即推进代次。
 * 删除不需要等待在途保存（避免测试 / 用户侧的 deadlock），但在途保存发现代次变化后
 * 会撤销刚写入的 IDB 记录、不更新内存、不记录活动、不清草稿、不入 outbox。
 * 之后用户明确重新保存同一 id 会拿到新代次，仍然可以正常创建。
 */
const deleteEpochs = new Map()
/** 本机删除标记：防止在途云端响应把已删除的本地笔记写回来（云端笔记另由 sync tombstone 兜底） */
const localDeleted = new Set()

function deleteEpoch(id) {
	return deleteEpochs.get(String(id || '')) || 0
}

function markLocallyDeleted(id) {
	const key = String(id || '')
	if (!key) return 0
	const next = deleteEpoch(key) + 1
	deleteEpochs.set(key, next)
	localDeleted.add(key)
	return next
}

function unmarkLocallyDeleted(id, epoch) {
	const key = String(id || '')
	if (!key) return
	// 只有删除本身失败、且期间没有新的删除时才回滚，避免误清其他操作的代次。
	if (deleteEpoch(key) === epoch) localDeleted.delete(key)
}

/** 本机删除是否尚未被明确重新保存覆盖 */
export function isNoteLocallyDeleted(id) {
	return localDeleted.has(String(id || ''))
}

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
				showToast('已准备好入门指南和示例笔记')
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
		...(raw.visibility===undefined?{}:{visibility:raw.visibility,visibilityIds:Array.isArray(raw.visibilityIds)?raw.visibilityIds:[]}),
		...(raw.sharedRead&&raw.readerId?{sharedRead:true,readerId:raw.readerId}:{}),
		author: raw.author || '我',
		color: raw.color || DEFAULT_COLORS[0],
		createdAt: Number(raw.createdAt) || updatedAt || Date.now(),
		updatedAt: updatedAt || Date.now(),
		savedAt: Number(raw.savedAt) || updatedAt || Date.now(),
		revision: Number(raw.revision) || 1,
		cloudVersion: Number(raw.cloudVersion) || 0,
		synced: Boolean(raw.synced),
		// 迁移副本与本机原笔记的关联必须随记录持久化：
		// 重复点击、编辑副本、云端回写后都不能丢失，否则会重复造副本。
		migrationSourceId: raw.migrationSourceId ? String(raw.migrationSourceId) : '',
		migrationState: raw.migrationState === 'queued' || raw.migrationState === 'local' ? raw.migrationState : '',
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
	const seedTimes = [Date.now(), atDay(9, 20, 0), atDay(20, 10, 1), atDay(18, 0, 8)]

	return demoNotes.map((note, index) => {
		const updatedAt = index === 0 ? seedTimes[0] : Math.min(seedTimes[index] || seedTimes[0] - index * 86400000, seedTimes[0] - index * 3600000)
		const content =
			note.content ||
			`${note.summary}\n\n这是一条示例笔记，正文已经保存在浏览器本地。可以回到编辑页继续补充。`

		return {
			id: note._id,
			// Shared demo authors stay read-only; the starter guide and n3 are editable.
			ownerId: note._id === 'n1' || note._id === 'n2' ? 'demo-other' : 'local',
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

	// 草稿归属：优先显式 uid（新版 editor 会写当前账号），其次 ownerId。
	const draftUid = String(draft.uid || '')
	const declaredOwner = String(draft.ownerId || '')
	const draftOwnerId =
		draftUid ||
		declaredOwner ||
		(draft.id === 'n1' || draft.id === 'n2' ? 'demo-other' : 'local')

	// 没有对应笔记、且草稿声称是别人笔记：不凭空创建
	if (!existing && draftOwnerId === 'demo-other') return false

	// 旧版 editor 对新建笔记固定写 ownerId='local'。登录云端后不能把这条
	// 来历不明的本机草稿无提示认领给当前账号；需新版 editor 写入 uid/owner。
	if (!existing && draftOwnerId === 'local' && user.cloud) return false
	if (!existing && draftOwnerId !== 'local' && !canEditNote({ ownerId: draftOwnerId })) return false

	// 已有笔记的草稿如果明确属于另一个账号，不读取，避免泄漏别人的内容。
	if (existing && declaredOwner && declaredOwner !== 'local' && declaredOwner !== existing.ownerId) return false
	if (existing && draftUid && draftUid !== user.id && draftUid !== existing.ownerId) return false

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
	const targetId = snapshot?.id ? String(snapshot.id) : ''
	// 代次必须在入队时捕获：这样等 writeChain 期间发生的删除也能被识别。
	const epoch = targetId ? deleteEpoch(targetId) : 0
	const task = writeChain.then(() => {
		if (identityKey() !== identity) throw new Error('账号已切换，草稿已保留，请重新打开笔记')
		return commitNote(snapshot, identity, epoch)
	})
	writeChain = task.catch(() => {})
	return task
}

async function commitNote(snapshot, identity, epoch = 0) {
	const targetId = snapshot?.id ? String(snapshot.id) : ''
	const rawTitle = String(snapshot.title || '').trim()
	const rawContent = String(snapshot.content || '').trim()
	const hasAttachments =
		Array.isArray(snapshot.attachments) && snapshot.attachments.length > 0

	// 没有文字也没有附件才不入库，避免列表里出现空条目
	if (!rawTitle && !rawContent && !hasAttachments && !normalizeFormulaCards(snapshot.cards).length) return null

	// 排队 / 等锁期间已被删除：本次保存属于「在途复活」，直接放弃。
	if (targetId && deleteEpoch(targetId) !== epoch) return null

	// 数据层兜底：即使有页面绕过按钮直接调用 saveNote，也不能改别人的笔记
	const existing = targetId ? notes.find(note => note.id === targetId) : null
	if (existing && !canEditNote(existing)) {
		throw new Error('没有编辑权限')
	}
	if (existing) await recordNoteVersion(existing)

	// 每个 await 之后都复查身份与删除代次，避免写入新账号 / 复活已删笔记。
	if (identityKey() !== identity) throw new Error('账号已切换，草稿已保留，请重新打开笔记')
	if (targetId && deleteEpoch(targetId) !== epoch) return null

	const payload = {
		...snapshot,
		id: targetId || createNoteId(),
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
		...(snapshot.visibility===undefined && existing?.visibility===undefined?{}:{visibility:snapshot.visibility??existing?.visibility,visibilityIds:Array.from(snapshot.visibilityIds??existing?.visibilityIds??[],String)}),
		author: existing?.author || snapshot.author || '我',
		color: snapshot.color || DEFAULT_COLORS[0],
		createdAt: existing?.createdAt || snapshot.createdAt || Date.now(),
		// 云端版本必须沿用，否则每次保存都会退化成「新建」，触发 ID 冲突
		cloudVersion: existing?.cloudVersion || Number(snapshot.cloudVersion) || 0,
		// 编辑器不会回传这两个字段；编辑迁移副本不能把回溯关联抹掉
		migrationSourceId: existing?.migrationSourceId || snapshot.migrationSourceId || '',
		migrationState: existing?.migrationState || snapshot.migrationState || '',
		synced: false
	}

	const saved = await putNote(payload)

	// putNote 在途期间被删除：撤销刚写入的记录，不更新内存 / 不记录活动 / 不入队。
	if (targetId && deleteEpoch(targetId) !== epoch) {
		try {
			await deleteNoteFromIdb(saved.id)
		} catch (error) {
			console.warn('[notes] 撤销在途保存失败', error)
		}
		const index = notes.findIndex(note => note.id === saved.id)
		if (index >= 0) notes.splice(index, 1)
		return null
	}

	// putNote 在途期间切换账号：内容已落在 IDB（归属旧身份），但绝不能
	// 写入新账号的内存 / 活动记录，也不能清掉旧账号的草稿或向新账号推送。
	if (identityKey() !== identity) return null

	// 这是删除之后用户明确发起的新保存，解除本机删除保护。
	localDeleted.delete(saved.id)
	upsertMemory(saved)
	recordNoteActivity(saved, user)
	if (existing) recordWebActivity('edit', { targetId: saved.id, title: saved.title, at: Date.now() })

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
		if (!result?.hasMore) break
		if(Number.isSafeInteger(result.nextSkip)&&result.nextSkip>skip)skip=result.nextSkip
		else if(batch.length)skip+=batch.length
		else break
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

		// 拉取成功不代表推送成功：outbox 还有失败项时，必须向调用方返回 ok:false，
		// 也不能推进 lastSyncAt，否则 UI 会误以为已经全部同步。
		const flushed = await syncAdapter.flush()
		if (identityKey() !== identity) return { ok: false, reason: 'session-changed' }
		if (flushed && flushed.ok === false) {
			storeState.syncError = flushed.reason || flushed.error || '待同步队列未推完'
			return {
				ok: false,
				reason: 'flush-failed',
				synced: mine.length,
				shared: shared.length,
				pending: Number(flushed.pending) || 0
			}
		}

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

		// 本机刚删除（云端删除未推成功 / 或纯本机删除）：不要把它重新合并回来
		if (isNoteDeleted(remote.id) || isNoteLocallyDeleted(remote.id)) continue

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
		createdAt: local?.createdAt || remote.createdAt,
		// 云端不保存迁移关联；回写时沿用本机副本上的关联，保证幂等
		migrationSourceId: local?.migrationSourceId || '',
		migrationState: local?.migrationState || ''
	})

	// 只有「本机 local → 当前账号」这种明确迁移才移动历史；
	// 不把历史交给任意远端 owner，避免同 ID 冲突时串号。
	const ownerChanged = Boolean(
		local &&
		local.ownerId &&
		local.ownerId !== merged.ownerId &&
		merged.ownerId === user.id
	)
	const saved = await putNote(merged, { preserveUpdatedAt: true })
	upsertMemory(saved)

	// 归属变化（例如 local 首次同步成云端 uid）时迁移历史检查点，
	// 避免「历史版本突然清空」，同时让历史始终跟随同一条笔记。
	if (ownerChanged) {
		try {
			await reassignNoteHistory(saved.id, saved.ownerId)
		} catch (error) {
			console.warn('[notes] 迁移历史检查点失败', error)
		}
	}

	return saved
}

/**
 * 拉取后把「当前账号自己的」未同步笔记补入 outbox。
 *
 * 这里绝不隐式认领 ownerId === 'local' 的本机笔记：共享设备上换账号时，
 * 新账号不能无提示把旧账号留在本机的私有笔记上传到自己名下。
 * 需要迁移时由用户明确调用 migrateLocalNoteToCloud。
 */
async function queueUnsyncedNotes() {
	if (!user.cloud || !user.id) return
	const identity = identityKey()
	const candidates = notes.filter(
		note =>
			note.ownerId === user.id &&
			canEditNote(note) &&
			!isNoteLocallyDeleted(note.id) &&
			(!note.cloudVersion || !note.synced)
	)

	for (const note of candidates) {
		if (identityKey() !== identity) return
		await syncAdapter.push(note)
	}
}

/**
 * 查找「当前账号」为某条本机笔记创建的迁移副本。
 *
 * 只按 ownerId === 当前 uid 且 migrationSourceId === 来源本机 id 匹配：
 * - 其他云账号的副本永远不会被复用或显示；
 * - 关联字段随笔记一起落 IDB，重复点击、编辑副本、云端回写后仍能识别。
 */
function findMigrationCopy(sourceId, uid = user.cloud ? String(user.id || '') : '') {
	const source = String(sourceId || '')
	const owner = String(uid || '')
	if (!source || !owner) return null

	return (
		notes.find(
			note =>
				note &&
				note.id !== source &&
				note.ownerId === owner &&
				String(note.migrationSourceId || '') === source
		) || null
	)
}

/**
 * 只查当前账号的真实 outbox，不读笔记上的旧 migrationState 快照。
 * 队列被删除 / 永久失败出队后返回 null，页面不会再假显示「已排队」。
 */
function pendingQueueEntry(copyId) {
	const id = String(copyId || '')
	if (!id || typeof syncAdapter.pendingFor !== 'function') return null
	try {
		return syncAdapter.pendingFor(id, user.cloud && user.id ? String(user.id) : '')
	} catch (error) {
		return null
	}
}

/** 依据当前内存里的副本 + 真实 outbox 计算单条副本状态。 */
function migrationStatusForCopy(copy) {
	if (!copy) return 'none'
	if (copy.synced && Number(copy.cloudVersion) > 0) return 'cloud'
	const pending = pendingQueueEntry(copy.id)
	return pending && pending.queued && pending.persisted !== false ? 'queued' : 'local'
}

/**
 * 当前账号视角的迁移状态：
 * - none：本机原笔记还在，当前账号没有副本；
 * - local：本机副本已写入，但当前不在待同步队列里（离线 / 内容超限 / 已出队）；
 * - queued：真实 outbox 里仍有当前 uid 的待推送项；
 * - cloud：云端已确认（synced 且有 cloudVersion）。
 *
 * 绝不把 queued 当作 cloud，也不会返回其他账号的副本内容。
 */
export function migrationStatusFor(sourceId) {
	const copy = findMigrationCopy(sourceId)
	if (!copy) return { status: 'none', copy: null, cloudSynced: false }
	const status = migrationStatusForCopy(copy)
	return { status, copy, cloudSynced: status === 'cloud' }
}

/** 迁移页专用列表：只返回本机笔记，不包含公开笔记或其他账号的缓存。 */
export function listLocalNotesForMigration() {
	return notes.filter(note => note && note.ownerId === 'local' && !isNoteLocallyDeleted(note.id))
}

/** Vue 响应式 Proxy / 嵌套附件不能直接进 IDB；失败时让调用方保留原笔记。 */
function snapshotPlain(value) {
	try {
		return JSON.parse(JSON.stringify(value))
	} catch (error) {
		return null
	}
}

function createCloudCopyId() {
	for (let attempt = 0; attempt < 12; attempt += 1) {
		const candidate =
			attempt === 0
				? createNoteId()
				: `m_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
		const id = String(candidate || '')

		// 短 ID（如示例 n3）绝不能直接沿用；云端只接受 6–64 位合法 ID。
		if (CLOUD_NOTE_ID_PATTERN.test(id) && !getNoteById(id)) return id
	}

	const error = new Error('无法生成合法的云端笔记 ID')
	error.code = 'ID_GENERATION_FAILED'
	throw error
}

/** 用新合法 ID 建一条当前账号的私有副本；原本机笔记不修改。 */
function buildMigrationCopy(source, uid) {
	const plain = snapshotPlain(source)
	if (!plain) throw new Error('本机笔记内容无法完整复制，原笔记仍保留')

	const copy = {
		...plain,
		id: createCloudCopyId(),
		ownerId: uid,
		title: normalizeTitle(plain.title),
		content: String(plain.content ?? ''),
		summary: plain.summary || summaryFromContent(plain.content || ''),
		category: plain.category || '未分类',
		tags: Array.isArray(plain.tags) ? plain.tags.map(tag => String(tag)) : [],
		attachments: cloneAttachments(plain.attachments),
		cards: normalizeFormulaCards(plain.cards),
		// 迁移副本一律私有，即使原本机笔记曾被标记公开
		published: false,
		author: user.name || plain.author || '我',
		color: plain.color || DEFAULT_COLORS[0],
		createdAt: Number(plain.createdAt) || Date.now(),
		updatedAt: Number(plain.updatedAt) || Date.now(),
		cloudVersion: 0,
		synced: false,
		dirty: false,
		migrationSourceId: String(source.id),
		migrationState: 'local'
	}

	delete copy.revision
	delete copy.savedAt
	return copy
}

/** 撤销一条尚未归属确认的迁移副本；原本机笔记不受影响。 */
async function discardMigrationCopy(id) {
	if (!id) return
	const index = notes.findIndex(note => note.id === id)
	if (index >= 0) notes.splice(index, 1)

	try {
		await deleteNoteFromIdb(id)
	} catch (error) {
		console.warn('[notes] 撤销未归属的迁移副本失败', error)
	}

	syncAdapter.discard(id)
}

/**
 * 入队后如实返回状态；push ok 只代表「已进入 outbox」，不代表云端已确认。
 *
 * 不再把 await 前的旧副本整条 putNote 回去：
 * - push 期间用户编辑副本 → 保留编辑后的正文；
 * - 后台同步已回写 cloudVersion → 不回退版本号 / synced；
 * - 用户删除副本 → 不复活；状态从真实 outbox 读取。
 */
async function pushMigrationCopy(copy, identity) {
	let push
	try {
		push = await syncAdapter.push(copy)
	} catch (error) {
		push = { ok: false, reason: 'push-failed', error: error?.message || String(error) }
	}

	if (identityKey() !== identity) {
		return { status: 'local', copy, push, sessionChanged: true }
	}

	// 以当前内存 / outbox 为准，不信任调用前的 copy 快照。
	const live = getNoteById(copy.id)
	if (!live) return { status: 'local', copy, push, sessionChanged: false, deleted: true }

	return {
		status: migrationStatusForCopy(live),
		copy: live,
		push,
		sessionChanged: false
	}
}

/** 同账号同一条本机笔记的并发迁移合并为一次，避免双击造出两个副本。 */
const migrationInflight = new Map()

/**
 * 明确迁移接口：把某条本机笔记（ownerId === 'local'）复制到当前云端账号。
 *
 * 设计要点：
 * - 不改原笔记：用新合法 ID 建私有副本，原 ownerId === 'local' 记录完整保留；
 * - 短 ID（n3 等）不会再先改 owner 再被云端拒绝，避免留下「已认领但未同步」的坏状态；
 * - 复制正文 / 摘要 / 分类 / 标签 / 附件 / cards，并复制历史检查点到副本；
 * - 只接受 ownerId === 'local'，传入其他云用户条目直接拒绝；
 * - 重复点击 / 重试复用同一副本；账号切换时撤销归属不明的副本；
 * - ok 仅在副本已排队或云端已确认时为 true；status === 'local' 绝不冒充成功。
 */
export function migrateLocalNoteToCloud(id) {
	const sourceId = String(id || '')
	if (!sourceId) return Promise.resolve({ ok: false, reason: 'missing-id', status: 'none' })

	const identity = identityKey()
	const key = `${identity}:${sourceId}`
	const running = migrationInflight.get(key)
	if (running) return running

	const task = runLocalMigration(sourceId, identity).finally(() => {
		if (migrationInflight.get(key) === task) migrationInflight.delete(key)
	})
	migrationInflight.set(key, task)
	return task
}

async function runLocalMigration(sourceId, identity) {
	if (!user.cloud || !user.loggedIn || !user.id || !hasCloudSession()) {
		return { ok: false, reason: 'no-cloud-session', status: 'none' }
	}
	if (identityKey() !== identity) return { ok: false, reason: 'session-changed', status: 'none' }

	const source = getNoteById(sourceId)
	if (!source) return { ok: false, reason: 'not-found', status: 'none' }
	// 其他云账号的笔记、演示里的别人笔记都不能迁移
	if (source.ownerId !== 'local') return { ok: false, reason: 'not-local', status: 'none' }

	const uid = String(user.id)
	const existing = findMigrationCopy(sourceId, uid)

	if (existing) {
		// 已经云端确认：重复点击只返回当前账号副本，不再推送或新建
		if (existing.synced && Number(existing.cloudVersion) > 0) {
			return {
				ok: true,
				status: 'cloud',
				cloudSynced: true,
				duplicate: true,
				copy: existing,
				note: snapshotPlain(existing) || existing,
				historyCopied: 0
			}
		}

		// 本地副本已存在但未确认：只重试入队，不重复造副本
		const pushed = await pushMigrationCopy(existing, identity)
		if (pushed.sessionChanged) {
			return {
				ok: false,
				reason: 'session-changed',
				status: pushed.status,
				duplicate: true,
				copy: existing
			}
		}

		return {
			ok: pushed.status === 'queued' || pushed.status === 'cloud',
			status: pushed.status,
			cloudSynced: pushed.status === 'cloud',
			duplicate: true,
			copy: pushed.copy,
			note: snapshotPlain(pushed.copy) || pushed.copy,
			push: pushed.push,
			historyCopied: 0
		}
	}

	let copy
	try {
		copy = buildMigrationCopy(source, uid)
	} catch (error) {
		return { ok: false, reason: 'invalid-source', status: 'none', error: error?.message || '无法复制本机笔记' }
	}

	let saved
	try {
		saved = await putNote(copy, { preserveUpdatedAt: true })
	} catch (error) {
		// 存储失败：不更新内存、不推送，原本机笔记保持原样，绝不假成功
		return { ok: false, reason: 'storage-failed', status: 'none', error }
	}

	// putNote 在途期间切换账号：副本属于旧 uid，不能算到新账号头上；
	// 撤销这条尚未入队的副本，原本机笔记仍在。
	if (identityKey() !== identity) {
		await discardMigrationCopy(saved.id)
		return { ok: false, reason: 'session-changed', status: 'none' }
	}

	// 复制期间原笔记被删除 / 改了归属：不把来源不明的内容留在新账号下
	const stillLocal = getNoteById(sourceId)
	if (!stillLocal || stillLocal.ownerId !== 'local') {
		await discardMigrationCopy(saved.id)
		return { ok: false, reason: 'source-changed', status: 'none' }
	}

	upsertMemory(saved)
	// 历史复制在 noteHistory.js 的统一串行链里完成，并与副本已有检查点合并；
	// notesStore 不再直接写历史 key，也不会用旧数组覆盖同期新增的检查点。
	const historyCopied = await copyNoteHistory(source, saved)

	if (identityKey() !== identity) {
		return { ok: false, reason: 'session-changed', status: 'local', copy: saved, historyCopied }
	}

	const pushed = await pushMigrationCopy(saved, identity)
	if (pushed.sessionChanged) {
		return {
			ok: false,
			reason: 'session-changed',
			status: pushed.status,
			copy: pushed.copy,
			historyCopied
		}
	}

	return {
		// 只有真实 outbox 里的 queued，或已由同步回写的 cloud，才算本次操作成功。
		ok: pushed.status === 'queued' || pushed.status === 'cloud',
		status: pushed.status,
		cloudSynced: pushed.status === 'cloud',
		duplicate: false,
		copy: pushed.copy,
		note: snapshotPlain(pushed.copy) || pushed.copy,
		push: pushed.push,
		historyCopied
	}
}

/**
 * 只合并云端元信息（归属 / 作者 / 版本），保留本地更新的正文。
 * 用于「创建 / 更新请求在途时用户又改了内容」的场景，避免旧正文覆盖新正文。
 */
async function applyCloudMetaToLocal(remoteDoc, localId) {
	const remote = fromCloudNote(remoteDoc)
	const targetId = remote?.id || localId
	if (!remote || !targetId) return
	if (isNoteDeleted(targetId) || isNoteLocallyDeleted(targetId)) return

	const existing = getNoteById(localId || targetId)
	if (!existing) return

	const ownerId = remote.ownerId || existing.ownerId
	const saved = await putNote(
		{
			...existing,
			// existing 来自响应式数组，tags / attachments 是 Proxy，不能直接进 IDB
			tags: Array.isArray(existing.tags) ? existing.tags.map(tag => String(tag)) : [],
			attachments: cloneAttachments(existing.attachments),
			ownerId,
			author: remote.author || existing.author,
			cloudVersion: remote.cloudVersion,
			synced: true
		},
		{ preserveUpdatedAt: true }
	)

	upsertMemory(saved)
	if (existing.ownerId !== saved.ownerId && saved.ownerId === user.id) {
		try {
			await reassignNoteHistory(saved.id, saved.ownerId)
		} catch (error) {
			console.warn('[notes] 迁移历史检查点失败', error)
		}
	}
	return saved
}

/** sync.js 推送成功后回写 owner / 作者 / 云端版本 */
async function applyCloudNoteToLocal(remoteDoc, localId) {
	const remote = fromCloudNote(remoteDoc)
	if (!remote) return

	const targetId = remote.id || localId
	if (isNoteDeleted(targetId) || isNoteLocallyDeleted(targetId)) return
	const existing = getNoteById(targetId) || (localId ? getNoteById(localId) : null)
	if (!existing && !remote.title && !remote.content) return

	await persistCloudNote({ ...remote, id: targetId }, existing)
}

function identityKey() {
	return user.cloud && user.id ? `cloud:${user.id}` : `local:${user.id || ''}`
}

/**
 * 云端明确删掉的本地修改另存为私有副本，避免把原 ID 重新发布。
 *
 * localStorage 里的 dirty 草稿也算「本地修改」：即使 IDB 记录 synced=true，
 * 撤回 / NOT_FOUND 前也要先把它落成新 ID 的私有恢复副本，不能静默清掉。
 */
async function handleRemoteMissing(note) {
	const current = getNoteById(note?.id)
	if (!current) return null

	const draft = readDraft(current.id)
	const draftUid = String(draft?.uid || '')
	const draftBelongs =
		(!draft?.ownerId ||
			draft.ownerId === current.ownerId ||
			draft.ownerId === user.id ||
			(draft.ownerId === 'local' && current.ownerId === 'local')) &&
		(!draftUid || draftUid === user.id || draftUid === current.ownerId)
	const draftHasContent =
		Boolean(draft?.dirty) &&
		draftBelongs &&
		(Boolean(String(draft.title || '').trim()) ||
			Boolean(String(draft.content || '').trim()) ||
			(Array.isArray(draft.attachments) && draft.attachments.length > 0) ||
			normalizeFormulaCards(draft.cards).length > 0)

	const canRecover = canEditNote(current)
	let recovered = null
	if (canRecover && (draftHasContent || !current.synced)) {
		const source = draftHasContent
			? {
				...JSON.parse(JSON.stringify(current)),
				title: draft.title ?? current.title,
				content: String(draft.content ?? current.content ?? ''),
				category: draft.category || current.category,
				tags: Array.isArray(draft.tags) ? draft.tags : current.tags,
				attachments: cloneAttachments(
					Array.isArray(draft.attachments) ? draft.attachments : current.attachments
				),
				cards: normalizeFormulaCards(draft.cards ?? current.cards),
				published: Boolean(draft.published),
				author: draft.author || current.author,
				color: draft.color || current.color,
				updatedAt: Number(draft.updatedAt) || Date.now()
			}
			: JSON.parse(JSON.stringify(current))

		await recordNoteVersion(source, 'remote-deleted')
		recovered = await putNote({
			...source,
			id: createNoteId(),
			title: `${normalizeTitle(source.title)}（恢复副本）`,
			published: false,
			ownerId: current.ownerId,
			cloudVersion: 0,
			synced: false,
			// 恢复副本不是迁移副本，不能继承原笔记的迁移关联
			migrationSourceId: '',
			migrationState: '',
			updatedAt: Number(source.updatedAt) || Date.now()
		})
		upsertMemory(recovered)
	}

	await deleteNoteFromIdb(current.id)
	const index = notes.findIndex(item => item.id === current.id)
	if (index >= 0) notes.splice(index, 1)
	syncAdapter.discard(current.id)

	// 有未提交草稿但无恢复权（例如别人的公开笔记）时保留草稿，不替别人清内容。
	if (draftHasContent && !recovered) {
		// 草稿保留，等原作者 / 原身份下次登录再处理。
	} else {
		clearDraft(current.id)
	}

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
	const identity = identityKey()
	const actor = { loggedIn: user.loggedIn, cloud: user.cloud, id: user.id }
	const draft = readDraft(id)
	const snapshot = draft?.dirty && (!draft.ownerId || draft.ownerId === existing.ownerId)
		? { ...JSON.parse(JSON.stringify(existing)), ...draft, id, ownerId: existing.ownerId }
		: existing
	// 必须先保留可恢复快照。备份失败时，不推进删除代次、不删除本机或云端。
	await trashNote(snapshot, actor, { isCurrent: () => identityKey() === identity })
	if (identityKey() !== identity) return { ok: false, reason: 'session-changed' }

	// 立即推进删除代次。在途的 saveNote 不需要被等待（等待会死锁），
	// 它们会在自己的下一个 await 检查点发现代次变化并撤销写入。
	const epoch = markLocallyDeleted(id)

	try {
		await deleteNoteFromIdb(id)
	} catch (error) {
		// 删除失败：笔记仍在，撤销本机删除保护，避免误伤后续保存 / 合并。
		unmarkLocallyDeleted(id, epoch)
		throw error
	}

	const index = notes.findIndex(note => note.id === id)
	if (index >= 0) notes.splice(index, 1)

	clearDraft(id)

	const hasCloudCopy = existing.ownerId !== 'local' || Number(existing.cloudVersion) > 0
	const cloudDelete = await syncAdapter.remove(id, { cloud: hasCloudCopy, uid: actor.id || '' })

	// 点赞 / 收藏等本机状态一并清掉
	if (identityKey() === identity) forgetNote(id)

	return { ok: true, cloudDeletePending: hasCloudCopy, cloudDeletePersisted: !hasCloudCopy || cloudDelete?.persisted !== false }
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
