/**
 * 知序 · 同步 / 分享 adversarial 交叉审查测试
 * 只读审查用；本文件不修改任何业务源码。
 * 标记 [BUG] 的用例在当前实现下会失败，对应报告
 * .codex_tmp/models/deepseek-sync-review.md 中的根因与最小修法。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'

const root = new URL('../', import.meta.url)
const read = path => fs.readFileSync(new URL(path, root), 'utf8')
const stripModule = source =>
	source.replace(/^import[\s\S]*?from ['"][^'"]+['"]\r?\n/gm, '').replace(/^export /gm, '')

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
	const tombstones = new Set()
	const pushed = []
	const discarded = []
	const removed = []
	const cleared = []
	const history = []
	const activity = []
	const user = { cloud: true, loggedIn: true, id: 'author-a', name: '作者 A' }
	let handlers = null

	const putNote = async (value, options = {}) => {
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
		isNoteDeleted: id => tombstones.has(String(id || '')),
		registerSyncHandlers: value => { handlers = value },
		syncAdapter: {
			mode: 'test',
			push: async note => { pushed.push(structuredClone(note)); return { ok: true } },
			flush: async () => ({ ok: true }),
			discard: id => { discarded.push(id) },
			remove: async (id, options = {}) => {
				removed.push({ id, options })
				if (options.cloud) tombstones.add(id)
				return { ok: true }
			},
			pendingFor: () => ({ queued: false })
		},
		fromCloudNote: raw => (raw ? { ...structuredClone(raw), synced: true } : null),
		shouldAcceptRemote: (local, remote) =>
			remote.updatedAt > local.updatedAt ||
			(remote.updatedAt === local.updatedAt && remote.cloudVersion > local.cloudVersion),
		// 与 src/core/permissions.js 保持一致：可编辑必须可读；登录云后 local 不可编辑。
		canEditNote: note => Boolean(note && (note.ownerId === 'local' ? !user.cloud : note.ownerId === 'demo-other' ? false : user.cloud && user.loggedIn && user.id === note.ownerId)),
		canReadNote: note => Boolean(note && (note.published || (note.ownerId === 'local' ? !user.cloud : note.ownerId === 'demo-other' ? false : user.cloud && user.loggedIn && user.id === note.ownerId))),
		forgetNote() {},
		trashNote: async () => {},
		demoNotes: [],
		normalizeFormulaCards: value => (Array.isArray(value) ? structuredClone(value) : []),
		recordNoteVersion: async (note, reason = 'edit') => { history.push({ note: structuredClone(note), reason }) },
		recordNoteActivity: note => activity.push(note.id),
		recordWebActivity: () => {},
		copyNoteHistory: async () => 0,
		cloudListMine: async () => ({ notes: [], hasMore: false }),
		cloudListPublic: async () => ({ notes: [], hasMore: false }),
		cloudGetNote: async () => { throw Object.assign(new Error('已删除'), { code: 'NOT_FOUND' }) },
		...overrides
	}

	context.syncAdapter = { ...context.syncAdapter, ...(overrides.syncAdapter || {}) }

	vm.runInNewContext(
		`${stripModule(read('src/core/notesStore.js'))}
		 globalThis.api = { ensureNotesLoaded, saveNote, deleteNote, getNoteById, refreshNoteFromCloud, syncNotesFromCloud, notes, visibleNotes, storeState };`,
		context
	)

	return {
		...context.api,
		user, database, pushed, discarded, removed, cleared, history, activity,
		handlers: () => handlers
	}
}
function syncHarness({ seedQueue = [], seedTombstones = [], user: initialUser, overrides = {} } = {}) {
	const storage = new Map()
	if (seedQueue.length) storage.set('zhixu:sync-queue:v1', JSON.stringify(seedQueue))
	if (seedTombstones.length) storage.set('zhixu:deleted-ids:v1', JSON.stringify(seedTombstones))

	const localStorage = {
		getItem: key => (storage.has(key) ? storage.get(key) : null),
		setItem: (key, value) => storage.set(key, String(value)),
		removeItem: key => storage.delete(key),
		get length() { return storage.size },
		key: index => [...storage.keys()][index] ?? null
	}

	const user = initialUser || { cloud: true, loggedIn: true, id: 'user-a', name: 'A' }
	const calls = { create: [], update: [], remove: [], applied: [], meta: [] }
	let handlers = {}

	const base = {
		console, Date, Math, Promise, Map, Set, JSON, Number, String, Boolean, Array, Object, Error,
		structuredClone,
		reactive: value => value,
		setTimeout: () => 1,
		clearTimeout: () => {},
		localStorage,
		user,
		hasCloudSession: () => true,
		CLOUD_NOTE_ID_PATTERN: /^[A-Za-z0-9_-]{6,64}$/,
		toCloudPayload: note => ({
			id: String(note?.id || ''),
			title: String(note?.title || ''),
			content: String(note?.content || ''),
			summary: String(note?.summary || ''),
			category: String(note?.category || '未分类'),
			tags: Array.isArray(note?.tags) ? [...note.tags] : [],
			cards: Array.isArray(note?.cards) ? structuredClone(note.cards) : [],
			shared: Boolean(note?.published)
		}),
		validateCloudNote: () => ({ ok: true }),
		fromCloudNote: doc => (doc
			? {
				id: String(doc.id || ''),
				ownerId: String(doc.ownerId || ''),
				title: String(doc.title || ''),
				content: String(doc.content || ''),
				summary: String(doc.summary || ''),
				category: String(doc.category || '未分类'),
				tags: Array.isArray(doc.tags) ? [...doc.tags] : [],
				...(Array.isArray(doc.cards) ? { cards: structuredClone(doc.cards) } : {}),
				published: Boolean(doc.published),
				author: String(doc.author || '知序用户'),
				createdAt: Number(doc.createdAt) || 0,
				updatedAt: Number(doc.updatedAt) || 0,
				cloudVersion: Number(doc.cloudVersion) || 0,
				synced: true
			}
			: null),
		cloudCreateNote: async payload => {
			calls.create.push(structuredClone(payload))
			return {
				id: payload.id, ownerId: user.id, title: payload.title, content: payload.content,
				summary: payload.summary, category: payload.category, tags: payload.tags,
				cards: payload.cards, published: payload.shared,
				updatedAt: 1000, cloudVersion: 1, author: user.name
			}
		},
		cloudUpdateNote: async (id, payload, baseVersion) => {
			calls.update.push({ id, payload: structuredClone(payload), baseVersion })
			return {
				id, ownerId: user.id, title: payload.title, content: payload.content,
				summary: payload.summary, category: payload.category, tags: payload.tags,
				cards: payload.cards, published: payload.shared,
				updatedAt: 1000, cloudVersion: Number(baseVersion) + 1, author: user.name
			}
		},
		cloudRemoveNote: async id => { calls.remove.push(id); return id },
		cloudPurgeDeletedNoteFiles: async () => ({ pending: 0, hasMore: false, aborted: false }),
		registerSyncHandlers: value => {
			handlers = { ...handlers, ...value }
			return handlers
		}
	}

	const context = { ...base, ...overrides }

	vm.runInNewContext(
		`${stripModule(read('src/core/sync.js'))}
		 globalThis.api = {
			syncAdapter, flushQueue, syncState, isNoteDeleted, registerSyncHandlers,
			getQueue: () => queue, getTombstones: () => tombstones
		 };`,
		context
	)

	return {
		...context.api,
		user, calls, storage,
		handlers: () => handlers,
		register: value => context.registerSyncHandlers(value)
	}
}

const localNote = (extra = {}) => ({
	id: 'note_abcdef', ownerId: 'author-a', title: '测试', content: '原正文',
	category: '数学', tags: [], attachments: [], cards: [], published: true,
	synced: true, cloudVersion: 1, createdAt: 100, updatedAt: 200, revision: 1,
	...extra
})

test('[BUG] a save already in flight must not resurrect a note deleted meanwhile', async () => {
	let releaseVersion
	const h = notesHarness([localNote()], {
		recordNoteVersion: () => new Promise(resolve => { releaseVersion = resolve })
	})
	await h.ensureNotesLoaded()

	const task = h.saveNote({ ...h.getNoteById('note_abcdef'), content: '保存中的新正文', updatedAt: 300 })
	await waitFor(() => Boolean(releaseVersion), 'recordNoteVersion entered')
	await h.deleteNote('note_abcdef')

	assert.equal(h.getNoteById('note_abcdef'), null)
	releaseVersion()
	await task

	assert.equal(h.getNoteById('note_abcdef'), null, 'deleted note must stay deleted after in-flight save finishes')
	assert.equal(h.database.has('note_abcdef'), false, 'IDB must not re-insert the deleted note')
	assert.equal(h.pushed.some(item => item.id === 'note_abcdef'), false, 'must not re-enqueue a save that clears the delete tombstone')
})

test('a draft containing only formula cards must be recoverable', async () => {
	const draft = {
		id: 'cardonly_123', title: '', content: '', category: '', tags: [], attachments: [],
		cards: [{ id: 'card_1', type: 'quad', version: 1, params: { a: 2 } }],
		published: false, ownerId: 'author-a', updatedAt: 500, baseRevision: 0, dirty: true
	}
	const h = notesHarness([], { readAllDrafts: () => [draft], readDraft: () => draft })
	await h.ensureNotesLoaded()

	assert.equal(h.notes.length, 1, 'cards-only draft was silently dropped')
	assert.equal(h.getNoteById('cardonly_123').cards.length, 1)
})

test('a new-note draft owned by the logged-in account must be recoverable', async () => {
	// root 修复 editor.vue：新建笔记的 currentOwnerId 写当前账号 uid，而不是固定 'local'。
	// 这里按修复后的编辑器契约复现：草稿归属是当前账号，重启后必须恢复。
	const draft = {
		id: 'new_note_123', title: '未保存的新笔记', content: '刚写了一半', category: '',
		tags: [], attachments: [], cards: [], published: false,
		ownerId: 'author-a', updatedAt: 500, baseRevision: 0, dirty: true
	}
	const h = notesHarness([], { readAllDrafts: () => [draft], readDraft: () => draft })
	await h.ensureNotesLoaded()

	assert.equal(h.notes.length, 1, 'logged-in cloud user lost an unsaved new note after restart')
	assert.equal(h.getNoteById('new_note_123').content, '刚写了一半')
})

test('[BUG] withdrawing a cloud note must not discard an unsaved local draft', async () => {
	const draft = { id: 'note_abcdef', title: '测试', content: '还没保存的新正文', dirty: true, updatedAt: 400 }
	const h = notesHarness([localNote({ synced: true })], {
		readDraft: id => (id === 'note_abcdef' ? draft : null),
		cloudGetNote: async () => { throw Object.assign(new Error('已删除'), { code: 'NOT_FOUND' }) }
	})
	await h.ensureNotesLoaded()

	await assert.rejects(h.refreshNoteFromCloud('note_abcdef'), { code: 'NOT_FOUND' })

	const keptSomewhere =
		h.notes.some(item => String(item.content || '').includes('还没保存的新正文')) ||
		!h.cleared.includes('note_abcdef')
	assert.equal(keptSomewhere, true, 'unsaved draft content was lost when the cloud copy was withdrawn')
})

test('[BUG] flushQueue must not return ok when a network error leaves the outbox pending', async () => {
	const note = localNote({ ownerId: 'user-a', cloudVersion: 0, synced: false })
	const h = syncHarness({
		overrides: {
			cloudCreateNote: async () => { throw Object.assign(new Error('断网'), { code: 'NETWORK_ERROR' }) }
		}
	})
	h.register({ getNote: id => (id === note.id ? note : null) })

	await h.syncAdapter.push(note)
	const result = await h.flushQueue()

	assert.equal(result.ok, false, 'flushQueue reported success although nothing was pushed')
	assert.equal(result.pending, 1)
	assert.equal(h.getQueue().length, 1, 'failed item must stay in the outbox')
	assert.equal(h.syncState.syncing, false)
	assert.match(String(h.syncState.lastError || ''), /断网|同步/)
})

test('[BUG] a failed metadata write-back must not be reported as a successful push', async () => {
	const note = localNote({ ownerId: 'user-a', cloudVersion: 1, synced: false })
	const h = syncHarness()
	h.register({
		getNote: id => (id === note.id ? note : null),
		applyCloudNote: async () => { throw new Error('IDB 写入失败') }
	})

	await h.syncAdapter.push(note)
	const result = await h.flushQueue()

	assert.equal(result.ok, false, 'applyCloudNote failure was swallowed as ok')
	assert.equal(result.pushed, 0)
})

test('[BUG] a legacy queue entry without uid must not be pushed under a different account', async () => {
	const entry = {
		type: 'save', id: 'note_abcdef', updatedAt: 500, baseVersion: 0, attempts: 0,
		payload: { id: 'note_abcdef', title: 'A 的旧稿', content: 'A 的私密内容' }
	}
	const h = syncHarness({ seedQueue: [entry], user: { cloud: true, loggedIn: true, id: 'user-b', name: 'B' } })
	h.register({
		getNote: () => ({ id: 'note_abcdef', ownerId: 'local', title: 'A 的旧稿', content: 'A 的私密内容', updatedAt: 500, cloudVersion: 0 }),
		applyCloudNote: async () => {}
	})

	await h.flushQueue()

	assert.equal(h.calls.create.length, 0, 'old-account payload was replayed into the new account')
})

test('[BUG] an exception while applying a conflict response must reset syncing state', async () => {
	const note = localNote({ ownerId: 'user-a', cloudVersion: 1, synced: false, updatedAt: 500 })
	const h = syncHarness({
		overrides: {
			cloudUpdateNote: async () => {
				throw Object.assign(new Error('云端已有更新的版本'), {
					code: 'VERSION_CONFLICT',
					detail: { note: { id: note.id, ownerId: 'user-a', title: '远端', content: '远端正文', updatedAt: 900, cloudVersion: 2, published: false } }
				})
			}
		}
	})
	h.register({
		getNote: id => (id === note.id ? note : null),
		applyCloudNote: async () => { throw new Error('本地写入失败') }
	})

	await h.syncAdapter.push(note)
	await assert.rejects(h.flushQueue())
	assert.equal(h.syncState.syncing, false, 'syncing flag stuck at true after rejected flush')
})

test('[BUG] server toClient must omit cards for legacy docs without a cards field', async () => {
	const legacyDoc = {
		_id: 'note_abcdef', owner_id: 'owner-a', title: '旧笔记', content: '正文',
		shared: true, version: 1, created_at: new Date(1), updated_at: new Date(2)
	}
	const authCore = {
		noteAccess:async(db,note,uid)=>({canRead:note.shared===true||note.owner_id===uid}),
		verifyToken: () => ({ ok: true, payload: { uid: 'owner-a' } }),
		ok: value => ({ ok: true, ...value }),
		fail: (code, message) => ({ ok: false, code, message })
	}
	const notesCollection = { doc: () => ({ get: async () => ({ data: [legacyDoc] }) }) }
	const usersCollection = {}
	const context = {
		console, Date, Math, Promise, Map, Set, JSON, Number, String, Boolean, Array, Object, Error,
		require: spec => (spec === 'zhixu-auth-core' ? authCore : ['quad']),
		uniCloud: { database: () => ({ collection: name => (name === 'notes' ? notesCollection : usersCollection) }) },
		module: { exports: {} },
		exports: {}
	}
	vm.runInNewContext(read('uniCloud-alipay/cloudfunctions/zhixu-notes/index.obj.js'), context)

	const result = await context.module.exports.get({ id: 'note_abcdef' })
	assert.equal(result.ok, true)
	assert.equal(result.note.cards, undefined, 'cards:[] tells the client "author removed all cards" and wipes local cards')
})

test('delete while a save request is in flight never applies the stale cloud response', async () => {
	let releaseCreate
	const note = localNote({ ownerId: 'user-a', cloudVersion: 0, synced: false, updatedAt: 500 })
	const h = syncHarness({
		overrides: {
			cloudCreateNote: payload => new Promise(resolve => {
				releaseCreate = () => resolve({ id: payload.id, ownerId: 'user-a', title: payload.title, content: payload.content, updatedAt: 1000, cloudVersion: 1, published: false })
			})
		}
	})
	const applied = []
	h.register({
		getNote: id => (id === note.id ? note : null),
		applyCloudNote: async doc => {
			if (h.isNoteDeleted(doc.id)) return
			applied.push(structuredClone(doc))
		}
	})

	await h.syncAdapter.push(note)
	const flushing = h.flushQueue()
	await waitFor(() => Boolean(releaseCreate), 'create in flight')
	await h.syncAdapter.remove(note.id, { cloud: true })
	releaseCreate()
	await flushing

	assert.equal(applied.length, 0, 'tombstoned note must not accept the in-flight response')
	assert.equal(h.getQueue().some(item => item.id === note.id && item.type === 'delete'), true)
})

test('an actually absent cards field preserves local formula cards', async () => {
	const card = { id: 'card_1', type: 'quad', version: 1, params: { a: 1 } }
	const remote = localNote({ updatedAt: 900 })
	delete remote.cards
	const h = notesHarness([localNote({ cards: [card] })], { cloudGetNote: async () => remote })
	await h.ensureNotesLoaded()

	await h.refreshNoteFromCloud('note_abcdef')
	assert.equal(h.getNoteById('note_abcdef').cards.length, 1)
})

test('saving one note never clears another tab newer draft for the same note', async () => {
	const h = notesHarness([localNote()], {
		readDraft: () => ({ id: 'note_abcdef', title: '测试', content: '标签页 B 的新内容', tags: [], published: true, attachments: [], cards: [], dirty: true, updatedAt: 999 })
	})
	await h.ensureNotesLoaded()

	await h.saveNote({ ...h.getNoteById('note_abcdef'), content: '标签页 A 提交的内容', updatedAt: 300 })
	assert.equal(h.cleared.includes('note_abcdef'), false, 'newer draft from another tab was cleared')
})

test('offline outbox survives a failed flush and succeeds on the next attempt', async () => {
	let attempts = 0
	const note = localNote({ ownerId: 'user-a', cloudVersion: 0, synced: false, updatedAt: 500 })
	const h = syncHarness({
		overrides: {
			cloudCreateNote: async payload => {
				attempts += 1
				if (attempts === 1) throw Object.assign(new Error('离线'), { code: 'NETWORK_ERROR' })
				return { id: payload.id, ownerId: 'user-a', title: payload.title, content: payload.content, updatedAt: 1000, cloudVersion: 1, published: false }
			}
		}
	})
	let local = note
	h.register({
		getNote: id => (id === note.id ? local : null),
		applyCloudNote: async doc => { local = { ...local, ...doc, synced: true } }
	})

	await h.syncAdapter.push(note)
	await h.flushQueue()
	assert.equal(h.getQueue().length, 1, 'failed item must be persisted for retry')

	const second = await h.flushQueue()
	assert.equal(second.ok, true)
	assert.equal(h.getQueue().length, 0)
	assert.equal(attempts, 2)
})

test('account switch during an in-flight create does not write the old response back', async () => {
	let releaseCreate
	const note = localNote({ ownerId: 'user-a', cloudVersion: 0, synced: false, updatedAt: 500 })
	const h = syncHarness({
		overrides: {
			cloudCreateNote: payload => new Promise(resolve => {
				releaseCreate = () => resolve({ id: payload.id, ownerId: 'user-a', title: payload.title, content: payload.content, updatedAt: 1000, cloudVersion: 1, published: false })
			})
		}
	})
	const applied = []
	h.register({
		getNote: id => (id === note.id ? note : null),
		applyCloudNote: async doc => { applied.push(structuredClone(doc)) }
	})

	await h.syncAdapter.push(note)
	const flushing = h.flushQueue()
	await waitFor(() => Boolean(releaseCreate), 'create in flight')
	h.user.id = 'user-b'
	releaseCreate()
	await flushing

	assert.equal(applied.length, 0, 'old account response was written into the new account')
	assert.equal(h.getQueue().some(item => item.id === note.id), true, 'old account item must stay for its owner to retry')
})

test('public share link is only produced for a valid, cloud-backed note', async () => {
	const { buildQrShare } = await import('../src/core/qrshare.js')
	const baseUrl = 'https://notes.example/'
	for (const note of [
		{ id: 'n3', title: '短 ID', content: '正文', published: true, synced: true, cloudVersion: 1 },
		{ id: 'note_abcdef', title: '无云端版本', content: '正文', published: true, synced: true, cloudVersion: 0 }
	]) {
		const qr = buildQrShare(note, { baseUrl })
		assert.equal(qr.mode, 'snapshot')
		assert.match(qr.link, /\?d=/)
		assert.doesNotMatch(qr.link, /\?id=/)
	}
})

test('[BUG] pull must not report ok when the outbox flush failed', async () => {
	const h = notesHarness([], {
		cloudListMine: async () => ({ notes: [], hasMore: false }),
		cloudListPublic: async () => ({ notes: [], hasMore: false }),
		syncAdapter: { flush: async () => ({ ok: false, pending: 1, reason: 'network' }) }
	})
	await h.ensureNotesLoaded()

	const result = await h.syncNotesFromCloud()
	assert.equal(result.ok, false, 'pull reported success while the outbox still had unpushed notes')
	assert.notEqual(h.storeState.syncError, '')
})

test('pendingFor reads the real outbox per account and clears when the item leaves', async () => {
	const h = syncHarness()
	const note = {
		id: 'note_abcdef', ownerId: 'user-a', title: '测试', content: '正文', summary: '',
		category: '数学', tags: [], cards: [], updatedAt: 200, cloudVersion: 0
	}

	const pushed = await h.syncAdapter.push(note)
	assert.equal(pushed.ok, true)
	assert.equal(h.syncAdapter.pendingFor(note.id, 'user-a').queued, true)
	assert.equal(h.syncAdapter.pendingFor(note.id, 'user-b').queued, false, '不能把 A 的待推送算到 B 头上')
	assert.equal(h.syncAdapter.pendingFor('note_missing', 'user-a').queued, false)

	await h.flushQueue()
	assert.equal(h.syncAdapter.pendingFor(note.id, 'user-a').queued, false, '出队后必须如实返回 false')
})
