import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { configureRecycleBinStorage, listTrash, trashNote } from '../src/core/recycleBin.js'

function harness(initial = [], overrides = {}) {
	const database = new Map(initial.map(note => [note.id, structuredClone(note)]))
	const metaStore = new Map()
	const user = { cloud: true, loggedIn: true, id: 'author-a', name: '作者 A' }
	const pushed = [], discarded = [], history = [], activity = [], historyMoves = []
	// 模拟真实 outbox：push 入队，discard / remove 出队；迁移状态只从这里查询。
	const outbox = new Map()
	const enqueueOutbox = value => {
		if (!value || !value.id) return
		outbox.set(String(value.id), {
			id: String(value.id),
			uid: String(value.ownerId || ''),
			type: 'save',
			updatedAt: Number(value.updatedAt) || 0
		})
	}
	const removeOutbox = id => { outbox.delete(String(id)) }
	let handlers
	let beforePut = null

	const putNote = async (value, options = {}) => {
		if (beforePut) await beforePut(value)
		const current = database.get(value.id)
		const saved = {
			...structuredClone(value),
			revision: (current?.revision || 0) + 1,
			updatedAt: options.preserveUpdatedAt ? value.updatedAt : Number(value.updatedAt) || Date.now(),
			savedAt: Date.now(),
			dirty: false
		}
		database.set(saved.id, saved)
		return structuredClone(saved)
	}

	const baseSyncAdapter = {
		mode: 'test',
		push: async note => {
			pushed.push(structuredClone(note))
			enqueueOutbox(note)
			return { ok: true, queued: true }
		},
		flush: async () => ({ ok: true }),
		discard: id => { discarded.push(id); removeOutbox(id) },
		remove: async id => { removeOutbox(id) },
		pendingFor: (id, uid = user.id) => {
			const item = outbox.get(String(id || ''))
			const owner = String(uid || '')
			return { queued: Boolean(item && (!owner || item.uid === owner)), uid: item?.uid }
		}
	}

	const context = {
		console, Date, Math, Promise, Map, Set, JSON, Number, String, Boolean, Array, Object, Error,
		structuredClone,
		setTimeout() { return 1 }, reactive: value => value, watchEffect: fn => fn(),
		user, ensureUserLoaded() {}, hasCloudSession: () => true, isCloudAvailable: () => true,
		CLOUD_NOTE_ID_PATTERN: /^[A-Za-z0-9_-]{6,64}$/,
		getAllNotes: async () => [...database.values()].map(item => structuredClone(item)), isFallbackMode: () => false,
		getMeta: async key => (metaStore.has(key) ? structuredClone(metaStore.get(key)) : undefined),
		setMeta: async (key, value) => { metaStore.set(key, structuredClone(value)); return value },
		putNote,
		deleteNoteFromIdb: async id => database.delete(id),
		readDraft: () => null, readAllDrafts: () => [], clearDraft() {},
		normalizeTitle: value => String(value || '').trim() || '无标题', summaryFromContent: value => String(value).slice(0, 80),
		isNoteDeleted: () => false,
		registerSyncHandlers: value => { handlers = value },
		syncAdapter: baseSyncAdapter,
		fromCloudNote: raw => raw ? { ...structuredClone(raw), synced: true } : null,
		shouldAcceptRemote: (local, remote) => remote.updatedAt > local.updatedAt || remote.updatedAt === local.updatedAt && remote.cloudVersion > local.cloudVersion,
		canEditNote: note => Boolean(note && (note.ownerId === 'local' ? !user.cloud : note.ownerId === user.id)),
		canReadNote: note => Boolean(note && (note.published || note.ownerId === user.id || note.ownerId === 'local' && !user.cloud)),
		forgetNote() {}, demoNotes: [],
		trashNote: async () => {},
		normalizeFormulaCards: value => structuredClone(value || []),
		recordNoteVersion: async (note, reason = 'edit') => history.push({ note: structuredClone(note), reason }),
		reassignNoteHistory: async (noteId, ownerId) => { historyMoves.push({ id: noteId, ownerId }); return 0 },
		recordNoteActivity: note => activity.push(note.id),
		recordWebActivity: () => {},
		listNoteVersions: async () => [],
		copyNoteHistory: async (source, target) => {
			const sourceId = String(source?.id || source || '')
			const targetId = String(target?.id || target || '')
			if (!sourceId || !targetId || sourceId === targetId) return 0
			const entries = await context.listNoteVersions(source)
			if (!Array.isArray(entries) || !entries.length) return 0
			const key = `note-history:v2:${targetId}`
			const existing = metaStore.has(key) ? metaStore.get(key) : []
			const seen = new Set(existing.map(item => item.id))
			const mirrored = entries
				.filter(item => item && !seen.has(item.id))
				.map(item => ({ ...structuredClone(item), noteId: targetId, ownerId: target.ownerId }))
			if (!mirrored.length) return 0
			const merged = [...existing, ...mirrored].sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0)).slice(0, 20)
			metaStore.set(key, merged)
			return mirrored.length
		},
		cloudListMine: async () => ({ notes: [], hasMore: false }),
		cloudListPublic: async () => ({ notes: [], hasMore: false }),
		cloudGetNote: async () => { throw Object.assign(new Error('已删除'), { code: 'NOT_FOUND' }) },
		...overrides
	}
	context.syncAdapter = { ...baseSyncAdapter, ...(overrides.syncAdapter || {}) }

	const source = fs.readFileSync(new URL('../src/core/notesStore.js', import.meta.url), 'utf8')
		.replace(/^import[\s\S]*?from ['"][^'"]+['"]\r?\n/gm, '').replace(/^export /gm, '')
	vm.runInNewContext(`${source}\n globalThis.api = { ensureNotesLoaded, saveNote, deleteNote, getNoteById, refreshNoteFromCloud, syncNotesFromCloud, migrateLocalNoteToCloud, migrationStatusFor, listLocalNotesForMigration, notes };`, context)
	return {
		...context.api,
		user, database, metaStore, pushed, discarded, history, activity, historyMoves,
		outbox, enqueueOutbox, removeOutbox, syncAdapter: context.syncAdapter,
		setBeforePut(fn) { beforePut = fn },
		handlers: () => handlers
	}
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

