import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import crypto from 'node:crypto'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const auth = require('../uniCloud-alipay/cloudfunctions/common/zhixu-auth-core/index.js')

const UID_A = 'u_aaaaaaaaaaaaaaaaaaaaaaaa'
const UID_B = 'u_bbbbbbbbbbbbbbbbbbbbbbbb'
const NOTE_PUBLIC = 'note_public_001'
const NOTE_PRIVATE = 'note_private_a'
const PART_SIZE = 196608

function sameValue(left, right) {
	if (left instanceof Date && right instanceof Date) return left.getTime() === right.getTime()
	return left === right
}

function mockDatabase(initial) {
	const tables = new Map(Object.entries(initial).map(([name, rows]) => [name, new Map(rows.map(row => [row._id, structuredClone(row)]))]))

	function match(row, filter) {
		return Object.entries(filter).every(([key, value]) => Object.prototype.hasOwnProperty.call(row, key) && sameValue(row[key], value))
	}

	function collection(name) {
		if (!tables.has(name)) tables.set(name, new Map())
		const rows = tables.get(name)

		function makeQuery(filter = {}, offset = 0, limit = 100, order = null) {
			return {
				where: next => makeQuery({ ...filter, ...next }, offset, limit, order),
				orderBy: (key, direction) => makeQuery(filter, offset, limit, { key, direction }),
				skip: next => makeQuery(filter, next, limit, order),
				limit: next => makeQuery(filter, offset, next, order),
				async get() {
					let result = [...rows.values()].filter(row => match(row, filter))
					if (order) {
						result.sort((left, right) => {
							const a = left[order.key], b = right[order.key]
							const compared = a instanceof Date && b instanceof Date
								? a.getTime() - b.getTime()
								: String(a).localeCompare(String(b))
							return compared * (order.direction === 'desc' ? -1 : 1)
						})
					}
					return { data: structuredClone(result.slice(offset, offset + limit)) }
				},
				async count() {
					return { total: [...rows.values()].filter(row => match(row, filter)).length }
				},
				async update(patch) {
					let updated = 0
					for (const row of rows.values()) {
						if (!match(row, filter)) continue
						Object.assign(row, structuredClone(patch))
						updated += 1
					}
					return { updated }
				},
				async remove() {
					let deleted = 0
					for (const [id, row] of [...rows.entries()]) {
						if (!match(row, filter)) continue
						rows.delete(id)
						deleted += 1
					}
					return { deleted }
				},
				async add(doc) {
					const id = doc && doc._id
					if (!id) throw Object.assign(Error('add requires _id in this mock'), { code: 'INVALID_ID' })
					if (rows.has(id)) throw Object.assign(Error('duplicate key E11000'), { code: 'DUPLICATE_KEY' })
					rows.set(id, structuredClone(doc))
					return { id, inserted: 1 }
				},
				doc(id) {
					return {
						async get() { return { data: rows.has(id) ? [structuredClone(rows.get(id))] : [] } },
						async set(value) { rows.set(id, { ...structuredClone(value), _id: id }); return { updated: 1 } },
						async update(patch) {
							const row = rows.get(id)
							if (!row) return { updated: 0 }
							Object.assign(row, structuredClone(patch))
							return { updated: 1 }
						},
						async remove() {
							const existed = rows.delete(id)
							return { deleted: existed ? 1 : 0 }
						}
					}
				}
			}
		}

		return makeQuery()
	}

	return { collection, tables }
}

function createMockStorage() {
	const objects = new Map()
	const calls = { upload: [], delete: [], url: [] }
	const state = { failUpload: false, failDelete: false, failUrl: false }

	return {
		objects,
		calls,
		state,
		async uploadFile(input) {
			calls.upload.push({ cloudPath: input.cloudPath, cloudPathAsRealPath: input.cloudPathAsRealPath, size: input.fileContent.length })
			if (state.failUpload) throw Error('mock upload failure')
			if (!Buffer.isBuffer(input.fileContent)) throw Error('fileContent must be a Buffer')
			if (input.cloudPathAsRealPath !== true) throw Error('private storage requires cloudPathAsRealPath')
			const fileID = 'cloud://mock-private/' + input.cloudPath
			objects.set(fileID, Buffer.from(input.fileContent))
			return { fileID, fileURL: 'https://storage.example.test/' + encodeURIComponent(input.cloudPath) }
		},
		async deleteFile(input) {
			calls.delete.push(structuredClone(input))
			if (state.failDelete) return { fileList: [{ fileID: input.fileList[0], status: -1, errMsg: 'mock delete failed' }] }
			for (const fileID of input.fileList) objects.delete(fileID)
			return { fileList: input.fileList.map(fileID => ({ fileID, status: 0, errMsg: 'ok' })) }
		},
		async getTempFileURL(input) {
			calls.url.push(structuredClone(input))
			if (state.failUrl) return { fileList: input.fileList.map(fileID => ({ fileID, status: -1, errMsg: 'mock url failed' })) }
			return {
				fileList: input.fileList.map(fileID => objects.has(fileID)
					? { fileID, status: 0, tempFileURL: 'https://files.example.test/' + encodeURIComponent(fileID) }
					: { fileID, status: -1, tempFileURL: '', errMsg: 'not found' })
			}
		}
	}
}

