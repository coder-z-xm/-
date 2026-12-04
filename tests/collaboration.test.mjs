import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { createRequire } from 'node:module'
import {
	COLLAB_NOT_DEPLOYED_MESSAGE,
	addComment as clientAddComment,
	buildCommentThreads,
	getSharedNote as clientGetSharedNote,
	listComments as clientListComments,
	listGrants as clientListGrants,
	mergeCommentPages,
	removeComment as clientRemoveComment,
	setGrant as clientSetGrant
} from '../src/core/collabCloud.js'

const require = createRequire(import.meta.url)
const auth = require('../uniCloud-alipay/cloudfunctions/common/zhixu-auth-core/index.js')
const UID_A = 'u_aaaaaaaaaaaaaaaaaaaaaaaa'
const UID_B = 'u_bbbbbbbbbbbbbbbbbbbbbbbb'
const UID_C = 'u_cccccccccccccccccccccccc'
const NOTE_PUBLIC = 'note_public_001'
const NOTE_PRIVATE = 'note_private_a1'
const NOTE_PRIVATE_B = 'note_private_b1'
const PUBLIC_CONTENT = '第一段：批注需要锚点。第二段：只允许一层回复。'
const PRIVATE_CONTENT = '私有正文：只有作者与获授权账号能读到这里。'
const SECRET_HASH = 'SECRET_PASSWORD_HASH_A'
const SECRET_SALT = 'SECRET_PASSWORD_SALT_A'

function clone(value) {
	return value === undefined ? value : structuredClone(value)
}

function mockDatabase(initial) {
	const tables = new Map(
		Object.entries(initial).map(([name, rows]) => [name, new Map(rows.map(row => [row._id, clone(row)]))])
	)

	function collection(name) {
		if (!tables.has(name)) tables.set(name, new Map())
		const rows = tables.get(name)

		function query(filter = {}, offset = 0, take = 100, order = null) {
			const matches = row => Object.entries(filter).every(([key, value]) => row[key] === value)

			function compare(a, b, key) {
				const left = a[key]
				const right = b[key]
				if (left instanceof Date || right instanceof Date) {
					return (left instanceof Date ? left.getTime() : 0) - (right instanceof Date ? right.getTime() : 0)
				}
				if (typeof left === 'number' && typeof right === 'number') return left - right
				return String(left ?? '').localeCompare(String(right ?? ''))
			}

			return {
				where(next) { return query({ ...filter, ...next }, offset, take, order) },
				orderBy(key, direction) { return query(filter, offset, take, { key, direction }) },
				skip(next) { return query(filter, next, take, order) },
				limit(next) { return query(filter, offset, next, order) },
				async get() {
					let result = [...rows.values()].filter(matches)
					if (order) {
						result.sort((a, b) => compare(a, b, order.key) * (order.direction === 'desc' ? -1 : 1))
					}
					return { data: clone(result.slice(offset, offset + take)) }
				},
				async count() {
					return { total: [...rows.values()].filter(matches).length }
				},
				async add(value) {
					const id = String(value?._id || '')
					if (!id) throw new Error('missing _id')
					if (rows.has(id)) throw new Error('duplicate _id')
					rows.set(id, clone({ ...value, _id: id }))
					return { id }
				},
				doc(id) {
					return {
						async get() { return { data: rows.has(id) ? [clone(rows.get(id))] : [] } },
						async set(value) {
							rows.set(id, clone({ ...value, _id: id }))
							return { updated: 1 }
						},
						async update(patch) {
							if (!rows.has(id)) return { updated: 0 }
							rows.set(id, clone({ ...rows.get(id), ...patch }))
							return { updated: 1 }
						},
						async remove() {
							return { deleted: rows.delete(id) ? 1 : 0 }
						}
					}
				}
			}
		}

		return query()
	}

	return { collection, tables }
}