test('an identity switch during local deletion cannot attribute its cloud intent to the new account', async () => {
	let h, removal
	h = harness([note()], { deleteNoteFromIdb: async id => { h.user.id = 'author-b'; return h.database.delete(id) } })
	await h.ensureNotesLoaded()
	h.syncAdapter.remove = async (id, options) => { removal = { id, ...options }; return { ok: true, persisted: false } }
	const result = await h.deleteNote('note_abcdef')
	assert.equal(result.ok, true)
	assert.equal(result.cloudDeletePersisted, false)
	assert.equal(removal.uid, 'author-a')
	assert.equal(removal.cloud, true)
	assert.equal(h.user.id, 'author-b')
	assert.equal(h.database.has('note_abcdef'), false)
})

/* 本机笔记 → 云端账号的明确迁移 */

const tick = () => new Promise(resolve => setTimeout(resolve, 0))
async function waitFor(predicate, label = 'condition') {
	for (let index = 0; index < 200; index += 1) {
		if (predicate()) return
		await tick()
	}
	throw new Error('timeout: ' + label)
}

const localMigrationNote = (extra = {}) => ({
	id: 'n3',
	ownerId: 'local',
	title: '本机旧笔记',
	content: '本机正文',
	summary: '本机摘要',
	category: '数学',
	tags: ['代数', '函数'],
	attachments: [{ id: 'att1', name: '图.png', size: 12, kind: 'image', dataUrl: 'data:image/png;base64,AAA' }],
	cards: [{ id: 'c1', type: 'quad', version: 1, params: { a: 2 } }],
	published: true,
	synced: false,
	cloudVersion: 0,
	createdAt: 100,
	updatedAt: 200,
	revision: 1,
	...extra
})

