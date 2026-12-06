'use strict'

/**
 * 知序 · 私有附件云对象。
 *
 * 设计目标：
 * - 附件只进「私有存储」，不把永久 fileID / 存储路径作为元数据下发；客户端拿
 *   服务端派生的附件 id，再通过 getFileAccess 换取临时 URL（有效期由存储服务决定）。
 * - 上传走 192KiB 分片，支持断点续传；会话、分片和配额都由服务端校验。
 * - 只有笔记作者、且笔记已经同步到云端，才允许上传 / 删除附件。
 * - 公开笔记（shared === true）匿名可读；私有笔记只有作者可读；「不存在」与
 *   「无权访问」统一返回 NOT_AVAILABLE，避免枚举。
 *
 * 部署前置条件（务必按顺序）：
 * 1. 在 uniCloud 控制台把对象存储设为「仅云函数可读写」（私有存储）；
 * 2. 上传 database/zhixu-files.schema.json、zhixu-upload-parts.schema.json；
 * 3. 最后才给 zhixu-files 云对象配置环境变量 ZHIXU_PRIVATE_STORAGE_READY=true。
 * 未配置开关时所有业务接口返回 STORAGE_NOT_CONFIGURED，绝不退化成默认公开存储。
 *
 * 并发与一致性：
 * - 阿里云 DB 事务能力在不同套餐/版本上并不完全一致，这里不依赖事务。
 * - 每条笔记用一条 `lock_<noteId>` 唯一文档做「单上传会话」原子锁：add 同一 _id
 *   时只有一次能成功，从而把 beginUpload 的配额「读取后写入」串行化。
 * - completeUpload 用确定性 file id + 唯一 _id 的 add 保证不会重复产生文件记录；
 *   同一 uploadId 的并发 complete 最多一个成功写入，其余返回可重试的
 *   UPLOAD_IN_PROGRESS 或读取已存在的文件。
 * - removeFile 先删除云端对象，成功后才把元数据标记为 removed，不伪造成功。
 */

const crypto = require('crypto')
const authCore = require('zhixu-auth-core')

const db = uniCloud.database()
const notes = db.collection('notes')
const users = db.collection('zhixu-users')
const grants = db.collection('zhixu-note-grants')
const files = db.collection('zhixu-files')
const uploads = db.collection('zhixu-upload-parts')

const PART_SIZE = 192 * 1024
const MAX_FILE_SIZE = 2 * 1024 * 1024
const MAX_NOTE_TOTAL = 4 * 1024 * 1024
const MAX_FILES_PER_NOTE = 20
const MAX_NAME_LENGTH = 200
const UPLOAD_TTL_MS = 24 * 60 * 60 * 1000
const COMPLETION_LEASE_MS = 2 * 60 * 1000
const PURGE_DEFAULT_LIMIT = 20
const PURGE_MAX_LIMIT = 100
const PURGE_FETCH_LIMIT = 200

const NOTE_ID = /^[A-Za-z0-9_-]{6,64}$/
const ATTACHMENT_ID = /^[A-Za-z0-9_-]{1,128}$/
const UPLOAD_ID = /^up_[a-f0-9]{24,64}$/
const SHA256 = /^[a-f0-9]{64}$/
const SAFE_SEGMENT = /^[A-Za-z0-9_-]{1,128}$/

const MIME_PROFILE = {
	'application/pdf': { ext: 'pdf', kind: 'pdf', extensions: ['pdf'] },
	'image/png': { ext: 'png', kind: 'image', extensions: ['png'] },
	'image/jpeg': { ext: 'jpg', kind: 'image', extensions: ['jpg', 'jpeg'] }
}

function storageConfigured() {
	return Boolean(typeof process !== 'undefined' && process && process.env && process.env.ZHIXU_PRIVATE_STORAGE_READY === 'true')
}

function notConfigured() {
	return authCore.fail('STORAGE_NOT_CONFIGURED', '云端附件存储尚未启用私有权限，请管理员先配置私有存储再开启开关')
}

/** 私有笔记不存在、文件不存在、无权限，统一同一个错误，避免被枚举。 */
function unavailable() {
	return authCore.fail('NOT_AVAILABLE', '目标不存在或当前不可访问')
}

function invalid(message) {
	return authCore.fail('INVALID_PARAM', message)
}

async function getDocument(collection, id) {
	if (!id) return null
	const result = await collection.doc(id).get()
	return result && result.data && result.data[0] ? result.data[0] : null
}

async function findNote(id) {
	if (!id) return null
	return getDocument(notes, id)
}

async function requireUser(token) {
	if (typeof token !== 'string' || token.length > 4096) {
		return { error: authCore.fail('TOKEN_INVALID', '请先登录云端账号') }
	}
	const checked = authCore.verifyToken(token)
	if (!checked.ok) return { error: authCore.fail(checked.code, checked.message) }
	const user = await getDocument(users, checked.payload.uid)
	return user ? { uid: user._id } : { error: authCore.fail('ACCOUNT_NOT_FOUND', '账号不存在，请重新登录') }
}

/** 可选 token：无效 token 按匿名处理，和 zhixu-notes.get 的读取策略保持一致。 */
async function optionalUid(token) {
	if (token === undefined || token === null || token === '') return ''
	if (typeof token !== 'string' || token.length > 4096) return ''
	const checked = authCore.verifyToken(token)
	if (!checked.ok) return ''
	const user = await getDocument(users, String(checked.payload.uid || ''))
	return user ? String(user._id) : ''
}

async function canReadNote(note, uid) {
	if (!note) return false
	if (note.shared === true || (uid && note.owner_id === uid)) return true
	if (!uid) return false
	const id = 'g_' + crypto.createHash('sha256').update(note._id + '\0' + uid).digest('hex').slice(0, 40)
	const grant = await getDocument(grants, id)
	return Boolean(grant && grant.note_id === note._id && grant.owner_id === note.owner_id &&
		grant.grantee_id === uid && ['reader', 'commenter'].includes(grant.role))
}

function toMillis(value) {
	if (!value) return 0
	if (value instanceof Date) return value.getTime()
	return Number(value) || 0
}

function sha256Hex(buffer) {
	return crypto.createHash('sha256').update(buffer).digest('hex')
}

function isExpired(doc, now) {
	return !doc || !doc.expires_at || toMillis(doc.expires_at) <= now
}

function cleanName(raw) {
	if (typeof raw !== 'string') return ''
	const name = raw
		.replace(/[\u0000-\u001f\u007f]/g, '')
		.trim()
		.split(/[\/]/)
		.pop()
		.trim()
	if (!name || name.length > MAX_NAME_LENGTH) return ''
	return name
}

function extensionOf(name) {
	const index = name.lastIndexOf('.')
	if (index <= 0 || index === name.length - 1) return ''
	return name.slice(index + 1).toLowerCase()
}