function harness({ ready = true, seed = {} } = {}) {
	const db = mockDatabase({
		'zhixu-users': [
			{ _id: UID_A, username: 'author', nickname: '作者' },
			{ _id: UID_B, username: 'other', nickname: '其他人' }
		],
		notes: [
			{ _id: NOTE_PUBLIC, shared: true, owner_id: UID_A, title: 'public' },
			{ _id: NOTE_PRIVATE, shared: false, owner_id: UID_A, title: 'private' }
		],
		'zhixu-files': [],
		'zhixu-upload-parts': [],
		...seed
	})
	const storage = createMockStorage()
	const env = { ZHIXU_PRIVATE_STORAGE_READY: ready ? 'true' : 'false' }
	const context = {
		require: name => name === 'zhixu-auth-core' ? auth : require(name),
		uniCloud: {
			database: () => db,
			uploadFile: storage.uploadFile,
			deleteFile: storage.deleteFile,
			getTempFileURL: storage.getTempFileURL
		},
		process: { env },
		Buffer,
		console,
		setTimeout,
		clearTimeout,
		module: { exports: {} }
	}
	vm.createContext(context)
	const source = fs.readFileSync(new URL('../uniCloud-alipay/cloudfunctions/zhixu-files/index.obj.js', import.meta.url), 'utf8')
	vm.runInContext(source, context)
	return {
		api: context.module.exports,
		db,
		storage,
		env,
		tokenA: auth.signToken({ uid: UID_A }),
		tokenB: auth.signToken({ uid: UID_B })
	}
}

function pngBytes(extra = 0) {
	return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(extra, 0x11)])
}

function jpegBytes(extra = 0) {
	return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(extra, 0x22), Buffer.from([0xff, 0xd9])])
}

function pdfBytes(extra = 0) {
	return Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(extra, 0x20), Buffer.from('\n%%EOF')])
}

function describeFile(bytes, name = 'image.png', mime = 'image/png') {
	return {
		bytes,
		name,
		mime,
		size: bytes.length,
		sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
		partCount: Math.ceil(bytes.length / PART_SIZE)
	}
}

function beginPayload({ token, noteId = NOTE_PUBLIC, attachmentId = 'att_1', file }) {
	return {
		token,
		noteId,
		attachmentId,
		name: file.name,
		mime: file.mime,
		size: file.size,
		sha256: file.sha256,
		partCount: file.partCount
	}
}

async function fullUpload(h, { token, noteId = NOTE_PUBLIC, attachmentId = 'att_1', file }) {
	const begin = await h.api.beginUpload(beginPayload({ token, noteId, attachmentId, file }))
	assert.equal(begin.ok, true, begin.message)
	for (let index = 0; index < file.partCount; index += 1) {
		const chunk = file.bytes.subarray(index * PART_SIZE, (index + 1) * PART_SIZE)
		const part = await h.api.uploadPart({ token, uploadId: begin.uploadId, index, base64: chunk.toString('base64') })
		assert.equal(part.ok, true, part.message)
	}
	const done = await h.api.completeUpload({ token, uploadId: begin.uploadId })
	return { begin, done }
}

function partRows(h, uploadId) {
	return [...h.db.tables.get('zhixu-upload-parts').values()].filter(row => row.kind === 'part' && row.upload_id === uploadId)
}

function fileRows(h) {
	return [...h.db.tables.get('zhixu-files').values()]
}