test('migrating a short-ID local note creates a legal private copy and keeps the original', async () => {
	const entries = [{ id: 'v1', at: 150, reason: 'edit', noteId: 'n3', ownerId: 'local', title: '旧标题', content: '旧正文', category: '数学', tags: [], cards: [], updatedAt: 150 }]
	const h = harness([localMigrationNote()], { listNoteVersions: async () => entries })
	await h.ensureNotesLoaded()

	const result = await h.migrateLocalNoteToCloud('n3')

	assert.equal(result.ok, true)
	assert.equal(result.status, 'queued')
	assert.equal(result.cloudSynced, false)
	assert.equal(result.duplicate, false)
	assert.match(result.copy.id, /^[A-Za-z0-9_-]{6,64}$/)
	assert.notEqual(result.copy.id, 'n3')

	const copy = h.database.get(result.copy.id)
	assert.equal(copy.ownerId, 'author-a')
	assert.equal(copy.published, false)
	assert.equal(copy.migrationSourceId, 'n3')
	assert.equal(copy.title, '本机旧笔记')
	assert.equal(copy.content, '本机正文')
	assert.equal(copy.summary, '本机摘要')
	assert.equal(copy.category, '数学')
	assert.deepEqual(copy.tags, ['代数', '函数'])
	assert.deepEqual(copy.cards, [{ id: 'c1', type: 'quad', version: 1, params: { a: 2 } }])
	assert.equal(copy.attachments[0].dataUrl, 'data:image/png;base64,AAA')

	assert.equal(h.database.get('n3').ownerId, 'local')
	assert.equal(h.database.get('n3').title, '本机旧笔记')
	assert.equal(h.database.get('n3').published, true)

	assert.equal(h.pushed.length, 1)
	assert.equal(h.pushed[0].id, result.copy.id)
	assert.equal(h.pushed.some(note => note.id === 'n3'), false)

	assert.equal(result.historyCopied, 1)
	const mirrored = h.metaStore.get('note-history:v2:' + result.copy.id)
	assert.equal(mirrored[0].noteId, result.copy.id)
	assert.equal(mirrored[0].ownerId, 'author-a')
	assert.equal(h.migrationStatusFor('n3').status, 'queued')
	assert.deepEqual(Array.from(h.listLocalNotesForMigration(), note => note.id), ['n3'])
})

test('migration rejects other cloud users and never reuses their copies', async () => {
	const otherCopy = note({ id: 'note_other_copy', ownerId: 'author-b', migrationSourceId: 'n3', title: 'B 的副本', content: 'B 的正文' })
	const h = harness([localMigrationNote(), otherCopy])
	await h.ensureNotesLoaded()

	const status = h.migrationStatusFor('n3')
	assert.equal(status.status, 'none')
	assert.equal(status.copy, null)

	const rejected = await h.migrateLocalNoteToCloud('note_other_copy')
	assert.equal(rejected.ok, false)
	assert.equal(rejected.reason, 'not-local')
	assert.equal(h.database.get('note_other_copy').ownerId, 'author-b')
	assert.equal(h.database.get('note_other_copy').content, 'B 的正文')

	const demo = note({ id: 'n1', ownerId: 'demo-other', migrationSourceId: 'n3' })
	const h2 = harness([localMigrationNote(), demo])
	await h2.ensureNotesLoaded()
	const demoRejected = await h2.migrateLocalNoteToCloud('n1')
	assert.equal(demoRejected.ok, false)
	assert.equal(demoRejected.reason, 'not-local')

	const result = await h.migrateLocalNoteToCloud('n3')
	assert.equal(result.ok, true)
	assert.notEqual(result.copy.id, 'note_other_copy')
	assert.equal(result.copy.ownerId, 'author-a')
	assert.equal(result.copy.title, '本机旧笔记')
	assert.equal(h.database.get('note_other_copy').content, 'B 的正文')
})

test('repeated migration clicks reuse one copy and a cloud-confirmed copy is not pushed again', async () => {
	const h = harness([localMigrationNote()])
	await h.ensureNotesLoaded()

	const first = await h.migrateLocalNoteToCloud('n3')
	const second = await h.migrateLocalNoteToCloud('n3')

	assert.equal(second.duplicate, true)
	assert.equal(second.copy.id, first.copy.id)
	assert.equal([...h.database.keys()].filter(id => id !== 'n3').length, 1)

	await h.handlers().applyCloudNote(
		{
			id: first.copy.id,
			ownerId: 'author-a',
			title: '本机旧笔记',
			content: '本机正文',
			summary: '本机摘要',
			category: '数学',
			tags: ['代数', '函数'],
			cards: [{ id: 'c1', type: 'quad', version: 1, params: { a: 2 } }],
			published: false,
			updatedAt: 200,
			cloudVersion: 1
		},
		first.copy.id
	)

	assert.equal(h.migrationStatusFor('n3').status, 'cloud')
	assert.equal(h.database.get(first.copy.id).migrationSourceId, 'n3')

	const pushesBefore = h.pushed.length
	const third = await h.migrateLocalNoteToCloud('n3')
	assert.equal(third.ok, true)
	assert.equal(third.status, 'cloud')
	assert.equal(third.duplicate, true)
	assert.equal(h.pushed.length, pushesBefore)
})