function seedNote(id, shared) {
	return {
		_id: id,
		title: id === NOTE_PUBLIC ? '公开笔记' : '私有笔记',
		content: id === NOTE_PUBLIC ? PUBLIC_CONTENT : PRIVATE_CONTENT,
		summary: '摘要',
		category: '测试',
		tags: ['批注'],
		cards: [{ id: 'card_1', type: 'quad', version: 1, params: { a: 1, b: 2 } }],
		owner_id: UID_A,
		author_name: 'Alice',
		shared,
		status: shared ? 'published' : 'draft',
		version: 1,
		created_at: new Date('2026-01-01T00:00:00.000Z'),
		updated_at: new Date('2026-01-02T00:00:00.000Z')
	}
}

function serverHarness() {
	const db = mockDatabase({
		'zhixu-users': [
			{ _id: UID_A, username: 'alice', nickname: 'Alice', password_hash: SECRET_HASH, password_salt: SECRET_SALT },
			{ _id: UID_B, username: 'bob', nickname: 'Bob', password_hash: 'SECRET_PASSWORD_HASH_B', password_salt: 'SECRET_PASSWORD_SALT_B' },
			{ _id: UID_C, username: 'carol', nickname: 'Carol', password_hash: 'SECRET_PASSWORD_HASH_C', password_salt: 'SECRET_PASSWORD_SALT_C' }
		],
		notes: [seedNote(NOTE_PUBLIC, true), seedNote(NOTE_PRIVATE, false), seedNote(NOTE_PRIVATE_B, false)],
		'zhixu-note-grants': [],
		'zhixu-comments': []
	})

	const context = {
		console,
		uniCloud: { database: () => db },
		module: { exports: {} },
		require: name => name === 'zhixu-auth-core' ? auth : require(name)
	}
	vm.createContext(context)
	vm.runInContext(
		fs.readFileSync(new URL('../uniCloud-alipay/cloudfunctions/zhixu-collab/index.obj.js', import.meta.url), 'utf8'),
		context
	)

	return {
		api: context.module.exports,
		db,
		tokenA: auth.signToken({ uid: UID_A }),
		tokenB: auth.signToken({ uid: UID_B }),
		tokenC: auth.signToken({ uid: UID_C })
	}
}

function assertUnavailable(result, label = '') {
	assert.equal(result?.ok, false, label)
	assert.equal(result?.code, 'NOT_AVAILABLE', label)
	assert.equal(result?.message, '目标不存在或当前不可访问', label)
}

