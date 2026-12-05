/**
 * 本机回收站测试。
 *
 * 大部分用例注入一个「像 IndexedDB meta 表」的 Map 存储（读写都做 JSON 深拷贝，
 * 模拟结构化克隆），这样可以精确构造「写失败」「写了但没落库」等故障；
 * 最后一个用例走真实 idb.js（Node 下自动降级到 localStorage 兜底），
 * 证明底层确实只用 getMeta / setMeta。
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import {
	TRASH_KEY_PREFIX,
	TRASH_LIMIT,
	TRASH_RETENTION_DAYS,
	clearTrash,
	configureRecycleBinStorage,
	listTrash,
	prepareRestore,
	removeTrash,
	restoreTrash,
	trashNote,
	trashScope
} from '../src/core/recycleBin.js'

const DAY = 86400000
const FALLBACK_META_KEY = 'zhixu:meta:fallback:v1'

const cloud = id => ({ loggedIn: true, cloud: true, id })
const local = id => ({ loggedIn: true, cloud: false, id })
const guest = { loggedIn: false, cloud: false, id: '' }
const alice = cloud('uid-alice')
const bob = cloud('uid-bob')
const offlineAlice = { loggedIn: false, cloud: true, id: 'uid-alice' }
const noUidAlice = { loggedIn: true, cloud: true, id: '' }

const note = (id, ownerId, extra = {}) => ({
	id,
	ownerId,
	title: '回收站测试',
	content: '正文',
	summary: '正文',
	category: '未分类',
	tags: [],
	attachments: [],
	cards: [],
	published: false,
	color: '#e9efff',
	author: '我',
	createdAt: 1700000000000,
	updatedAt: 1700000001000,
	revision: 3,
	cloudVersion: 0,
	synced: false,
	...extra
})

const clone = value => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)))
const keyOf = scope => TRASH_KEY_PREFIX + encodeURIComponent(scope)
const ids = list => list.map(item => item.noteId)

// —— 注入存储：默认所有用例都走这个 Map，避免依赖 idb 的降级开关 ——
const records = new Map()
globalThis.localStorage = {
	getItem: key => (records.has(key) ? records.get(key) : null),
	setItem: (key, value) => records.set(key, String(value)),
	removeItem: key => records.delete(key)
}

let writesBlocked = false

/** 像 IDB meta 表一样按 key 存普通对象，读写都深拷贝，模拟结构化克隆 */
const mapStorage = () => ({
	get: async key => (records.has(key) ? clone(records.get(key)) : undefined),
	set: async (key, value) => {
		if (writesBlocked) throw new Error('QuotaExceededError')
		records.set(key, clone(value))
		return value
	}
})

configureRecycleBinStorage(mapStorage())

/** 在指定时刻执行，用来测试 30 天保留期 */
async function at(now, run) {
	const real = Date.now
	Date.now = () => now
	try {
		return await run()
	} finally {
		Date.now = real
	}
}

function reset() {
	records.clear()
	writesBlocked = false
}

test('cloud accounts are isolated, and local identity never borrows a cloud bin', async () => {
	reset()
	await trashNote(note('a1', 'uid-alice', { content: '爱丽丝的私有正文' }), alice)
	await trashNote(note('b1', 'uid-bob'), bob)
	await trashNote(note('l1', 'local'), local('ZHIXU-LOCAL'))

	assert.equal(trashScope(alice), 'cloud:uid-alice')
	assert.equal(trashScope(local('uid-alice')), 'local:uid-alice')
	assert.notEqual(trashScope(alice), trashScope(local('uid-alice')))
	assert.deepEqual(ids(await listTrash(alice)), ['a1'])
	assert.deepEqual(ids(await listTrash(bob)), ['b1'])
	assert.deepEqual(ids(await listTrash(local('ZHIXU-LOCAL'))), ['l1'])
	assert.deepEqual(await listTrash(guest), [])
})

test('a missing cloud uid refuses to write, and a logged-out cloud session sees nothing', async () => {
	reset()
	await trashNote(note('x1', 'uid-alice'), alice)

	await assert.rejects(() => trashNote(note('x1', 'uid-alice'), noUidAlice), /无法确定当前账号/)
	await assert.rejects(() => removeTrash('anything', noUidAlice), /无法确定当前账号/)
	await assert.rejects(() => clearTrash(noUidAlice), /无法确定当前账号/)
	assert.deepEqual(await listTrash(noUidAlice), [])
	assert.deepEqual(await listTrash(offlineAlice), [])
	assert.deepEqual(ids(await listTrash(alice)), ['x1'])
})