test('a push failure keeps a local copy and retry does not create a second copy', async () => {
	let calls = 0
	let fail = true
	let h
	h = harness([localMigrationNote()], {
		syncAdapter: {
			push: async value => {
				calls += 1
				if (fail) return { ok: false, skipped: true, reason: 'cloud-sync-not-ready' }
				h.pushed.push(structuredClone(value))
				h.enqueueOutbox(value)
				return { ok: true, queued: true }
			}
		}
	})
	await h.ensureNotesLoaded()

	const first = await h.migrateLocalNoteToCloud('n3')
	assert.equal(first.ok, false)
	assert.equal(first.status, 'local')
	assert.equal(first.duplicate, false)
	// 真实 outbox 为空：不能再靠笔记上的旧 migrationState 假显示已排队
	assert.equal(h.outbox.has(first.copy.id), false)
	assert.equal(h.migrationStatusFor('n3').status, 'local')
	assert.equal(h.database.has('n3'), true)

	fail = false
	const second = await h.migrateLocalNoteToCloud('n3')
	assert.equal(second.ok, true)
	assert.equal(second.status, 'queued')
	assert.equal(second.duplicate, true)
	assert.equal(second.copy.id, first.copy.id)
	assert.equal(calls, 2)
	assert.equal([...h.database.keys()].filter(id => id !== 'n3').length, 1)
	assert.equal(h.outbox.has(first.copy.id), true)
	assert.equal(h.migrationStatusFor('n3').status, 'queued')
})

test('a storage failure creates no copy and never reports success', async () => {
	const h = harness([localMigrationNote()], {
		putNote: async () => { throw new Error('quota exceeded') }
	})
	await h.ensureNotesLoaded()

	const result = await h.migrateLocalNoteToCloud('n3')

	assert.equal(result.ok, false)
	assert.equal(result.reason, 'storage-failed')
	assert.equal(h.pushed.length, 0)
	assert.equal(h.database.get('n3').ownerId, 'local')
	assert.equal(h.database.get('n3').content, '本机正文')
	assert.equal(h.notes.length, 1)
	assert.equal(h.listLocalNotesForMigration().length, 1)
})

test('an account switch during the copy write removes the orphan copy and attributes nothing to the new account', async () => {
	let release
	const h = harness([localMigrationNote()])
	await h.ensureNotesLoaded()

	h.setBeforePut(() => new Promise(resolve => { release = resolve }))
	const task = h.migrateLocalNoteToCloud('n3')
	await waitFor(() => Boolean(release), 'putNote entered')

	h.user.id = 'author-b'
	h.user.name = '作者 B'
	release()

	const result = await task
	assert.equal(result.ok, false)
	assert.equal(result.reason, 'session-changed')
	assert.equal(h.pushed.length, 0)
	assert.equal(h.database.get('n3').ownerId, 'local')
	assert.equal([...h.database.keys()].filter(id => id !== 'n3').length, 0)
	assert.equal(h.notes.length, 1)
	assert.equal(h.migrationStatusFor('n3').status, 'none')
	assert.equal(h.listLocalNotesForMigration().length, 1)
})

test('two simultaneous migration calls share one in-flight copy', async () => {
	const h = harness([localMigrationNote()])
	await h.ensureNotesLoaded()

	const [first, second] = await Promise.all([
		h.migrateLocalNoteToCloud('n3'),
		h.migrateLocalNoteToCloud('n3')
	])

	assert.equal(first.copy.id, second.copy.id)
	assert.equal([...h.database.keys()].filter(id => id !== 'n3').length, 1)
	assert.equal(h.pushed.length, 1)
})