test('all business methods refuse to run until private storage is explicitly enabled', async () => {
	const h = harness({ ready: false })
	const calls = [
		['beginUpload', {}],
		['uploadPart', {}],
		['completeUpload', {}],
		['listFiles', { noteId: NOTE_PUBLIC }],
		['getFileAccess', { id: 'f_' + 'a'.repeat(32) }],
		['removeFile', { id: 'f_' + 'a'.repeat(32) }],
		['cancelUpload', {}]
	]
	for (const [method, payload] of calls) {
		const result = await h.api[method](payload)
		assert.equal(result.ok, false, method)
		assert.equal(result.code, 'STORAGE_NOT_CONFIGURED', method)
	}
	assert.equal(h.storage.calls.upload.length, 0)
	assert.equal(h.storage.calls.delete.length, 0)
	assert.equal(h.storage.calls.url.length, 0)
})

test('beginUpload requires the note author, an existing cloud note, and strict declared metadata', async () => {
	const h = harness()
	const file = describeFile(pngBytes(200), 'image.png', 'image/png')
	const base = beginPayload({ token: h.tokenA, file })

	assert.equal((await h.api.beginUpload({ ...base, token: undefined })).code, 'TOKEN_INVALID')
	assert.equal((await h.api.beginUpload({ ...base, token: h.tokenA + 'x' })).code, 'TOKEN_INVALID')
	assert.equal((await h.api.beginUpload({ ...base, token: h.tokenB })).code, 'NOT_AVAILABLE')
	assert.equal((await h.api.beginUpload({ ...base, token: h.tokenA, noteId: 'missing_note' })).code, 'NOT_AVAILABLE')

	const invalidCases = [
		{ attachmentId: '' },
		{ attachmentId: 'bad id' },
		{ attachmentId: 'a'.repeat(129) },
		{ noteId: 'short' },
		{ name: 'image.png', mime: 'image/gif' },
		{ name: 'image.pdf', mime: 'image/png' },
		{ name: 'no-extension', mime: 'image/png' },
		{ size: 0 },
		{ size: 1.5, partCount: 1 },
		{ size: 2 * 1024 * 1024 + 1, partCount: 12 },
		{ sha256: 'not-a-hash' },
		{ partCount: 2 }
	]
	for (const patch of invalidCases) {
		const result = await h.api.beginUpload({ ...base, ...patch })
		assert.equal(result.ok, false, JSON.stringify(patch))
		assert.ok(['INVALID_PARAM', 'FILE_TOO_LARGE'].includes(result.code), JSON.stringify(patch))
	}

	const rows = [...h.db.tables.get('zhixu-upload-parts').values()]
	assert.equal(rows.length, 0, 'rejected begins must not create sessions or locks')
})

test('every part request re-checks token and ownership and rejects malformed or half packets', async () => {
	const h = harness()
	const file = describeFile(pngBytes(200000), 'big.png', 'image/png')
	assert.equal(file.partCount, 2)
	const begin = await h.api.beginUpload(beginPayload({ token: h.tokenA, file }))
	assert.equal(begin.ok, true)

	const first = file.bytes.subarray(0, PART_SIZE)
	assert.equal((await h.api.uploadPart({ token: undefined, uploadId: begin.uploadId, index: 0, base64: first.toString('base64') })).code, 'TOKEN_INVALID')
	assert.equal((await h.api.uploadPart({ token: h.tokenB, uploadId: begin.uploadId, index: 0, base64: first.toString('base64') })).code, 'NOT_AVAILABLE')
	assert.equal((await h.api.uploadPart({ token: h.tokenA, uploadId: begin.uploadId, index: -1, base64: first.toString('base64') })).code, 'INVALID_PARAM')
	assert.equal((await h.api.uploadPart({ token: h.tokenA, uploadId: begin.uploadId, index: 2, base64: first.toString('base64') })).code, 'INVALID_PARAM')
	assert.equal((await h.api.uploadPart({ token: h.tokenA, uploadId: begin.uploadId, index: 0, base64: '!!!!' })).code, 'INVALID_PARAM')
	assert.equal((await h.api.uploadPart({ token: h.tokenA, uploadId: begin.uploadId, index: 0, base64: first.subarray(0, PART_SIZE - 1).toString('base64') })).code, 'PART_SIZE_MISMATCH')
	assert.equal((await h.api.uploadPart({ token: h.tokenA, uploadId: begin.uploadId, index: 1, base64: first.toString('base64') })).code, 'PART_SIZE_MISMATCH')
	assert.equal(partRows(h, begin.uploadId).length, 0)

	const ok = await h.api.uploadPart({ token: h.tokenA, uploadId: begin.uploadId, index: 0, base64: first.toString('base64') })
	assert.equal(ok.ok, true)
	assert.equal(partRows(h, begin.uploadId).length, 1)
})