function validateDeclared(input) {
	const noteId = String(input && input.noteId || '')
	if (!NOTE_ID.test(noteId)) return invalid('笔记 ID 不合法')

	const attachmentId = String(input && input.attachmentId || '')
	if (!ATTACHMENT_ID.test(attachmentId)) return invalid('附件 ID 不合法')

	const name = cleanName(input && input.name)
	if (!name) return invalid('附件名称不合法')

	const mime = String(input && input.mime || '').toLowerCase()
	const profile = MIME_PROFILE[mime]
	if (!profile) return invalid('云端附件仅支持 PDF / PNG / JPEG')

	const extension = extensionOf(name)
	if (!profile.extensions.includes(extension)) return invalid('文件扩展名与附件类型不匹配')

	const size = input && input.size
	if (!Number.isInteger(size) || size < 1) return invalid('附件大小不合法')
	if (size > MAX_FILE_SIZE) return authCore.fail('FILE_TOO_LARGE', '单个附件不能超过 2MiB')

	const sha256 = String(input && input.sha256 || '').toLowerCase()
	if (!SHA256.test(sha256)) return invalid('附件校验值不合法')

	const partCount = Math.ceil(size / PART_SIZE)
	if (!Number.isInteger(input && input.partCount) || input.partCount !== partCount || partCount < 1) {
		return invalid('分片数量与附件大小不匹配')
	}

	return {
		ok: true,
		value: { noteId, attachmentId, name, mime, ext: profile.ext, kind: profile.kind, size, sha256, partCount }
	}
}

function expectedPartSize(session, index) {
	if (index === session.part_count - 1) {
		return session.size - PART_SIZE * (session.part_count - 1)
	}
	return PART_SIZE
}

function decodeBase64(value) {
	if (typeof value !== 'string') return null
	const normalized = value.replace(/\s+/g, '')
	if (!normalized) return null
	if (normalized.length > Math.ceil(PART_SIZE / 3) * 4) return null
	if (normalized.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(normalized)) return null

	let buffer
	try {
		buffer = Buffer.from(normalized, 'base64')
	} catch (error) {
		return null
	}
	// Buffer.from 对非法字符比较宽容，用回编码结果做严格校验。
	if (!buffer || !buffer.length || buffer.toString('base64') !== normalized) return null
	return buffer
}

function hasMagic(buffer, mime) {
	if (mime === 'application/pdf') {
		return buffer.length >= 5 && buffer.slice(0, 5).toString('latin1') === '%PDF-'
	}
	if (mime === 'image/png') {
		const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
		return buffer.length >= signature.length && signature.every((byte, index) => buffer[index] === byte)
	}
	if (mime === 'image/jpeg') {
		return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff
	}
	return false
}

function sessionId(uploadId) {
	return 'sess_' + uploadId
}

function partId(uploadId, index) {
	return 'part_' + uploadId + '_' + String(index).padStart(3, '0')
}

function lockId(noteId) {
	return 'lock_' + noteId
}

/** 不可猜、但对同一 uploadId 确定的文件 id：并发 complete 只能产生一条文件记录。 */
function deriveFileId(uploadId) {
	return 'f_' + sha256Hex(Buffer.from('zhixu-file\0' + uploadId, 'utf8')).slice(0, 32)
}

function cloudPathFor(uid, noteId, fileId, ext) {
	if (!SAFE_SEGMENT.test(uid) || !NOTE_ID.test(noteId) || !SAFE_SEGMENT.test(fileId) || !['pdf', 'png', 'jpg'].includes(ext)) {
		return ''
	}
	return 'zhixu-private/' + uid + '/' + noteId + '/' + fileId + '.' + ext
}

function toFileMeta(doc) {
	const profile = MIME_PROFILE[doc.type] || null
	return {
		id: String(doc._id),
		noteId: String(doc.note_id),
		attachmentId: String(doc.attachment_id || ''),
		name: String(doc.name || '附件').slice(0, MAX_NAME_LENGTH),
		type: String(doc.type),
		size: Number(doc.size) || 0,
		kind: doc.kind || (profile ? profile.kind : 'image'),
		sha256: String(doc.sha256 || ''),
		cloud: true,
		createdAt: toMillis(doc.created_at)
	}
}

function allIndexes(partCount) {
	return Array.from({ length: partCount }, (_, index) => index)
}

async function receivedIndexes(uploadId, ownerId, partCount, now) {
	const result = await uploads.where({ upload_id: uploadId, kind: 'part', owner_id: ownerId }).limit(100).get()
	const received = new Set()
	for (const row of result.data || []) {
		if (!Number.isInteger(row.index) || row.index < 0 || row.index >= partCount) continue
		if (isExpired(row, now)) continue
		received.add(row.index)
	}
	return [...received].sort((a, b) => a - b)
}

async function findIdempotentSession(ownerId, noteId, attachmentId, sha256, now) {
	const result = await uploads
		.where({ owner_id: ownerId, note_id: noteId, attachment_id: attachmentId })
		.limit(100)
		.get()
	const rows = (result.data || []).filter(row =>
		row.kind === 'session' &&
		row.sha256 === sha256 &&
		(row.status === 'open' || row.status === 'completing' || row.status === 'completed') &&
		!isExpired(row, now)
	)
	// 已完成优先，其次是仍可续传的 open 会话。
	rows.sort((left, right) => (left.status === 'completed' ? -1 : 0) - (right.status === 'completed' ? -1 : 0))
	return rows[0] || null
}

function sameDeclaration(session, value) {
	return session.size === value.size && session.mime === value.mime && session.part_count === value.partCount
}

/**
 * 只清理当前用户自己、且确实已经过期的会话/分片/锁。
 * 删除前再次读取并核对 owner_id 与 expires_at，用条件删除避免误删刚续期的记录。
 */
async function cleanupExpired(ownerId, now) {
	let result
	try {
		result = await uploads.where({ owner_id: ownerId }).orderBy('expires_at', 'asc').limit(200).get()
	} catch (error) {
		return
	}
	for (const row of result.data || []) {
		if (!['session', 'part', 'lock', 'cleanup'].includes(row.kind)) continue
		if (!isExpired(row, now)) continue

		const current = await getDocument(uploads, row._id)
		if (!current || current.owner_id !== ownerId) continue
		if (!['session', 'part', 'lock', 'cleanup'].includes(current.kind)) continue
		if (!isExpired(current, now)) continue
		if (['session', 'cleanup'].includes(current.kind) && current.staged_file_id) {
			const ready = await getDocument(files, deriveFileId(current.upload_id))
			if ((!ready || ready.status !== 'ready' || ready.file_id !== current.staged_file_id) && !await safeDeleteCloud(current.staged_file_id)) continue
		}

		try {
			await uploads.where({
				_id: current._id,
				owner_id: ownerId,
				expires_at: current.expires_at
			}).remove()
		} catch (error) {
			// 清理是尽力而为：失败不影响主流程，下一次请求会再尝试。
		}
	}
}