test('loading notes with a cloud account never auto-migrates local notes', async () => {
	const h = harness([localMigrationNote()])
	await h.ensureNotesLoaded()

	assert.equal(h.pushed.length, 0)
	assert.equal(h.database.size, 1)
	assert.equal(h.database.get('n3').ownerId, 'local')
	assert.equal(h.notes.length, 1)
})

test('migration without a cloud session is rejected and creates nothing', async () => {
	const h = harness([localMigrationNote()])
	await h.ensureNotesLoaded()
	h.user.cloud = false
	h.user.loggedIn = false

	const result = await h.migrateLocalNoteToCloud('n3')

	assert.equal(result.ok, false)
	assert.equal(result.reason, 'no-cloud-session')
	assert.equal(h.database.size, 1)
	assert.equal(h.pushed.length, 0)
})

/* 迁移与后台 push / 云回写 / 删除真正交错时的回归 */

function blockingPushHarness() {
	let releasePush = null
	let blocked = false
	let copyId = ''
	let h
	h = harness([localMigrationNote()], {
		syncAdapter: {
			push: async value => {
				if (!blocked) {
					blocked = true
					copyId = value.id
					// 真实 push 先入 outbox 再返回；这里入队后停住等待测试推进。
					h.enqueueOutbox(value)
					await new Promise(resolve => { releasePush = resolve })
				} else {
					h.enqueueOutbox(value)
				}
				return { ok: true, queued: true }
			}
		}
	})
	return {
		h,
		get copyId() { return copyId },
		waitPush: () => waitFor(() => Boolean(releasePush), 'push entered'),
		release: () => releasePush && releasePush()
	}
}

test('editing the copy while push is in flight is not overwritten by the old snapshot', async () => {
	const gate = blockingPushHarness()
	const { h } = gate
	await h.ensureNotesLoaded()

	const task = h.migrateLocalNoteToCloud('n3')
	await gate.waitPush()

	const copy = h.getNoteById(gate.copyId)
	assert.ok(copy)
	await h.saveNote({ ...copy, content: 'push 期间编辑的正文', updatedAt: 999 })
	assert.equal(h.database.get(gate.copyId).content, 'push 期间编辑的正文')

	gate.release()
	const result = await task

	assert.equal(result.copy.id, gate.copyId)
	assert.equal(h.database.get(gate.copyId).content, 'push 期间编辑的正文')
	assert.equal(h.getNoteById(gate.copyId).content, 'push 期间编辑的正文')
	assert.equal(h.database.get(gate.copyId).updatedAt, 999)
})

test('a cloud confirmation during push is not reverted to version 0', async () => {
	const gate = blockingPushHarness()
	const { h } = gate
	await h.ensureNotesLoaded()

	const task = h.migrateLocalNoteToCloud('n3')
	await gate.waitPush()

	await h.handlers().applyCloudNote(
		{
			id: gate.copyId,
			ownerId: 'author-a',
			title: '本机旧笔记',
			content: '本机正文',
			summary: '本机摘要',
			category: '数学',
			tags: ['代数', '函数'],
			cards: [{ id: 'c1', type: 'quad', version: 1, params: { a: 2 } }],
			published: false,
			updatedAt: 200,
			cloudVersion: 1
		},
		gate.copyId
	)
	assert.equal(h.database.get(gate.copyId).cloudVersion, 1)
	assert.equal(h.database.get(gate.copyId).synced, true)

	gate.release()
	const result = await task

	assert.equal(h.database.get(gate.copyId).cloudVersion, 1, '旧快照不得把 version 回退到 0')
	assert.equal(h.database.get(gate.copyId).synced, true, '旧快照不得把 synced 回退')
	assert.equal(h.migrationStatusFor('n3').status, 'cloud')
	assert.equal(result.status, 'cloud')
})

test('deleting the copy while push is in flight does not resurrect it', async () => {
	const gate = blockingPushHarness()
	const { h } = gate
	await h.ensureNotesLoaded()

	const task = h.migrateLocalNoteToCloud('n3')
	await gate.waitPush()

	assert.equal((await h.deleteNote(gate.copyId)).ok, true)
	assert.equal(h.database.has(gate.copyId), false)
	assert.equal(h.getNoteById(gate.copyId), null)

	gate.release()
	const result = await task

	assert.equal(result.ok, false)
	assert.equal(h.database.has(gate.copyId), false, 'push 结束不得把已删除副本写回')
	assert.equal(h.getNoteById(gate.copyId), null)
	assert.equal(h.migrationStatusFor('n3').status, 'none')
	assert.equal(h.listLocalNotesForMigration().length, 1, '原本机笔记仍在')
})