test('begin is idempotent, resumes received parts, and part retries are strict', async () => {
	const h = harness()
	const file = describeFile(pdfBytes(200000), 'doc.pdf', 'application/pdf')
	const first = await h.api.beginUpload(beginPayload({ token: h.tokenA, file, attachmentId: 'att_resume' }))
	const second = await h.api.beginUpload(beginPayload({ token: h.tokenA, file, attachmentId: 'att_resume' }))
	assert.equal(first.ok, true)
	assert.equal(second.ok, true)
	assert.equal(second.uploadId, first.uploadId)
	assert.deepEqual(second.received, [])
	assert.equal(second.partSize, PART_SIZE)

	const chunk0 = file.bytes.subarray(0, PART_SIZE)
	assert.equal((await h.api.uploadPart({ token: h.tokenA, uploadId: first.uploadId, index: 0, base64: chunk0.toString('base64') })).ok, true)
	const resumed = await h.api.beginUpload(beginPayload({ token: h.tokenA, file, attachmentId: 'att_resume' }))
	assert.equal(resumed.uploadId, first.uploadId)
	assert.deepEqual(resumed.received, [0])

	assert.equal((await h.api.uploadPart({ token: h.tokenA, uploadId: first.uploadId, index: 0, base64: chunk0.toString('base64') })).ok, true)
	assert.equal(partRows(h, first.uploadId).length, 1)
	const different = Buffer.from(chunk0)
	different[20] ^= 0xff
	assert.equal((await h.api.uploadPart({ token: h.tokenA, uploadId: first.uploadId, index: 0, base64: different.toString('base64') })).code, 'PART_CONFLICT')

	const incomplete = await h.api.completeUpload({ token: h.tokenA, uploadId: first.uploadId })
	assert.equal(incomplete.code, 'UPLOAD_INCOMPLETE')
	assert.equal(h.storage.calls.upload.length, 0, 'incomplete uploads must not reach storage')

	const chunk1 = file.bytes.subarray(PART_SIZE, file.size)
	assert.equal((await h.api.uploadPart({ token: h.tokenA, uploadId: first.uploadId, index: 1, base64: chunk1.toString('base64') })).ok, true)
	const done = await h.api.completeUpload({ token: h.tokenA, uploadId: first.uploadId })
	assert.equal(done.ok, true)
	assert.equal(h.storage.calls.upload.length, 1)
	assert.equal(done.file.sha256, file.sha256)
	assert.equal(done.file.size, file.size)

	const before = h.storage.calls.upload.length
	const again = await h.api.completeUpload({ token: h.tokenA, uploadId: first.uploadId })
	assert.equal(again.ok, true)
	assert.equal(again.file.id, done.file.id)
	assert.equal(h.storage.calls.upload.length, before, 'completed upload retries must not upload again')
	assert.equal(fileRows(h).length, 1)

	const restart = await h.api.beginUpload(beginPayload({ token: h.tokenA, file, attachmentId: 'att_resume' }))
	assert.equal(restart.ok, true)
	assert.equal(restart.uploadId, first.uploadId)
	assert.deepEqual(restart.received, [0, 1])
})

test('complete rejects wrong total hash and wrong magic before touching private storage', async () => {
	const h = harness()
	const declared = describeFile(pdfBytes(300), 'doc.pdf', 'application/pdf')
	const tampered = Buffer.from(declared.bytes)
	tampered[20] ^= 0xff
	const tamperedFile = describeFile(tampered, 'doc.pdf', 'application/pdf')

	const begin = await h.api.beginUpload(beginPayload({ token: h.tokenA, file: declared, attachmentId: 'att_hash' }))
	assert.equal(begin.ok, true)
	assert.equal((await h.api.uploadPart({ token: h.tokenA, uploadId: begin.uploadId, index: 0, base64: tamperedFile.bytes.toString('base64') })).ok, true)
	const mismatch = await h.api.completeUpload({ token: h.tokenA, uploadId: begin.uploadId })
	assert.equal(mismatch.code, 'HASH_MISMATCH')
	assert.equal(h.storage.calls.upload.length, 0, 'wrong hash must never be uploaded')

	const fakePdf = describeFile(Buffer.from('this is definitely not a pdf payload'), 'fake.pdf', 'application/pdf')
	const magicBegin = await h.api.beginUpload(beginPayload({ token: h.tokenA, file: fakePdf, attachmentId: 'att_magic' }))
	assert.equal(magicBegin.ok, true)
	assert.equal((await h.api.uploadPart({ token: h.tokenA, uploadId: magicBegin.uploadId, index: 0, base64: fakePdf.bytes.toString('base64') })).ok, true)
	const magic = await h.api.completeUpload({ token: h.tokenA, uploadId: magicBegin.uploadId })
	assert.equal(magic.code, 'INVALID_FILE_TYPE')
	assert.equal(h.storage.calls.upload.length, 0, 'wrong magic must never be uploaded')
})

