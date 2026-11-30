/**
 * 笔记数据层：内存副本 + IndexedDB 主库 + localStorage 草稿对账。
 *
 * 页面只读这里的 reactive(notes)，写入统一走 saveNote。
 * 这样列表 / 首页 / 详情 / 编辑器共享同一份数据，不会出现各页面各读 demo 数据。
 */

import { reactive } from 'vue'
import { getAllNotes, putNote, isFallbackMode } from './idb.js'
import { readDraft, readAllDrafts, clearDraft } from './draft.js'
import { normalizeTitle, summaryFromContent } from './format.js'
import { syncAdapter } from './sync.js'
import { ensureUserLoaded } from './userStore.js'
import { canEditNote } from './permissions.js'
import { notes as demoNotes } from '../data/demo.js'

const INSTALL_MARKER_KEY = 'zhixu:installed:v1'
const DEFAULT_COLORS = ['#e9efff', '#fff1df', '#e5f5ed', '#f3e8ff', '#ffe7e7']

/** IDB 不能克隆 Vue 响应式 Proxy；附件入参统一转普通对象 */
function cloneAttachments(list) {
	return Array.isArray(list) ? list.map(item => ({ ...item })) : []
}

/** 页面直接使用的响应式数组；加载完成后原地替换内容 */
export const notes = reactive([])

export const storeState = reactive({
	ready: false,
	loading: false,
	error: '',
	storage: 'indexeddb',
	warning: '',
	recoveryNotice: '',
	syncMode: syncAdapter.mode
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
		published: Boolean(raw.published ?? raw.shared),
		author: raw.author || '我',
		color: raw.color || DEFAULT_COLORS[0],
		createdAt: Number(raw.createdAt) || updatedAt || Date.now(),
		updatedAt: updatedAt || Date.now(),
		savedAt: Number(raw.savedAt) || updatedAt || Date.now(),
		revision: Number(raw.revision) || 1,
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

	// 新笔记且没有文字也没有附件：没有恢复价值
	if (!existing && !rawTitle && !rawContent && !draftHasAttachments) {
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
	const task = writeChain.then(() => commitNote(snapshot))
	writeChain = task.catch(() => {})
	return task
}

async function commitNote(snapshot) {
	const rawTitle = String(snapshot.title || '').trim()
	const rawContent = String(snapshot.content || '').trim()
	const hasAttachments =
		Array.isArray(snapshot.attachments) && snapshot.attachments.length > 0

	// 没有文字也没有附件才不入库，避免列表里出现空条目
	if (!rawTitle && !rawContent && !hasAttachments) return null

	// 数据层兜底：即使有页面绕过按钮直接调用 saveNote，也不能改别人的笔记
	const existing = snapshot.id ? notes.find(note => note.id === snapshot.id) : null
	if (existing && !canEditNote(existing)) {
		throw new Error('没有编辑权限')
	}

	const payload = {
		...snapshot,
		id: snapshot.id || createNoteId(),
		// 已有笔记的归属和作者不可通过编辑器改写
		ownerId: existing ? existing.ownerId : snapshot.ownerId || 'local',
		title: normalizeTitle(snapshot.title),
		content: String(snapshot.content ?? ''),
		summary: summaryFromContent(snapshot.content || snapshot.summary || ''),
		category: snapshot.category || '未分类',
		tags: Array.isArray(snapshot.tags) ? snapshot.tags : [],
		attachments: cloneAttachments(snapshot.attachments),
		published: Boolean(snapshot.published),
		author: existing?.author || snapshot.author || '我',
		color: snapshot.color || DEFAULT_COLORS[0],
		createdAt: snapshot.createdAt || Date.now()
	}

	const saved = await putNote(payload)
	upsertMemory(saved)

	// 只有草稿和刚提交的内容完全一致时才清；否则可能是提交期间又写入了更新的草稿。
	const draft = readDraft()
	if (draft && draft.id === saved.id && draftMatchesNote(draft, saved)) {
		clearDraft(saved.id)
	}

	// 云端未接入；保留调用点，后续在 sync.js 里换成 outbox 推送
	syncAdapter.push(saved).catch(() => {})

	return saved
}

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
