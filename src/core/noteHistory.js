import { getMeta, setMeta } from './idb.js'

const LIMIT = 20
const PREFIX = 'note-history:v2:'
const LEGACY_PREFIX = 'note-history:v1:'
let chain = Promise.resolve()

// v2 只用 note id 做 key：local 笔记首次同步、归属变成云端 uid 后，
// 旧检查点仍能跟同一条笔记走，不会因为 owner 变化而「历史突然清空」。
const keyFor = note => `${PREFIX}${note.id}`
const legacyKeyFor = (note, ownerId) => `${LEGACY_PREFIX}${ownerId || 'local'}:${note.id}`

function entriesForNote(entries, note) {
	if (!Array.isArray(entries)) return []
	const ownerId = String(note.ownerId || 'local')
	return entries.filter(
		item =>
			item &&
			item.noteId === note.id &&
			// 同一 note id 的本地历史（迁移前）与当前 owner 可见；
			// 不把其他账号的历史暴露给当前打开者。
			(!item.ownerId || item.ownerId === ownerId || item.ownerId === 'local')
	)
}

// 正文历史不重复保存附件二进制；恢复时沿用当前附件。
export function versionSnapshot(note, reason = 'edit') {
	return {
		id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
		at: Date.now(), reason,
		noteId: note.id, ownerId: note.ownerId || 'local',
		title: String(note.title || ''), content: String(note.content || ''),
		category: String(note.category || '未分类'),
		tags: Array.isArray(note.tags) ? [...note.tags] : [],
		cards: JSON.parse(JSON.stringify(note.cards || [])),
		updatedAt: Number(note.updatedAt) || 0
	}
}

export async function listNoteVersions(note) {
	if (!note?.id) return []

	const saved = await getMeta(keyFor(note))
	const current = entriesForNote(saved, note)
	if (current.length) return current

	// 兼容上一版按 owner 分 key 的历史：优先当前归属，其次迁移前的 local 归属。
	const owners = [note.ownerId || 'local']
	if (!owners.includes('local')) owners.push('local')
	for (const ownerId of owners) {
		const legacy = await getMeta(legacyKeyFor(note, ownerId))
		const entries = entriesForNote(legacy, note)
		if (!entries.length) continue
		await setMeta(keyFor(note), entries.slice(0, LIMIT))
		return entries
	}

	return []
}

/**
 * 把来源笔记的历史检查点复制到目标笔记，并与目标已有检查点合并。
 *
 * 与 recordNoteVersion 共用同一条串行链：复制期间新增的检查点不会被
 * 「读取旧数组 → 整组写回」覆盖。按检查点 id 去重，重复调用保持幂等。
 * 返回本次真正新增的检查点数量。
 */
export function copyNoteHistory(source, target) {
	const sourceId = typeof source === 'string' ? source : String(source?.id || '')
	const targetId = typeof target === 'string' ? target : String(target?.id || '')
	if (!sourceId || !targetId || sourceId === targetId) return Promise.resolve(0)

	const sourceOwner = String(source?.ownerId || 'local')
	const targetOwner = String(target?.ownerId || '')
	const sourceNote = { id: sourceId, ownerId: sourceOwner }
	const targetNote = { id: targetId, ownerId: targetOwner || 'local' }

	const task = chain.then(async () => {
		const sourceEntries = await listNoteVersions(sourceNote)
		if (!Array.isArray(sourceEntries) || !sourceEntries.length) return 0

		// 在队列内部重新读取目标当前历史，确保合并的是最新值而不是入队时快照。
		const existing = await listNoteVersions(targetNote)
		const current = Array.isArray(existing) ? existing : []
		const seen = new Set(current.map(item => item && item.id).filter(Boolean))
		const mirrored = []

		for (const entry of sourceEntries) {
			if (!entry || !entry.id || seen.has(entry.id)) continue
			seen.add(entry.id)
			mirrored.push({
				...entry,
				noteId: targetId,
				ownerId: targetOwner || entry.ownerId || 'local'
			})
		}

		if (!mirrored.length) return 0

		const merged = [...current, ...mirrored]
			.sort((a, b) => (Number(b?.at) || 0) - (Number(a?.at) || 0))
			.slice(0, LIMIT)
		await setMeta(keyFor(targetNote), merged)
		return mirrored.length
	})
	chain = task.catch(() => {})
	return task
}

/** 归属变化时把历史检查点一并迁移到新 owner，保持可追踪。 */
export function reassignNoteHistory(noteId, ownerId) {
	if (!noteId || !ownerId) return Promise.resolve()
	const task = chain.then(async () => {
		const entries = await listNoteVersions({ id: noteId, ownerId })
		if (!entries.length) return
		const next = entries.map(item => ({ ...item, ownerId }))
		await setMeta(`${PREFIX}${noteId}`, next.slice(0, LIMIT))
	})
	chain = task.catch(() => {})
	return task
}

export function recordNoteVersion(note, reason = 'edit') {
	if (!note?.id) return Promise.resolve()
	const snapshot = versionSnapshot(note, reason)
	const task = chain.then(async () => {
		const entries = await listNoteVersions(note)
		const previous = entries[0]
		if (previous && previous.title === snapshot.title && previous.content === snapshot.content && previous.category === snapshot.category && JSON.stringify(previous.tags) === JSON.stringify(snapshot.tags) && JSON.stringify(previous.cards) === JSON.stringify(snapshot.cards)) return
		// 自动保存密集发生时保留一分钟的一个检查点；冲突快照始终保留。
		if (reason === 'edit' && previous?.reason === 'edit' && snapshot.at - previous.at < 60000) return
		await setMeta(keyFor(note), [snapshot, ...entries].slice(0, LIMIT))
	})
	chain = task.catch(() => {})
	return task
}
