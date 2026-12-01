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

const db = uniCloud.database()
const notes = db.collection('notes')
const users = db.collection('zhixu-users')

const NOTE_ID_PATTERN = /^[A-Za-z0-9_-]{6,64}$/
const MAX_TITLE = 120
const MAX_CONTENT = 20000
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

	return { uid: user._id, user }
}

async function findNote(id) {
	if (!id) return null

	const res = await notes.doc(id).get()
	return res && res.data && res.data[0] ? res.data[0] : null
}

function sanitizeTags(list) {
	if (!Array.isArray(list)) return []

	return list
		.map(tag => String(tag || '').trim())
		.filter(Boolean)
		.slice(0, MAX_TAGS)
		.map(tag => tag.slice(0, MAX_TAG_LENGTH))
}

/**
 * 只接收白名单字段；owner / author / 时间戳 / version 都由服务端决定。
 * shared 与 status 保持一致：公开即 published，私有即 draft。
 */
function normalizeInput(input, fallback = {}) {
	const raw = input || {}
	const title = String(raw.title ?? fallback.title ?? '').trim()
	const content = String(raw.content ?? fallback.content ?? '')
	const summary = String(raw.summary ?? fallback.summary ?? '').trim()
	const category = String(raw.category ?? fallback.category ?? '未分类').trim() || '未分类'
	const shared = Boolean(raw.shared ?? fallback.shared)

	if (!title && !content.trim()) return null

	return {
		title: (title || '无标题').slice(0, MAX_TITLE),
		content: content.slice(0, MAX_CONTENT),
		summary: summary.slice(0, MAX_SUMMARY),
		category: category.slice(0, MAX_CATEGORY),
		tags: raw.tags === undefined ? fallback.tags || [] : sanitizeTags(raw.tags),
		shared,
		status: shared ? 'published' : 'draft'
	}
}

function toMillis(value) {
	if (!value) return 0
	if (value instanceof Date) return value.getTime()

	return Number(value) || 0
}

/** 数据库文档 → 前端笔记模型 */
function toClient(doc) {
	return {
		id: doc._id,
		ownerId: doc.owner_id,
		title: doc.title || '',
		content: doc.content || '',
		summary: doc.summary || '',
		category: doc.category || '未分类',
		tags: Array.isArray(doc.tags) ? doc.tags : [],
		published: Boolean(doc.shared),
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
			notes: (res.data || []).map(toClient),
			hasMore: (res.data || []).length === clampLimit(limit)
		})
	},

	async listPublic({ limit, skip } = {}) {
		const take = clampLimit(limit, 30)

		const res = await notes
			.where({ shared: true })
			.orderBy('updated_at', 'desc')
			.skip(Math.max(0, Number(skip) || 0))
			.limit(take)
			.get()

		return authCore.ok({
			notes: (res.data || []).map(toClient),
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
			const checked = authCore.verifyToken(token)
			if (checked.ok) uid = checked.payload.uid
		}

		if (!note.shared && note.owner_id !== uid) {
			return authCore.fail('FORBIDDEN', '没有权限查看这条笔记')
		}

		return authCore.ok({ note: toClient(note) })
	},

	async create({ token, note } = {}) {
		const auth = await requireUser(token)
		if (auth.error) return auth.error

		const id = String((note && note.id) || '')
		if (!NOTE_ID_PATTERN.test(id)) return authCore.fail('INVALID_PARAM', '笔记 ID 不合法')

		const payload = normalizeInput(note)
		if (!payload) return authCore.fail('INVALID_PARAM', '标题和正文不能同时为空')

		const existing = await findNote(id)
		if (existing) {
			// 网络重试造成的重复创建：同作者直接返回原记录，不报错
			if (existing.owner_id === auth.uid) return authCore.ok({ note: toClient(existing) })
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

		return authCore.ok({ note: toClient(doc) })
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

		const expected = Number(baseVersion)
		if (expected > 0 && expected !== Number(current.version || 0)) {
			return {
				...authCore.fail('VERSION_CONFLICT', '云端已有更新的版本'),
				note: toClient(current)
			}
		}

		const payload = normalizeInput(patch, current)
		if (!payload) return authCore.fail('INVALID_PARAM', '标题和正文不能同时为空')

		const next = {
			...payload,
			version: Number(current.version || 0) + 1,
			updated_at: new Date()
		}

		try {
			await notes.doc(id).update(next)
		} catch (error) {
			console.error('[zhixu-notes] update failed', error)
			return authCore.fail('DB_ERROR', '更新云端笔记失败，请稍后重试')
		}

		return authCore.ok({ note: toClient({ ...current, ...next }) })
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
