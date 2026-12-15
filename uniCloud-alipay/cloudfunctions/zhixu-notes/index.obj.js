'use strict'

/**
 * 知序 · 笔记云对象。
 *
 * 方法：listMine / listPublic / get / create / update / remove
 * 数据库：notes（见 database/notes.schema.json）
 *
 * 权限全部在服务端判断：
 * - 匿名只能读 shared === true 的笔记；
 * - 登录用户读自己的全部笔记；
 * - 只有 owner_id 本人能改 / 删；
 * - update 带 baseVersion 时做乐观锁，冲突返回服务端最新版本。
 */

const authCore = require('zhixu-auth-core')
const CARD_TYPES = new Set(require('./formula-types.json'))
const BLOCKED_CARD_KEYS = new Set(['prototype', ...Object.getOwnPropertyNames(Object.prototype)])

const db = uniCloud.database()
const notes = db.collection('notes')
const users = db.collection('zhixu-users')

const NOTE_ID_PATTERN = /^[A-Za-z0-9_-]{6,64}$/
const MAX_TITLE = 120
const MAX_CONTENT = 100000
const MAX_SUMMARY = 500
const MAX_CATEGORY = 40
const MAX_TAGS = 10
const MAX_TAG_LENGTH = 20

async function findUser(uid) {
	if (!uid) return null

	const res = await users.doc(uid).get()
	return res && res.data && res.data[0] ? res.data[0] : null
}

async function requireUser(token) {
	const checked = authCore.verifyToken(token)
	if (!checked.ok) return { error: authCore.fail(checked.code, checked.message) }

	const user = await findUser(checked.payload.uid)
	if (!user) return { error: authCore.fail('ACCOUNT_NOT_FOUND', '账号不存在，请重新登录') }
	if (!authCore.sessionMatches(checked.payload, user)) return { error: authCore.fail('TOKEN_EXPIRED', '密码已重置，请重新登录') }

	return { uid: user._id, user }
}

async function findNote(id) {
	if (!id) return null

	const res = await notes.doc(id).get()
	return res && res.data && res.data[0] ? res.data[0] : null
}

function cleanTags(list) {
	if (!Array.isArray(list)) return []

	return list.map(tag => String(tag || '').trim()).filter(Boolean)
}

function cleanCards(raw) {
	if (!Array.isArray(raw) || raw.length > 20) return null
	const seen = new Set()
	const result = []
	for (const item of raw) {
		if (!item || item.version !== 1 || typeof item.id !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(item.id) || BLOCKED_CARD_KEYS.has(item.id) || seen.has(item.id) || typeof item.type !== 'string' || !CARD_TYPES.has(item.type)) return null
		if (item.params !== undefined && (!item.params || typeof item.params !== 'object' || Array.isArray(item.params))) return null
		const params = {}
		const entries = Object.entries(item.params || {})
		if (entries.length > 12) return null
		for (const [key, value] of entries) {
			if (!/^[A-Za-z_][A-Za-z0-9_]{0,30}$/.test(key) || BLOCKED_CARD_KEYS.has(key)) return null
			if (key === 'waveType' && item.type === 'shm' && ['sin', 'cos'].includes(value)) params[key] = value
			else if (typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 1e9) params[key] = value
			else return null
		}
		const card = { id: item.id, type: item.type, version: 1, params }
		if (item.type === 'custom') {
			if (typeof item.expression !== 'string' || !item.expression.trim() || item.expression.length > 300) return null
			card.expression = item.expression
		}
		seen.add(item.id)
		result.push(card)
	}
	return result
}

/**
 * 只接收白名单字段；owner / author / 时间戳 / version 都由服务端决定。
 * shared 与 status 保持一致：公开即 published，私有即 draft。
 *
 * 超限时明确返回错误，不静默截断：截断后的正文一旦回写本机，会覆盖完整内容。
 */
