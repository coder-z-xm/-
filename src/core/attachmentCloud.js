/** Resumable attachment uploads. Local bytes stay with the note; only progress metadata is persisted here. */
import { CloudError, readCloudSession } from './cloud.js'
import { getMeta, setMeta } from './idb.js'

export const ATTACHMENT_PART_SIZE = 196608
export const MAX_CLOUD_ATTACHMENT_SIZE = 2 * 1024 * 1024
const PROGRESS_PREFIX = 'attachment-upload:v1:'
const NOTE_ID = /^[A-Za-z0-9_-]{6,64}$/
const ID = /^[A-Za-z0-9_-]{1,128}$/
const HASH = /^[a-f0-9]{64}$/
const MIME_TYPES = new Set(['application/pdf', 'image/png', 'image/jpeg'])
const MIME_BY_EXTENSION = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' }
let filesObject = null

function defaultObject() {
	if (typeof uniCloud === 'undefined' || typeof uniCloud.importObject !== 'function') {
		throw new CloudError('CLOUD_UNAVAILABLE', '当前环境未连接云服务空间，附件仍保留在本机')
	}
	if (!filesObject) filesObject = uniCloud.importObject('zhixu-files', { customUI: true })
	return filesObject
}

/** Portable fallback also works in an HTTP preview without Web Crypto; this is hashing, not password storage. */
function portableSha256(bytes) {
	const constants = [
		0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
		0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
		0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
		0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
		0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
		0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
		0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
		0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
	]
	const state = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]
	const padded = new Uint8Array(Math.ceil((bytes.length + 9) / 64) * 64)
	padded.set(bytes)
	padded[bytes.length] = 0x80
	const view = new DataView(padded.buffer)
	view.setUint32(padded.length - 8, Math.floor(bytes.length * 8 / 4294967296))
	view.setUint32(padded.length - 4, bytes.length * 8 >>> 0)
	const words = new Uint32Array(64)
	const rotate = (value, amount) => value >>> amount | value << (32 - amount)
	for (let offset = 0; offset < padded.length; offset += 64) {
		for (let index = 0; index < 16; index += 1) words[index] = view.getUint32(offset + index * 4)
		for (let index = 16; index < 64; index += 1) {
			const a = words[index - 15], b = words[index - 2]
			words[index] = (words[index - 16] + (rotate(a, 7) ^ rotate(a, 18) ^ a >>> 3) + words[index - 7] + (rotate(b, 17) ^ rotate(b, 19) ^ b >>> 10)) >>> 0
		}
		let [a, b, c, d, e, f, g, h] = state
		for (let index = 0; index < 64; index += 1) {
			const first = (h + (rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25)) + ((e & f) ^ (~e & g)) + constants[index] + words[index]) >>> 0
			const second = ((rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0
			h = g; g = f; f = e; e = (d + first) >>> 0; d = c; c = b; b = a; a = (first + second) >>> 0
		}
		for (const [index, value] of [a, b, c, d, e, f, g, h].entries()) state[index] = (state[index] + value) >>> 0
	}
	return state.map(value => value.toString(16).padStart(8, '0')).join('')
}

export async function sha256AttachmentBytes(bytes, provider = globalThis.crypto) {
	if (provider?.subtle?.digest) {
		const result = await provider.subtle.digest('SHA-256', bytes)
		return Array.from(new Uint8Array(result), value => value.toString(16).padStart(2, '0')).join('')
	}
	return portableSha256(bytes)
}

function base64Bytes(encoded) {
	const base64 = encoded.replace(/\s/g, '')
	if (!base64 || base64.length > Math.ceil(MAX_CLOUD_ATTACHMENT_SIZE / 3) * 4 || base64.length % 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(base64)) {
		throw new CloudError('INVALID_FILE', '附件内容无效或超过 2MB，原附件仍保留在本机')
	}
	try {
		const binary = atob(base64)
		return Uint8Array.from(binary, char => char.charCodeAt(0))
	} catch { throw new CloudError('INVALID_FILE', '无法读取附件内容，原附件仍保留在本机') }
}

function bytesBase64(bytes) {
	const pieces = []
	for (let index = 0; index < bytes.length; index += 32768) pieces.push(String.fromCharCode(...bytes.subarray(index, index + 32768)))
	return btoa(pieces.join(''))
}