test('public notes: anonymous read, logged-in comment, strict text/anchor limits and 30/page', async () => {
	const h = serverHarness()

	const anonymous = await h.api.listComments({ noteId: NOTE_PUBLIC })
	assert.equal(anonymous.ok, true)
	assert.deepEqual(anonymous.comments, [])
	assert.equal(anonymous.hasMore, false)

	assert.equal((await h.api.addComment({ noteId: NOTE_PUBLIC, content: '游客不能发' })).code, 'TOKEN_INVALID')
	assert.equal((await h.api.addComment({ token: h.tokenB, noteId: NOTE_PUBLIC, content: '   \n\t ' })).code, 'INVALID_PARAM')
	assert.equal((await h.api.addComment({ token: h.tokenB, noteId: NOTE_PUBLIC, content: 'x'.repeat(2001) })).code, 'FIELD_TOO_LONG')
	assert.equal((await h.api.listComments({ noteId: 'bad', limit: 10 })).code, 'INVALID_PARAM')
	assert.equal((await h.api.listComments({ noteId: NOTE_PUBLIC, skip: -1 })).code, 'INVALID_PARAM')
	assert.equal((await h.api.listComments({ noteId: NOTE_PUBLIC, limit: 31 })).code, 'INVALID_PARAM')

	const quote = await h.api.addComment({
		token: h.tokenB,
		noteId: NOTE_PUBLIC,
		content: '  第一条批注  ',
		anchor: '  短引用  '
	})
	assert.equal(quote.ok, true)
	assert.equal(quote.comment.content, '第一条批注')
	assert.deepEqual(JSON.parse(JSON.stringify(quote.comment.anchor)), { type: 'quote', quote: '短引用' })
	assert.equal(quote.comment.canDelete, true)
	assert.equal(Object.hasOwn(quote.comment, 'author_id'), false)
	assert.equal(Object.hasOwn(quote.comment, 'owner_id'), false)

	const range = await h.api.addComment({
		token: h.tokenC,
		noteId: NOTE_PUBLIC,
		content: '范围批注',
		anchor: { start: 0, end: 5, quote: '第一段：批' }
	})
	assert.equal(range.ok, true)
	assert.deepEqual(JSON.parse(JSON.stringify(range.comment.anchor)), { type: 'range', start: 0, end: 5, quote: '第一段：批' })

	assert.equal((await h.api.addComment({
		token: h.tokenB,
		noteId: NOTE_PUBLIC,
		content: '越界锚点',
		anchor: { start: 0, end: PUBLIC_CONTENT.length + 1, quote: '越界' }
	})).code, 'INVALID_PARAM')
	assert.equal((await h.api.addComment({
		token: h.tokenB,
		noteId: NOTE_PUBLIC,
		content: '过长引用',
		anchor: 'x'.repeat(301)
	})).code, 'INVALID_PARAM')
	assert.equal((await h.api.addComment({
		token: h.tokenB,
		noteId: NOTE_PUBLIC,
		content: '空引用',
		anchor: { start: 0, end: 2, quote: '   ' }
	})).code, 'INVALID_PARAM')

	const read = await h.api.listComments({ noteId: NOTE_PUBLIC })
	assert.equal(read.ok, true)
	assert.equal(read.comments.length, 2)
	assert.equal(read.comments.some(comment => comment.canDelete), false)

	const authorRead = await h.api.listComments({ token: h.tokenA, noteId: NOTE_PUBLIC })
	assert.equal(authorRead.comments.every(comment => comment.canDelete), true)

	for (let index = 0; index < 29; index += 1) {
		const result = await h.api.addComment({ token: h.tokenB, noteId: NOTE_PUBLIC, content: '批量 ' + index })
		assert.equal(result.ok, true)
	}

	const first = await h.api.listComments({ noteId: NOTE_PUBLIC, limit: 30 })
	assert.equal(first.comments.length, 30)
	assert.equal(first.hasMore, true)

	const next = await h.api.listComments({ noteId: NOTE_PUBLIC, skip: 30, limit: 30 })
	assert.equal(next.comments.length, 1)
	assert.equal(next.hasMore, false)
})

