/**
 * 云端笔记模型转换（纯函数，便于单测）。
 *
 * 云端字段使用下划线（owner_id / created_at），前端继续用驼峰；
 * 附件只存在本机 IndexedDB，不上传，也不从云端覆盖回来。
 */

import { normalizeFormulaCards } from './formulaCards.js'

export const CLOUD_NOTE_ID_PATTERN = /^[A-Za-z0-9_-]{6,64}$/

// 与 notes.schema.json / zhixu-notes 云对象保持一致
export const CLOUD_LIMITS = {
	title: 120,
	content: 100000,
	summary: 500,
	category: 40,
	tags: 10,
	tag: 20
}

/** 本地保存不限制长度；只在上云前提示，超出时保留本机内容、不静默截断 */
export function validateCloudNote(note) {
	const title = String(note?.title ?? '').trim()
	const content = String(note?.content ?? '')
	const summary = String(note?.summary ?? '')
	const category = String(note?.category ?? '')
	const tags = Array.isArray(note?.tags) ? note.tags.map(tag => String(tag)) : []

	if (!title && !content.trim() && !normalizeFormulaCards(note?.cards).length) {
		return { ok: false, message: '标题和正文不能同时为空' }
	}
	if (content.length > CLOUD_LIMITS.content) {
		return {
			ok: false,
			message: `正文 ${content.length} 字符，超过云端 ${CLOUD_LIMITS.content} 字符上限；内容已保留在本机，未同步`
		}
	}
	if (title.length > CLOUD_LIMITS.title) {
		return { ok: false, message: `标题超过云端 ${CLOUD_LIMITS.title} 字符上限，未同步` }
	}
	if (summary.length > CLOUD_LIMITS.summary) {
		return { ok: false, message: `摘要超过云端 ${CLOUD_LIMITS.summary} 字符上限，未同步` }
	}
	if (category.length > CLOUD_LIMITS.category) {
		return { ok: false, message: `分类超过云端 ${CLOUD_LIMITS.category} 字符上限，未同步` }
	}
	if (tags.length > CLOUD_LIMITS.tags) {
		return { ok: false, message: `标签最多 ${CLOUD_LIMITS.tags} 个，未同步` }
	}
	if (tags.some(tag => tag.length > CLOUD_LIMITS.tag)) {
		return { ok: false, message: `单个标签最多 ${CLOUD_LIMITS.tag} 字符，未同步` }
	}

	return { ok: true }
}

function toMillis(value) {
	if (value === null || value === undefined || value === '') return 0
	if (value instanceof Date) return value.getTime()

	const asNumber = Number(value)
	if (Number.isFinite(asNumber)) return asNumber

	const parsed = Date.parse(String(value))
	return Number.isFinite(parsed) ? parsed : 0
}

/** 云端文档 → 前端笔记模型 */
export function fromCloudNote(doc) {
	if (!doc || !doc.id) return null

	return {
		id: String(doc.id),
		ownerId: String(doc.ownerId || ''),
		title: String(doc.title || ''),
		content: String(doc.content || ''),
		summary: String(doc.summary || ''),
		category: String(doc.category || '未分类'),
		tags: Array.isArray(doc.tags) ? doc.tags.map(tag => String(tag)).filter(Boolean) : [],
		attachments: [],
		// 老版本云对象不认识 cards 时，不用空数组抹掉本机知识块。
		...(Array.isArray(doc.cards) ? { cards: normalizeFormulaCards(doc.cards) } : {}),
		published: Boolean(doc.published),
		...(doc.visibility===undefined?{}:{visibility:doc.visibility,visibilityIds:Array.isArray(doc.visibilityIds)?doc.visibilityIds:[]}),
		...(doc.sharedRead&&doc.readerId?{sharedRead:true,readerId:String(doc.readerId)}:{}),
		author: String(doc.author || '知序用户'),
		createdAt: toMillis(doc.createdAt),
		updatedAt: toMillis(doc.updatedAt),
		cloudVersion: Number(doc.cloudVersion) || 0,
		synced: true
	}
}

/** 前端笔记 → 云函数入参；不包含附件、作者、归属等由服务端决定的字段 */
export function toCloudPayload(note) {
	return {
		id: String(note?.id || ''),
		title: String(note?.title || ''),
		content: String(note?.content || ''),
		summary: String(note?.summary || ''),
		category: String(note?.category || '未分类'),
		tags: Array.isArray(note?.tags) ? note.tags.map(tag => String(tag)).filter(Boolean) : [],
		cards: normalizeFormulaCards(note?.cards),
		shared: Boolean(note?.published),
		...(note?.visibility===undefined?{}:{visibility:note.visibility,visibilityIds:Array.isArray(note.visibilityIds)?note.visibilityIds:[]})
	}
}

/**
 * 拉取合并时判断谁更新：先比内容时间，再比云端版本号。
 * 时间相同、版本更高的一方获胜，避免同毫秒写入被误判。
 */
export function shouldAcceptRemote(local, remote) {
	const localTime = Number(local?.updatedAt) || 0
	const remoteTime = Number(remote?.updatedAt) || 0

	if (remoteTime !== localTime) return remoteTime > localTime

	return (Number(remote?.cloudVersion) || 0) > (Number(local?.cloudVersion) || 0)
}