async function readAttachment(file) {
	if (!file || typeof file !== 'object') throw new CloudError('INVALID_FILE', '没有选择附件')
	const extension = String(file.name || '').split('.').pop().toLowerCase()
	let mime = String(file.type || '').toLowerCase().split(';')[0] || MIME_BY_EXTENSION[extension]
	let bytes
	if (typeof file.dataUrl === 'string') {
		const match = file.dataUrl.match(/^data:([^;,]*)(?:;[^,]*)?;base64,([\s\S]*)$/i)
		if (!match) throw new CloudError('INVALID_FILE', '附件不是有效的 Base64 文件')
		const embeddedMime = match[1].toLowerCase()
		if (MIME_TYPES.has(embeddedMime)) mime = embeddedMime
		bytes = base64Bytes(match[2])
	} else if (typeof file.arrayBuffer === 'function') {
		if (Number(file.size) > MAX_CLOUD_ATTACHMENT_SIZE) throw new CloudError('FILE_TOO_LARGE', '单个附件不能超过 2MB')
		bytes = new Uint8Array(await file.arrayBuffer())
	} else throw new CloudError('LOCAL_FILE_REQUIRED', '当前设备没有附件原文件，请先从云端打开或重新导入')
	if (!MIME_TYPES.has(mime)) throw new CloudError('INVALID_FILE_TYPE', '云端附件仅支持 PDF / PNG / JPG')
	if (!bytes.length || bytes.length > MAX_CLOUD_ATTACHMENT_SIZE) throw new CloudError('FILE_TOO_LARGE', '附件大小必须大于 0 且不超过 2MB')
	return { bytes, mime, name: String(file.name || `附件.${extension || (mime === 'application/pdf' ? 'pdf' : 'jpg')}`).slice(0, 200) }
}

function normalizeRemoteFile(raw) {
	if (!raw || !ID.test(String(raw.id || '')) || !NOTE_ID.test(String(raw.noteId || '')) || !HASH.test(String(raw.sha256 || '')) || !MIME_TYPES.has(raw.type) || !Number.isInteger(raw.size) || raw.size < 1 || raw.size > MAX_CLOUD_ATTACHMENT_SIZE) {
		throw new CloudError('INVALID_RESPONSE', '云端返回的附件信息不完整，请稍后重试')
	}
	return {
		id: String(raw.id), noteId: String(raw.noteId), name: String(raw.name || '附件').slice(0, 200),
		type: raw.type, size: raw.size, kind: raw.type === 'application/pdf' ? 'pdf' : 'image', sha256: raw.sha256, cloud: true,
		...(ID.test(String(raw.attachmentId || '')) ? { attachmentId: String(raw.attachmentId) } : {})
	}
}