test('private notes: reader can read but not post, commenter can post, non-granted is NOT_AVAILABLE', async () => {
	const h = serverHarness()

	assertUnavailable(await h.api.listComments({ noteId: NOTE_PRIVATE }), 'anonymous')
	assertUnavailable(await h.api.listComments({ token: h.tokenB, noteId: NOTE_PRIVATE }), 'other account')
	assertUnavailable(await h.api.listComments({ noteId: 'note_missing_01' }), 'missing note')
	assertUnavailable(await h.api.getSharedNote({ token: h.tokenB, noteId: NOTE_PRIVATE }), 'private note leak')

	const author = await h.api.listComments({ token: h.tokenA, noteId: NOTE_PRIVATE })
	assert.equal(author.ok, true)
	assert.equal(author.comments.length, 0)

	assertUnavailable(await h.api.setGrant({ token: h.tokenB, noteId: NOTE_PRIVATE, username: 'carol', role: 'commenter' }))
	assert.equal((await h.api.setGrant({ token: h.tokenA, noteId: NOTE_PRIVATE, username: 'nobody', role: 'commenter' })).code, 'ACCOUNT_NOT_FOUND')
	assert.equal((await h.api.setGrant({ token: h.tokenA, noteId: NOTE_PRIVATE, username: 'alice', role: 'commenter' })).code, 'INVALID_PARAM')
	assert.equal((await h.api.setGrant({ token: h.tokenA, noteId: NOTE_PRIVATE, username: 'bob', role: 'editor' })).code, 'INVALID_PARAM')
	assert.equal((await h.api.setGrant({ token: h.tokenA, noteId: NOTE_PRIVATE, username: 'b', role: 'reader' })).code, 'INVALID_PARAM')

	assert.equal((await h.api.setGrant({ token: h.tokenA, noteId: NOTE_PRIVATE, username: 'bob', role: 'reader' })).ok, true)

	const readerRead = await h.api.listComments({ token: h.tokenB, noteId: NOTE_PRIVATE })
	assert.equal(readerRead.ok, true)
	assertUnavailable(await h.api.addComment({ token: h.tokenB, noteId: NOTE_PRIVATE, content: 'reader 不能发' }), 'reader post')

	const authorComment = await h.api.addComment({ token: h.tokenA, noteId: NOTE_PRIVATE, content: '作者批注' })
	assert.equal(authorComment.ok, true)
	assertUnavailable(await h.api.removeComment({ token: h.tokenB, id: authorComment.comment.id }), 'reader delete other comment')

	const shared = await h.api.getSharedNote({ token: h.tokenB, noteId: NOTE_PRIVATE })
	assert.equal(shared.ok, true)
	assert.deepEqual(Object.keys(shared.note).sort(), [
		'author', 'cards', 'category', 'cloudVersion', 'content', 'createdAt', 'id', 'ownerId',
		'published', 'summary', 'tags', 'title', 'updatedAt'
	])
	assert.equal(shared.note.published, false)
	assert.equal(shared.note.cards.length, 1)
	assert.equal(shared.note.cards[0].id, 'card_1')
	assert.equal(Object.hasOwn(shared.note, 'password_hash'), false)
	assert.equal(/SECRET|password/i.test(JSON.stringify(shared.note)), false)

	assert.equal((await h.api.setGrant({ token: h.tokenA, noteId: NOTE_PRIVATE, username: 'bob', role: 'commenter' })).ok, true)
	const commenterAdd = await h.api.addComment({ token: h.tokenB, noteId: NOTE_PRIVATE, content: 'commenter 可以发' })
	assert.equal(commenterAdd.ok, true)
	assert.equal((await h.api.removeComment({ token: h.tokenB, id: commenterAdd.comment.id })).ok, true)

	const publicShared = await h.api.getSharedNote({ token: h.tokenC, noteId: NOTE_PUBLIC })
	assert.equal(publicShared.ok, true)
	assert.equal(publicShared.note.published, true)
})

test('grants are deterministic/idempotent, author-only, sanitized and revocation is immediate', async () => {
	const h = serverHarness()

	await Promise.all(Array.from({ length: 8 }, () => h.api.setGrant({
		token: h.tokenA,
		noteId: NOTE_PRIVATE,
		username: 'bob',
		role: 'reader'
	})))

	const table = h.db.tables.get('zhixu-note-grants')
	assert.equal(table.size, 1, 'same note + account must reuse one deterministic record')

	const list = await h.api.listGrants({ token: h.tokenA, noteId: NOTE_PRIVATE })
	assert.equal(list.ok, true)
	assert.equal(list.grants.length, 1)
	assert.deepEqual(
		{ username: list.grants[0].username, nickname: list.grants[0].nickname, role: list.grants[0].role },
		{ username: 'bob', nickname: 'Bob', role: 'reader' }
	)
	assert.equal(typeof list.grants[0].updatedAt, 'number')
	assert.equal(Object.hasOwn(list.grants[0], 'grantee_id'), false)
	assert.equal(/password|SECRET/i.test(JSON.stringify(list)), false)
	assert.equal(JSON.stringify(list).includes(UID_B), false)

	assertUnavailable(await h.api.listGrants({ token: h.tokenB, noteId: NOTE_PRIVATE }), 'grantee cannot list grants')
	assertUnavailable(await h.api.listGrants({ token: h.tokenA, noteId: 'note_missing_01' }), 'missing note grants')

	assert.equal((await h.api.setGrant({ token: h.tokenA, noteId: NOTE_PRIVATE, username: 'bob', role: 'commenter' })).ok, true)
	assert.equal(table.size, 1)
	const updated = await h.api.listGrants({ token: h.tokenA, noteId: NOTE_PRIVATE })
	assert.equal(updated.grants[0].role, 'commenter')

	const ownedComment = await h.api.addComment({ token: h.tokenB, noteId: NOTE_PRIVATE, content: '撤权前的批注' })
	assert.equal(ownedComment.ok, true)

	assert.equal((await h.api.setGrant({ token: h.tokenA, noteId: NOTE_PRIVATE, username: 'bob', role: 'none' })).ok, true)
	assert.equal(table.size, 1, 'none keeps a deterministic tombstone')
	assert.equal((await h.api.listGrants({ token: h.tokenA, noteId: NOTE_PRIVATE })).grants.length, 0)

	assertUnavailable(await h.api.listComments({ token: h.tokenB, noteId: NOTE_PRIVATE }), 'revoked read')
	assertUnavailable(await h.api.addComment({ token: h.tokenB, noteId: NOTE_PRIVATE, content: '撤权后不能再发' }), 'revoked write')
	assertUnavailable(await h.api.getSharedNote({ token: h.tokenB, noteId: NOTE_PRIVATE }), 'revoked private note')
	assertUnavailable(await h.api.removeComment({ token: h.tokenB, id: ownedComment.comment.id }), 'revoked delete own comment')

	assert.equal((await h.api.setGrant({ token: h.tokenA, noteId: NOTE_PRIVATE, username: 'bob', role: 'reader' })).ok, true)
	assert.equal(table.size, 1)
	assert.equal((await h.api.listComments({ token: h.tokenB, noteId: NOTE_PRIVATE })).ok, true)
	assert.equal((await h.api.listGrants({ token: h.tokenA, noteId: NOTE_PRIVATE })).grants[0].role, 'reader')
})

