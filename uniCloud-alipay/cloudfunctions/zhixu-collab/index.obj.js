'use strict'

/**
 * 知序 · 批注与只读授权云对象。
 *
 * 这不是实时共同编辑：没有 CRDT、没有协同光标、没有编辑锁。
 * 它只提供两件事：
 * 1. 作者按账号给私有笔记授予 reader / commenter；
 * 2. 公开笔记或获授权笔记下的多人批注（评论、一层回复、删除）。
 *
 * 数据库：
 * - notes（只读，复用 zhixu-notes 的归属字段）
 * - zhixu-users（按用户名查 uid，只输出昵称，不返回密码字段）
 * - zhixu-note-grants（服务端确定性 _id，重复授权幂等）
 * - zhixu-comments（服务端生成 _id）
 *
 * 所有权限都在这里判断：不存在与越权统一返回 NOT_AVAILABLE，避免探测私有笔记。
 */

const crypto = require('crypto')
const authCore = require('zhixu-auth-core')

const db = uniCloud.database()
const notes = db.collection('notes')
const users = db.collection('zhixu-users')
const grants = db.collection('zhixu-note-grants')
const comments = db.collection('zhixu-comments')

const NOTE_ID_PATTERN = /^[A-Za-z0-9_-]{6,64}$/
const COMMENT_ID_PATTERN = /^[A-Za-z0-9_-]{6,64}$/
const USERNAME_PATTERN = /^[A-Za-z0-9_@.+-]{3,32}$/
const GRANT_ROLES = ['reader', 'commenter']
const SET_GRANT_ROLES = ['reader', 'commenter', 'none']
const MAX_COMMENT = 2000
const MAX_QUOTE = 300
const MAX_PAGE = 30
const MAX_SKIP = 100000
const MAX_TAGS = 10
const MAX_TAG = 20
const NOT_AVAILABLE_MESSAGE = '目标不存在或当前不可访问'
const BLOCKED_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

function unavailable() {
	return authCore.fail('NOT_AVAILABLE', NOT_AVAILABLE_MESSAGE)
}

async function getDocument(collection, id) {
	if (!id) return null

	const result = await collection.doc(id).get()
	return result && result.data && result.data[0] ? result.data[0] : null
}

async function findNote(id) {
	if (!NOTE_ID_PATTERN.test(String(id || ''))) return null

	return getDocument(notes, id)
}

async function requireUser(token) {
	if (typeof token !== 'string' || !token || token.length > 4096) {
		return { error: authCore.fail('TOKEN_INVALID', '请先登录云端账号') }
	}

	const checked = authCore.verifyToken(token)
	if (!checked.ok) return { error: authCore.fail(checked.code, checked.message) }

	const user = await getDocument(users, checked.payload.uid)
	if (!user) return { error: authCore.fail('ACCOUNT_NOT_FOUND', '账号不存在，请重新登录') }
	if (!authCore.sessionMatches(checked.payload, user)) return { error: authCore.fail('TOKEN_EXPIRED', '密码已重置，请重新登录') }

	return { uid: user._id, user }
}

/** listComments 允许匿名读公开笔记；其它方法仍要求 token。 */
async function optionalUser(token) {
	if (token === undefined || token === null || token === '') return { uid: '', user: null }

	return requireUser(token)
}

function grantRecordId(noteId, uid) {
	return 'g_' + crypto.createHash('sha256').update(noteId + '\0' + uid).digest('hex').slice(0, 40)
}

function commentRecordId() {
	// 时间前缀让 _id 升序天然接近时间顺序；随机后缀避免同毫秒碰撞。
	return 'c_' + Date.now().toString(36) + '_' + crypto.randomBytes(9).toString('hex')
}

async function activeGrant(note, uid) {
	if (!uid) return null

	const doc = await getDocument(grants, grantRecordId(note._id, uid))
	if (!doc) return null
	if (doc.note_id !== note._id || doc.grantee_id !== uid) return null
	if (doc.owner_id !== note.owner_id) return null
	if (!GRANT_ROLES.includes(doc.role)) return null

	return doc
}

