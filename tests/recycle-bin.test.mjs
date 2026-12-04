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

	assert.deepEqual(ids(await listTrash(alice)), ['old'])
	assert.deepEqual(await at(base + 30 * DAY + 1, () => listTrash(alice)), [])
	assert.deepEqual(await at(base + 30 * DAY - 1000, () => listTrash(alice)), ['old'])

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

	const listed = await listTrash(alice)
	assert.equal(listed.length, TRASH_LIMIT)
	assert.deepEqual(listed.map(item => item.noteId), Array.from({ length: TRASH_LIMIT }, (_, index) => `bulk${TRASH_LIMIT + 4 - index}`))
	assert.equal(records.get(keyOf('cloud:uid-alice')).length, TRASH_LIMIT)
})

test('trashing the same note twice keeps only the newest snapshot', async () => {
	reset()
	const base = 1700000000000
	await at(base, () => trashNote(note('twice', 'uid-alice', { content: '第一版' }), alice))
	const second = await at(base + 10, () => trashNote(note('twice', 'uid-alice', { content: '第二版' }), alice))

	const listed = await listTrash(alice)
	assert.equal(listed.length, 1)
	assert.equal(listed[0].content, '第二版')
	assert.equal(listed[0].id, second.id)
})

test('write failures reject and never pretend the snapshot was saved', async () => {
	reset()
	await trashNote(note('kept', 'uid-alice'), alice)

	writesBlocked = true
	await assert.rejects(() => trashNote(note('lost', 'uid-alice'), alice), /写入失败/)
	await assert.rejects(() => removeTrash('kept', alice), /写入失败/)
	await assert.rejects(() => clearTrash(alice), /写入失败/)

	// 写坏了也不能悄悄丢内容：列表仍按已落库的那份返回
	assert.deepEqual(ids(await listTrash(alice)), ['kept'])
	writesBlocked = false
	assert.equal(await removeTrash('kept', alice), true)
	assert.deepEqual(await listTrash(alice), [])
	assert.equal(await removeTrash('kept', alice), false)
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

	const first = prepareRestore(entry, alice, { createId: () => 'x1' })
	first.attachments.push({ id: 'f2' })
	first.cards[0].params.a = 5
	first.tags.push('污染')

	const second = prepareRestore(entry, alice, { createId: () => 'x2' })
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