test('other people notes cannot be trashed or read back even if injected into my storage', async () => {
	reset()
	await assert.rejects(
		() => trashNote(note('b2', 'uid-bob'), alice),
		error => error.code === 'forbidden'
	)
	await assert.rejects(
		() => trashNote(note('n1', 'demo-other'), alice),
		error => error.code === 'forbidden'
	)
	await assert.rejects(
		() => trashNote({ ownerId: 'uid-alice' }, alice),
		error => error.code === 'invalid-note'
	)

	// 手工把别人的快照塞进我的 key：读取要过滤掉，不能泄露正文
	const mine = await trashNote(note('mine', 'uid-alice'), alice)
	records.set(keyOf('cloud:uid-alice'), [
		{ id: 'forged', noteId: 'forged-note', ownerId: 'uid-mallory', scope: 'cloud:uid-alice', trashedAt: Date.now(), content: '偷来的正文' },
		{ id: 'wrong-scope', noteId: 'n', ownerId: 'local', scope: 'cloud:uid-someone-else', trashedAt: Date.now(), content: '串号' },
		{ id: 'broken' },
		mine
	])

	const listed = await listTrash(alice)
	assert.deepEqual(ids(listed), ['mine'])
	assert.ok(!JSON.stringify(listed).includes('偷来的正文'))
	assert.equal(await removeTrash('forged', alice), false)
	assert.equal(await removeTrash('wrong-scope', alice), false)
	assert.equal((await listTrash(alice)).length, 1)
})

test('snapshot keeps body, attachments and future cards, detached from the live note', async () => {
	reset()
	const live = note('keep', 'uid-alice', {
		content: '完整正文\n第二行',
		attachments: [{ id: 'f1', name: '图.png', size: 2048, kind: 'image', url: 'blob:x' }],
		cards: [{ id: 'c1', type: 'quad', params: { a: 1, b: -2 }, notes: [{ text: '卡片备注' }] }]
	})

	const entry = await trashNote(live, alice)

	// 删除后原对象继续被别处改写，不能反过来污染快照
	live.content = '改过的正文'
	live.attachments[0].name = '改名.png'
	live.cards[0].params.a = 99
	live.cards.push({ id: 'c2', type: 'exp' })

	const [listed] = await listTrash(alice)
	assert.equal(listed.content, '完整正文\n第二行')
	assert.deepEqual(listed.attachments, [{ id: 'f1', name: '图.png', size: 2048, kind: 'image', url: 'blob:x' }])
	assert.deepEqual(listed.cards, [{ id: 'c1', type: 'quad', params: { a: 1, b: -2 }, notes: [{ text: '卡片备注' }] }])
	assert.equal(listed.title, '回收站测试')
	assert.equal(listed.ownerId, 'uid-alice')
	assert.equal(listed.expiresAt, listed.trashedAt + TRASH_RETENTION_DAYS * DAY)
	assert.equal(listed.hadCloudCopy, false)
	assert.equal(entry.id.startsWith('t_'), true)
	assert.equal(JSON.stringify(entry).includes('undefined'), false)
})

test('published / cloud state is recorded for display but never trusted as truth', async () => {
	reset()
	const entry = await trashNote(
		note('was-public', 'uid-alice', { published: true, cloudVersion: 7, synced: true }),
		alice
	)

	assert.equal(entry.wasPublished, true)
	assert.equal(entry.hadCloudCopy, true)
	assert.equal('published' in entry, false)
	assert.equal(entry.synced, undefined)
	assert.equal(entry.cloudVersion, undefined)
})

test('entries disappear after 30 days and are pruned on the next write', async () => {
	reset()
	const base = 1700000000000
	await at(base, () => trashNote(note('old', 'uid-alice'), alice))

	assert.deepEqual(ids(await at(base, () => listTrash(alice))), ['old'])
	assert.deepEqual(await at(base + 30 * DAY + 1, () => listTrash(alice)), [])
	assert.deepEqual(ids(await at(base + 30 * DAY - 1000, () => listTrash(alice))), ['old'])

	await at(base + 31 * DAY, () => trashNote(note('fresh', 'uid-alice'), alice))
	assert.deepEqual(ids(await at(base + 31 * DAY, () => listTrash(alice))), ['fresh'])
	assert.equal(records.get(keyOf('cloud:uid-alice')).length, 1)
})

