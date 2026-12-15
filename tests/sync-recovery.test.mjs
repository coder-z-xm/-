/**
 * 知序 · 同步恢复 / 身份 / 本机认领行为测试。
 *
 * 与 sync-adversarial.test.mjs 分开：
 * - adversarial 保留 16 条流程，验证 9 个缺陷修复与既有防线；
 * - 本文件新增 local 笔记认领、显式迁移、saveNote 各阶段身份变化、历史迁移等回归。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'

const root = new URL('../', import.meta.url)
const read = path => fs.readFileSync(new URL(path, root), 'utf8')
const NL = String.fromCharCode(10)
const stripModule = source =>
	source
		.split(NL)
		.filter(line => !line.trimStart().startsWith('import '))
		.map(line => line.replace(/^export /, ''))
		.join(NL)

const tick = () => new Promise(resolve => setTimeout(resolve, 0))
const waitFor = async (predicate, label = 'condition') => {
	for (let index = 0; index < 200; index += 1) {
		if (predicate()) return
		await tick()
	}
	throw new Error(`timeout: ${label}`)
}

function notesHarness(initial = [], overrides = {}) {
	const database = new Map(initial.map(note => [note.id, structuredClone(note)]))
	const pushed = []
	const outbox = new Map()
	const removed = []
	const cleared = []
	const activity = []
	const historyMoves = []
	const user = { cloud: true, loggedIn: true, id: 'author-a', name: '作者 A' }
	let handlers = null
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

	const context = {
		console, Date, Math, Promise, Map, Set, JSON, Number, String, Boolean, Array, Object, Error,
		structuredClone,
		reactive: value => value,
		watchEffect: fn => fn(),
		setTimeout: () => 1,
		user,
		ensureUserLoaded() {},
		hasCloudSession: () => Boolean(user.cloud && user.loggedIn),
		isCloudAvailable: () => true,
		CLOUD_NOTE_ID_PATTERN: /^[A-Za-z0-9_-]{6,64}$/,
		getAllNotes: async () => [...database.values()].map(item => structuredClone(item)),
		isFallbackMode: () => false,
		getMeta: async () => null,
		setMeta: async () => {},
		putNote,
		deleteNoteFromIdb: async id => { database.delete(id); return true },
		readDraft: () => null,
		readAllDrafts: () => [],
		clearDraft: id => { cleared.push(id) },
		normalizeTitle: value => String(value || '').trim() || '未命名笔记',
		summaryFromContent: value => String(value || '').slice(0, 80),
		isNoteDeleted: () => false,
		registerSyncHandlers: value => { handlers = value },
		syncAdapter: {
			mode: 'test',
			push: async note => {
				pushed.push(structuredClone(note))
				outbox.set(String(note.id), { id: String(note.id), uid: String(note.ownerId || ''), type: 'save' })
				return { ok: true }
			},
			flush: async () => ({ ok: true }),
			discard: id => { outbox.delete(String(id || '')) },
			remove: async (id, options = {}) => {
				outbox.delete(String(id || ''))
				removed.push({ id, options })
				return { ok: true }
			},
			pendingFor: (id, uid = user.id) => {
				const item = outbox.get(String(id || ''))
				const owner = String(uid || '')
				return { queued: Boolean(item && (!owner || item.uid === owner)), uid: item?.uid }
			}
		},
		fromCloudNote: raw => (raw ? { ...structuredClone(raw), synced: true } : null),
		shouldAcceptRemote: (local, remote) =>
			remote.updatedAt > local.updatedAt ||
			(remote.updatedAt === local.updatedAt && remote.cloudVersion > local.cloudVersion),
		canEditNote: note => Boolean(note && (note.ownerId === 'local' ? !user.cloud : note.ownerId === 'demo-other' ? false : user.cloud && user.loggedIn && user.id === note.ownerId)),
		canReadNote: note => Boolean(note && (note.published || (note.ownerId === 'local' ? !user.cloud : note.ownerId === 'demo-other' ? false : user.cloud && user.loggedIn && user.id === note.ownerId))),
		forgetNote() {},
		trashNote: async () => {},
		demoNotes: [],
		normalizeFormulaCards: value => (Array.isArray(value) ? structuredClone(value) : []),
		recordNoteVersion: async () => {},
		reassignNoteHistory: async (id, ownerId) => { historyMoves.push({ id, ownerId }) },
		listNoteVersions: async () => [],
		copyNoteHistory: async () => 0,
		recordNoteActivity: note => activity.push(note.id),
		recordWebActivity: () => {},
		cloudListMine: async () => ({ notes: [], hasMore: false }),
		cloudListPublic: async () => ({ notes: [], hasMore: false }),
		cloudGetNote: async () => { throw Object.assign(new Error('已删除'), { code: 'NOT_FOUND' }) },
		...overrides
	}

	context.syncAdapter = { ...context.syncAdapter, ...(overrides.syncAdapter || {}) }

	vm.runInNewContext(
		`${stripModule(read('src/core/notesStore.js'))}
		 globalThis.api = {
			ensureNotesLoaded, saveNote, deleteNote, getNoteById, migrateLocalNoteToCloud,
			notes, visibleNotes, storeState
		 };`,
		context
	)

	return {
		...context.api,
		user, database, pushed, outbox, removed, cleared, activity, historyMoves,
		setBeforePut(fn) { beforePut = fn },
		handlers: () => handlers
	}
}

const localNote = (extra = {}) => ({
	id: 'note_local_1', ownerId: 'local', title: '本机笔记', content: '本机正文',
	category: '数学', tags: [], attachments: [], cards: [], published: false,
	synced: false, cloudVersion: 0, createdAt: 100, updatedAt: 200, revision: 1,
	...extra
})

test('a legacy local draft is not implicitly claimed by a logged-in cloud account', async () => {
	const draft = {
		id: 'legacy_draft_1', title: '旧本机草稿', content: '共享设备上的旧内容',
		category: '', tags: [], attachments: [], cards: [], published: false,
		ownerId: 'local', updatedAt: 500, baseRevision: 0, dirty: true
	}
	const h = notesHarness([], { readAllDrafts: () => [draft], readDraft: () => draft })
	await h.ensureNotesLoaded()

	assert.equal(h.notes.length, 0, 'new cloud account must not receive an old local draft')
	assert.equal(h.cleared.includes('legacy_draft_1'), false, 'old local draft must be preserved for its owner')
})

test('an explicit migration copies a local note to the current account and keeps the original', async () => {
	const h = notesHarness([localNote()])
	await h.ensureNotesLoaded()

	const result = await h.migrateLocalNoteToCloud('note_local_1')

	assert.equal(result.ok, true)
	assert.equal(result.status, 'queued')
	assert.equal(result.copy.ownerId, 'author-a')
	assert.equal(result.copy.migrationSourceId, 'note_local_1')
	assert.equal(result.copy.published, false)
	// 原本机笔记保留，不被改写 / 占用 ID
	assert.equal(h.database.get('note_local_1').ownerId, 'local')
	assert.equal(h.pushed.some(note => note.id === result.copy.id), true)
	assert.equal(h.pushed.some(note => note.id === 'note_local_1'), false)
})

test('saveNote commits nothing to the new account when the identity changes during putNote', async () => {
	const initial = {
		id: 'note_abcdef', ownerId: 'author-a', title: '测试', content: '原正文',
		category: '数学', tags: [], attachments: [], cards: [], published: false,
		synced: true, cloudVersion: 1, createdAt: 100, updatedAt: 200, revision: 1
	}
	let releasePut
	const h = notesHarness([initial], {
		readDraft: () => ({ id: 'note_abcdef', title: '测试', content: '新正文', tags: [], attachments: [], cards: [], published: false, dirty: true })
	})
	await h.ensureNotesLoaded()

	h.setBeforePut(() => new Promise(resolve => { releasePut = resolve }))
	const task = h.saveNote({ ...h.getNoteById('note_abcdef'), content: '新正文', updatedAt: 300 })
	await waitFor(() => Boolean(releasePut), 'putNote entered')

	h.user.id = 'author-b'
	h.user.name = '作者 B'
	releasePut()
	const saved = await task

	assert.equal(saved, null, 'save must not surface as a success for the new account')
	assert.equal(h.pushed.length, 0, 'must not push the old account content under the new token')
	assert.equal(h.activity.length, 0, 'must not record the old save as new-account activity')
	assert.equal(h.cleared.includes('note_abcdef'), false, 'must not clear the old account draft')
})

test('saveNote stops before putNote when the identity changes while history is recorded', async () => {
	const initial = {
		id: 'note_abcdef', ownerId: 'author-a', title: '测试', content: '原正文',
		category: '数学', tags: [], attachments: [], cards: [], published: false,
		synced: true, cloudVersion: 1, createdAt: 100, updatedAt: 200, revision: 1
	}
	let releaseHistory
	const h = notesHarness([initial], {
		recordNoteVersion: () => new Promise(resolve => { releaseHistory = resolve })
	})
	await h.ensureNotesLoaded()

	const task = h.saveNote({ ...h.getNoteById('note_abcdef'), content: '新正文', updatedAt: 300 })
	await waitFor(() => Boolean(releaseHistory), 'recordNoteVersion entered')
	h.user.id = 'author-b'
	releaseHistory()

	await assert.rejects(task, /账号已切换/)
	assert.equal(h.database.get('note_abcdef').content, '原正文', 'putNote must not run for the new account')
	assert.equal(h.pushed.length, 0)
	assert.equal(h.activity.length, 0)
})

test('note history follows an owner change and stays readable by note id', async () => {
	const meta = new Map()
	const context = {
		console, Date, Math, Promise, Map, Set, JSON, Number, String, Boolean, Array, Object, Error,
		structuredClone,
		getMeta: async key => {
			const value = meta.get(key)
			return value === undefined ? undefined : structuredClone(value)
		},
		setMeta: async (key, value) => { meta.set(key, structuredClone(value)); return value }
	}
	vm.runInNewContext(
		`${stripModule(read('src/core/noteHistory.js'))}
		 globalThis.api = { listNoteVersions, recordNoteVersion, reassignNoteHistory, versionSnapshot };`,
		context
	)

	const snapshot = {
		id: 'h1', at: 100, reason: 'edit', noteId: 'note_abcdef', ownerId: 'local',
		title: '旧标题', content: '旧正文', category: '数学', tags: [], cards: [], updatedAt: 100
	}
	meta.set('note-history:v1:local:note_abcdef', [snapshot])

	const before = await context.api.listNoteVersions({ id: 'note_abcdef', ownerId: 'author-a' })
	assert.equal(before.length, 1, 'legacy local history must be found before migration')

	await context.api.reassignNoteHistory('note_abcdef', 'author-a')
	const after = await context.api.listNoteVersions({ id: 'note_abcdef', ownerId: 'author-a' })
	assert.equal(after.length, 1)
	assert.equal(after[0].ownerId, 'author-a', 'history checkpoints must move with the note owner')
})

test('canEditNote never grants edit without read access to a local note', async () => {
	const context = {
		isBlockedAuthor:()=>false,
		user: { cloud: true, loggedIn: true, id: 'author-a', name: '作者 A' }
	}
	vm.runInNewContext(
		`${stripModule(read('src/core/permissions.js'))}
		 globalThis.api = { canEditNote, canReadNote };`,
		context
	)

	const local = { id: 'note_abcdef', ownerId: 'local', published: false }
	assert.equal(context.api.canReadNote(local), false)
	assert.equal(context.api.canEditNote(local), false)

	context.user.cloud = false
	assert.equal(context.api.canReadNote(local), true)
	assert.equal(context.api.canEditNote(local), true)
})

test('a stale cloud response cannot resurrect a locally deleted note', async () => {
	const h = notesHarness([localNote()])
	await h.ensureNotesLoaded()

	// 退出云端身份后，本机 local 笔记可读可编辑；删除后任何迟到的云端响应都不能写回。
	h.user.cloud = false
	h.user.loggedIn = true
	h.user.id = 'local-user'
	assert.equal((await h.deleteNote('note_local_1')).ok, true)
	await h.handlers().applyCloudNote(
		{
			id: 'note_local_1', ownerId: 'local', title: '迟到的云端响应',
			content: '不应回写', published: false, updatedAt: 300, cloudVersion: 1
		},
		'note_local_1'
	)

	assert.equal(h.getNoteById('note_local_1'), null, 'deleted local note must not be re-inserted by a stale response')
	assert.equal(h.database.has('note_local_1'), false)
})