/**
 * 公开笔记：任何人可读，登录用户可评论。
 * 私有笔记：作者 / reader / commenter 可读，只有作者 / commenter 可评论。
 */
async function accessFor(note, uid) {
	return authCore.noteAccess(db, note, uid)
}

async function noteContext(noteId, token) {
	if (typeof noteId !== 'string' || !NOTE_ID_PATTERN.test(noteId)) {
		return { error: authCore.fail('INVALID_PARAM', '笔记 ID 不合法') }
	}

	const auth = await optionalUser(token)
	if (auth.error) return { error: auth.error }

	const note = await findNote(noteId)
	if (!note) return { error: unavailable() }

	const access = await accessFor(note, auth.uid)
	return { note, uid: auth.uid, user: auth.user, access }
}

function toMillis(value) {
	if (!value) return 0
	if (value instanceof Date) return value.getTime()

	return Number(value) || 0
}

/** 与 zhixu-notes 的 toClient 保持同一张白名单，避免顺带暴露数据库内部字段。 */
function cleanCards(raw) {
	if (!Array.isArray(raw) || raw.length > 20) return []
	const seen = new Set()
	const result = []
	for (const item of raw) {
		const cardId = String(item?.id || '')
		if (!item || item.version !== 1 || BLOCKED_KEYS.has(cardId) || !/^[A-Za-z0-9_-]{1,80}$/.test(cardId) || seen.has(cardId) || !/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(String(item.type || ''))) return []
		const params = {}
		const entries = Object.entries(item.params || {})
		if (entries.length > 12) return []
		let valid = true
		for (const [key, value] of entries) {
			if (!/^[A-Za-z_][A-Za-z0-9_]{0,30}$/.test(key) || BLOCKED_KEYS.has(key)) {
				valid = false
				break
			}
			if (key === 'waveType' && String(item.type) === 'shm' && ['sin', 'cos'].includes(value)) params[key] = value
			else if (typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 1e9) params[key] = value
			else {
				valid = false
				break
			}
		}
		if (!valid) return []
		const card = { id: cardId, type: String(item.type), version: 1, params }
		if (card.type === 'custom') {
			if (typeof item.expression !== 'string' || !item.expression.trim() || item.expression.length > 300) return []
			card.expression = item.expression
		}
		seen.add(cardId)
		result.push(card)
	}
	return result
}

function toClientNote(doc,uid) {
	return {
		id: doc._id,
		ownerId: String(doc.owner_id || ''),
		title: String(doc.title || '').slice(0, 120),
		content: String(doc.content || ''),
		summary: String(doc.summary || '').slice(0, 500),
		category: String(doc.category || '未分类').slice(0, 40),
		tags: Array.isArray(doc.tags)
			? doc.tags
				.map(tag => String(tag || '').trim().slice(0, MAX_TAG))
				.filter(Boolean)
				.slice(0, MAX_TAGS)
			: [],
		cards: cleanCards(doc.cards || []),
		published: Boolean(doc.shared),
		...(doc.visibility===undefined?{}:{visibility:authCore.noteVisibility(doc),...(uid===doc.owner_id?{visibilityIds:Array.isArray(doc.visibility_ids)?doc.visibility_ids:[]}:{})}),
		...(doc.visibility!==undefined&&!doc.shared&&uid!==doc.owner_id?{sharedRead:true,readerId:uid}:{}),
		author: String(doc.author_name || '知序用户').slice(0, 20),
		createdAt: toMillis(doc.created_at),
		updatedAt: toMillis(doc.updated_at),
		cloudVersion: Number(doc.version) || 0
	}
}

function storedAnchor(raw) {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null

	const quote = typeof raw.quote === 'string' ? raw.quote.trim() : ''
	if (!quote || quote.length > MAX_QUOTE) return null

	if (
		raw.type === 'range' &&
		Number.isInteger(raw.start) &&
		Number.isInteger(raw.end) &&
		raw.start >= 0 &&
		raw.end > raw.start
	) {
		return { type: 'range', start: raw.start, end: raw.end, quote }
	}

	return { type: 'quote', quote }
}