test('at most 50 snapshots per account, newest wins', async () => {
	reset()
	const base = 1700000000000
	for (let index = 0; index < TRASH_LIMIT + 5; index += 1) {
		await at(base + index, () => trashNote(note(`bulk${index}`, 'uid-alice'), alice))
	}

	const listed = await at(base + TRASH_LIMIT + 5, () => listTrash(alice))
	assert.equal(listed.length, TRASH_LIMIT)
	assert.deepEqual(listed.map(item => item.noteId), Array.from({ length: TRASH_LIMIT }, (_, index) => `bulk${TRASH_LIMIT + 4 - index}`))
	assert.equal(records.get(keyOf('cloud:uid-alice')).length, TRASH_LIMIT)
})

test('trashing the same note twice keeps only the newest snapshot', async () => {
	reset()
	const base = 1700000000000
	await at(base, () => trashNote(note('twice', 'uid-alice', { content: '第一版' }), alice))
	const second = await at(base + 10, () => trashNote(note('twice', 'uid-alice', { content: '第二版' }), alice))

	const listed = await at(base + 10, () => listTrash(alice))
	assert.equal(listed.length, 1)
	assert.equal(listed[0].content, '第二版')
	assert.equal(listed[0].id, second.id)
})

test('write failures reject and never pretend the snapshot was saved', async () => {
	reset()
	const kept = await trashNote(note('kept', 'uid-alice'), alice)

	writesBlocked = true
	await assert.rejects(() => trashNote(note('lost', 'uid-alice'), alice), /写入失败/)
	await assert.rejects(() => removeTrash(kept.id, alice), /写入失败/)
	await assert.rejects(() => clearTrash(alice), /写入失败/)

	// 写坏了也不能悄悄丢内容：列表仍按已落库的那份返回
	assert.deepEqual(ids(await listTrash(alice)), ['kept'])
	writesBlocked = false
	assert.equal(await removeTrash(kept.id, alice), true)
	assert.deepEqual(await listTrash(alice), [])
	assert.equal(await removeTrash(kept.id, alice), false)
	assert.equal(await clearTrash(alice), 0)
})

test('a write that silently does not persist is detected by the read-back check', async () => {
	reset()
	const entry = await trashNote(note('silent', 'uid-alice'), alice)
	const stored = records.get(keyOf('cloud:uid-alice'))

	// 模拟「setMeta resolve 了但数据没进去」：读取永远返回老快照
	configureRecycleBinStorage({
		get: async () => clone(stored),
		set: async () => undefined
	})

	try {
		await assert.rejects(() => trashNote(note('ghost', 'uid-alice'), alice), /没有生效/)
		await assert.rejects(() => removeTrash(entry.id, alice), /没有生效/)
		assert.deepEqual(ids(await listTrash(alice)), ['silent'])
	} finally {
		configureRecycleBinStorage(mapStorage())
	}

	assert.equal(await removeTrash(entry.id, alice), true)
	assert.deepEqual(await listTrash(alice), [])
})

test('clearTrash only clears the current account', async () => {
	reset()
	await trashNote(note('a1', 'uid-alice'), alice)
	await trashNote(note('a2', 'uid-alice'), alice)
	await trashNote(note('b1', 'uid-bob'), bob)

	assert.equal(await clearTrash(alice), 2)
	assert.deepEqual(await listTrash(alice), [])
	assert.deepEqual(ids(await listTrash(bob)), ['b1'])
	assert.equal(await clearTrash(alice), 0)
})

