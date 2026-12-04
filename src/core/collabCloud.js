/**
 * 批注 / 授权云对象封装。
 *
 * 只做四件事：
 * - 统一读取当前云端 session token；
 * - 统一把 { ok:false, code } 转成 CloudError；
 * - 把「云对象未部署 / 未连接服务空间」翻译成用户能看懂的提示；
 * - 提供评论分页合并与线程分组两个纯函数，页面组件不重复写。
 *
 * 这不是实时共同编辑：没有 WebSocket、没有 CRDT，评论靠页面可见时轮询刷新。
 */

import { CloudError, isCloudAvailable, readCloudSession } from './cloud.js'

export const COLLAB_NOT_DEPLOYED_MESSAGE = '批注服务尚未连接，本地笔记仍可正常阅读'
export const COLLAB_POLL_INTERVAL = 10000

let collabObject = null

function getCollabObject() {
	if (!isCloudAvailable()) {
		throw new CloudError('CLOUD_UNAVAILABLE', COLLAB_NOT_DEPLOYED_MESSAGE)
	}
	if (!collabObject) {
		collabObject = uniCloud.importObject('zhixu-collab', { customUI: true })
	}

	return collabObject
}

function isMissingFunction(error) {
	const text = String(error?.code || '') + ' ' + String(error?.message || '')
	return /CLOUD_FUNCTION_NOT_FOUND|FUNCTION_NOT_FOUND|NOT_DEPLOY|not found|未部署|is not a function|not a function/i.test(text)
}

async function invoke(method, payload) {
	let instance

	try {
		instance = getCollabObject()
	} catch (error) {
		if (error instanceof CloudError) throw error
		throw new CloudError('CLOUD_UNAVAILABLE', COLLAB_NOT_DEPLOYED_MESSAGE)
	}

	let result
	try {
		result = await instance[method](payload || {})
	} catch (error) {
		if (error instanceof CloudError) throw error
		if (isMissingFunction(error)) {
			throw new CloudError('CLOUD_NOT_DEPLOYED', COLLAB_NOT_DEPLOYED_MESSAGE)
		}
		throw new CloudError('NETWORK_ERROR', '批注服务连接失败，请检查网络后重试')
	}

	if (!result || result.ok !== true) {
		throw new CloudError(result?.code || 'CLOUD_ERROR', result?.message || '批注请求失败')
	}

	return result
}

function sessionToken() {
	return readCloudSession()?.token || ''
}

function withSession(payload) {
	const token = sessionToken()
	return token ? { ...payload, token } : { ...payload }
}

function requireSession() {
	const session = readCloudSession()
	if (!session || !session.token) {
		throw new CloudError('NO_SESSION', '请先登录云端账号后再批注')
	}

	return session
}

/** 评论按 createdAt + id 从新到旧；服务器已倒序，这里再兜底一次。 */
function newestFirst(a, b) {
	const timeA = Number(a?.createdAt) || 0
	const timeB = Number(b?.createdAt) || 0
	if (timeA !== timeB) return timeB - timeA
	return String(b?.id || '').localeCompare(String(a?.id || ''))
}

function oldestFirst(a, b) {
	return -newestFirst(a, b)
}

/** 分页拉取后按 id 去重合并，避免轮询与「加载更多」造成重复节点。 */
export function mergeCommentPages(existing, incoming) {
	const map = new Map()
	for (const comment of [...(existing || []), ...(incoming || [])]) {
		if (comment && comment.id) map.set(comment.id, comment)
	}

	return [...map.values()].sort(newestFirst)
}

/**
 * 顶级评论 + 一层回复。
 * - 父评论被删除或尚未加载时，回复作为 orphan 顶级节点显示，不丢内容；
 * - 服务端已禁止二级回复，这里仍防御性拍平到根评论，避免脏数据造成递归。
 */
export function buildCommentThreads(comments) {
	const list = (Array.isArray(comments) ? comments : []).filter(comment => comment && comment.id)
	const byId = new Map(list.map(comment => [comment.id, comment]))
	const repliesByRoot = new Map()
	const roots = []

	for (const comment of list) {
		const parentId = String(comment.parentId || '')
		const parent = parentId ? byId.get(parentId) : null

		if (parentId && parent) {
			let rootId = parent.id
			const grandParentId = String(parent.parentId || '')
			if (grandParentId && byId.has(grandParentId)) rootId = grandParentId
			if (!repliesByRoot.has(rootId)) repliesByRoot.set(rootId, [])
			repliesByRoot.get(rootId).push(comment)
		} else {
			roots.push({ comment, orphan: Boolean(parentId) })
		}
	}

	return roots
		.sort((a, b) => newestFirst(a.comment, b.comment))
		.map(root => ({
			comment: root.comment,
			orphan: root.orphan,
			replies: (repliesByRoot.get(root.comment.id) || []).slice().sort(oldestFirst)
		}))
}

export async function listComments({ noteId, skip = 0, limit = 30 } = {}) {
	const result = await invoke('listComments', withSession({ noteId, skip, limit }))
	return {
		comments: Array.isArray(result.comments) ? result.comments : [],
		hasMore: Boolean(result.hasMore)
	}
}

export async function addComment({ noteId, content, parentId, anchor } = {}) {
	const session = requireSession()
	const payload = { token: session.token, noteId, content }
	if (parentId) payload.parentId = parentId
	if (anchor !== undefined && anchor !== null) payload.anchor = anchor

	const result = await invoke('addComment', payload)
	return result.comment || null
}

export async function removeComment({ id } = {}) {
	const session = requireSession()
	return invoke('removeComment', { token: session.token, id })
}

export async function listGrants({ noteId } = {}) {
	const session = requireSession()
	const result = await invoke('listGrants', { token: session.token, noteId })
	return Array.isArray(result.grants) ? result.grants : []
}

export async function setGrant({ noteId, username, role } = {}) {
	const session = requireSession()
	return invoke('setGrant', { token: session.token, noteId, username, role })
}

export async function getSharedNote({ noteId } = {}) {
	const session = requireSession()
	const result = await invoke('getSharedNote', { token: session.token, noteId })
	return result.note || null
}