test('replies stay on one level and only the comment author or note author can delete', async () => {
	const h = serverHarness()

	const root = await h.api.addComment({ token: h.tokenB, noteId: NOTE_PUBLIC, content: '根评论' })
	assert.equal(root.ok, true)

	const reply = await h.api.addComment({
		token: h.tokenC,
		noteId: NOTE_PUBLIC,
		content: '一层回复',
		parentId: root.comment.id
	})
	assert.equal(reply.ok, true)
	assert.equal(reply.comment.parentId, root.comment.id)

	const secondLevel = await h.api.addComment({
		token: h.tokenB,
		noteId: NOTE_PUBLIC,
		content: '二层回复',
		parentId: reply.comment.id
	})
	assert.equal(secondLevel.code, 'INVALID_PARAM')
	assert.match(secondLevel.message, /一层/)

	const otherNoteRoot = await h.api.addComment({ token: h.tokenA, noteId: NOTE_PRIVATE, content: '另一篇笔记的评论' })
	assert.equal(otherNoteRoot.ok, true)
	assertUnavailable(await h.api.addComment({
		token: h.tokenC,
		noteId: NOTE_PUBLIC,
		content: '跨笔记回复',
		parentId: otherNoteRoot.comment.id
	}), 'parent from another note')
	assertUnavailable(await h.api.addComment({
		token: h.tokenC,
		noteId: NOTE_PUBLIC,
		content: '父评论不存在',
		parentId: 'c_missing_000'
	}), 'missing parent')

	assertUnavailable(await h.api.removeComment({ token: h.tokenB, id: reply.comment.id }), 'non-owner delete reply')
	assert.equal((await h.api.removeComment({ token: h.tokenC, id: reply.comment.id })).ok, true)

	assert.equal((await h.api.removeComment({ token: h.tokenA, id: root.comment.id })).ok, true, 'note author can delete any comment')
	assertUnavailable(await h.api.removeComment({ token: h.tokenB, id: root.comment.id }), 'already deleted')
	assert.equal((await h.api.removeComment({ id: root.comment.id })).code, 'TOKEN_INVALID')

	const orphanRoot = await h.api.addComment({ token: h.tokenB, noteId: NOTE_PUBLIC, content: '将被删除的根评论' })
	const orphanReply = await h.api.addComment({
		token: h.tokenC,
		noteId: NOTE_PUBLIC,
		content: '删除后仍然保留的回复',
		parentId: orphanRoot.comment.id
	})
	assert.equal(orphanReply.ok, true)
	assert.equal((await h.api.removeComment({ token: h.tokenA, id: orphanRoot.comment.id })).ok, true)

	const remaining = await h.api.listComments({ noteId: NOTE_PUBLIC })
	assert.equal(remaining.ok, true)
	assert.equal(remaining.comments.some(comment => comment.id === orphanReply.comment.id), true)
	assert.equal(remaining.comments.some(comment => comment.id === orphanRoot.comment.id), false)
})