/**
 * 锚点只接受两种：
 * - 短引用字符串（或 { type:'quote', quote }），最多 300 字；
 * - { type:'range', start, end, quote }（也兼容 { range:{start,end}, quote }）。
 * range 必须落在当前正文长度内，服务端重新校验，不信任客户端。
 */
function normalizeAnchor(anchor, content) {
	if (anchor === undefined || anchor === null || anchor === '') return { ok: true, value: null }

	if (typeof anchor === 'string') {
		const quote = anchor.trim()
		if (!quote) return { ok: true, value: null }
		if (quote.length > MAX_QUOTE) return { ok: false, message: '引用片段最多 ' + MAX_QUOTE + ' 个字符' }
		return { ok: true, value: { type: 'quote', quote } }
	}

	if (typeof anchor !== 'object' || Array.isArray(anchor)) {
		return { ok: false, message: '批注锚点格式不合法' }
	}
	if (typeof anchor.quote !== 'string') {
		return { ok: false, message: '正文锚点必须包含引用文字' }
	}

	const quote = anchor.quote.trim()
	if (!quote) return { ok: false, message: '正文引用不能为空' }
	if (quote.length > MAX_QUOTE) return { ok: false, message: '引用片段最多 ' + MAX_QUOTE + ' 个字符' }

	let start = anchor.start
	let end = anchor.end
	if (anchor.range && typeof anchor.range === 'object') {
		if (start === undefined) start = anchor.range.start
		if (end === undefined) end = anchor.range.end
	}

	if (start === undefined && end === undefined) {
		return { ok: true, value: { type: 'quote', quote } }
	}
	if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start) {
		return { ok: false, message: '正文范围不合法' }
	}
	if (end > String(content || '').length) {
		return { ok: false, message: '正文范围超出当前内容，请重新选择引用' }
	}

	return { ok: true, value: { type: 'range', start, end, quote } }
}

function toClientComment(doc, note, uid) {
	return {
		id: doc._id,
		noteId: doc.note_id,
		content: String(doc.content || ''),
		parentId: String(doc.parent_id || ''),
		anchor: storedAnchor(doc.anchor),
		author: String(doc.author_name || '知序用户').slice(0, 20),
		createdAt: toMillis(doc.created_at),
		// 是否显示删除按钮由服务端算好，私有一次读取也能复用同一套判断。
		canDelete: Boolean(uid && (doc.author_id === uid || note.owner_id === uid))
	}
}

function authorName(user) {
	const name = String((user && (user.nickname || user.username)) || '').trim()
	return name ? name.slice(0, 20) : '知序用户'
}