test('restore becomes a new local copy: new id, no cloud version, never republished', async () => {
	reset()
	const entry = await trashNote(
		note('source', 'uid-alice', {
			title: '已撤回的公开笔记',
			content: '正文要完整回来',
			attachments: [{ id: 'f1', name: '附件.pdf', size: 9 }],
			cards: [{ id: 'c1', type: 'shm', params: { amp: 2 } }],
			tags: ['恢复', '测试'],
			published: true,
			cloudVersion: 12,
			synced: true
		}),
		alice
	)

	let payload = null
	const result = await restoreTrash(entry.id, alice, {
		createId: () => 'restored-copy',
		saveNote: async snapshot => {
			payload = snapshot
			return { ...snapshot, revision: 1 }
		}
	})

	assert.equal(payload.id, 'restored-copy')
	assert.notEqual(payload.id, entry.noteId)
	assert.equal(payload.cloudVersion, 0)
	assert.equal(payload.synced, false)
	assert.equal(payload.published, false)
	assert.equal(payload.ownerId, 'uid-alice')
	assert.equal(payload.content, '正文要完整回来')
	assert.deepEqual(payload.attachments, [{ id: 'f1', name: '附件.pdf', size: 9 }])
	assert.deepEqual(payload.cards, [{ id: 'c1', type: 'shm', params: { amp: 2 } }])
	assert.deepEqual(payload.tags, ['恢复', '测试'])
	assert.ok(payload.updatedAt >= entry.trashedAt)
	assert.equal(result.note.id, 'restored-copy')
	assert.equal(result.removed, true)
	assert.deepEqual(await listTrash(alice), [])

	// 本机身份：恢复成 local 笔记
	const localEntry = await trashNote(note('l9', 'local'), local('ZHIXU-LOCAL'))
	const localResult = await restoreTrash(localEntry.id, local('ZHIXU-LOCAL'), {
		createId: () => 'copy-local',
		saveNote: async snapshot => snapshot
	})
	assert.equal(localResult.note.ownerId, 'local')
	assert.equal(localResult.note.id, 'copy-local')
})

test('restore keeps the snapshot when notesStore refuses to save', async () => {
	reset()
	const entry = await trashNote(note('refused', 'uid-alice'), alice)

	await assert.rejects(
		() => restoreTrash(entry.id, alice, { saveNote: async () => { throw new Error('没有编辑权限') } }),
		/没有编辑权限/
	)
	assert.deepEqual(ids(await listTrash(alice)), ['refused'])

	// 空快照：saveNote 返回 null 表示没有入库，回收站条目必须保留
	await assert.rejects(
		() => restoreTrash(entry.id, alice, { saveNote: async () => null }),
		error => error.code === 'empty-note'
	)
	assert.deepEqual(ids(await listTrash(alice)), ['refused'])

	await assert.rejects(() => restoreTrash('missing', alice, { saveNote: async s => s }), /不存在/)
	await assert.rejects(() => restoreTrash(entry.id, alice), error => error.code === 'missing-dependency')

	// 别人账号的快照被塞进 bob 的 key：bob 既看不到也不能恢复出去
	records.set(keyOf('cloud:uid-bob'), [
		{ id: 'foreign-1', noteId: 'foreign-note', ownerId: 'uid-mallory', scope: 'cloud:uid-bob', trashedAt: Date.now(), content: '别人的正文' }
	])
	assert.deepEqual(await listTrash(bob), [])
	await assert.rejects(() => restoreTrash('foreign-1', bob, { saveNote: async s => s }), error => error.code === 'forbidden')

	const base = Date.now()
	await assert.rejects(
		() => at(base + TRASH_RETENTION_DAYS * DAY + 5, () => restoreTrash(entry.id, alice, { saveNote: async s => s })),
		error => error.code === 'expired'
	)
	assert.deepEqual(ids(await listTrash(alice)), ['refused'])
})

test('a copy that saved but could not be cleaned up is reported as restored', async () => {
	reset()
	const entry = await trashNote(note('halfway', 'uid-alice'), alice)
	writesBlocked = true

	const result = await restoreTrash(entry.id, alice, { saveNote: async snapshot => snapshot })

	writesBlocked = false
	assert.equal(result.ok, true)
	assert.equal(result.removed, false)
	assert.deepEqual(ids(await listTrash(alice)), ['halfway'])

	assert.equal(await removeTrash(entry.id, alice), true)
	assert.deepEqual(await listTrash(alice), [])
})