async function acquireLock(noteId, ownerId, uploadIdValue, now, reservedSize) {
	const id = lockId(noteId)
	for (let attempt = 0; attempt < 2; attempt += 1) {
		try {
			await uploads.add({
				_id: id,
				kind: 'lock',
				note_id: noteId,
				owner_id: ownerId,
				upload_id: uploadIdValue,
				reserved_size: reservedSize,
				created_at: new Date(now),
				expires_at: new Date(now + UPLOAD_TTL_MS)
			})
			return true
		} catch (error) {
			const existing = await getDocument(uploads, id)
			if (!existing) continue
			if (existing.kind !== 'lock' || existing.owner_id !== ownerId || !isExpired(existing, now)) return false
			try {
				await uploads.where({
					_id: id,
					kind: 'lock',
					owner_id: ownerId,
					upload_id: existing.upload_id,
					expires_at: existing.expires_at
				}).remove()
			} catch (removeError) {
				return false
			}
		}
	}
	return false
}

async function releaseLock(noteId, uploadIdValue) {
	try {
		await uploads.where({ _id: lockId(noteId), kind: 'lock', upload_id: uploadIdValue }).remove()
	} catch (error) {
		// 锁会在过期后由下一次 beginUpload 清理。
	}
}

async function revertToOpen(sessionIdValue, ownerId, completionToken) {
	try {
		await uploads.where({ _id: sessionIdValue, kind: 'session', owner_id: ownerId, status: 'completing', completion_token: completionToken })
			.update({ status: 'open', updated_at: new Date() })
	} catch (error) {
		// 保持 completing 时，后续 complete 会通过确定性 file id 恢复或等待过期。
	}
}

/** Poisoned parts cannot be replaced safely in place: retire this session and release its reservation. */
async function rejectUpload(session, ownerId, completionToken) {
	const result = await uploads.where({ _id: session._id, kind: 'session', owner_id: ownerId, status: 'completing', completion_token: completionToken })
		.update({ status: 'canceled', updated_at: new Date() })
	if (!(Number(result && result.updated) > 0)) return
	try { await uploads.where({ upload_id: session.upload_id, kind: 'part', owner_id: ownerId }).remove() } finally {
		await releaseLock(session.note_id, session.upload_id)
	}
}

async function hasCompletionLease(sid, ownerId, completionToken, noteId) {
	const [session, note] = await Promise.all([getDocument(uploads, sid), findNote(noteId)])
	return Boolean(storageConfigured() && session && session.owner_id === ownerId && session.status === 'completing' &&
		session.completion_token === completionToken && !isExpired(session, Date.now()) && note && note.owner_id === ownerId)
}

async function completedFileResult(session, ownerId) {
	const file = session.file_id ? await getDocument(files, session.file_id) : null
	if (!file || file.status !== 'ready' || file.owner_id !== ownerId) return unavailable()
	const note = await findNote(file.note_id)
	if (!storageConfigured() || !note || note.owner_id !== ownerId) return unavailable()
	return authCore.ok({ file: toFileMeta(file) })
}

async function safeDeleteCloud(fileID) {
	if (!fileID) return true
	try {
		return deleteSucceeded(await uniCloud.deleteFile({ fileList: [fileID] }), fileID)
	} catch (error) {
		console.error('[zhixu-files] cleanup uploaded object failed', error)
		return false
	}
}

/** Retain a private cleanup record if storage is temporarily unavailable; never lose its object id. */
async function deleteOrDefer(fileID, session) {
	if (await safeDeleteCloud(fileID)) return true
	try {
		await uploads.add({
			_id: 'cleanup_' + sha256Hex(Buffer.from(fileID, 'utf8')).slice(0, 40), kind: 'cleanup',
			owner_id: session.owner_id, note_id: session.note_id, upload_id: session.upload_id,
			staged_file_id: fileID, created_at: new Date(), expires_at: new Date()
		})
	} catch (error) {
		// A duplicate means another request already retained this same cleanup task.
		if (!await getDocument(uploads, 'cleanup_' + sha256Hex(Buffer.from(fileID, 'utf8')).slice(0, 40))) {
			console.error('[zhixu-files] retain private cleanup task failed', error)
		}
	}
	return false
}

function deleteSucceeded(result, fileID) {
	const list = result && Array.isArray(result.fileList) ? result.fileList : null
	if (!list || !list.length) return false
	const entry = list.find(item => String(item && item.fileID) === String(fileID))
	if (!entry) return false
	if (entry.status === undefined || entry.status === null) return true
	if (Number(entry.status) === 0) return true
	// 对象本来就不存在时，删除操作等价于成功。
	return /not\s*(found|exist)|不存在/i.test(String(entry.errMsg || entry.message || ''))
}

/** uniCloud 的 where().remove() 在不同版本返回 deleted / removed / stats.removed。 */
function removedCount(result) {
	if (!result) return 0
	const value = result.deleted !== undefined
		? result.deleted
		: result.removed !== undefined
			? result.removed
			: (result.stats && result.stats.removed)
	return Number(value) || 0
}

function completionLeaseActive(session, now) {
	if (!session || session.status !== 'completing') return false
	const deadline = toMillis(session.completion_expires_at) || toMillis(session.updated_at) + COMPLETION_LEASE_MS
	return deadline > now
}