function normalizeInput(input, fallback = {}) {
	const raw = input || {}
	const title = String(raw.title ?? fallback.title ?? '').trim()
	const content = String(raw.content ?? fallback.content ?? '')
	const summary = String(raw.summary ?? fallback.summary ?? '').trim()
	const category = String(raw.category ?? fallback.category ?? '未分类').trim() || '未分类'
	const visibility = raw.visibility === undefined ? fallback.visibility : raw.visibility
	if (visibility !== undefined && !['public','private','selected','excluded'].includes(visibility)) return {ok:false,code:'INVALID_PARAM',message:'可见范围无效'}
	const visibilityIds = raw.visibilityIds === undefined ? fallback.visibility_ids : raw.visibilityIds
	if (visibilityIds !== undefined && (!Array.isArray(visibilityIds) || visibilityIds.length > 500 || visibilityIds.some(id=>typeof id!=='string'||!/^u_[a-zA-Z0-9_-]{6,60}$/.test(id)))) return {ok:false,code:'INVALID_PARAM',message:'请选择有效的好友，最多 500 人'}
	const shared = visibility === undefined ? Boolean(raw.shared ?? fallback.shared) : visibility === 'public'
	const cards = cleanCards(raw.cards === undefined ? fallback.cards || [] : raw.cards)
	if (!cards) return { ok: false, code: 'INVALID_PARAM', message: '知识卡片格式不合法，最多 20 张' }
	const tags =
		raw.tags === undefined ? cleanTags(fallback.tags) : cleanTags(raw.tags)

	if (!title && !content.trim() && !cards.length) {
		return { ok: false, code: 'INVALID_PARAM', message: '标题和正文不能同时为空' }
	}

	const finalTitle = title || '无标题'

	if (finalTitle.length > MAX_TITLE) {
		return { ok: false, code: 'FIELD_TOO_LONG', message: `标题最多 ${MAX_TITLE} 个字符` }
	}
	if (content.length > MAX_CONTENT) {
		return {
			ok: false,
			code: 'CONTENT_TOO_LONG',
			message: `正文最多 ${MAX_CONTENT} 个字符，请缩短后再同步`
		}
	}
	if (summary.length > MAX_SUMMARY) {
		return { ok: false, code: 'FIELD_TOO_LONG', message: `摘要最多 ${MAX_SUMMARY} 个字符` }
	}
	if (category.length > MAX_CATEGORY) {
		return { ok: false, code: 'FIELD_TOO_LONG', message: `分类最多 ${MAX_CATEGORY} 个字符` }
	}
	if (tags.length > MAX_TAGS) {
		return { ok: false, code: 'FIELD_TOO_LONG', message: `标签最多 ${MAX_TAGS} 个` }
	}
	if (tags.some(tag => tag.length > MAX_TAG_LENGTH)) {
		return { ok: false, code: 'FIELD_TOO_LONG', message: `单个标签最多 ${MAX_TAG_LENGTH} 个字符` }
	}

	return {
		ok: true,
		value: {
			title: finalTitle,
			content,
			summary,
			category,
			tags,
			cards,
			shared,
			...(visibility === undefined ? {} : {visibility,visibility_ids:['selected','excluded'].includes(visibility)?[...new Set(visibilityIds||[])]:[]}),
			status: shared ? 'published' : 'draft'
		}
	}
}

function toMillis(value) {
	if (!value) return 0
	if (value instanceof Date) return value.getTime()

	return Number(value) || 0
}

/** 数据库文档 → 前端笔记模型 */
function toClient(doc, uid = '') {
	return {
		id: doc._id,
		ownerId: doc.owner_id,
		title: doc.title || '',
		content: doc.content || '',
		summary: doc.summary || '',
		category: doc.category || '未分类',
		tags: Array.isArray(doc.tags) ? doc.tags : [],
		...(Array.isArray(doc.cards) ? { cards: cleanCards(doc.cards) || [] } : {}),
		published: Boolean(doc.shared),
		...(doc.visibility===undefined?{}:{visibility:authCore.noteVisibility(doc),...(uid===doc.owner_id?{visibilityIds:Array.isArray(doc.visibility_ids)?doc.visibility_ids:[]}:{})}),
		author: doc.author_name || '知序用户',
		createdAt: toMillis(doc.created_at),
		updatedAt: toMillis(doc.updated_at),
		cloudVersion: Number(doc.version) || 0
	}
}

function clampLimit(value, fallback = 50) {
	const number = Number(value)
	if (!Number.isFinite(number) || number <= 0) return fallback
	return Math.min(Math.floor(number), 100)
}

