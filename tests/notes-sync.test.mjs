import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { configureRecycleBinStorage, listTrash, trashNote } from '../src/core/recycleBin.js'

function harness(initial = [], overrides = {}) {
	const database = new Map(initial.map(note => [note.id, structuredClone(note)]))
	const user = { cloud: true, loggedIn: true, id: 'author-a', name: '作者 A' }
	const pushed = [], discarded = [], history = [], activity = []
	let handlers
	const context = {
		console, Date, Math, Promise, Map, Set, JSON, Number, String, Boolean, Array,
		setTimeout() { return 1 }, reactive: value => value, watchEffect: fn => fn(),
		user, ensureUserLoaded() {}, hasCloudSession: () => true, isCloudAvailable: () => true,
		CLOUD_NOTE_ID_PATTERN: /^[A-Za-z0-9_-]{6,64}$/,
		getAllNotes: async () => [...database.values()], isFallbackMode: () => false,
		getMeta: async () => null, setMeta: async () => {},
		putNote: async value => { const saved = { ...structuredClone(value), revision: (database.get(value.id)?.revision || 0) + 1, savedAt: Date.now() }; database.set(saved.id, saved); return saved },
		deleteNoteFromIdb: async id => database.delete(id),
		readDraft: () => null, readAllDrafts: () => [], clearDraft() {},
		normalizeTitle: value => String(value || '').trim() || '无标题', summaryFromContent: value => String(value).slice(0, 80),
		isNoteDeleted: () => false,
		registerSyncHandlers: value => { handlers = value },
		syncAdapter: { mode: 'test', push: async note => { pushed.push(structuredClone(note)); return { ok: true } }, flush: async () => ({ ok: true }), discard: id => discarded.push(id), remove: async () => {} },
		fromCloudNote: raw => raw ? { ...raw, synced: true } : null,
		shouldAcceptRemote: (local, remote) => remote.updatedAt > local.updatedAt || remote.updatedAt === local.updatedAt && remote.cloudVersion > local.cloudVersion,
		canEditNote: note => Boolean(note && (note.ownerId === 'local' ? !user.cloud : note.ownerId === user.id)),
		canReadNote: note => Boolean(note && (note.published || note.ownerId === user.id || note.ownerId === 'local' && !user.cloud)),
		forgetNote() {}, demoNotes: [],
		trashNote: async () => {},
		normalizeFormulaCards: value => structuredClone(value || []),
		recordNoteVersion: async (note, reason = 'edit') => history.push({ note: structuredClone(note), reason }),
		recordNoteActivity: note => activity.push(note.id),
		cloudListMine: async () => ({ notes: [], hasMore: false }),
		cloudListPublic: async () => ({ notes: [], hasMore: false }),
		cloudGetNote: async () => { throw Object.assign(new Error('已删除'), { code: 'NOT_FOUND' }) },
		...overrides
	}
	const source = fs.readFileSync(new URL('../src/core/notesStore.js', import.meta.url), 'utf8')
		.replace(/^import[\s\S]*?from ['"][^'"]+['"]\r?\n/gm, '').replace(/^export /gm, '')
	vm.runInNewContext(`${source}\n globalThis.api = { ensureNotesLoaded, saveNote, deleteNote, getNoteById, refreshNoteFromCloud, syncNotesFromCloud, notes };`, context)
	return { ...context.api, user, database, pushed, discarded, history, activity, handlers: () => handlers }
}

const note = (extra = {}) => ({ id: 'note_abcdef', ownerId: 'author-a', title: '测试', content: '原正文', category: '数学', tags: [], attachments: [], cards: [], published: true, synced: true, cloudVersion: 1, createdAt: 100, updatedAt: 200, ...extra })

test('definitive remote withdrawal removes another author’s cached public copy', async () => {
	const h = harness([note({ ownerId: 'author-b' })])
	await h.ensureNotesLoaded()
	await assert.rejects(h.refreshNoteFromCloud('note_abcdef'), { code: 'NOT_FOUND' })
	assert.equal(h.getNoteById('note_abcdef'), null)
	assert.equal(h.database.has('note_abcdef'), false)
	assert.equal(h.pushed.length, 0)
})

test('network failures keep the offline copy', async () => {
	const h = harness([note()], { cloudGetNote: async () => { throw Object.assign(new Error('离线'), { code: 'NETWORK_ERROR' }) } })
	await h.ensureNotesLoaded()
	await assert.rejects(h.refreshNoteFromCloud('note_abcdef'), { code: 'NETWORK_ERROR' })
	assert.equal(h.getNoteById('note_abcdef').content, '原正文')
})