module.exports = {
	_before() {
		// 预留：统一日志 / 频率限制
	},

	async beginUpload(input = {}) {
		if (!storageConfigured()) return notConfigured()
		const auth = await requireUser(input.token)
		if (auth.error) return auth.error

		const checked = validateDeclared(input)
		if (!checked.ok) return checked
		const value = checked.value

		const note = await findNote(value.noteId)
		if (!note || note.owner_id !== auth.uid) return unavailable()

		const now = Date.now()
		await cleanupExpired(auth.uid, now)

		const resumed = async session => session.status === 'completed'
			? allIndexes(session.part_count)
			: receivedIndexes(session.upload_id, auth.uid, session.part_count, now)
		const idempotent = await findIdempotentSession(auth.uid, value.noteId, value.attachmentId, value.sha256, now)
		if (idempotent) {
			if (!sameDeclaration(idempotent, value)) return invalid('相同附件校验值的大小或类型声明不一致')
			return authCore.ok({ uploadId: idempotent.upload_id, received: await resumed(idempotent), partSize: PART_SIZE })
		}

		const uploadId = 'up_' + crypto.randomBytes(24).toString('hex')
		const locked = await acquireLock(value.noteId, auth.uid, uploadId, now, value.size)
		if (!locked) {
			// 同附件并发：对方可能刚创建好会话，优先做幂等返回。
			const raced = await findIdempotentSession(auth.uid, value.noteId, value.attachmentId, value.sha256, now)
			if (raced) {
				if (!sameDeclaration(raced, value)) return invalid('相同附件校验值的大小或类型声明不一致')
				return authCore.ok({ uploadId: raced.upload_id, received: await resumed(raced), partSize: PART_SIZE })
			}
			return authCore.fail('UPLOAD_IN_PROGRESS', '这条笔记已有附件正在上传，请稍后继续')
		}

		try {
			// 拿到锁后重新检查，避免与刚完成幂等检查的并发请求交错。
			const again = await findIdempotentSession(auth.uid, value.noteId, value.attachmentId, value.sha256, now)
			if (again) {
				await releaseLock(value.noteId, uploadId)
				if (!sameDeclaration(again, value)) return invalid('相同附件校验值的大小或类型声明不一致')
				return authCore.ok({ uploadId: again.upload_id, received: await resumed(again), partSize: PART_SIZE })
			}

			const sameAttachment = await files
				.where({ note_id: value.noteId, attachment_id: value.attachmentId, status: 'ready' })
				.limit(MAX_FILES_PER_NOTE + 1)
				.get()
			if ((sameAttachment.data || []).some(row => row.status === 'ready')) {
				await releaseLock(value.noteId, uploadId)
				return authCore.fail('ATTACHMENT_EXISTS', '这个附件已存在，不能直接覆盖')
			}

			const sameNote = await files
				.where({ note_id: value.noteId, status: 'ready' })
				.limit(MAX_FILES_PER_NOTE + 1)
				.get()
			const readyFiles = (sameNote.data || []).filter(row => row.status === 'ready')
			if (readyFiles.length >= MAX_FILES_PER_NOTE) {
				await releaseLock(value.noteId, uploadId)
				return authCore.fail('ATTACHMENT_LIMIT', '单条笔记最多 20 个云端附件')
			}
			const totalSize = readyFiles.reduce((sum, row) => sum + (Number(row.size) || 0), 0)
			if (totalSize + value.size > MAX_NOTE_TOTAL) {
				await releaseLock(value.noteId, uploadId)
				return authCore.fail('NOTE_QUOTA_EXCEEDED', '单条笔记附件合计不能超过 4MiB')
			}

			const session = {
				_id: sessionId(uploadId),
				kind: 'session',
				upload_id: uploadId,
				owner_id: auth.uid,
				note_id: value.noteId,
				attachment_id: value.attachmentId,
				name: value.name,
				mime: value.mime,
				ext: value.ext,
				file_kind: value.kind,
				size: value.size,
				sha256: value.sha256,
				part_count: value.partCount,
				part_size: PART_SIZE,
				status: 'open',
				file_id: '',
				created_at: new Date(now),
				updated_at: new Date(now),
				expires_at: new Date(now + UPLOAD_TTL_MS)
			}

			try {
				await uploads.add(session)
			} catch (error) {
				const duplicate = await getDocument(uploads, sessionId(uploadId))
				await releaseLock(value.noteId, uploadId)
				if (duplicate) {
					return authCore.ok({ uploadId: duplicate.upload_id, received: [], partSize: PART_SIZE })
				}
				console.error('[zhixu-files] create session failed', error)
				return authCore.fail('DB_ERROR', '创建附件上传会话失败，请稍后重试')
			}

			return authCore.ok({ uploadId, received: [], partSize: PART_SIZE })
		} catch (error) {
			await releaseLock(value.noteId, uploadId)
			console.error('[zhixu-files] beginUpload failed', error)
			return authCore.fail('DB_ERROR', '创建附件上传会话失败，请稍后重试')
		}
	},

	async uploadPart({ token, uploadId, index, base64 } = {}) {
		if (!storageConfigured()) return notConfigured()
		const auth = await requireUser(token)
		if (auth.error) return auth.error
		if (!UPLOAD_ID.test(String(uploadId || ''))) return invalid('上传会话 ID 不合法')
		if (!Number.isInteger(index) || index < 0) return invalid('分片序号不合法')

		const session = await getDocument(uploads, sessionId(uploadId))
		if (!session || session.kind !== 'session' || session.owner_id !== auth.uid) return unavailable()

		// 每个分片请求都重新确认笔记仍属于当前用户且仍在云端。
		const note = await findNote(session.note_id)
		if (!note || note.owner_id !== auth.uid) return unavailable()

		if (session.status === 'completed') return authCore.fail('UPLOAD_COMPLETED', '附件已经上传完成')
		if (session.status !== 'open') return unavailable()

		const now = Date.now()
		if (isExpired(session, now)) {
			await cleanupExpired(auth.uid, now)
			return authCore.fail('UPLOAD_EXPIRED', '上传会话已过期，请重新上传')
		}
		if (index >= session.part_count) return invalid('分片序号超出范围')

		const chunk = decodeBase64(base64)
		if (!chunk) return invalid('分片内容不是合法的 Base64')
		const expected = expectedPartSize(session, index)
		if (chunk.length !== expected) {
			return authCore.fail('PART_SIZE_MISMATCH', '分片大小不正确，请重新上传该分片')
		}
		const digest = sha256Hex(chunk)

		const id = partId(uploadId, index)
		const existing = await getDocument(uploads, id)
		if (existing) {
			if (existing.owner_id !== auth.uid || existing.kind !== 'part') return unavailable()
			if (existing.part_sha256 === digest && existing.size === chunk.length) return authCore.ok({})
			return authCore.fail('PART_CONFLICT', '同一个分片序号不能写入不同内容')
		}

		try {
			await uploads.add({
				_id: id,
				kind: 'part',
				upload_id: uploadId,
				owner_id: auth.uid,
				index,
				size: chunk.length,
				part_sha256: digest,
				data: chunk.toString('base64'),
				created_at: new Date(now),
				expires_at: new Date(now + UPLOAD_TTL_MS)
			})
		} catch (error) {
			const duplicate = await getDocument(uploads, id)
			if (duplicate) {
				if (duplicate.owner_id !== auth.uid || duplicate.kind !== 'part') return unavailable()
				if (duplicate.part_sha256 === digest && duplicate.size === chunk.length) return authCore.ok({})
				return authCore.fail('PART_CONFLICT', '同一个分片序号不能写入不同内容')
			}
			console.error('[zhixu-files] save part failed', error)
			return authCore.fail('DB_ERROR', '保存分片失败，请稍后重试')
		}
		const [latestSession, currentNote] = await Promise.all([getDocument(uploads, sessionId(uploadId)), findNote(session.note_id)])
		if (!storageConfigured() || !latestSession || latestSession.status !== 'open' || latestSession.owner_id !== auth.uid ||
			!currentNote || currentNote.owner_id !== auth.uid || isExpired(latestSession, Date.now())) {
			await uploads.where({ _id: id, kind: 'part', owner_id: auth.uid, part_sha256: digest }).remove()
			return unavailable()
		}

		return authCore.ok({})
	},

	async completeUpload({ token, uploadId } = {}) {
		if (!storageConfigured()) return notConfigured()
		const auth = await requireUser(token)
		if (auth.error) return auth.error
		if (!UPLOAD_ID.test(String(uploadId || ''))) return invalid('上传会话 ID 不合法')

		const sid = sessionId(uploadId)
		const session = await getDocument(uploads, sid)
		if (!session || session.kind !== 'session' || session.owner_id !== auth.uid) return unavailable()

		const note = await findNote(session.note_id)
		if (!note || note.owner_id !== auth.uid) return unavailable()

		if (session.status === 'completed') return completedFileResult(session, auth.uid)
		if (session.status !== 'open' && session.status !== 'completing') return unavailable()

		const now = Date.now()
		if (isExpired(session, now)) {
			await cleanupExpired(auth.uid, now)
			return authCore.fail('UPLOAD_EXPIRED', '上传会话已过期，请重新上传')
		}

		// 崩溃恢复：文件记录已经写入但会话状态没来得及更新时，直接幂等返回。
		const knownFileId = deriveFileId(uploadId)
		const knownFile = await getDocument(files, knownFileId)
		if (knownFile && knownFile.status === 'ready' && knownFile.owner_id === auth.uid) {
			await uploads.where({ _id: sid, kind: 'session', owner_id: auth.uid }).update({
				status: 'completed',
				file_id: knownFileId,
				updated_at: new Date(now)
			})
			await releaseLock(session.note_id, uploadId)
			return authCore.ok({ file: toFileMeta(knownFile) })
		}

		const completionToken = crypto.randomBytes(12).toString('hex')
		const completionFilter = { _id: sid, kind: 'session', owner_id: auth.uid, status: session.status }
		if (session.status === 'completing') {
			const deadline = toMillis(session.completion_expires_at) || toMillis(session.updated_at) + COMPLETION_LEASE_MS
			if (deadline > now) return authCore.fail('UPLOAD_IN_PROGRESS', '附件正在完成上传，请稍后重试')
			// A crashed completer may be replaced only by a CAS against its own lease.
			if (session.completion_token) completionFilter.completion_token = session.completion_token
			else completionFilter.updated_at = session.updated_at
		}
		const cas = await uploads.where(completionFilter).update({
			status: 'completing', completion_token: completionToken,
			completion_expires_at: new Date(now + COMPLETION_LEASE_MS), updated_at: new Date(now)
		})
		if (!(Number(cas && cas.updated) > 0)) {
			const fresh = await getDocument(uploads, sid)
			if (!fresh || fresh.owner_id !== auth.uid) return unavailable()
			if (fresh.status === 'completed') return completedFileResult(fresh, auth.uid)
			return authCore.fail('UPLOAD_IN_PROGRESS', '附件正在完成上传，请稍后重试')
		}

		const partResult = await uploads
			.where({ upload_id: uploadId, kind: 'part', owner_id: auth.uid })
			.limit(100)
			.get()
		const byIndex = new Map()
		for (const row of partResult.data || []) {
			if (Number.isInteger(row.index) && row.index >= 0 && row.index < session.part_count) {
				byIndex.set(row.index, row)
			}
		}

		const chunks = []
		for (let partIndex = 0; partIndex < session.part_count; partIndex += 1) {
			const record = byIndex.get(partIndex)
			const chunk = record ? decodeBase64(record.data) : null
			if (!chunk || isExpired(record, now) || chunk.length !== expectedPartSize(session, partIndex) || sha256Hex(chunk) !== record.part_sha256) {
				await revertToOpen(sid, auth.uid, completionToken)
				return authCore.fail('UPLOAD_INCOMPLETE', '附件分片不完整，请继续上传后再完成')
			}
			chunks.push(chunk)
		}

		const content = Buffer.concat(chunks)
		if (content.length !== session.size) {
			await revertToOpen(sid, auth.uid, completionToken)
			return authCore.fail('UPLOAD_INCOMPLETE', '附件分片大小与声明不一致，请重新上传')
		}
		if (sha256Hex(content) !== session.sha256) {
			await rejectUpload(session, auth.uid, completionToken)
			return authCore.fail('HASH_MISMATCH', '附件校验失败，请重新上传')
		}
		if (!hasMagic(content, session.mime)) {
			await rejectUpload(session, auth.uid, completionToken)
			return authCore.fail('INVALID_FILE_TYPE', '附件内容与声明类型不匹配')
		}

		// 校验期间可能被取消：只有仍处于 completing 且属于本人时才继续写存储。
		if (!await hasCompletionLease(sid, auth.uid, completionToken, session.note_id)) return unavailable()

		const fileId = deriveFileId(uploadId)
		// Each completion attempt has its own private object. Cleaning up a stale attempt
		// must never delete the canonical object's bytes from a newer successful attempt.
		const cloudPath = cloudPathFor(auth.uid, session.note_id, fileId + '_' + completionToken, session.ext)
		if (!cloudPath) {
			await revertToOpen(sid, auth.uid, completionToken)
			return invalid('附件存储路径不合法')
		}

		let uploaded
		try {
			uploaded = await uniCloud.uploadFile({
				cloudPath,
				fileContent: content,
				cloudPathAsRealPath: true
			})
		} catch (error) {
			console.error('[zhixu-files] uploadFile failed', error)
			await revertToOpen(sid, auth.uid, completionToken)
			return authCore.fail('STORAGE_UPLOAD_FAILED', '附件写入私有存储失败，请稍后重试')
		}
		const fileID = uploaded && uploaded.fileID
		if (typeof fileID !== 'string' || !fileID) {
			await revertToOpen(sid, auth.uid, completionToken)
			return authCore.fail('STORAGE_UPLOAD_FAILED', '私有存储未返回文件标识，请稍后重试')
		}
		if (!await hasCompletionLease(sid, auth.uid, completionToken, session.note_id)) {
			await deleteOrDefer(fileID, session)
			return unavailable()
		}
		await uploads.where({ _id: sid, kind: 'session', owner_id: auth.uid, status: 'completing', completion_token: completionToken })
			.update({ staged_file_id: fileID, updated_at: new Date() })
		if (!await hasCompletionLease(sid, auth.uid, completionToken, session.note_id)) {
			await deleteOrDefer(fileID, session)
			return unavailable()
		}

		const fileDoc = {
			_id: fileId,
			owner_id: auth.uid,
			note_id: session.note_id,
			attachment_id: session.attachment_id,
			name: session.name,
			type: session.mime,
			ext: session.ext,
			kind: session.file_kind || MIME_PROFILE[session.mime].kind,
			size: session.size,
			sha256: session.sha256,
			file_id: fileID,
			storage_path: cloudPath,
			status: 'ready',
			created_at: new Date(now),
			updated_at: new Date(now)
		}

		let finalDoc = fileDoc
		try {
			await files.add(fileDoc)
		} catch (error) {
			const existing = await getDocument(files, fileId)
			if (!existing) {
				// 没有文件记录时，尽量把刚写进去的对象清理掉，不留下悬空文件。
				await deleteOrDefer(fileID, session)
				await revertToOpen(sid, auth.uid, completionToken)
				console.error('[zhixu-files] save file metadata failed', error)
				return authCore.fail('DB_ERROR', '保存附件信息失败，请稍后重试')
			}
			finalDoc = existing
			if (existing.file_id !== fileID) await deleteOrDefer(fileID, session)
		}
		if (finalDoc.status !== 'ready' || finalDoc.owner_id !== auth.uid || finalDoc.note_id !== session.note_id || finalDoc.sha256 !== session.sha256) return unavailable()

		await uploads.where({ _id: sid, kind: 'session', owner_id: auth.uid }).update({
			status: 'completed',
			file_id: fileId,
			updated_at: new Date()
		})

		// 文件已经落到私有存储，分片原始数据可以删掉，节省服务端空间。
		try {
			await uploads.where({ upload_id: uploadId, kind: 'part', owner_id: auth.uid }).remove()
		} catch (error) {
			// 删不掉也不影响结果，过期清理会兜底。
		}
		await releaseLock(session.note_id, uploadId)

		const currentNote = await findNote(session.note_id)
		if (!storageConfigured() || !currentNote || currentNote.owner_id !== auth.uid) return unavailable()
		return authCore.ok({ file: toFileMeta(finalDoc) })
	},

	async listFiles({ token, noteId, skip = 0, limit = 20 } = {}) {
		if (!storageConfigured()) return notConfigured()
		if (!NOTE_ID.test(String(noteId || ''))) return invalid('笔记 ID 不合法')
		if (!Number.isInteger(skip) || skip < 0 || skip > 100000) return invalid('分页参数不合法')
		if (!Number.isInteger(limit) || limit < 1) return invalid('分页参数不合法')
		const take = Math.min(limit, MAX_FILES_PER_NOTE)

		const uid = await optionalUid(token)
		const note = await findNote(noteId)
		if (!await canReadNote(note, uid)) return unavailable()

		const result = await files
			.where({ note_id: noteId, owner_id: note.owner_id, status: 'ready' })
			.orderBy('created_at', 'asc')
			.skip(skip)
			.limit(take)
			.get()
		const rows = (result.data || []).filter(row => row.status === 'ready')
		const currentNote = await findNote(noteId)
		if (!storageConfigured() || !currentNote || currentNote.owner_id !== note.owner_id || !await canReadNote(currentNote, uid)) return unavailable()
		return authCore.ok({
			files: rows.map(toFileMeta),
			hasMore: rows.length === take,
			nextSkip: skip + rows.length
		})
	},

	async getFileAccess({ token, id } = {}) {
		if (!storageConfigured()) return notConfigured()
		if (!SAFE_SEGMENT.test(String(id || ''))) return invalid('附件 ID 不合法')

		const uid = await optionalUid(token)
		const file = await getDocument(files, id)
		if (!file || file.status !== 'ready') return unavailable()

		const note = await findNote(file.note_id)
		if (!await canReadNote(note, uid)) return unavailable()
		// 文件必须仍然属于该笔记的作者，避免历史脏数据越权。
		if (file.owner_id !== note.owner_id) return unavailable()
		if (!file.file_id) return authCore.fail('STORAGE_URL_FAILED', '附件存储信息不完整，请联系管理员')

		let result
		try {
			result = await uniCloud.getTempFileURL({ fileList: [file.file_id] })
		} catch (error) {
			console.error('[zhixu-files] getTempFileURL failed', error)
			return authCore.fail('STORAGE_URL_FAILED', '获取附件访问地址失败，请稍后重试')
		}
		const list = result && Array.isArray(result.fileList) ? result.fileList : []
		const entry = list.find(item => String(item && item.fileID) === String(file.file_id))
		const url = entry && entry.tempFileURL
		if (!url || (entry.status !== undefined && Number(entry.status) !== 0) || !/^https:\/\//i.test(String(url))) {
			return authCore.fail('STORAGE_URL_FAILED', '获取附件访问地址失败，请稍后重试')
		}
		// Signing is asynchronous. Unpublishing/deleting while it is in flight must
		// prevent disclosure of its URL, even when the initial authorization passed.
		const [currentNote, currentFile, currentUid] = await Promise.all([findNote(file.note_id), getDocument(files, id), optionalUid(token)])
		if (!storageConfigured() || !currentNote || currentNote.owner_id !== file.owner_id ||
			currentUid !== uid || !await canReadNote(currentNote, currentUid) ||
			!currentFile || currentFile.status !== 'ready' || currentFile.file_id !== file.file_id) return unavailable()

		return authCore.ok({ file: toFileMeta(file), url: String(url) })
	},

	async removeFile({ token, id } = {}) {
		if (!storageConfigured()) return notConfigured()
		const auth = await requireUser(token)
		if (auth.error) return auth.error
		if (!SAFE_SEGMENT.test(String(id || ''))) return invalid('附件 ID 不合法')

		const file = await getDocument(files, id)
		if (!file || file.status !== 'ready') {
			// 已删除的墓碑记录允许作者重复调用，保持幂等。
			if (file && file.status === 'removed' && file.owner_id === auth.uid) return authCore.ok({ id: String(id) })
			return unavailable()
		}
		if (file.owner_id !== auth.uid) return unavailable()
		const note = await findNote(file.note_id)
		if (!note || note.owner_id !== auth.uid) return unavailable()
		if (!file.file_id) return authCore.fail('STORAGE_DELETE_FAILED', '附件存储信息不完整，未执行删除')

		let result
		try {
			result = await uniCloud.deleteFile({ fileList: [file.file_id] })
		} catch (error) {
			console.error('[zhixu-files] deleteFile failed', error)
			return authCore.fail('STORAGE_DELETE_FAILED', '删除云端附件失败，请稍后重试')
		}
		if (!deleteSucceeded(result, file.file_id)) {
			return authCore.fail('STORAGE_DELETE_FAILED', '删除云端附件失败，请稍后重试')
		}

		// 只有存储删除成功后才更新元数据；失败时保留 ready，绝不假成功。
		await files.where({ _id: String(id), owner_id: auth.uid, status: 'ready' }).update({
			status: 'removed',
			removed_at: new Date(),
			updated_at: new Date()
		})
		try {
			await uploads.where({ file_id: String(id), kind: 'session', owner_id: auth.uid }).update({
				status: 'removed',
				updated_at: new Date()
			})
		} catch (error) {
			// 会话状态只影响幂等续传，不影响附件删除结果。
		}

		return authCore.ok({ id: String(id) })
	},

	async cancelUpload({ token, uploadId } = {}) {
		if (!storageConfigured()) return notConfigured()
		const auth = await requireUser(token)
		if (auth.error) return auth.error
		if (!UPLOAD_ID.test(String(uploadId || ''))) return invalid('上传会话 ID 不合法')

		const sid = sessionId(uploadId)
		const session = await getDocument(uploads, sid)
		if (!session || session.kind !== 'session' || session.owner_id !== auth.uid) return unavailable()

		if (session.status === 'completed' || session.status === 'removed') {
			// 已完成的附件属于既有文件，取消上传不能误删它。
			return authCore.ok({ uploadId })
		}
		if (session.status === 'completing') {
			return authCore.fail('UPLOAD_IN_PROGRESS', '附件正在完成上传，请稍后重试')
		}
		if (session.status !== 'open' && session.status !== 'canceled') return unavailable()
		if (session.status === 'open') {
			const canceled = await uploads.where({ _id: sid, kind: 'session', owner_id: auth.uid, status: 'open' })
				.update({ status: 'canceled', updated_at: new Date() })
			if (!(Number(canceled && canceled.updated) > 0)) {
				const current = await getDocument(uploads, sid)
				if (current && current.status === 'completed') return authCore.ok({ uploadId })
				return authCore.fail('UPLOAD_IN_PROGRESS', '附件正在完成上传，请稍后重试')
			}
		}

		try {
			await uploads.where({ upload_id: uploadId, kind: 'part', owner_id: auth.uid }).remove()
		} catch (error) {
			console.error('[zhixu-files] remove parts failed', error)
			return authCore.fail('DB_ERROR', '取消上传失败，请稍后重试')
		}
		await releaseLock(session.note_id, uploadId)
		return authCore.ok({ uploadId })
	},

	/**
	 * 清理「笔记已经不存在」后遗留的本账号云附件与上传预留。
	 *
	 * 设计边界：
	 * - 只处理 token 对应用户自己的、note_id 等于目标笔记的数据；本人的存活笔记拒绝清理。
	 *   他人存活笔记且无本人关联数据时，与空的不存在目标返回相同零统计，避免存在性探测。
	 * - 笔记不存在且本账号没有数据时幂等成功；响应只返回计数，不返回 fileID / 存储路径。
	 * - ready 文件必须 storage delete 得到「匹配该 fileID 的成功结果」后才写 removed，
	 *   删除失败则保留 ready，等待下一次调用重试。
	 * - 活跃的 completing 租约一律不动，作为 pending 返回；过期 completing 走既有的
	 *   过期/cleanup 规则，把 staged 对象交给 cleanup 记录重试。
	 * - 每次调用都从 offset 0 重新取候选行；单次最多尝试 limit 项，失败和活跃租约也计预算。
	 * - 每次破坏性操作前后都重读笔记：一旦笔记重新出现立即停止，并如实返回 aborted。
	 *   跨 notes / zhixu-files / zhixu-upload-parts 无法原子，重读只能缩小而不能消除窗口。
	 */
	async purgeDeletedNoteFiles({ token, noteId, limit = PURGE_DEFAULT_LIMIT } = {}) {
		if (!storageConfigured()) return notConfigured()
		const auth = await requireUser(token)
		if (auth.error) return auth.error

		const targetNoteId = String(noteId || '')
		if (!NOTE_ID.test(targetNoteId)) return invalid('笔记 ID 不合法')
		if (!Number.isInteger(limit) || limit < 1 || limit > PURGE_MAX_LIMIT) return invalid('分页参数不合法')

		const ownerId = auth.uid
		const stats = {
			filesRemoved: 0,
			sessionsRemoved: 0,
			partsRemoved: 0,
			locksRemoved: 0,
			cleanupRecordsRemoved: 0,
			pending: 0
		}
		let budget = limit
		let hasMore = false
		let aborted = false
		const pendingUploads = new Set()
		const liveNote = await findNote(targetNoteId)
		if (liveNote) {
			if (liveNote.owner_id === ownerId) return unavailable()
			const [ownedFiles, ownedUploads] = await Promise.all([
				files.where({ owner_id: ownerId, note_id: targetNoteId }).limit(1).get(),
				uploads.where({ owner_id: ownerId, note_id: targetNoteId }).limit(1).get()
			])
			// Echoing the caller-provided noteId reveals nothing about its existence.
			// Only the caller's own old associations may distinguish a reappeared target.
			return authCore.ok({ noteId: targetNoteId,
				aborted: Boolean((ownedFiles.data || []).length || (ownedUploads.data || []).length),
				...stats, hasMore: false })
		}

		/** 破坏性操作前后都调用：笔记一旦重新出现就停止，不继续宣称清理成功。 */
		const stillDeleted = async () => {
			if (await findNote(targetNoteId)) {
				aborted = true
				return false
			}
			return true
		}

		const removePartsFor = async uploadIdValue => {
			if (!uploadIdValue) return 0
			try {
				return removedCount(await uploads.where({ upload_id: uploadIdValue, kind: 'part', owner_id: ownerId }).remove())
			} catch (error) {
				return -1
			}
		}

		/**
		 * completeUpload 会先写文件记录、再把会话置为 completed。这个窗口里文件已经是
		 * ready，但 completing 租约仍然活跃；此时绝不能把完成方马上要返回的对象删掉。
		 */
		const hasActiveCompletionForFile = async fileIdValue => {
			const result = await uploads
				.where({ owner_id: ownerId, note_id: targetNoteId, kind: 'session' })
				.limit(PURGE_FETCH_LIMIT)
				.get()
			const now = Date.now()
			return (result.data || []).some(session =>
				completionLeaseActive(session, now) &&
				(session.file_id === fileIdValue || deriveFileId(session.upload_id) === fileIdValue))
		}

		/** 只清本账号、本笔记的 ready 文件；storage 确认成功后才写 removed 墓碑。 */
		const purgeReadyFile = async fileIdValue => {
			const file = await getDocument(files, String(fileIdValue || ''))
			if (!file) return 'done'
			if (file.owner_id !== ownerId || file.note_id !== targetNoteId) return 'skip'
			if (file.status === 'removed') return 'done'
			if (file.status !== 'ready') return 'skip'
			if (!file.file_id) return 'pending'
			if (await hasActiveCompletionForFile(file._id)) return 'pending'
			if (!await stillDeleted()) return 'aborted'
			if (!await safeDeleteCloud(file.file_id)) return 'pending'
			const updated = await files.where({ _id: file._id, owner_id: ownerId, status: 'ready' }).update({
				status: 'removed',
				removed_at: new Date(),
				updated_at: new Date()
			})
			if (!(Number(updated && updated.updated) > 0)) return 'pending'
			stats.filesRemoved += 1
			if (!await stillDeleted()) return 'aborted'
			return 'done'
		}

		/**
		 * 会话的 staged 对象：如果它正是该会话派生出的正式文件对象，就交给文件自身处理，
		 * 不在这里重复删除；否则删除失败时通过 cleanup 记录保留重试。
		 */
		const purgeSessionStaged = async session => {
			const staged = String(session.staged_file_id || '')
			if (!staged) return 'done'
			const canonicalId = session.upload_id ? deriveFileId(session.upload_id) : ''
			const canonical = canonicalId ? await getDocument(files, canonicalId) : null
			// 只要该对象仍是这条会话派生出的正式文件对象，就不能在这里删除——哪怕元数据
			// 归属异常，也不冒删到别账号对象的风险。
			if (canonical && canonical.file_id === staged) return 'done'
			if (!await stillDeleted()) return 'aborted'
			const deleted = await deleteOrDefer(staged, {
				owner_id: ownerId,
				note_id: targetNoteId,
				upload_id: session.upload_id
			})
			return deleted ? 'done' : 'pending'
		}

		const purgeSession = async session => {
			const status = String(session.status || '')
			if (status === 'completing') {
				// 活跃租约由完成方持有，可能正在写存储；绝不触碰，交给调用方稍后重试。
				if (completionLeaseActive(session, Date.now())) return 'pending'
				const staged = await purgeSessionStaged(session)
				if (staged === 'aborted') return 'aborted'
				if (staged === 'pending') return 'pending'
				if (!await stillDeleted()) return 'aborted'
				const parts = await removePartsFor(session.upload_id)
				if (parts < 0) return 'pending'
				stats.partsRemoved += parts
				const removed = await uploads.where({ _id: session._id, kind: 'session', owner_id: ownerId }).remove()
				if (removedCount(removed) > 0) {
					stats.sessionsRemoved += 1
					return 'done'
				}
				return 'pending'
			}
			if (status === 'open' || status === 'canceled' || status === 'removed' || status === 'completed') {
				if (status === 'completed' && session.file_id) {
					const fileResult = await purgeReadyFile(session.file_id)
					if (fileResult === 'aborted') return 'aborted'
					if (fileResult === 'pending') return 'pending'
				}
				const staged = await purgeSessionStaged(session)
				if (staged === 'aborted') return 'aborted'
				if (staged === 'pending') return 'pending'
				if (!await stillDeleted()) return 'aborted'
				const parts = await removePartsFor(session.upload_id)
				if (parts < 0) return 'pending'
				stats.partsRemoved += parts
				const removed = await uploads.where({ _id: session._id, kind: 'session', owner_id: ownerId }).remove()
				if (removedCount(removed) > 0) {
					stats.sessionsRemoved += 1
					return 'done'
				}
				return 'pending'
			}
			return 'skip'
		}

		// 1) cleanup 记录优先重试，避免遗忘已经写入存储、但没有元数据的对象。
		const cleanupRows = (await uploads
			.where({ owner_id: ownerId, note_id: targetNoteId, kind: 'cleanup' })
			.limit(Math.min(PURGE_FETCH_LIMIT, budget))
			.get()).data || []
		for (const row of cleanupRows) {
			if (budget <= 0) { hasMore = true; break }
			if (aborted) break
			budget -= 1
			if (!await stillDeleted()) break
			const current = await getDocument(uploads, row._id)
			if (!current || current.kind !== 'cleanup' || current.owner_id !== ownerId || current.note_id !== targetNoteId) continue
			const staged = String(current.staged_file_id || '')
			if (staged) {
				const canonical = current.upload_id ? await getDocument(files, deriveFileId(current.upload_id)) : null
				const canonicalProtected = canonical && canonical.status === 'ready' && canonical.file_id === staged
				if (!canonicalProtected) {
					if (!await stillDeleted()) break
					if (!await safeDeleteCloud(staged)) {
						stats.pending += 1
						continue
					}
					if (!await stillDeleted()) break
				}
			}
			const removed = await uploads.where({ _id: current._id, kind: 'cleanup', owner_id: ownerId }).remove()
			if (removedCount(removed) > 0) {
				stats.cleanupRecordsRemoved += 1
			} else {
				stats.pending += 1
			}
		}

		// 2) 独立 ready 文件。
		if (!aborted && budget > 0) {
			const readyFiles = (await files
				.where({ owner_id: ownerId, note_id: targetNoteId, status: 'ready' })
				.limit(Math.min(PURGE_FETCH_LIMIT, budget))
				.get()).data || []
			for (const row of readyFiles) {
				if (budget <= 0) { hasMore = true; break }
				if (aborted) break
				budget -= 1
				const result = await purgeReadyFile(row._id)
				if (result === 'aborted') break
				if (result === 'pending') { stats.pending += 1; continue }
			}
		}

		// 3) 会话及其分片（completed 会话会先确保其 ready 文件被删除）。
		if (!aborted && budget > 0) {
			const sessions = (await uploads
				.where({ owner_id: ownerId, note_id: targetNoteId, kind: 'session' })
				.limit(Math.min(PURGE_FETCH_LIMIT, budget))
				.get()).data || []
			for (const row of sessions) {
				if (budget <= 0) { hasMore = true; break }
				if (aborted) break
				budget -= 1
				const current = await getDocument(uploads, row._id)
				if (!current || current.kind !== 'session' || current.owner_id !== ownerId || current.note_id !== targetNoteId) continue
				const result = await purgeSession(current)
				if (result === 'aborted') break
				if (result === 'pending') { stats.pending += 1; pendingUploads.add(current.upload_id); continue }
			}
		}

		// 4) 对应的上传锁；只要有活跃 completing 会话仍绑定这把锁就保留。
		if (!aborted && budget > 0) {
			const lock = await getDocument(uploads, lockId(targetNoteId))
			if (lock && lock.kind === 'lock' && lock.owner_id === ownerId) {
				budget -= 1
				const sessions = (await uploads
					.where({ owner_id: ownerId, note_id: targetNoteId, kind: 'session' })
					.limit(PURGE_FETCH_LIMIT)
					.get()).data || []
				const activeLease = sessions.some(session => session.upload_id === lock.upload_id && completionLeaseActive(session, Date.now()))
				if (activeLease || pendingUploads.has(lock.upload_id)) {
					stats.pending += 1
				} else if (await stillDeleted()) {
					const parts = await removePartsFor(lock.upload_id)
					if (parts < 0) {
						stats.pending += 1
					} else {
						stats.partsRemoved += parts
						const removed = await uploads.where({ _id: lockId(targetNoteId), kind: 'lock', owner_id: ownerId }).remove()
						if (removedCount(removed) > 0) {
							stats.locksRemoved += 1
						} else {
							stats.pending += 1
						}
					}
				}
			}
		}

		// 失败/租约等待也有剩余工作，不能只在预算用满时统计，否则会假收敛。
		if (!aborted) {
			const [pendingFiles, pendingSessions, pendingCleanup] = await Promise.all([
				files.where({ owner_id: ownerId, note_id: targetNoteId, status: 'ready' }).count(),
				uploads.where({ owner_id: ownerId, note_id: targetNoteId, kind: 'session' }).count(),
				uploads.where({ owner_id: ownerId, note_id: targetNoteId, kind: 'cleanup' }).count()
			])
			const lock = await getDocument(uploads, lockId(targetNoteId))
			hasMore = Number(pendingFiles && pendingFiles.total) > 0 ||
				Number(pendingSessions && pendingSessions.total) > 0 ||
				Number(pendingCleanup && pendingCleanup.total) > 0 ||
				Boolean(lock && lock.kind === 'lock' && lock.owner_id === ownerId)
		}

		return authCore.ok({
			noteId: targetNoteId,
			aborted,
			filesRemoved: stats.filesRemoved,
			sessionsRemoved: stats.sessionsRemoved,
			partsRemoved: stats.partsRemoved,
			locksRemoved: stats.locksRemoved,
			cleanupRecordsRemoved: stats.cleanupRecordsRemoved,
			pending: stats.pending,
			hasMore: aborted ? false : hasMore
		})
	}
}