module.exports = {
	_before() {
		// 预留：统一日志 / 频率限制
	},

	async listComments({ token, noteId, skip = 0, limit = MAX_PAGE } = {}) {
		const context = await noteContext(noteId, token)
		if (context.error) return context.error
		if (!context.access.canRead) return unavailable()

		if (!Number.isInteger(skip) || skip < 0 || skip > MAX_SKIP) {
			return authCore.fail('INVALID_PARAM', '分页参数不合法')
		}
		if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE) {
			return authCore.fail('INVALID_PARAM', '每页评论最多 ' + MAX_PAGE + ' 条')
		}

		let rows = []
		let hasMore = false
		try {
			// 多取一条判断 hasMore，避免「刚好满页」时多请求一页空数据。
			const result = await comments
				.where({ note_id: noteId })
				.orderBy('_id', 'desc')
				.skip(skip)
				.limit(limit + 1)
				.get()
			const fetched = result && Array.isArray(result.data) ? result.data : []
			hasMore = fetched.length > limit
			rows = hasMore ? fetched.slice(0, limit) : fetched
		} catch (error) {
			console.error('[zhixu-collab] listComments failed', error)
			return authCore.fail('DB_ERROR', '读取批注失败，请稍后重试')
		}

		return authCore.ok({
			comments: rows.map(row => toClientComment(row, context.note, context.uid)),
			hasMore,
			// 让客户端提前知道能否发言：reader 不显示输入框，而不是等发送后才被拒绝。
			canComment: Boolean(context.access.canComment)
		})
	},

	async addComment({ token, noteId, content, parentId, anchor } = {}) {
		const auth = await requireUser(token)
		if (auth.error) return auth.error

		if (typeof noteId !== 'string' || !NOTE_ID_PATTERN.test(noteId)) {
			return authCore.fail('INVALID_PARAM', '笔记 ID 不合法')
		}
		if (typeof content !== 'string') {
			return authCore.fail('INVALID_PARAM', '评论内容必须是文本')
		}

		const text = content.trim()
		if (!text) return authCore.fail('INVALID_PARAM', '评论不能为空')
		if (text.length > MAX_COMMENT) {
			return authCore.fail('FIELD_TOO_LONG', '评论最多 ' + MAX_COMMENT + ' 个字符')
		}

		const note = await findNote(noteId)
		if (!note) return unavailable()

		const access = await accessFor(note, auth.uid)
		if (!access.canRead || !access.canComment) return unavailable()

		let parent = null
		if (parentId !== undefined && parentId !== null && parentId !== '') {
			if (typeof parentId !== 'string' || !COMMENT_ID_PATTERN.test(parentId)) {
				return authCore.fail('INVALID_PARAM', '父评论 ID 不合法')
			}
			parent = await getDocument(comments, parentId)
			if (!parent || parent.note_id !== noteId) return unavailable()
			if (parent.parent_id) return authCore.fail('INVALID_PARAM', '只允许一层回复')
		}

		const normalizedAnchor = normalizeAnchor(anchor, note.content)
		if (!normalizedAnchor.ok) return authCore.fail('INVALID_PARAM', normalizedAnchor.message)

		const now = new Date()
		const doc = {
			_id: commentRecordId(),
			note_id: noteId,
			owner_id: note.owner_id,
			author_id: auth.uid,
			author_name: authorName(auth.user),
			content: text,
			parent_id: parent ? parent._id : '',
			created_at: now
		}
		if (normalizedAnchor.value) doc.anchor = normalizedAnchor.value

		try {
			await comments.add(doc)
		} catch (error) {
			console.error('[zhixu-collab] addComment failed', error)
			return authCore.fail('DB_ERROR', '保存批注失败，请稍后重试')
		}

		return authCore.ok({ comment: toClientComment(doc, note, auth.uid) })
	},

	async removeComment({ token, id } = {}) {
		const auth = await requireUser(token)
		if (auth.error) return auth.error

		if (typeof id !== 'string' || !COMMENT_ID_PATTERN.test(id)) {
			return authCore.fail('INVALID_PARAM', '评论 ID 不合法')
		}

		const comment = await getDocument(comments, id)
		if (!comment) return unavailable()

		const note = await findNote(comment.note_id)
		if (!note) return unavailable()

		// 授权撤回后，即使曾经发过评论也不能再操作这篇笔记。
		const access = await accessFor(note, auth.uid)
		if (!access.canRead) return unavailable()
		if (comment.author_id !== auth.uid && note.owner_id !== auth.uid) return unavailable()

		try {
			await comments.doc(id).remove()
		} catch (error) {
			console.error('[zhixu-collab] removeComment failed', error)
			return authCore.fail('DB_ERROR', '删除批注失败，请稍后重试')
		}

		return authCore.ok({ id })
	},

	async listGrants({ token, noteId } = {}) {
		const auth = await requireUser(token)
		if (auth.error) return auth.error

		if (typeof noteId !== 'string' || !NOTE_ID_PATTERN.test(noteId)) {
			return authCore.fail('INVALID_PARAM', '笔记 ID 不合法')
		}

		const note = await findNote(noteId)
		if (!note || note.owner_id !== auth.uid) return unavailable()

		let rows = []
		try {
			const result = await grants.where({ note_id: noteId }).limit(100).get()
			rows = result && Array.isArray(result.data) ? result.data : []
		} catch (error) {
			console.error('[zhixu-collab] listGrants failed', error)
			return authCore.fail('DB_ERROR', '读取授权失败，请稍后重试')
		}

		const entries = rows
			.filter(row =>
				row &&
				row.note_id === noteId &&
				row.owner_id === note.owner_id &&
				row.grantee_id &&
				GRANT_ROLES.includes(row.role)
			)
			.map(row => ({
				username: String(row.grantee_username || ''),
				nickname: String(row.grantee_nickname || row.grantee_username || '知序用户').slice(0, 20),
				role: row.role,
				updatedAt: toMillis(row.updated_at)
			}))
			.filter(item => item.username)
			.sort((a, b) => b.updatedAt - a.updatedAt)

		return authCore.ok({ grants: entries })
	},

	async setGrant({ token, noteId, username, role } = {}) {
		const auth = await requireUser(token)
		if (auth.error) return auth.error

		if (typeof noteId !== 'string' || !NOTE_ID_PATTERN.test(noteId)) {
			return authCore.fail('INVALID_PARAM', '笔记 ID 不合法')
		}
		if (typeof role !== 'string' || !SET_GRANT_ROLES.includes(role)) {
			return authCore.fail('INVALID_PARAM', '授权角色不合法')
		}

		const account = authCore.normalizeUsername(username)
		if (!USERNAME_PATTERN.test(account)) {
			return authCore.fail('INVALID_PARAM', '账号格式不合法')
		}

		const note = await findNote(noteId)
		if (!note || note.owner_id !== auth.uid) return unavailable()

		let target = null
		try {
			const result = await users.where({ username: account }).limit(1).get()
			target = result && result.data && result.data[0] ? result.data[0] : null
		} catch (error) {
			console.error('[zhixu-collab] setGrant user lookup failed', error)
			return authCore.fail('DB_ERROR', '查找账号失败，请稍后重试')
		}

		if (!target) return authCore.fail('ACCOUNT_NOT_FOUND', '没有找到这个账号')
		if (target._id === auth.uid) return authCore.fail('INVALID_PARAM', '不能给自己授权')

		const id = grantRecordId(noteId, target._id)
		let existing = null
		try {
			existing = await getDocument(grants, id)
		} catch (error) {
			// 读取失败不阻塞授权；created_at 只是展示用。
			existing = null
		}

		const now = new Date()
		const doc = {
			note_id: noteId,
			owner_id: note.owner_id,
			grantee_id: target._id,
			grantee_username: String(target.username || account).slice(0, 32),
			grantee_nickname: String(target.nickname || target.username || '知序用户').slice(0, 20),
			role,
			created_at: existing && existing.created_at ? existing.created_at : now,
			updated_at: now
		}

		try {
			// 确定性 _id + set：同一作者对同一账号反复授权只保留一条记录。
			await grants.doc(id).set(doc)
		} catch (error) {
			console.error('[zhixu-collab] setGrant failed', error)
			return authCore.fail('DB_ERROR', '保存授权失败，请稍后重试')
		}

		return authCore.ok({})
	},

	async getSharedNote({ token, noteId } = {}) {
		const auth = await requireUser(token)
		if (auth.error) return auth.error

		if (typeof noteId !== 'string' || !NOTE_ID_PATTERN.test(noteId)) {
			return authCore.fail('INVALID_PARAM', '笔记 ID 不合法')
		}

		const note = await findNote(noteId)
		if (!note) return unavailable()

		const access = await accessFor(note, auth.uid)
		if (!access.canRead) return unavailable()

		// 只返回与 zhixu-notes.toClient 相同的白名单字段；cards 仍走同一套清洗。
		return authCore.ok({ note: toClientNote(note,auth.uid) })
	}
}
