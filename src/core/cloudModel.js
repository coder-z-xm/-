/**
 * 云端笔记模型转换（纯函数，便于单测）。
 *
 * 云端字段使用下划线（owner_id / created_at），前端继续用驼峰；
 * 附件只存在本机 IndexedDB，不上传，也不从云端覆盖回来。
 */

export const CLOUD_NOTE_ID_PATTERN = /^[A-Za-z0-9_-]{6,64}$/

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
		published: Boolean(doc.published),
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
		shared: Boolean(note?.published)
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