test('prepareRestore is pure: it never mutates the stored snapshot', async () => {
	reset()
	const entry = await trashNote(
		note('pure', 'uid-alice', { attachments: [{ id: 'f1' }], cards: [{ id: 'c1', params: { a: 1 } }] }),
		alice
	)

	const first = prepareRestore(entry, alice, { createId: () => 'pure-copy-one' })
	first.attachments.push({ id: 'f2' })
	first.cards[0].params.a = 5
	first.tags.push('污染')

	const second = prepareRestore(entry, alice, { createId: () => 'pure-copy-two' })
	assert.deepEqual(second.attachments, [{ id: 'f1' }])
	assert.deepEqual(second.cards, [{ id: 'c1', params: { a: 1 } }])
	assert.deepEqual(second.tags, [])
	assert.notEqual(second.id, first.id)
})

test('recycle bin really sits on idb getMeta / setMeta with one key per account', async () => {
	reset()
	configureRecycleBinStorage()

	try {
		await trashNote(note('idb-alice', 'uid-alice', { content: '爱丽丝的正文' }), alice)
		await trashNote(note('idb-bob', 'uid-bob', { content: '鲍勃的正文' }), bob)

		assert.deepEqual(ids(await listTrash(alice)), ['idb-alice'])
		assert.deepEqual(ids(await listTrash(bob)), ['idb-bob'])
		assert.deepEqual(await listTrash(guest), [])

		const table = JSON.parse(records.get(FALLBACK_META_KEY) || '{}')
		const trashKeys = Object.keys(table).filter(key => key.startsWith(TRASH_KEY_PREFIX))
		assert.deepEqual(trashKeys.sort(), [keyOf('cloud:uid-alice'), keyOf('cloud:uid-bob')].sort())
		assert.ok(!JSON.stringify(table[keyOf('cloud:uid-bob')]).includes('爱丽丝的正文'))
	} finally {
		configureRecycleBinStorage(mapStorage())
	}
})

test('cloud identities cannot claim local notes and a same-name local identity cannot claim cloud ownership', async () => {
	reset()
	await assert.rejects(() => trashNote(note('local-note', 'local'), alice), error => error.code === 'forbidden')
	await assert.rejects(() => trashNote(note('cloud-note', alice.id), local(alice.id)), error => error.code === 'forbidden')
	assert.equal(trashScope({ cloud: true, id: alice.id }), '')
	const mine = await trashNote(note('own-note', alice.id), alice)
	records.set(keyOf('cloud:uid-alice'), [mine, { ...mine, id: 'injected-local', ownerId: 'local' }])
	assert.deepEqual(ids(await listTrash(alice)), ['own-note'])
	await assert.rejects(() => restoreTrash('injected-local', alice, { saveNote: async value => value }), error => error.code === 'forbidden')
	assert.throws(() => prepareRestore(mine, bob), error => error.code === 'forbidden')
	assert.throws(() => prepareRestore(mine, local(alice.id)), error => error.code === 'forbidden')
})

test('retention cannot be extended by a forged expiry and read-only lists never exceed 50', async () => {
	reset()
	const now = Date.now()
	const entry = await at(now, () => trashNote(note('seed', alice.id), alice))
	records.set(keyOf('cloud:uid-alice'), Array.from({ length: 70 }, (_, index) => ({
		...entry, id: `row-${index}`, noteId: `note-${index}`, trashedAt: now - index, expiresAt: 9e15
	})))
	const listed = await at(now, () => listTrash(alice))
	assert.equal(listed.length, TRASH_LIMIT)
	assert.deepEqual(ids(listed), Array.from({ length: TRASH_LIMIT }, (_, index) => `note-${index}`))
	assert.equal(listed[0].expiresAt, now + TRASH_RETENTION_DAYS * DAY)
	assert.equal(records.get(keyOf('cloud:uid-alice')).length, 70, 'reading must not prune storage')
	assert.deepEqual(await at(now + TRASH_RETENTION_DAYS * DAY, () => listTrash(alice)), [])
	records.set(keyOf('cloud:uid-alice'), [{ ...entry, trashedAt: 1e308, expiresAt: 1e308 }])
	assert.deepEqual(await listTrash(alice), [])
})

test('read-back verification catches changed content even when every stored id matches', async () => {
	reset()
	configureRecycleBinStorage({
		get: mapStorage().get,
		set: async (key, value) => records.set(key, clone(value).map(entry => ({ ...entry, content: '意外截断' })))
	})
	try {
		await assert.rejects(() => trashNote(note('full-body', alice.id, { content: '必须完整保留的正文' }), alice), error => error.code === 'storage-unavailable')
	} finally { configureRecycleBinStorage(mapStorage()) }
})