module.exports = {
	async visibilityInfo(){return authCore.ok({version:1,modes:['public','private','selected','excluded']})},
	_before() {
		// 预留：统一日志 / 频率限制
	},

	async listMine({ token, limit, skip } = {}) {
		const auth = await requireUser(token)
		if (auth.error) return auth.error

		const res = await notes
			.where({ owner_id: auth.uid })
			.orderBy('updated_at', 'desc')
			.skip(Math.max(0, Number(skip) || 0))
			.limit(clampLimit(limit))
			.get()

		return authCore.ok({
			notes: (res.data || []).map(doc=>toClient(doc,auth.uid)),
			hasMore: (res.data || []).length === clampLimit(limit)
		})
	},

	async listPublic({ limit, skip, token } = {}) {
		const take = clampLimit(limit, 30)
		const auth = token ? await requireUser(token) : {uid:''}
		if(auth.error)return auth.error

		const res = await notes
			.where({ shared: true })
			.orderBy('updated_at', 'desc')
			.skip(Math.max(0, Number(skip) || 0))
			.limit(take)
			.get()

		const accessible = (await Promise.all((res.data||[]).map(async doc=>(await authCore.noteAccess(db,doc,auth.uid)).canRead?doc:null))).filter(Boolean)
		return authCore.ok({
			notes: accessible.map(doc=>toClient(doc,auth.uid)),
			nextSkip:Math.max(0,Number(skip)||0)+(res.data||[]).length,
			hasMore: (res.data || []).length === take
		})
	},

	/** token 可选：公开笔记任何人可读，私有笔记只有作者可读 */
	async get({ id, token } = {}) {
		if (!NOTE_ID_PATTERN.test(String(id || ''))) {
			return authCore.fail('INVALID_PARAM', '笔记 ID 不合法')
		}

		const note = await findNote(id)
		if (!note) return authCore.fail('NOT_FOUND', '笔记不存在或已删除')

		let uid = ''
		if (token) {
			const auth=await requireUser(token)
			if(auth.error)return auth.error
			uid=auth.uid
		}

		if (!(await authCore.noteAccess(db,note,uid)).canRead) {
			return authCore.fail('FORBIDDEN', '没有权限查看这条笔记')
		}

		return authCore.ok({ note: {...toClient(note,uid),...(!note.shared&&note.owner_id!==uid?{sharedRead:true,readerId:uid}:{})} })
	},

	async create({ token, note } = {}) {
		const auth = await requireUser(token)
		if (auth.error) return auth.error

		const id = String((note && note.id) || '')
		if (!NOTE_ID_PATTERN.test(id)) return authCore.fail('INVALID_PARAM', '笔记 ID 不合法')

		const normalized = normalizeInput(note)
		if (!normalized.ok) return authCore.fail(normalized.code, normalized.message)
		const payload = normalized.value

		const existing = await findNote(id)
		if (existing) {
			// 网络重试造成的重复创建：同作者直接返回原记录，不报错
			if (existing.owner_id === auth.uid) return authCore.ok({ note: toClient(existing,auth.uid) })
			return authCore.fail('ID_CONFLICT', '笔记 ID 已被占用')
		}

		const now = new Date()
		const doc = {
			_id: id,
			...payload,
			owner_id: auth.uid,
			author_name: auth.user.nickname || auth.user.username || '知序用户',
			version: 1,
			created_at: now,
			updated_at: now
		}

		try {
			await notes.add(doc)
		} catch (error) {
			console.error('[zhixu-notes] create failed', error)
			return authCore.fail('DB_ERROR', '保存到云端失败，请稍后重试')
		}

		return authCore.ok({ note: toClient(doc,auth.uid) })
	},

	async update({ token, id, patch, baseVersion } = {}) {
		const auth = await requireUser(token)
		if (auth.error) return auth.error

		if (!NOTE_ID_PATTERN.test(String(id || ''))) {
			return authCore.fail('INVALID_PARAM', '笔记 ID 不合法')
		}

		const current = await findNote(id)
		if (!current) return authCore.fail('NOT_FOUND', '笔记不存在或已删除')
		if (current.owner_id !== auth.uid) return authCore.fail('FORBIDDEN', '只能修改自己的笔记')

		const currentVersion = Number(current.version || 0)
		const expected = Number(baseVersion)
		if (expected > 0 && expected !== currentVersion) {
			return {
				...authCore.fail('VERSION_CONFLICT', '云端已有更新的版本'),
				note: toClient(current,auth.uid)
			}
		}

		const normalized = normalizeInput(patch, current)
		if (!normalized.ok) return authCore.fail(normalized.code, normalized.message)
		const payload = normalized.value

		const next = {
			...payload,
			version: currentVersion + 1,
			updated_at: new Date()
		}

		/*
		 * 版本校验必须和写入放在同一条更新条件里：
		 * 只读出来比较再按 _id 更新，两个并发请求会同时通过校验。
		 */
		try {
			const result = await notes
				.where({ _id: id, owner_id: auth.uid, version: currentVersion })
				.update(next)

			const updated = Number(result && result.updated) || 0
			if (updated > 0) {
				return authCore.ok({ note: toClient({ ...current, ...next },auth.uid) })
			}
		} catch (error) {
			console.error('[zhixu-notes] update failed', error)
			return authCore.fail('DB_ERROR', '更新云端笔记失败，请稍后重试')
		}

		// 条件未命中：说明期间被其他请求改过，返回最新版本
		const fresh = await findNote(id)
		if (!fresh) return authCore.fail('NOT_FOUND', '笔记不存在或已删除')
		if (fresh.owner_id !== auth.uid) return authCore.fail('FORBIDDEN', '只能修改自己的笔记')

		return {
			...authCore.fail('VERSION_CONFLICT', '云端已有更新的版本'),
			note: toClient(fresh,auth.uid)
		}
	},

	async remove({ token, id } = {}) {
		const auth = await requireUser(token)
		if (auth.error) return auth.error

		if (!NOTE_ID_PATTERN.test(String(id || ''))) {
			return authCore.fail('INVALID_PARAM', '笔记 ID 不合法')
		}

		const current = await findNote(id)
		if (!current) return authCore.fail('NOT_FOUND', '笔记不存在或已删除')
		if (current.owner_id !== auth.uid) return authCore.fail('FORBIDDEN', '只能删除自己的笔记')

		try {
			await notes.doc(id).remove()
		} catch (error) {
			console.error('[zhixu-notes] remove failed', error)
			return authCore.fail('DB_ERROR', '删除云端笔记失败，请稍后重试')
		}

		return authCore.ok({ id })
	}
}