test('concurrent duplicate complete creates one file record and later retries return the same file', async () => {
	const h = harness()
	const file = describeFile(jpegBytes(1000), 'photo.jpg', 'image/jpeg')
	const begin = await h.api.beginUpload(beginPayload({ token: h.tokenA, file, attachmentId: 'att_concurrent' }))
	assert.equal(begin.ok, true)
	assert.equal((await h.api.uploadPart({ token: h.tokenA, uploadId: begin.uploadId, index: 0, base64: file.bytes.toString('base64') })).ok, true)

	const [left, right] = await Promise.all([
		h.api.completeUpload({ token: h.tokenA, uploadId: begin.uploadId }),
		h.api.completeUpload({ token: h.tokenA, uploadId: begin.uploadId })
	])
	assert.ok(left.ok || right.ok, 'at least one concurrent complete must succeed')
	assert.equal(fileRows(h).length, 1, 'duplicate complete must not create two file records')

	const retry = await h.api.completeUpload({ token: h.tokenA, uploadId: begin.uploadId })
	assert.equal(retry.ok, true)
	assert.equal(fileRows(h).length, 1)
	const id = retry.file.id
	const firstOk = left.ok ? left : right
	assert.equal(firstOk.file.id, id)
	assert.equal(h.storage.objects.size, 1)
})

