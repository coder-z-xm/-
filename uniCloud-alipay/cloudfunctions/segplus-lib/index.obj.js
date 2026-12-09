'use strict'

/**
 * Segplus · 云端代码库云对象。
 *
 * 方法：listProjects / createProject / renameProject / deleteProject /
 *      listFiles / saveFiles / getFile / deleteFiles
 * 数据库：segplus-projects、segplus-files
 *
 * 设计：
 * - 文件 _id 由「项目 ID + 路径」派生，同一路径重复保存是幂等 upsert；
 * - 每个文件带 version，客户端可传 baseVersion 做乐观锁；
 * - 查询列表时用 field 投影排除 content，避免把整库源码读进内存。
 */

const core = require('segplus-core')

const db = uniCloud.database()
const cmd = db.command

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
	created_at: true,
	updated_at: true
}

const PROJECT_FIELDS = {
	name: true,
	file_count: true,
	total_bytes: true,
	created_at: true,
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

function toProject(doc) {
	return {
		projectId: doc._id,
		name: doc.name,
		fileCount: Number(doc.file_count) || 0,
		totalBytes: Number(doc.total_bytes) || 0,
		createdAt: core.toMillis(doc.created_at),
		updatedAt: core.toMillis(doc.updated_at)
	}
}

function toFileMeta(doc) {
	return {
		fileId: doc._id,
		path: doc.path,
		name: doc.name,
		lang: doc.lang || '',
		size: Number(doc.size) || 0,
		version: Number(doc.version) || 0,
		createdAt: core.toMillis(doc.created_at),
		updatedAt: core.toMillis(doc.updated_at)
	}
}

module.exports = {
	_before() {
		// 预留：统一频率限制 / 审计
	},

	/** 当前用户的云端项目列表，按更新时间倒序 */
	async listProjects({ token, limit } = {}) {
		const auth = await requireUser(token)
		if (auth.error) return auth.error

		const size = Math.min(Math.max(Number(limit) || 100, 1), 100)

		const res = await projects
			.where({ owner_id: auth.user._id })
			.field(PROJECT_FIELDS)
			.orderBy('updated_at', 'desc')
			.limit(size)
			.get()

		return core.ok({
			projects: (res.data || []).map(toProject),
			maxProjects: core.LIMITS.PROJECTS_PER_USER_MAX
		})
	},

	async createProject({ token, name } = {}) {
		const auth = await requireUser(token)
		if (auth.error) return auth.error

		const projectName = core.normalizeProjectName(name)
		if (!projectName) {
			return core.fail('INVALID_PARAM', `项目名需为 1–${core.LIMITS.PROJECT_NAME_MAX} 个字符`)
		}

		const countRes = await projects.where({ owner_id: auth.user._id }).count()
		if ((countRes.total || 0) >= core.LIMITS.PROJECTS_PER_USER_MAX) {
			return core.fail('QUOTA_EXCEEDED', `最多保存 ${core.LIMITS.PROJECTS_PER_USER_MAX} 个项目`)
		}

		const now = new Date()
		let id
		try {
			const added = await projects.add({
				owner_id: auth.user._id,
				name: projectName,
				file_count: 0,
				total_bytes: 0,
				created_at: now,
				updated_at: now
			})
			id = added.id
		} catch (error) {
			console.error('[segplus-lib] createProject failed', error)
			return core.fail('DB_ERROR', '创建项目失败，请稍后再试')
		}

		return core.ok({
			project: {
				projectId: id,
				name: projectName,
				fileCount: 0,
				totalBytes: 0,
				createdAt: now.getTime(),
				updatedAt: now.getTime()
			}
		})
	},

	async renameProject({ token, projectId, name } = {}) {
		const auth = await requireUser(token)
		if (auth.error) return auth.error

		const project = await getOwnedProject(projectId, auth.user._id)
		if (!project) return core.fail('PROJECT_NOT_FOUND', '项目不存在或无权访问')

		const projectName = core.normalizeProjectName(name)
		if (!projectName) {
			return core.fail('INVALID_PARAM', `项目名需为 1–${core.LIMITS.PROJECT_NAME_MAX} 个字符`)
		}

		const now = new Date()
		await projects.doc(project._id).update({
			name: projectName,
			updated_at: now
		})

		return core.ok({
			project: {
				...toProject(project),
				name: projectName,
				updatedAt: now.getTime()
			}
		})
	},

	/** 删除项目及其中全部文件、分享；分批删除以避开单次删除条数限制 */
	async deleteProject({ token, projectId } = {}) {
		const auth = await requireUser(token)
		if (auth.error) return auth.error

		const project = await getOwnedProject(projectId, auth.user._id)
		if (!project) return core.fail('PROJECT_NOT_FOUND', '项目不存在或无权访问')

		let deletedFiles = 0
		let guard = 0
		while (guard < 50) {
			const res = await files
				.where({ project_id: project._id, owner_id: auth.user._id })
				.remove()
			const deleted = res.deleted || 0
			deletedFiles += deleted
			if (!deleted) break
			guard += 1
		}

		const shareRes = await shares.where({ project_id: project._id }).remove()
		await projects.doc(project._id).remove()

		return core.ok({
			deletedFiles,
			deletedShares: shareRes.deleted || 0
		})
	},

	/** 文件列表只返回元数据，不含 content */
	async listFiles({ token, projectId } = {}) {
		const auth = await requireUser(token)
		if (auth.error) return auth.error

		const project = await getOwnedProject(projectId, auth.user._id)
		if (!project) return core.fail('PROJECT_NOT_FOUND', '项目不存在或无权访问')

		const res = await files
			.where({ project_id: project._id, owner_id: auth.user._id })
			.field(FILE_META_FIELDS)
			.orderBy('path', 'asc')
			.limit(core.LIMITS.FILES_PER_PROJECT_MAX)
			.get()

		return core.ok({
			project: toProject(project),
			files: (res.data || []).map(toFileMeta)
		})
	},

	async getFile({ token, fileId } = {}) {
		const auth = await requireUser(token)
		if (auth.error) return auth.error

		if (!fileId) return core.fail('INVALID_PARAM', '缺少文件 ID')

		const res = await files.doc(String(fileId)).get()
		const file = res && res.data && res.data[0] ? res.data[0] : null
		if (!file || file.owner_id !== auth.user._id) {
			return core.fail('FILE_NOT_FOUND', '文件不存在或无权访问')
		}

		return core.ok({
			file: {
				...toFileMeta(file),
				content: file.content || ''
			}
		})
	},

	/**
	 * 批量保存文件（最多 40 个 / 384KB）。
	 * 同一路径已有文件时更新并递增 version；传 baseVersion 可做乐观锁。
	 */
	async saveFiles({ token, projectId, files: incoming } = {}) {
		const auth = await requireUser(token)
		if (auth.error) return auth.error

		const project = await getOwnedProject(projectId, auth.user._id)
		if (!project) return core.fail('PROJECT_NOT_FOUND', '项目不存在或无权访问')

		if (!Array.isArray(incoming) || incoming.length === 0) {
			return core.fail('INVALID_PARAM', '没有要保存的文件')
		}
		if (incoming.length > core.LIMITS.BATCH_FILES_MAX) {
			return core.fail(
				'BATCH_TOO_LARGE',
				`单次最多保存 ${core.LIMITS.BATCH_FILES_MAX} 个文件，请分批上传`
			)
		}

		const prepared = []
		const seenPaths = new Set()
		let batchBytes = 0

		for (const input of incoming) {
			const parsed = core.normalizeFile(input)
			if (parsed.error) return core.fail('INVALID_PARAM', parsed.error)

			const file = parsed.file
			if (seenPaths.has(file.path)) {
				return core.fail('INVALID_PARAM', `同一批次存在重复路径：${file.path}`)
			}
			seenPaths.add(file.path)

			batchBytes += file.size
			if (batchBytes > core.LIMITS.BATCH_BYTES_MAX) {
				return core.fail('BATCH_TOO_LARGE', '单次保存内容过大，请分批上传')
			}

			let baseVersion = null
			if (input && input.baseVersion !== undefined && input.baseVersion !== null) {
				baseVersion = Number(input.baseVersion)
				if (!Number.isFinite(baseVersion) || baseVersion < 0) {
					return core.fail('INVALID_PARAM', '版本号不合法')
				}
			}

			prepared.push({
				file,
				baseVersion,
				fileId: core.fileDocId(project._id, file.path)
			})
		}

		const ids = prepared.map((item) => item.fileId)
		const existingRes = await files
			.where({ _id: cmd.in(ids) })
			.field({ owner_id: true, project_id: true, size: true, version: true })
			.get()

		const existingMap = new Map()
		for (const doc of existingRes.data || []) {
			existingMap.set(doc._id, doc)
		}

		let deltaFiles = 0
		let deltaBytes = 0
		const conflicts = []

		for (const item of prepared) {
			const existing = existingMap.get(item.fileId)

			if (!existing) {
				if (item.baseVersion !== null) {
					conflicts.push({ path: item.file.path, version: 0, deleted: true })
					continue
				}
				deltaFiles += 1
				deltaBytes += item.file.size
				continue
			}

			if (existing.project_id !== project._id || existing.owner_id !== auth.user._id) {
				console.error('[segplus-lib] file doc ownership mismatch', item.fileId)
				return core.fail('DB_ERROR', '文件记录异常，请联系管理员')
			}

			if (item.baseVersion !== null && Number(existing.version) !== item.baseVersion) {
				conflicts.push({ path: item.file.path, version: Number(existing.version) || 0 })
				continue
			}

			deltaBytes += item.file.size - (Number(existing.size) || 0)
		}

		if (conflicts.length) {
			return core.ok({
				saved: [],
				conflicts,
				project: toProject(project)
			})
		}

		const nextFileCount = (Number(project.file_count) || 0) + deltaFiles
		const nextBytes = (Number(project.total_bytes) || 0) + deltaBytes

		if (nextFileCount > core.LIMITS.FILES_PER_PROJECT_MAX) {
			return core.fail(
				'QUOTA_EXCEEDED',
				`单个项目最多 ${core.LIMITS.FILES_PER_PROJECT_MAX} 个文件`
			)
		}
		if (nextBytes > core.LIMITS.PROJECT_BYTES_MAX) {
			return core.fail(
				'QUOTA_EXCEEDED',
				`项目总大小不能超过 ${Math.floor(core.LIMITS.PROJECT_BYTES_MAX / 1024 / 1024)}MB`
			)
		}

		const now = new Date()
		const saved = []

		try {
			for (const item of prepared) {
				const existing = existingMap.get(item.fileId)
				const file = item.file
				const version = existing ? (Number(existing.version) || 0) + 1 : 1

				if (existing) {
					await files.doc(item.fileId).update({
						path: file.path,
						name: file.name,
						lang: file.lang,
						content: file.content,
						size: file.size,
						version,
						updated_at: now
					})
				} else {
					await files.add({
						_id: item.fileId,
						owner_id: auth.user._id,
						project_id: project._id,
						path: file.path,
						name: file.name,
						lang: file.lang,
						content: file.content,
						size: file.size,
						version,
						created_at: now,
						updated_at: now
					})
				}

				saved.push({
					fileId: item.fileId,
					path: file.path,
					name: file.name,
					size: file.size,
					version
				})
			}

			await projects.doc(project._id).update({
				file_count: cmd.inc(deltaFiles),
				total_bytes: cmd.inc(deltaBytes),
				updated_at: now
			})
		} catch (error) {
			console.error('[segplus-lib] saveFiles failed', error)
			return core.fail('DB_ERROR', '保存失败，请稍后重试')
		}

		return core.ok({
			saved,
			conflicts: [],
			project: {
				...toProject(project),
				fileCount: nextFileCount,
				totalBytes: nextBytes,
				updatedAt: now.getTime()
			}
		})
	},

	async deleteFiles({ token, projectId, fileIds } = {}) {
		const auth = await requireUser(token)
		if (auth.error) return auth.error

		const project = await getOwnedProject(projectId, auth.user._id)
		if (!project) return core.fail('PROJECT_NOT_FOUND', '项目不存在或无权访问')

		if (!Array.isArray(fileIds) || fileIds.length === 0) {
			return core.fail('INVALID_PARAM', '没有要删除的文件')
		}
		if (fileIds.length > 200) {
			return core.fail('INVALID_PARAM', '单次最多删除 200 个文件')
		}

		const ids = fileIds.map(String)
		const existingRes = await files
			.where({
				_id: cmd.in(ids),
				project_id: project._id,
				owner_id: auth.user._id
			})
			.field({ size: true })
			.get()

		const docs = existingRes.data || []
		if (docs.length === 0) {
			return core.ok({ deleted: 0, project: toProject(project) })
		}

		let deltaBytes = 0
		for (const doc of docs) deltaBytes -= Number(doc.size) || 0

		await files
			.where({
				_id: cmd.in(docs.map((doc) => doc._id)),
				project_id: project._id,
				owner_id: auth.user._id
			})
			.remove()

		const now = new Date()
		await projects.doc(project._id).update({
			file_count: cmd.inc(-docs.length),
			total_bytes: cmd.inc(deltaBytes),
			updated_at: now
		})

		return core.ok({
			deleted: docs.length,
			project: {
				...toProject(project),
				fileCount: Math.max((Number(project.file_count) || 0) - docs.length, 0),
				totalBytes: Math.max((Number(project.total_bytes) || 0) + deltaBytes, 0),
				updatedAt: now.getTime()
			}
		})
	}
}