test('unserializable attachment or card data aborts deletion instead of silently saving empty lists', async () => {
	reset()
	const circular = {}; circular.self = circular
	for (const extra of [
		{ attachments: [circular] }, { cards: [{ fn() {} }] }, { cards: [{ value: 1n }] }, { cards: [{ value: Infinity }] }, { attachments: { bad: true } }
	]) {
		await assert.rejects(() => trashNote(note('invalid-field', alice.id, extra), alice), error => error.code === 'invalid-snapshot')
	}
	assert.deepEqual(await listTrash(alice), [])
	const tags = Array.from({ length: 45 }, (_, index) => `tag-${index}`)
	const title = '完整标题'.repeat(50)
	const entry = await trashNote(note('long-fields', alice.id, { tags, title }), alice)
	assert.deepEqual(entry.tags, tags)
	assert.equal(entry.title, title)
})

const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done }); return { promise, resolve } }

test('concurrent deletions keep both snapshots and capture live content before waiting in the queue', async () => {
	reset()
	const gate = deferred(), entered = deferred()
	let block = true
	configureRecycleBinStorage({
		get: async key => {
			if (block) { block = false; entered.resolve(); await gate.promise }
			return mapStorage().get(key)
		}, set: mapStorage().set
	})
	const live = note('queued-one', alice.id, { content: '调用时的正文', cards: [{ id: 'card', params: { a: 1 } }] })
	try {
		const first = trashNote(live, alice)
		await entered.promise
		live.content = '等待期间发生的编辑'
		live.cards[0].params.a = 99
		const second = trashNote(note('queued-two', alice.id), alice)
		gate.resolve()
		await Promise.all([first, second])
		const rows = await listTrash(alice)
		assert.equal(rows.length, 2)
		const one = rows.find(entry => entry.noteId === 'queued-one')
		assert.equal(one.content, '调用时的正文')
		assert.equal(one.cards[0].params.a, 1)
	} finally { gate.resolve(); configureRecycleBinStorage(mapStorage()) }
})

test('mutating the supplied identity before queued work starts cannot redirect a snapshot', async () => {
	reset()
	const identity = { ...alice }
	const operation = trashNote(note('not-bobs-note', alice.id), identity)
	identity.id = bob.id
	await assert.rejects(operation, error => error.code === 'session-changed')
	assert.deepEqual(await listTrash(alice), [])
	assert.deepEqual(await listTrash(bob), [])
})

test('in-flight reads and restores reject stale identity guards without discarding the source snapshot', async () => {
	reset()
	const entry = await trashNote(note('guarded-note', alice.id), alice)
	let current = true
	const gate = deferred(), entered = deferred()
	configureRecycleBinStorage({
		get: async key => { entered.resolve(); await gate.promise; return mapStorage().get(key) }, set: mapStorage().set
	})
	try {
		const reading = listTrash(alice, { isCurrent: () => current })
		await entered.promise
		current = false; gate.resolve()
		await assert.rejects(reading, error => error.code === 'session-changed')
	} finally { gate.resolve(); configureRecycleBinStorage(mapStorage()) }
	current = true
	await assert.rejects(() => restoreTrash(entry.id, alice, {
		isCurrent: () => current,
		saveNote: async snapshot => { current = false; return snapshot }
	}), error => error.code === 'session-changed')
	assert.deepEqual(ids(await listTrash(alice)), ['guarded-note'])
})

test('restores reject reused, malformed and existing note ids before calling save', async () => {
	reset()
	const entry = await trashNote(note('original-note', alice.id), alice)
	let saves = 0
	for (const id of [entry.noteId, entry.id, 'short', '', { id: 'object' }]) {
		await assert.rejects(() => restoreTrash(entry.id, alice, { createId: () => id, saveNote: async value => { saves += 1; return value } }), error => error.code === 'invalid-note-id')
	}
	await assert.rejects(() => restoreTrash(entry.id, alice, {
		createId: () => 'already-existing', getNoteById: () => ({ id: 'already-existing' }), saveNote: async value => { saves += 1; return value }
	}), error => error.code === 'invalid-note-id')
	assert.equal(saves, 0)
	assert.equal((await listTrash(alice)).length, 1)
})

