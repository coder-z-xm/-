import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { createRequire } from 'node:module'
import {
	COLLAB_NOT_DEPLOYED_MESSAGE,
	COLLAB_POLL_INTERVAL,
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

const COMPILER_PATH = 'C:/Users/15704/Desktop/HBuilderX.5.24.2026081301/HBuilderX/plugins/uniapp-cli-vite/node_modules/@vue/compiler-sfc/dist/compiler-sfc.cjs.js'
const VUE_RUNTIME_PATH = 'C:/Users/15704/Desktop/HBuilderX.5.24.2026081301/HBuilderX/plugins/uniapp-cli-vite/node_modules/vue'

const sleep = () => new Promise(resolve => setTimeout(resolve, 0))

/**
 * 直接执行 note-discussion 的 <script setup>：
 * 用真实 Vue 响应式 / watch，替换 uniCloud、uni、页面栈与定时器。
 * 这样能在不依赖 HBuilderX 运行时的前提下验证切号、撤权、隐藏暂停这些真实流程。
 */
function createDiscussionHarness(options = {}) {
	if (!fs.existsSync(COMPILER_PATH) || !fs.existsSync(VUE_RUNTIME_PATH)) return null

	const vue = require(VUE_RUNTIME_PATH)
	const sfc = require(COMPILER_PATH)
	const parsed = sfc.parse(
		fs.readFileSync(new URL('../components/note-discussion/note-discussion.vue', import.meta.url), 'utf8'),
		{ filename: 'note-discussion.vue' }
	)
	const descriptor = parsed.descriptor
	if (!descriptor?.scriptSetup) throw new Error('note-discussion.vue is missing script setup')
	const body = descriptor.scriptSetup.content.replace(/^import[\s\S]*?from\s+['"][^'"]+['"]\s*$/gm, '')
	assert.equal(/^import\b/m.test(body), false, 'harness strips all setup imports')

	const props = vue.reactive({
		noteId: options.noteId || NOTE_PRIVATE,
		note: options.note || { id: NOTE_PRIVATE, ownerId: UID_B, published: false },
		own: Boolean(options.own)
	})
	const identity = vue.reactive({
		loggedIn: true,
		cloud: true,
		id: options.uid || UID_B,
		name: 'Bob',
		username: 'bob'
	})

	const calls = { listComments: [], addComment: [], removeComment: [], listGrants: [], setGrant: [] }
	const intervals = new Map()
	const toasts = []
	const listeners = { document: {}, window: {} }
	const pageStack = [{ route: 'pages/detail/detail' }]
	let intervalId = 0
	let commentHandler = options.commentHandler || (async () => ({ comments: [], hasMore: false, canComment: true }))
	let grantHandler = options.grantHandler || (async () => [])
	let addHandler = options.addHandler || (async payload => ({
		id: 'c_new_' + calls.addComment.length,
		noteId: payload.noteId,
		content: payload.content,
		parentId: payload.parentId || '',
		author: 'Bob',
		createdAt: Date.now(),
		canDelete: true
	}))

	const hooks = { mounted: null, unmounted: null, hide: null, show: null }

	const documentStub = {
		visibilityState: 'visible',
		addEventListener(type, handler) { listeners.document[type] = handler },
		removeEventListener(type) { delete listeners.document[type] }
	}
	const windowStub = {
		addEventListener(type, handler) { listeners.window[type] = handler },
		removeEventListener(type) { delete listeners.window[type] }
	}
	const uniStub = {
		showToast(optionsToast) { toasts.push(optionsToast?.title || '') },
		showModal(modal) { modal?.success?.({ confirm: true }) },
		navigateTo() {}
	}

	const factory = new Function(
		'ref', 'computed', 'watch', 'onMounted', 'onUnmounted', 'onHide', 'onShow',
		'defineProps', 'ensureUserLoaded', 'user', 'formatUpdatedAt',
		'COLLAB_NOT_DEPLOYED_MESSAGE', 'COLLAB_POLL_INTERVAL',
		'addComment', 'buildCommentThreads', 'listComments', 'listGrants',
		'mergeCommentPages', 'removeComment', 'setGrant',
		'uni', 'document', 'window', 'getCurrentPages', 'setInterval', 'clearInterval',
		body + `
			return {
				comments, grants, canComment, loading, loadError, serviceUnavailable,
				commentDenied, hasMore, draft, quote, replyTo, sending, grantError,
				grantsLoading, revoking, threads, canAttemptComment, discussionDesc,
				loadDiscussion, refreshComments, loadMore, loadGrants, submitComment,
				submitGrant, performRevoke, performDelete, retryRead,
				handleVisibilityChange, handleOnline, startPolling, stopPolling, resetDiscussion
			}`
	)

	const exposed = factory(
		vue.ref,
		vue.computed,
		vue.watch,
		handler => { hooks.mounted = handler },
		handler => { hooks.unmounted = handler },
		handler => { hooks.hide = handler },
		handler => { hooks.show = handler },
		() => props,
		() => identity,
		identity,
		() => '',
		COLLAB_NOT_DEPLOYED_MESSAGE,
		COLLAB_POLL_INTERVAL,
		async payload => {
			calls.addComment.push(payload)
			return addHandler(payload)
		},
		buildCommentThreads,
		async payload => {
			calls.listComments.push(payload)
			return commentHandler(payload)
		},
		async payload => {
			calls.listGrants.push(payload)
			return grantHandler(payload)
		},
		mergeCommentPages,
		async payload => {
			calls.removeComment.push(payload)
			return { ok: true }
		},
		async payload => {
			calls.setGrant.push(payload)
			return { ok: true }
		},
		uniStub,
		documentStub,
		windowStub,
		() => pageStack,
		callback => {
			intervalId += 1
			intervals.set(intervalId, callback)
			return intervalId
		},
		id => intervals.delete(id)
	)

	return {
		exposed,
		props,
		user: identity,
		calls,
		intervals,
		toasts,
		hooks,
		pageStack,
		document: documentStub,
		setCommentHandler(handler) { commentHandler = handler },
		fireInterval() {
			const callbacks = [...intervals.values()]
			const latest = callbacks[callbacks.length - 1]
			if (latest) latest()
		}
	}
}

test('public notes: anonymous read, logged-in comment, strict text/anchor limits and 30/page', async () => {
	const h = serverHarness()

	const anonymous = await h.api.listComments({ noteId: NOTE_PUBLIC })
	assert.equal(anonymous.ok, true)
	assert.deepEqual(anonymous.comments, [])
	assert.equal(anonymous.hasMore, false)
	assert.equal(anonymous.canComment, false, 'anonymous cannot post even on public notes')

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

	assert.equal((await h.api.listComments({ token: h.tokenB, noteId: NOTE_PUBLIC })).canComment, true)

	const read = await h.api.listComments({ noteId: NOTE_PUBLIC })
	assert.equal(read.ok, true)
	assert.equal(read.canComment, false)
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
	assert.equal(readerRead.canComment, false, 'reader can read but client is told not to show composer')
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
	assert.equal((await h.api.listComments({ token: h.tokenB, noteId: NOTE_PRIVATE })).canComment, true)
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

test('shared note shape is compatible with cards, 3D types survive server and are normalized by client', async () => {
	const h = serverHarness()
	const note = seedNote('note_private_3d', false)
	note.cards = [
		{ id: 'surface_1', type: 'q3d-ellipsoid', version: 1, params: { a: 1.2, b: 1, c: 2.4 } }
	]
	note.tags = ['曲面', '', 'x'.repeat(30)]
	h.db.tables.get('notes').set(note._id, clone(note))

	assert.equal((await h.api.setGrant({ token: h.tokenA, noteId: note._id, username: 'bob', role: 'reader' })).ok, true)

	const shared = await h.api.getSharedNote({ token: h.tokenB, noteId: note._id })
	assert.equal(shared.ok, true)
	assert.deepEqual(JSON.parse(JSON.stringify(shared.note.cards)), [
		{ id: 'surface_1', type: 'q3d-ellipsoid', version: 1, params: { a: 1.2, b: 1, c: 2.4 } }
	])
	assert.deepEqual(JSON.parse(JSON.stringify(shared.note.tags)), ['曲面', 'x'.repeat(20)])
	assert.equal(shared.note.ownerId, UID_A)
	assert.equal(shared.note.published, false)
	assert.equal(/password|salt|SECRET/i.test(JSON.stringify(shared)), false)

	// 一张脏卡片不会把原型字段带出去；整张卡列表按失败关闭处理。
	const dirty = seedNote('note_private_dirty', false)
	dirty.cards = [{ id: '__proto__', type: 'q3d-ellipsoid', version: 1, params: { a: 1 } }]
	h.db.tables.get('notes').set(dirty._id, clone(dirty))
	await h.api.setGrant({ token: h.tokenA, noteId: dirty._id, username: 'bob', role: 'reader' })
	const dirtyShared = await h.api.getSharedNote({ token: h.tokenB, noteId: dirty._id })
	assert.equal(dirtyShared.ok, true)
	assert.deepEqual(JSON.parse(JSON.stringify(dirtyShared.note.cards)), [])
	assert.equal(Object.prototype.polluted, undefined)
})

test('comment HTML is stored as plain text, concurrent adds are unique, hasMore is exact', async () => {
	const h = serverHarness()
	const html = '<img src=x onerror=alert(1)> & <script>bad()</script>'
	const added = await h.api.addComment({ token: h.tokenB, noteId: NOTE_PUBLIC, content: html })
	assert.equal(added.ok, true)
	assert.equal(added.comment.content, html)
	assert.equal(added.comment.author, 'Bob')

	const results = await Promise.all(Array.from({ length: 12 }, (_, index) =>
		h.api.addComment({ token: h.tokenC, noteId: NOTE_PUBLIC, content: '并发 ' + index })
	))
	assert.equal(results.every(result => result.ok), true)
	assert.equal(new Set(results.map(result => result.comment.id)).size, 12)

	const all = await h.api.listComments({ noteId: NOTE_PUBLIC, limit: 30 })
	assert.equal(all.comments.length, 13)
	assert.equal(all.hasMore, false, 'exact page boundary must not claim another page')
	assert.equal(all.comments.some(comment => comment.content === html), true)

	// 恰好 30 条时也不谎报 hasMore。
	const h2 = serverHarness()
	for (let index = 0; index < 30; index += 1) {
		await h2.api.addComment({ token: h2.tokenB, noteId: NOTE_PUBLIC, content: '满页 ' + index })
	}
	const exact = await h2.api.listComments({ noteId: NOTE_PUBLIC, limit: 30 })
	assert.equal(exact.comments.length, 30)
	assert.equal(exact.hasMore, false)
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
		if (method === 'listComments') return { ok: true, comments: [], hasMore: false, canComment: true }
		if (method === 'addComment') return { ok: true, comment: { id: 'c_client_01', content: payload.content } }
		if (method === 'removeComment') return { ok: true, id: payload.id }
		if (method === 'listGrants') return { ok: true, grants: [{ username: 'carol', nickname: 'Carol', role: 'commenter' }] }
		if (method === 'setGrant') return { ok: true }
		if (method === 'getSharedNote') return {
			ok: true,
			note: {
				id: payload.noteId,
				title: '共享笔记',
				content: '正文',
				published: false,
				cards: [
					{ id: 'surface_1', type: 'q3d-ellipsoid', version: 1, params: { a: 1.2, b: 1, c: 2.4 } },
					{ id: 'unknown_1', type: 'not-a-real-card', version: 1, params: { x: 1 } }
				]
			}
		}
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
		assert.deepEqual(listed, { comments: [], hasMore: false, canComment: true })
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
		const sharedNote = await clientGetSharedNote({ noteId: NOTE_PRIVATE })
		assert.equal(sharedNote.id, NOTE_PRIVATE)
		assert.equal(sharedNote.title, '共享笔记')
		assert.equal(sharedNote.sharedRead, true, 'detail can render a private shared note without faking ownerId')
		assert.deepEqual(sharedNote.attachments, [])
		assert.equal(sharedNote.cards.length, 1, 'unknown card types are dropped by the shared normalizer')
		assert.equal(sharedNote.cards[0].type, 'q3d-ellipsoid')
		assert.equal(sharedNote.cards[0].version, 1)
		assert.equal(sharedNote.cards[0].params.a, 1.2)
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

test('discussion setup pauses polling on hide/visibility/page overlay and resumes safely', async t => {
	const h = createDiscussionHarness()
	if (!h) return t.skip('HBuilderX Vue runtime not available')

	h.setCommentHandler(async () => ({
		comments: [{ id: 'c_root_1', content: '根批注', parentId: '', author: 'Bob', createdAt: 1, canDelete: false }],
		hasMore: false,
		canComment: true
	}))

	h.hooks.mounted()
	await sleep()
	await sleep()

	assert.equal(h.calls.listComments.length, 1)
	assert.equal(h.exposed.comments.value.length, 1)
	assert.equal(h.exposed.canAttemptComment.value, true)
	assert.equal(h.intervals.size, 1, 'polling starts while page is visible')

	// uni 页面 onHide：停表。
	h.hooks.hide()
	assert.equal(h.intervals.size, 0)
	h.hooks.show()
	await sleep()
	assert.equal(h.intervals.size, 1, 'onShow resumes polling')
	assert.ok(h.calls.listComments.length >= 2, 'returning to the page refreshes immediately')

	// 浏览器标签页隐藏：停表；恢复后重新拉取。
	h.document.visibilityState = 'hidden'
	h.exposed.handleVisibilityChange()
	assert.equal(h.intervals.size, 0)
	h.document.visibilityState = 'visible'
	h.exposed.handleVisibilityChange()
	await sleep()
	assert.equal(h.intervals.size, 1)

	// 被其它页面覆盖：定时器保留但不再发请求；返回后自动恢复。
	h.pageStack.push({ route: 'pages/editor/editor' })
	const beforeOverlay = h.calls.listComments.length
	h.fireInterval()
	await sleep()
	assert.equal(h.calls.listComments.length, beforeOverlay, 'covered page must not poll')
	h.pageStack.pop()
	h.fireInterval()
	await sleep()
	assert.ok(h.calls.listComments.length > beforeOverlay, 'top page resumes polling')

	h.hooks.unmounted()
	assert.equal(h.intervals.size, 0)
	assert.equal(h.exposed.comments.value.length, 1, 'unmount stops timers without another render dependency')
})

test('discussion setup discards in-flight response after account switch', async t => {
	const h = createDiscussionHarness()
	if (!h) return t.skip('HBuilderX Vue runtime not available')
	const vue = require(VUE_RUNTIME_PATH)

	const pending = []
	h.setCommentHandler(() => new Promise((resolve, reject) => pending.push({ resolve, reject })))

	h.hooks.mounted()
	await sleep()
	assert.equal(pending.length, 1)

	// 切到另一个云端账号：旧请求必须失效。
	h.user.id = UID_C
	await vue.nextTick()
	await sleep()
	assert.equal(pending.length, 2, 'account switch starts a fresh read')

	pending[0].resolve({
		comments: [{ id: 'c_old', content: '旧账号的私有批注', parentId: '', author: 'Bob', createdAt: 1 }],
		hasMore: false,
		canComment: true
	})
	await sleep()
	assert.equal(h.exposed.comments.value.length, 0, 'stale account response must be discarded')

	pending[1].resolve({
		comments: [{ id: 'c_new', content: '新账号可见的批注', parentId: '', author: 'Carol', createdAt: 2 }],
		hasMore: false,
		canComment: false
	})
	await sleep()
	assert.deepEqual(h.exposed.comments.value.map(comment => comment.id), ['c_new'])
	assert.equal(h.exposed.canAttemptComment.value, false, 'reader gets no composer')
})

test('revocation clears old private comments immediately and stops polling', async t => {
	const h = createDiscussionHarness()
	if (!h) return t.skip('HBuilderX Vue runtime not available')

	h.setCommentHandler(async () => ({
		comments: [{ id: 'c_private_1', content: '私有正文批注', parentId: '', author: 'Bob', createdAt: 1 }],
		hasMore: true,
		canComment: true
	}))
	h.hooks.mounted()
	await sleep()
	await sleep()
	assert.equal(h.exposed.comments.value.length, 1)
	h.exposed.draft.value = '还没发出的内容'

	h.setCommentHandler(async () => {
		throw Object.assign(new Error('目标不存在或当前不可访问'), { code: 'NOT_AVAILABLE' })
	})
	await h.exposed.refreshComments()
	await sleep()

	assert.equal(h.exposed.comments.value.length, 0, 'revoked user must not keep old private comments')
	assert.equal(h.exposed.grants.value.length, 0)
	assert.equal(h.exposed.canComment.value, false)
	assert.equal(h.exposed.draft.value, '')
	assert.equal(h.exposed.hasMore.value, false)
	assert.equal(h.intervals.size, 0, 'polling stops on access loss')
	assert.match(h.exposed.loadError.value, /没有访问权限/)
})

test('real network errors are surfaced and do not trigger endless polling', async t => {
	const h = createDiscussionHarness()
	if (!h) return t.skip('HBuilderX Vue runtime not available')

	h.setCommentHandler(async () => ({ comments: [], hasMore: false, canComment: true }))
	h.hooks.mounted()
	await sleep()
	await sleep()
	assert.equal(h.intervals.size, 1)

	h.setCommentHandler(async () => {
		throw Object.assign(new Error('socket closed unexpectedly'), { code: 'NETWORK_ERROR' })
	})
	h.fireInterval()
	await sleep()
	await sleep()

	assert.match(h.exposed.loadError.value, /socket closed unexpectedly/)
	assert.equal(h.intervals.size, 0, 'a failing poll must not keep scheduling itself')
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
	assert.match(source, /onHide/)
	assert.match(source, /onShow/)
	assert.match(source, /getCurrentPages/)
	assert.match(source, /clearDiscussionContent/)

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
