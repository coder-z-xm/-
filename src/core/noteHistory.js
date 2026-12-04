import { getMeta, setMeta } from './idb.js'

const LIMIT = 20
let chain = Promise.resolve()
const keyFor = note => `note-history:v1:${note.ownerId || 'local'}:${note.id}`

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
	return Array.isArray(saved) ? saved.filter(item => item?.noteId === note.id && item.ownerId === (note.ownerId || 'local')) : []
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