/** Dependencies are injectable so pause/resume and identity races can be tested without a live cloud. */
export function createAttachmentCloudClient(dependencies = {}) {
	const readSession = dependencies.readSession || readCloudSession
	const object = dependencies.getObject || defaultObject
	const readProgress = dependencies.getMeta || getMeta
	const writeProgress = dependencies.setMeta || setMeta
	const hashBytes = dependencies.hashBytes || sha256AttachmentBytes
	const cache = new Map()
	const active = new Map()

	function capture(required) {
		const session = readSession()
		if (required && (!session?.user?.uid || !session.token)) throw new CloudError('NO_SESSION', '请先登录云端账号，附件仍保留在本机')
		return { uid: String(session?.user?.uid || ''), token: String(session?.token || '') }
	}
	function current(session) {
		const next = readSession()
		return session.uid === String(next?.user?.uid || '') && session.token === String(next?.token || '')
	}
	function guard(session, signal, operation) {
		if (!current(session)) throw new CloudError('SESSION_CHANGED', '账号已切换，本次附件上传已停止')
		if (signal?.aborted || operation?.cancelled) throw new CloudError('UPLOAD_PAUSED', '附件上传已暂停，重试时将续传')
		if (operation?.sourceChanged?.()) throw new CloudError('ATTACHMENT_CHANGED', '附件内容已改变，请重试以开始上传新版本')
	}
	async function invoke(method, payload, session, signal, operation) {
		guard(session, signal, operation)
		let result
		try {
			const target = object()
			if (typeof target?.[method] !== 'function') throw new CloudError('CLOUD_NOT_DEPLOYED', '附件云对象尚未部署，原附件仍保留在本机')
			result = await target[method]({ ...payload, ...(session.token ? { token: session.token } : {}) })
		} catch (error) {
			guard(session, signal, operation)
			if (error instanceof CloudError) throw error
			const code = error?.code || error?.errCode
			throw new CloudError(code === 'CLOUD_FUNCTION_NOT_FOUND' ? 'CLOUD_NOT_DEPLOYED' : 'NETWORK_ERROR', error?.message || '附件请求失败，原附件仍保留在本机')
		}
		guard(session, signal, operation)
		if (result?.ok !== true) throw new CloudError(result?.code || 'CLOUD_ERROR', result?.message || '附件请求失败', result)
		return result
	}
	const progressKey = (uid, noteId, attachmentId) => PROGRESS_PREFIX + [uid, noteId, attachmentId].map(encodeURIComponent).join(':')
	async function load(key, session) {
		let persisted = null
		try { persisted = await readProgress(key) } catch { /* Memory is still usable if IDB is unavailable. */ }
		guard(session)
		return cache.get(key) || persisted
	}
	async function persist(key, state, session) {
		guard(session)
		const snapshot = JSON.parse(JSON.stringify(state))
		cache.set(key, snapshot)
		try { await writeProgress(key, snapshot); guard(session); return true } catch (error) {
			if (!current(session)) throw new CloudError('SESSION_CHANGED', '账号已切换，本次附件上传已停止')
			return false
		}
	}
	function emit(callback, state, status, persistent, resumed, session) {
		if (typeof callback !== 'function' || !current(session)) return
		const loaded = (state.received || []).reduce((total, index) => total + Math.min(ATTACHMENT_PART_SIZE, state.size - index * ATTACHMENT_PART_SIZE), 0)
		try {
			callback({ status, loaded, total: state.size, receivedParts: (state.received || []).length, partCount: state.partCount,
				percent: status === 'complete' ? 100 : Math.min(99, Math.floor(loaded / state.size * 100)), uploadId: state.uploadId || '', resumed, persistent })
		} catch { /* UI callback failures cannot interrupt the upload protocol. */ }
	}

	async function uploadNoteAttachment(noteId, file, { onProgress, signal } = {}) {
		if (!NOTE_ID.test(String(noteId || '')) || !ID.test(String(file?.id || ''))) throw new CloudError('INVALID_PARAM', '笔记或附件 ID 无效，原附件仍保留在本机')
		const session = capture(true)
		guard(session, signal)
		const attachmentId = String(file.id)
		const initialDataUrl = file.dataUrl
		const key = progressKey(session.uid, noteId, attachmentId)
		if (active.has(key)) throw new CloudError('UPLOAD_IN_PROGRESS', '这个附件正在上传')
		const operation = { cancelled: false, sourceChanged: () => String(file.id) !== attachmentId || file.dataUrl !== initialDataUrl }
		active.set(key, operation)
		let state = null, persistent = true, resumed = false
		try {
			const { bytes, mime, name } = await readAttachment(file)
			guard(session, signal, operation)
			const sha256 = await hashBytes(bytes)
			guard(session, signal, operation)
			if (!HASH.test(sha256)) throw new CloudError('HASH_FAILED', '无法计算附件校验值，原附件仍保留在本机')
			const previous = await load(key, session)
			guard(session, signal, operation)
			if (previous?.uploadId && previous.sha256 !== sha256) {
				try { await invoke('cancelUpload', { uploadId: previous.uploadId }, session, signal, operation) } catch (error) {
					// The old upload still holds the server's note reservation if cancellation
					// failed. Keep its id/hash so a retry can cancel it before starting anew.
					if (!['NOT_AVAILABLE', 'NOT_FOUND', 'UPLOAD_EXPIRED'].includes(error.code)) throw error
				}
			}
			state = { uid: session.uid, noteId, attachmentId, name, mime, size: bytes.length, sha256,
				partCount: Math.ceil(bytes.length / ATTACHMENT_PART_SIZE), uploadId: '', received: [], status: 'starting', updatedAt: Date.now() }
			emit(onProgress, state, 'starting', persistent, resumed, session)
			const begin = await invoke('beginUpload', { noteId, attachmentId, name, mime, size: bytes.length, sha256, partCount: state.partCount }, session, signal, operation)
			if (!ID.test(String(begin.uploadId || '')) || begin.partSize !== ATTACHMENT_PART_SIZE || !Array.isArray(begin.received) || begin.received.some(index => !Number.isInteger(index) || index < 0 || index >= state.partCount)) throw new CloudError('INVALID_RESPONSE', '云端分片协议不匹配，原附件仍保留在本机')
			state.uploadId = begin.uploadId
			state.received = [...new Set(begin.received)].sort((a, b) => a - b)
			resumed = state.received.length > 0
			state.status = 'uploading'
			persistent = await persist(key, state, session)
			emit(onProgress, state, 'uploading', persistent, resumed, session)
			for (let index = 0; index < state.partCount; index += 1) {
				guard(session, signal, operation)
				if (state.received.includes(index)) continue
				const chunk = bytes.subarray(index * ATTACHMENT_PART_SIZE, (index + 1) * ATTACHMENT_PART_SIZE)
				await invoke('uploadPart', { uploadId: state.uploadId, index, base64: bytesBase64(chunk) }, session, signal, operation)
				state.received.push(index)
				state.received.sort((a, b) => a - b)
				state.updatedAt = Date.now()
				persistent = await persist(key, state, session)
				emit(onProgress, state, 'uploading', persistent, resumed, session)
			}
			state.status = 'finalizing'
			emit(onProgress, state, 'finalizing', persistent, resumed, session)
			const result = await invoke('completeUpload', { uploadId: state.uploadId }, session, signal, operation)
			const remote = normalizeRemoteFile(result.file)
			if (remote.noteId !== noteId || remote.sha256 !== sha256 || remote.size !== bytes.length || remote.type !== mime) throw new CloudError('INVALID_RESPONSE', '上传后的附件校验不一致，请重试')
			state.status = 'complete'
			state.file = remote
			persistent = await persist(key, state, session)
			guard(session, signal, operation)
			emit(onProgress, state, 'complete', persistent, resumed, session)
			return { ...remote, attachmentId }
		} catch (error) {
			if (state && current(session) && !operation.cancelled) {
				state.status = error.code === 'UPLOAD_PAUSED' ? 'paused' : 'failed'
				state.updatedAt = Date.now()
				persistent = await persist(key, state, session)
				emit(onProgress, state, state.status, persistent, resumed, session)
			}
			throw error
		} finally { active.delete(key) }
	}

	async function listCloudAttachments(noteId) {
		if (!NOTE_ID.test(String(noteId || ''))) throw new CloudError('INVALID_PARAM', '笔记 ID 无效')
		const result = await invoke('listFiles', { noteId }, capture(false))
		if (!Array.isArray(result.files)) throw new CloudError('INVALID_RESPONSE', '云端附件列表无效')
		const files = result.files.map(normalizeRemoteFile)
		if (files.some(file => file.noteId !== noteId)) throw new CloudError('INVALID_RESPONSE', '云端附件归属不一致')
		return files
	}
	async function getCloudAttachmentAccess(id) {
		if (!ID.test(String(id || ''))) throw new CloudError('INVALID_PARAM', '附件 ID 无效')
		const result = await invoke('getFileAccess', { id }, capture(false))
		const file = normalizeRemoteFile(result.file)
		if (file.id !== id || !/^https?:\/\//i.test(String(result.url || ''))) throw new CloudError('INVALID_RESPONSE', '云端附件访问地址无效')
		return { file, url: result.url }
	}
	async function removeCloudAttachment(id) {
		if (!ID.test(String(id || ''))) throw new CloudError('INVALID_PARAM', '附件 ID 无效')
		await invoke('removeFile', { id }, capture(true))
		return true
	}
	async function cancelNoteAttachmentUpload(noteId, attachmentId) {
		if (!NOTE_ID.test(String(noteId || '')) || !ID.test(String(attachmentId || ''))) throw new CloudError('INVALID_PARAM', '笔记或附件 ID 无效')
		const session = capture(true)
		const key = progressKey(session.uid, noteId, attachmentId)
		if (active.has(key)) active.get(key).cancelled = true
		const state = await load(key, session)
		if (state?.uploadId) await invoke('cancelUpload', { uploadId: state.uploadId }, session)
		if (state) await persist(key, { ...state, status: 'cancelled', uploadId: '', received: [] }, session)
		return true
	}
	return { uploadNoteAttachment, listCloudAttachments, getCloudAttachmentAccess, removeCloudAttachment, cancelNoteAttachmentUpload }
}

const client = createAttachmentCloudClient()
export const uploadNoteAttachment = (...args) => client.uploadNoteAttachment(...args)
export const listCloudAttachments = (...args) => client.listCloudAttachments(...args)
export const getCloudAttachmentAccess = (...args) => client.getCloudAttachmentAccess(...args)
export const removeCloudAttachment = (...args) => client.removeCloudAttachment(...args)
export const cancelNoteAttachmentUpload = (...args) => client.cancelNoteAttachmentUpload(...args)