test('migration status follows the real outbox when a pending item leaves the queue', async () => {
	const h = harness([localMigrationNote()])
	await h.ensureNotesLoaded()

	const result = await h.migrateLocalNoteToCloud('n3')
	assert.equal(result.status, 'queued')
	assert.equal(h.migrationStatusFor('n3').status, 'queued')

	// 模拟永久失败 / 删除后出队：状态不能再假显示「等待同步」。
	h.removeOutbox(result.copy.id)
	assert.equal(h.migrationStatusFor('n3').status, 'local')

	const retry = await h.migrateLocalNoteToCloud('n3')
	assert.equal(retry.duplicate, true)
	assert.equal(retry.copy.id, result.copy.id)
	assert.equal(retry.status, 'queued')
	assert.equal([...h.database.keys()].filter(id => id !== 'n3').length, 1)
})

test('an in-memory-only migration queue is never described as reliably queued', async () => {
	const h = harness([localMigrationNote()])
	await h.ensureNotesLoaded()
	let persisted = false
	h.syncAdapter.pendingFor = () => ({ queued: true, persisted })
	h.syncAdapter.push = async () => ({ ok: false, queued: true, persisted: false, reason: 'persist-failed' })
	const result = await h.migrateLocalNoteToCloud('n3')
	assert.equal(result.ok, false)
	assert.equal(result.status, 'local')
	assert.equal(h.migrationStatusFor('n3').status, 'local')
	assert.ok(h.getNoteById('n3'))
	assert.ok(h.getNoteById(result.copy.id))
	persisted = true
	assert.equal(h.migrationStatusFor('n3').status, 'queued')
})

test('history copied to the copy keeps checkpoints added during migration', async () => {
	const entries = [{ id: 'v1', at: 150, reason: 'edit', noteId: 'n3', ownerId: 'local', title: '旧标题', content: '旧正文', category: '数学', tags: [], cards: [], updatedAt: 150 }]
	const h = harness([localMigrationNote()], { listNoteVersions: async () => entries })
	await h.ensureNotesLoaded()

	let seeded = false
	h.setBeforePut(value => {
		if (seeded || value.migrationSourceId !== 'n3') return
		seeded = true
		// 模拟迁移期间副本已经有了一份更新的检查点
		h.metaStore.set(`note-history:v2:${value.id}`, [{
			id: 'existing-target',
			at: 600,
			reason: 'edit',
			noteId: value.id,
			ownerId: 'author-a',
			title: '副本新历史',
			content: '更新',
			category: '数学',
			tags: [],
			cards: [],
			updatedAt: 600
		}])
	})

	const result = await h.migrateLocalNoteToCloud('n3')
	assert.equal(result.historyCopied, 1)

	const merged = h.metaStore.get('note-history:v2:' + result.copy.id)
	assert.equal(merged.length, 2)
	assert.equal(merged[0].id, 'existing-target', '更新的检查点仍在前')
	assert.ok(merged.some(item => item.id === 'existing-target'))
	assert.ok(merged.some(item => item.id === 'v1'))
})

test('reactive attachments are deep-cloned before the IDB put', async () => {
	const h = harness([])
	await h.ensureNotesLoaded()
	// 模拟 attachments.value 里的 Vue 响应式 Proxy：顶层和嵌套 upload 都不能进 IDB。
	const upload = new Proxy({ status: 'local', provider: null, objectKey: null, remoteId: null, uploadedAt: null }, {})
	const attachment = new Proxy({ id: 'att_1', name: 'x.pdf', type: 'application/pdf', size: 10, kind: 'pdf', dataUrl: 'data:application/pdf;base64,JVBERi0=', upload }, {})
	const saved = await h.saveNote({ id: 'new_note_att', title: '带附件', content: '', attachments: [attachment], published: false })
	assert.equal(saved.attachments.length, 1)
	assert.deepEqual(saved.attachments[0].upload, { status: 'local', provider: null, objectKey: null, remoteId: null, uploadedAt: null })
})