test('client helpers keep one-level threads, mark deleted parents and merge pages by id', () => {
	const comments = [
		{ id: 'c_3', content: '回复一', parentId: 'c_1', createdAt: 30, author: 'C' },
		{ id: 'c_2', content: '根二', parentId: '', createdAt: 20, author: 'B' },
		{ id: 'c_1', content: '根一', parentId: '', createdAt: 10, author: 'B' },
		{ id: 'c_4', content: '孤儿回复', parentId: 'c_deleted', createdAt: 40, author: 'D' },
		{ id: 'c_5', content: '回复二', parentId: 'c_2', createdAt: 25, author: 'C' },
		{ id: 'c_6', content: '脏数据二层', parentId: 'c_3', createdAt: 35, author: 'E' }
	]

	const threads = buildCommentThreads(comments)
	assert.deepEqual(threads.map(thread => thread.comment.id), ['c_4', 'c_2', 'c_1'])
	assert.equal(threads[0].orphan, true)
	assert.deepEqual(threads[1].replies.map(reply => reply.id), ['c_5'])
	assert.deepEqual(threads[2].replies.map(reply => reply.id), ['c_3', 'c_6'])

	const merged = mergeCommentPages(
		[{ id: 'c_1', content: 'old', createdAt: 1 }, { id: 'c_2', content: 'keep', createdAt: 2 }],
		[{ id: 'c_1', content: 'new', createdAt: 3 }, { id: 'c_3', content: 'three', createdAt: 4 }]
	)
	assert.deepEqual(merged.map(comment => comment.id), ['c_3', 'c_1', 'c_2'])
	assert.equal(merged.find(comment => comment.id === 'c_1').content, 'new')
})

test('client wrappers attach the session token and translate undeployed / unavailable errors', async () => {
	const originalUniCloud = globalThis.uniCloud
	const originalStorage = globalThis.localStorage
	const calls = []
	let saved = {
		token: 'token-b',
		user: { uid: UID_B, username: 'bob', nickname: 'Bob', bio: '', createdAt: 1 }
	}
	let handler = async (method, payload) => {
		if (method === 'listComments') return { ok: true, comments: [], hasMore: false }
		if (method === 'addComment') return { ok: true, comment: { id: 'c_client_01', content: payload.content } }
		if (method === 'removeComment') return { ok: true, id: payload.id }
		if (method === 'listGrants') return { ok: true, grants: [{ username: 'carol', nickname: 'Carol', role: 'commenter' }] }
		if (method === 'setGrant') return { ok: true }
		if (method === 'getSharedNote') return { ok: true, note: { id: payload.noteId, cards: [] } }
		throw new Error('unexpected method ' + method)
	}

	globalThis.localStorage = {
		getItem: () => saved ? JSON.stringify(saved) : null,
		setItem() {},
		removeItem() { saved = null }
	}
	globalThis.uniCloud = {
		importObject(name, options) {
			assert.equal(name, 'zhixu-collab')
			assert.equal(options.customUI, true)
			return new Proxy({}, {
				get(target, method) {
					return async payload => {
						calls.push({ method, payload })
						return handler(method, payload)
					}
				}
			})
		}
	}

	try {
		const listed = await clientListComments({ noteId: NOTE_PUBLIC, skip: 0, limit: 30 })
		assert.deepEqual(listed, { comments: [], hasMore: false })
		assert.equal(calls[0].payload.token, 'token-b')

		const added = await clientAddComment({ noteId: NOTE_PUBLIC, content: '客户端批注', anchor: '短引用' })
		assert.equal(added.id, 'c_client_01')
		const addCall = calls.find(call => call.method === 'addComment')
		assert.equal(addCall.payload.token, 'token-b')
		assert.equal(addCall.payload.anchor, '短引用')

		assert.deepEqual(await clientListGrants({ noteId: NOTE_PRIVATE }), [
			{ username: 'carol', nickname: 'Carol', role: 'commenter' }
		])
		assert.equal((await clientSetGrant({ noteId: NOTE_PRIVATE, username: 'carol', role: 'reader' })).ok, true)
		assert.equal((await clientGetSharedNote({ noteId: NOTE_PRIVATE })).id, NOTE_PRIVATE)
		assert.equal((await clientRemoveComment({ id: 'c_client_01' })).ok, true)
		assert.equal(calls.every(call => call.method === 'listComments' || call.payload.token === 'token-b'), true)

		// 游客仍可读公开笔记评论，客户端不会凭空加 token；写操作则在本地直接拒绝。
		saved = null
		const before = calls.length
		await clientListComments({ noteId: NOTE_PUBLIC })
		assert.equal(calls.length, before + 1)
		assert.equal(Object.hasOwn(calls[calls.length - 1].payload, 'token'), false)
		await assert.rejects(clientAddComment({ noteId: NOTE_PUBLIC, content: '游客' }), error => {
			assert.equal(error.code, 'NO_SESSION')
			return true
		})
		assert.equal(calls.length, before + 1)

		handler = async () => { throw Object.assign(new Error('not found'), { code: 'CLOUD_FUNCTION_NOT_FOUND' }) }
		await assert.rejects(clientListComments({ noteId: NOTE_PUBLIC }), error => {
			assert.equal(error.code, 'CLOUD_NOT_DEPLOYED')
			assert.equal(error.message, COLLAB_NOT_DEPLOYED_MESSAGE)
			return true
		})

		handler = async () => ({ ok: false, code: 'NOT_AVAILABLE', message: '目标不存在或当前不可访问' })
		await assert.rejects(clientListComments({ noteId: NOTE_PRIVATE }), error => {
			assert.equal(error.code, 'NOT_AVAILABLE')
			return true
		})
	} finally {
		globalThis.uniCloud = originalUniCloud
		globalThis.localStorage = originalStorage
	}
})