test('list and access expose only whitelisted metadata, never private fileID or path, and honor note visibility', async () => {
	const h = harness()
	const file = describeFile(pngBytes(500), 'share.png', 'image/png')
	const { done } = await fullUpload(h, { token: h.tokenA, file, attachmentId: 'att_public', noteId: NOTE_PUBLIC })
	assert.equal(done.ok, true)

	const listed = await h.api.listFiles({ noteId: NOTE_PUBLIC })
	assert.equal(listed.ok, true)
	assert.equal(listed.files.length, 1)
	assert.deepEqual(Object.keys(listed.files[0]).sort(), ['cloud', 'createdAt', 'id', 'kind', 'name', 'noteId', 'sha256', 'size', 'type'].sort())
	for (const forbidden of ['file_id', 'storage_path', 'cloud://', 'https://']) {
		assert.equal(JSON.stringify(listed).includes(forbidden), false, forbidden)
	}

	const access = await h.api.getFileAccess({ id: done.file.id })
	assert.equal(access.ok, true)
	assert.match(access.url, /^https:\/\//)
	assert.equal(JSON.stringify(access).includes('cloud://'), false)

	const privateList = await h.api.listFiles({ noteId: NOTE_PRIVATE })
	const otherPrivateList = await h.api.listFiles({ noteId: NOTE_PRIVATE, token: h.tokenB })
	const missingList = await h.api.listFiles({ noteId: 'missing_note' })
	for (const result of [privateList, otherPrivateList, missingList]) {
		assert.equal(result.ok, false)
		assert.equal(result.code, 'NOT_AVAILABLE')
		assert.equal(result.message, privateList.message)
	}

	const privateFile = await fullUpload(h, { token: h.tokenA, file: describeFile(jpegBytes(50), 'private.jpg', 'image/jpeg'), attachmentId: 'att_private', noteId: NOTE_PRIVATE })
	assert.equal(privateFile.done.ok, true)
	const authorAccess = await h.api.getFileAccess({ id: privateFile.done.file.id, token: h.tokenA })
	assert.equal(authorAccess.ok, true)
	assert.equal((await h.api.getFileAccess({ id: privateFile.done.file.id, token: h.tokenB })).code, 'NOT_AVAILABLE')

	h.db.tables.get('notes').get(NOTE_PUBLIC).shared = false
	const before = h.storage.calls.url.length
	assert.equal((await h.api.getFileAccess({ id: done.file.id })).code, 'NOT_AVAILABLE')
	assert.equal(h.storage.calls.url.length, before, 'no temp URL may be issued after unpublishing')
	assert.equal((await h.api.listFiles({ noteId: NOTE_PUBLIC })).code, 'NOT_AVAILABLE')
	const stillAuthor = await h.api.getFileAccess({ id: done.file.id, token: h.tokenA })
	assert.equal(stillAuthor.ok, true)
})

test('removeFile is author-only, deletes storage before metadata, and never reports false success', async () => {
	const h = harness()
	const file = describeFile(pngBytes(300), 'remove.png', 'image/png')
	const { done } = await fullUpload(h, { token: h.tokenA, file, attachmentId: 'att_remove' })
	assert.equal(done.ok, true)
	const id = done.file.id
	const fileID = [...h.storage.objects.keys()][0]

	assert.equal((await h.api.removeFile({ token: h.tokenB, id })).code, 'NOT_AVAILABLE')
	assert.equal(fileRows(h).find(row => row._id === id).status, 'ready')

	h.storage.state.failDelete = true
	const failed = await h.api.removeFile({ token: h.tokenA, id })
	assert.equal(failed.code, 'STORAGE_DELETE_FAILED')
	assert.equal(fileRows(h).find(row => row._id === id).status, 'ready')
	assert.equal(h.storage.objects.has(fileID), true)
	assert.equal((await h.api.listFiles({ noteId: NOTE_PUBLIC })).files.length, 1)

	h.storage.state.failDelete = false
	const removed = await h.api.removeFile({ token: h.tokenA, id })
	assert.equal(removed.ok, true)
	assert.equal(h.storage.objects.has(fileID), false)
	assert.equal(fileRows(h).find(row => row._id === id).status, 'removed')
	assert.equal((await h.api.listFiles({ noteId: NOTE_PUBLIC })).files.length, 0)
	assert.equal((await h.api.getFileAccess({ id })).code, 'NOT_AVAILABLE')

	const deleteCalls = h.storage.calls.delete.length
	assert.equal((await h.api.removeFile({ token: h.tokenA, id })).ok, true)
	assert.equal(h.storage.calls.delete.length, deleteCalls, 'tombstone retries must not delete twice')

	const reupload = await h.api.beginUpload(beginPayload({ token: h.tokenA, file, attachmentId: 'att_remove' }))
	assert.equal(reupload.ok, true)
	assert.notEqual(reupload.uploadId, done.file.id)
})

test('cancel only cancels the caller own unfinished session and never deletes completed files', async () => {
	const h = harness()
	const file = describeFile(pdfBytes(400), 'cancel.pdf', 'application/pdf')
	const begin = await h.api.beginUpload(beginPayload({ token: h.tokenA, file, attachmentId: 'att_cancel' }))
	assert.equal(begin.ok, true)
	const chunk = file.bytes
	assert.equal((await h.api.uploadPart({ token: h.tokenA, uploadId: begin.uploadId, index: 0, base64: chunk.toString('base64') })).ok, true)

	assert.equal((await h.api.cancelUpload({ token: h.tokenB, uploadId: begin.uploadId })).code, 'NOT_AVAILABLE')
	const canceled = await h.api.cancelUpload({ token: h.tokenA, uploadId: begin.uploadId })
	assert.equal(canceled.ok, true)
	assert.equal(partRows(h, begin.uploadId).length, 0)
	assert.equal((await h.api.completeUpload({ token: h.tokenA, uploadId: begin.uploadId })).code, 'NOT_AVAILABLE')
	assert.equal((await h.api.cancelUpload({ token: h.tokenA, uploadId: begin.uploadId })).ok, true)

	const completed = await fullUpload(h, { token: h.tokenA, file: describeFile(pngBytes(80), 'keep.png', 'image/png'), attachmentId: 'att_keep' })
	assert.equal(completed.done.ok, true)
	const completedId = completed.done.file.id
	assert.equal((await h.api.cancelUpload({ token: h.tokenA, uploadId: completed.begin.uploadId })).ok, true)
	assert.equal(fileRows(h).find(row => row._id === completedId).status, 'ready')
	assert.equal((await h.api.getFileAccess({ id: completedId })).ok, true)
})
