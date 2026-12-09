'use strict'

/**
 * Segplus · 只读云分享云对象。
 *
 * 方法：
 * - createShare / listMine / revoke：需要登录 token；
 * - open / readFile：公开，凭随机 shareId 访问，不需要登录。
 * 数据库：segplus-shares、segplus-projects、segplus-files、segplus-users
 *
 * 分享只暴露项目结构和一个文件的内容，不返回文件 _id 以外的写接口；
 * 分享 ID 为随机串，不能靠枚举遍历。
 */

const core = require('segplus-core')

const db = uniCloud.database()
const users = db.collection('segplus-users')
const projects = db.collection('segplus-projects')
const files = db.collection('segplus-files')
const shares = db.collection('segplus-shares')

const FILE_META_FIELDS = {
	path: true,
	name: true,
	lang: true,
	size: true,
	version: true,
	updated_at: true
}

async function requireUser(token) {
	const checked = core.verifyToken(token)
	if (!checked.ok) return { error: core.fail(checked.code, checked.message) }

	const res = await users.doc(checked.payload.uid).get()
	const user = res && res.data && res.data[0] ? res.data[0] : null
	if (!user) return { error: core.fail('ACCOUNT_NOT_FOUND', '账号不存在，请重新登录') }

	return { user }
}

async function getOwnedProject(projectId, uid) {
	if (!projectId) return null

	const res = await projects.doc(String(projectId)).get()
	const project = res && res.data && res.data[0] ? res.data[0] : null
	if (!project || project.owner_id !== uid) return null

	return project
}

async function findShare(shareId) {
	if (!shareId) return null

	const res = await shares.doc(String(shareId)).get()
	return res && res.data && res.data[0] ? res.data[0] : null
}

async function findProject(projectId) {
	if (!projectId) return null

	const res = await projects.doc(String(projectId)).get()
	return res && res.data && res.data[0] ? res.data[0] : null
}

async function findUser(uid) {
	if (!uid) return null

	const res = await users.doc(String(uid)).get()
	return res && res.data && res.data[0] ? res.data[0] : null
}

function toShareMeta(doc) {
	const expiresAt = core.toMillis(doc.expires_at)
	return {
		shareId: doc._id,
		projectId: doc.project_id,
		projectName: doc.project_name,
		createdAt: core.toMillis(doc.created_at),
		expiresAt,
		expired: core.isExpired(doc.expires_at)
	}
}

/** 分享是否可用：存在且未过期 */
function isShareUsable(share) {
	return !!share && !core.isExpired(share.expires_at)
}

module.exports = {
	_before() {
		// 预留：公开接口频率限制
	},

	async createShare({ token, projectId, expiresInDays } = {}) {
		const auth = await requireUser(token)
		if (auth.error) return auth.error

		const project = await getOwnedProject(projectId, auth.user._id)
		if (!project) return core.fail('PROJECT_NOT_FOUND', '项目不存在或无权访问')

		const days = core.validateShareDays(expiresInDays)
		if (days === null) {
			return core.fail(
				'INVALID_PARAM',
				`有效期需为 ${core.LIMITS.SHARE_DAYS_MIN}–${core.LIMITS.SHARE_DAYS_MAX} 天`
			)
		}

		const countRes = await shares.where({ project_id: project._id }).count()
		if ((countRes.total || 0) >= core.LIMITS.SHARES_PER_PROJECT_MAX) {
			return core.fail(
				'QUOTA_EXCEEDED',
				`每个项目最多 ${core.LIMITS.SHARES_PER_PROJECT_MAX} 个分享，请先撤销旧分享`
			)
		}

		const now = new Date()
		const shareId = core.newShareId()
		const expiresAt = new Date(now.getTime() + days * 24 * 60 * 60 * 1000)

		try {
			await shares.add({
				_id: shareId,
				owner_id: auth.user._id,
				project_id: project._id,
				project_name: project.name,
				created_at: now,
				expires_at: expiresAt
			})
		} catch (error) {
			console.error('[segplus-share] createShare failed', error)
			return core.fail('DB_ERROR', '创建分享失败，请稍后再试')
		}

		return core.ok({
			share: {
				shareId,
				projectId: project._id,
				projectName: project.name,
				createdAt: now.getTime(),
				expiresAt: expiresAt.getTime(),
				expired: false
			}
		})
	},

	async listMine({ token } = {}) {
		const auth = await requireUser(token)
		if (auth.error) return auth.error

		const res = await shares
			.where({ owner_id: auth.user._id })
			.orderBy('created_at', 'desc')
			.limit(100)
			.get()

		return core.ok({
			shares: (res.data || []).map(toShareMeta)
		})
	},

	async revoke({ token, shareId } = {}) {
		const auth = await requireUser(token)
		if (auth.error) return auth.error

		const share = await findShare(shareId)
		if (!share || share.owner_id !== auth.user._id) {
			return core.fail('SHARE_NOT_FOUND', '分享不存在或无权操作')
		}

		await shares.doc(share._id).remove()

		return core.ok({})
	},

	/** 公开：打开分享，返回项目信息和文件列表（不含内容） */
	async open({ shareId } = {}) {
		const share = await findShare(shareId)
		if (!isShareUsable(share)) {
			return core.fail('SHARE_NOT_FOUND', '分享不存在或已过期')
		}

		const project = await findProject(share.project_id)
		if (!project) return core.fail('SHARE_NOT_FOUND', '项目已被删除')

		const owner = await findUser(share.owner_id)

		const filesRes = await files
			.where({ project_id: share.project_id })
			.field(FILE_META_FIELDS)
			.orderBy('path', 'asc')
			.limit(core.LIMITS.FILES_PER_PROJECT_MAX)
			.get()

		return core.ok({
			share: toShareMeta(share),
			project: {
				projectId: project._id,
				name: project.name,
				ownerName: owner ? owner.nickname : 'Segplus 用户',
				fileCount: Number(project.file_count) || 0,
				updatedAt: core.toMillis(project.updated_at)
			},
			files: (filesRes.data || []).map((doc) => ({
				fileId: doc._id,
				path: doc.path,
				name: doc.name,
				lang: doc.lang || '',
				size: Number(doc.size) || 0,
				version: Number(doc.version) || 0,
				updatedAt: core.toMillis(doc.updated_at)
			}))
		})
	},

	/** 公开：读取分享项目里的单个文件内容 */
	async readFile({ shareId, fileId } = {}) {
		const share = await findShare(shareId)
		if (!isShareUsable(share)) {
			return core.fail('SHARE_NOT_FOUND', '分享不存在或已过期')
		}

		if (!fileId) return core.fail('INVALID_PARAM', '缺少文件 ID')

		const res = await files.doc(String(fileId)).get()
		const file = res && res.data && res.data[0] ? res.data[0] : null
		if (!file || file.project_id !== share.project_id) {
			return core.fail('FILE_NOT_FOUND', '文件不存在')
		}

		return core.ok({
			file: {
				fileId: file._id,
				path: file.path,
				name: file.name,
				lang: file.lang || '',
				size: Number(file.size) || 0,
				version: Number(file.version) || 0,
				updatedAt: core.toMillis(file.updated_at),
				content: file.content || ''
			}
		})
	}
}