test('discussion component renders comment text with text nodes and compiles with script setup', () => {
	const source = fs.readFileSync(new URL('../components/note-discussion/note-discussion.vue', import.meta.url), 'utf8')
	const client = fs.readFileSync(new URL('../src/core/collabCloud.js', import.meta.url), 'utf8')

	assert.equal(source.includes('v-html'), false, 'comment text must never be rendered as HTML')
	assert.match(source, /\{\{\s*thread\.comment\.content\s*\}\}/)
	assert.match(source, /\{\{\s*reply\.content\s*\}\}/)
	assert.match(source, /defineProps\(\{/)
	assert.match(source, /noteId:/)
	assert.match(source, /note:/)
	assert.match(source, /own:/)
	assert.match(source, /COLLAB_POLL_INTERVAL/)
	assert.match(client, /COLLAB_POLL_INTERVAL\s*=\s*10000/)
	assert.match(client, /批注服务尚未连接，本地笔记仍可正常阅读/)
	assert.match(source, /visibilitychange/)
	assert.match(source, /document\.visibilityState/)

	const compilerPath = 'C:/Users/15704/Desktop/HBuilderX.5.24.2026081301/HBuilderX/plugins/uniapp-cli-vite/node_modules/@vue/compiler-sfc/dist/compiler-sfc.cjs.js'
	if (!fs.existsSync(compilerPath)) return

	const sfc = require(compilerPath)
	const { descriptor, errors } = sfc.parse(source, { filename: 'note-discussion.vue' })
	assert.deepEqual(errors, [])
	assert.ok(descriptor.template && descriptor.scriptSetup && descriptor.styles.length)

	const script = sfc.compileScript(descriptor, { id: 'note-discussion' })
	assert.ok(script.content.length > 0)
	assert.ok(script.content.includes('__props'))
	const template = sfc.compileTemplate({
		source: descriptor.template.content,
		filename: 'note-discussion.vue',
		id: 'note-discussion'
	})
	assert.deepEqual(template.errors, [])

	const style = sfc.compileStyle({
		source: descriptor.styles[0].content,
		filename: 'note-discussion.vue',
		id: 'data-v-collab',
		scoped: true
	})
	assert.deepEqual(style.errors, [])
})