test('truthy but incomplete save results never remove the recovery snapshot', async () => {
	reset()
	const entry = await trashNote(note('proof-required', alice.id, { cards: [{ id: 'card' }], attachments: [{ id: 'file' }] }), alice)
	for (const modify of [
		() => ({}), value => ({ ...value, ownerId: bob.id }), value => ({ ...value, published: true }),
		value => ({ ...value, cloudVersion: 5 }), value => ({ ...value, content: '截断' }),
		value => ({ ...value, cards: [] }), value => ({ ...value, attachments: [] })
	]) {
		await assert.rejects(() => restoreTrash(entry.id, alice, { saveNote: async value => modify(value) }), error => error.code === 'incomplete-save')
		assert.equal((await listTrash(alice)).length, 1)
	}
})

test('concurrent restore attempts save one new copy and never reuse the original id', async () => {
	reset()
	const entry = await trashNote(note('restore-once', alice.id), alice)
	const gate = deferred(), entered = deferred()
	let saves = 0
	const first = restoreTrash(entry.id, alice, { saveNote: async value => { saves += 1; entered.resolve(); await gate.promise; return value } })
	await entered.promise
	const second = restoreTrash(entry.id, alice, { saveNote: async value => { saves += 1; return value } })
	gate.resolve()
	assert.notEqual((await first).note.id, entry.noteId)
	await assert.rejects(second, error => error.code === 'not-found')
	assert.equal(saves, 1)
})

function trashPageHarness(overrides = {}) {
	const user = { ...alice }, modals = [], toasts = []
	let identityChanged
	let clears = 0, removes = 0
	const context = {
		computed: getter => ({ get value() { return getter() } }), reactive: value => value, ref: value => ({ value }),
		watch: (_getter, callback) => { identityChanged = callback }, onShow() {},
		user, ensureUserLoaded() {}, ensureNotesLoaded: () => Promise.resolve(), getNoteById: () => null,
		createNoteId: () => 'new-restored-id', saveNote: async value => value,
		TRASH_LIMIT, TRASH_RETENTION_DAYS, trashScope,
		listTrash: async identity => [{ id: identity.id, title: identity.id, noteId: identity.id }],
		clearTrash: async () => { clears += 1; return 1 }, removeTrash: async () => { removes += 1; return true },
		restoreTrash: async () => ({ removed: true }),
		uni: { showModal: options => modals.push(options), showToast: options => toasts.push(options.title), switchTab() {} },
		...overrides
	}
	vm.createContext(context)
	const source = fs.readFileSync(new URL('../pages/trash/trash.vue', import.meta.url), 'utf8').match(/<script setup>([\s\S]*?)<\/script>/)[1]
		.replace(/^import\s[\s\S]*?\sfrom\s+['"][^'"]+['"]\s*;?/gm, '')
	const api = vm.runInContext(source + '\n;({items,state,refresh,confirmClear,confirmRemove,restore});', context)
	return { api, modals, toasts, counts: () => ({ clears, removes }), switchTo(identity) { Object.assign(user, identity); identityChanged() } }
}

test('a confirmation opened by one account cannot clear or remove another accounts snapshots after switching', async () => {
	const h = trashPageHarness()
	await h.api.refresh()
	h.api.confirmClear()
	h.api.confirmRemove(h.api.items.value[0])
	assert.equal(h.modals.length, 2)
	h.switchTo(bob)
	h.modals[0].success({ confirm: true })
	h.modals[1].success({ confirm: true })
	await Promise.resolve()
	assert.deepEqual(h.counts(), { clears: 0, removes: 0 })
	assert.ok(h.toasts.every(message => message.includes('账号已切换')))
})

test('a late trash list response cannot put a previous accounts titles back on the page', async () => {
	const gate = deferred()
	const h = trashPageHarness({ listTrash: async identity => identity.id === alice.id ? gate.promise : [{ id: bob.id, title: '鲍勃的快照' }] })
	const old = h.api.refresh()
	h.switchTo(bob)
	await Promise.resolve(); await Promise.resolve()
	gate.resolve([{ id: alice.id, title: '爱丽丝的秘密' }])
	await old
	assert.equal(h.api.items.value.length, 1)
	assert.equal(h.api.items.value[0].title, '鲍勃的快照')
	assert.equal(h.api.state.loading, false)
})