test('remote deletion preserves unsynced author edits as a new private copy', async () => {
	const h = harness([note({ content: '离线修改', synced: false })])
	await h.ensureNotesLoaded()
	await h.handlers().remoteMissing(h.getNoteById('note_abcdef'))
	assert.equal(h.getNoteById('note_abcdef'), null)
	assert.equal(h.notes.length, 1)
	assert.notEqual(h.notes[0].id, 'note_abcdef')
	assert.equal(h.notes[0].content, '离线修改')
	assert.equal(h.notes[0].published, false)
	assert.equal(h.notes[0].cloudVersion, 0)
	assert.equal(h.history[0].reason, 'remote-deleted')
})

test('an incomplete list is not treated as proof of deletion', async () => {
	let requests = 0
	const h = harness([note()], { cloudGetNote: async () => { requests++; return note() } })
	await h.ensureNotesLoaded()
	assert.equal((await h.syncNotesFromCloud()).ok, true)
	assert.equal(requests, 1)
	assert.ok(h.getNoteById('note_abcdef'))
})

test('account changes during a pull prevent the old response being merged', async () => {
	let resolveMine
	const h = harness([], { cloudListMine: () => new Promise(resolve => { resolveMine = resolve }) })
	await h.ensureNotesLoaded()
	const pending = h.syncNotesFromCloud()
	h.user.id = 'author-b'
	resolveMine({ notes: [note()], hasMore: false })
	assert.equal((await pending).reason, 'session-changed')
	assert.equal(h.notes.length, 0)
})

test('local edits retain cards against an older cloud response and record author activity once', async () => {
	const h = harness([note({ published: false })])
	await h.ensureNotesLoaded()
	const saved = await h.saveNote({ ...h.getNoteById('note_abcdef'), content: '新正文', cards: [{ id: 'card_1', type: 'quad', version: 1, params: { a: 2 } }], updatedAt: 300 })
	assert.equal(saved.synced, false)
	assert.equal(h.activity.length, 1)
	assert.equal(h.history.length, 1)
})

test('new cloud notes belong to the current uid before the first network response', async () => {
	const h = harness([])
	await h.ensureNotesLoaded()
	const saved = await h.saveNote({ id: 'new_note_123', title: '新笔记', content: '正文', ownerId: 'somebody-else', published: false })
	assert.equal(saved.ownerId, 'author-a')
	assert.equal(saved.synced, false)
})

test('an older cloud object without cards does not erase local knowledge blocks', async () => {
	const h = harness([note({ cards: [{ id: 'card_1', type: 'quad', version: 1, params: {} }] })], { cloudGetNote: async () => { const remote = note(); delete remote.cards; return remote } })
	await h.ensureNotesLoaded()
	await h.refreshNoteFromCloud('note_abcdef')
	assert.equal(h.getNoteById('note_abcdef').cards.length, 1)
})

test('the real deletion flow keeps a complete recoverable snapshot before removing a note', async () => {
	const metadata = new Map()
	const restore = configureRecycleBinStorage({ get: async key => structuredClone(metadata.get(key)), set: async (key, value) => metadata.set(key, structuredClone(value)) })
	try {
		const source = note({ attachments: [{ id: 'image_1', kind: 'image', dataUrl: 'data:image/png;base64,abc' }], cards: [{ id: 'card_1', type: 'quad', version: 1, params: { a: 2 } }] })
		const h = harness([source], { trashNote })
		await h.ensureNotesLoaded()
		assert.equal((await h.deleteNote(source.id)).ok, true)
		const entries = await listTrash(h.user)
		assert.equal(entries.length, 1)
		assert.equal(entries[0].content, source.content)
		assert.equal(entries[0].attachments[0].dataUrl, source.attachments[0].dataUrl)
		assert.equal(entries[0].cards[0].params.a, 2)
		assert.equal(h.database.has(source.id), false)
	} finally { restore() }
})

test('a failed recycle-bin write aborts deletion and leaves the original content intact', async () => {
	const restore = configureRecycleBinStorage({ get: async () => [], set: async () => { throw new Error('backup failed') } })
	try {
		const h = harness([note()], { trashNote })
		await h.ensureNotesLoaded()
		await assert.rejects(h.deleteNote('note_abcdef'), /backup failed/)
		assert.equal(h.database.get('note_abcdef').content, '原正文')
		assert.equal(h.getNoteById('note_abcdef').content, '原正文')
	} finally { restore() }
})
