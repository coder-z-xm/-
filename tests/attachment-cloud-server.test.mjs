import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import crypto from 'node:crypto'
import { createRequire } from 'node:module'
import { createAttachmentCloudClient } from '../src/core/attachmentCloud.js'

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
			await state.afterUpload?.({ fileID, input })
			return { fileID, fileURL: 'https://storage.example.test/' + encodeURIComponent(input.cloudPath) }
		},
		async deleteFile(input) {
			calls.delete.push(structuredClone(input))
			if (state.deleteResult) return structuredClone(state.deleteResult)
			if (state.failDelete) return { fileList: [{ fileID: input.fileList[0], status: -1, errMsg: 'mock delete failed' }] }
			for (const fileID of input.fileList) objects.delete(fileID)
			return { fileList: input.fileList.map(fileID => ({ fileID, status: 0, errMsg: 'ok' })) }
		},
		async getTempFileURL(input) {
			calls.url.push(structuredClone(input))
			await state.beforeUrl?.(input)
			if (state.urlResult) return structuredClone(state.urlResult)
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
		// uniCloud serializes every response; crossing the same JSON boundary avoids
		// VM-realm array prototypes being mistaken for a failed business assertion.
		api: Object.fromEntries(Object.entries(context.module.exports).map(([method, fn]) => [method, async payload => JSON.parse(JSON.stringify(await fn(payload)))])),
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
	assert.deepEqual(Object.keys(listed.files[0]).sort(), ['attachmentId', 'cloud', 'createdAt', 'id', 'kind', 'name', 'noteId', 'sha256', 'size', 'type'].sort())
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

test('a poisoned hash retires its session and reservation so the same attachment can restart cleanly', async () => {
	const h = harness(), file = describeFile(pdfBytes(300), 'fixed.pdf', 'application/pdf')
	const begin = await h.api.beginUpload(beginPayload({ token: h.tokenA, file, attachmentId: 'repair_hash' }))
	const wrong = Buffer.from(file.bytes); wrong[20] ^= 0x7f
	await h.api.uploadPart({ token: h.tokenA, uploadId: begin.uploadId, index: 0, base64: wrong.toString('base64') })
	assert.equal((await h.api.completeUpload({ token: h.tokenA, uploadId: begin.uploadId })).code, 'HASH_MISMATCH')
	assert.equal(h.db.tables.get('zhixu-upload-parts').get('sess_' + begin.uploadId).status, 'canceled')
	assert.equal(partRows(h, begin.uploadId).length, 0)
	assert.equal(h.db.tables.get('zhixu-upload-parts').has('lock_' + NOTE_PUBLIC), false)
	const restarted = await fullUpload(h, { token: h.tokenA, file, attachmentId: 'repair_hash' })
	assert.equal(restarted.done.ok, true)
	assert.notEqual(restarted.begin.uploadId, begin.uploadId)
	assert.equal(h.storage.calls.upload.length, 1)
})

test('idempotency does not silently accept conflicting declared sizes or MIME types for the same bytes', async () => {
	const h = harness(), file = describeFile(pngBytes(40), 'declared.png', 'image/png')
	const input = beginPayload({ token: h.tokenA, file, attachmentId: 'metadata_consistency' })
	assert.equal((await h.api.beginUpload(input)).ok, true)
	assert.equal((await h.api.beginUpload({ ...input, size: input.size + 1 })).code, 'INVALID_PARAM')
	assert.equal((await h.api.beginUpload({ ...input, mime: 'application/pdf', name: 'declared.pdf' })).code, 'INVALID_PARAM')
})

test('completion lease excludes overlapping writes to storage and safely recovers after an expired attempt', async () => {
	const h = harness(), file = describeFile(pngBytes(100), 'lease.png', 'image/png')
	const begin = await h.api.beginUpload(beginPayload({ token: h.tokenA, file, attachmentId: 'lease_file' }))
	await h.api.uploadPart({ token: h.tokenA, uploadId: begin.uploadId, index: 0, base64: file.bytes.toString('base64') })
	let entered, release
	const reachedStorage = new Promise(resolve => { entered = resolve })
	const gate = new Promise(resolve => { release = resolve })
	let first = true
	h.storage.state.afterUpload = async () => { if (first) { first = false; entered(); await gate } }
	const oldAttempt = h.api.completeUpload({ token: h.tokenA, uploadId: begin.uploadId })
	await reachedStorage
	assert.equal((await h.api.completeUpload({ token: h.tokenA, uploadId: begin.uploadId })).code, 'UPLOAD_IN_PROGRESS')
	assert.equal(h.storage.calls.upload.length, 1, 'an active lease permits only one storage write')
	h.db.tables.get('zhixu-upload-parts').get('sess_' + begin.uploadId).completion_expires_at = new Date(Date.now() - 1)
	const successor = await h.api.completeUpload({ token: h.tokenA, uploadId: begin.uploadId })
	assert.equal(successor.ok, true)
	release()
	assert.equal((await oldAttempt).code, 'NOT_AVAILABLE')
	assert.equal(h.storage.objects.size, 1, 'stale cleanup must remove only its own object')
	assert.equal(fileRows(h).length, 1)
	const canonical = fileRows(h)[0]
	assert.ok(h.storage.objects.has(canonical.file_id), 'the winning object must survive stale completion cleanup')
	assert.equal((await h.api.getFileAccess({ id: successor.file.id })).ok, true)
})

test('note quota includes the open session reservation and cannot be bypassed by concurrent begins', async () => {
	const ready = [1, 2].map(index => ({ _id: `existing_${index}`, owner_id: UID_A, note_id: NOTE_PUBLIC, attachment_id: `old_${index}`, status: 'ready', size: 1572864 }))
	const h = harness({ seed: { 'zhixu-files': ready } })
	const large = describeFile(Buffer.alloc(2 * 1024 * 1024), 'too-big.pdf', 'application/pdf')
	assert.equal((await h.api.beginUpload(beginPayload({ token: h.tokenA, file: large, attachmentId: 'large' }))).code, 'NOTE_QUOTA_EXCEEDED')
	const remaining = describeFile(pdfBytes(400), 'reserve.pdf', 'application/pdf')
	const attempts = await Promise.all([1, 2].map(index => h.api.beginUpload(beginPayload({ token: h.tokenA, file: remaining, attachmentId: `parallel_${index}` }))))
	assert.equal(attempts.filter(result => result.ok).length, 1)
	const lock = h.db.tables.get('zhixu-upload-parts').get('lock_' + NOTE_PUBLIC)
	assert.equal(lock.reserved_size, remaining.size)
	assert.ok(ready.reduce((sum, item) => sum + item.size, 0) + lock.reserved_size <= 4 * 1024 * 1024)
	assert.equal((await h.api.cancelUpload({ token: h.tokenA, uploadId: lock.upload_id })).ok, true)
	assert.equal((await h.api.beginUpload(beginPayload({ token: h.tokenA, file: remaining, attachmentId: 'after_cancel' }))).ok, true)
})

test('private attachment reader/commenter grants allow reads, never writes, and revocation during URL signing is enforced', async () => {
	for (const role of ['reader', 'commenter']) {
		const grantId = 'g_' + crypto.createHash('sha256').update(NOTE_PRIVATE + '\0' + UID_B).digest('hex').slice(0, 40)
		const h = harness({ seed: { 'zhixu-note-grants': [{ _id: grantId, note_id: NOTE_PRIVATE, owner_id: UID_A, grantee_id: UID_B, role }] } })
		const file = describeFile(pngBytes(70), 'granted.png', 'image/png')
		const { done } = await fullUpload(h, { token: h.tokenA, noteId: NOTE_PRIVATE, attachmentId: 'granted_file', file })
		assert.equal(done.ok, true)
		assert.equal(done.file.attachmentId, 'granted_file')
		assert.equal((await h.api.listFiles({ token: h.tokenB, noteId: NOTE_PRIVATE })).files[0].attachmentId, 'granted_file')
		assert.equal((await h.api.getFileAccess({ token: h.tokenB, id: done.file.id })).ok, true)
		assert.equal((await h.api.beginUpload(beginPayload({ token: h.tokenB, noteId: NOTE_PRIVATE, attachmentId: 'reader_write', file }))).code, 'NOT_AVAILABLE')
		assert.equal((await h.api.removeFile({ token: h.tokenB, id: done.file.id })).code, 'NOT_AVAILABLE')
		h.storage.state.beforeUrl = () => { h.db.tables.get('zhixu-note-grants').get(grantId).role = 'none' }
		assert.equal((await h.api.getFileAccess({ token: h.tokenB, id: done.file.id })).code, 'NOT_AVAILABLE')
		const before = h.storage.calls.url.length
		assert.equal((await h.api.getFileAccess({ token: h.tokenB, id: done.file.id })).code, 'NOT_AVAILABLE')
		assert.equal(h.storage.calls.url.length, before, 'already revoked grants must not even request a URL')
	}
})

test('unpublishing during URL signing returns no URL and removed accounts cannot read private attachments', async () => {
	const h = harness(), file = describeFile(pdfBytes(100), 'revoke.pdf', 'application/pdf')
	const { done } = await fullUpload(h, { token: h.tokenA, file, attachmentId: 'revoke_file' })
	h.storage.state.beforeUrl = () => { h.db.tables.get('notes').get(NOTE_PUBLIC).shared = false }
	const revoked = await h.api.getFileAccess({ id: done.file.id })
	assert.equal(revoked.code, 'NOT_AVAILABLE')
	assert.equal(Object.hasOwn(revoked, 'url'), false)
	h.storage.state.beforeUrl = null
	h.db.tables.get('zhixu-users').delete(UID_A)
	assert.equal((await h.api.getFileAccess({ token: h.tokenA, id: done.file.id })).code, 'NOT_AVAILABLE')
})

test('current note ownership is checked for deletion, and an unrelated delete result cannot fabricate success', async () => {
	const h = harness(), file = describeFile(jpegBytes(40), 'owner.jpg', 'image/jpeg')
	const { done } = await fullUpload(h, { token: h.tokenA, file, attachmentId: 'owner_file' })
	h.db.tables.get('notes').get(NOTE_PUBLIC).owner_id = UID_B
	assert.equal((await h.api.removeFile({ token: h.tokenA, id: done.file.id })).code, 'NOT_AVAILABLE')
	assert.equal(h.storage.calls.delete.length, 0)
	h.db.tables.get('notes').get(NOTE_PUBLIC).owner_id = UID_A
	h.storage.state.deleteResult = { fileList: [{ fileID: 'cloud://an-unrelated-object', status: 0 }] }
	assert.equal((await h.api.removeFile({ token: h.tokenA, id: done.file.id })).code, 'STORAGE_DELETE_FAILED')
	assert.equal(fileRows(h)[0].status, 'ready')
})

test('URL SDK results must match the requested object and report success, not just contain an HTTPS URL', async () => {
	const h = harness(), file = describeFile(pngBytes(20), 'sdk.png', 'image/png')
	const { done } = await fullUpload(h, { token: h.tokenA, file, attachmentId: 'sdk_file' })
	h.storage.state.urlResult = { fileList: [{ fileID: 'cloud://unrelated', status: 0, tempFileURL: 'https://files.example.test/unrelated' }] }
	assert.equal((await h.api.getFileAccess({ id: done.file.id })).code, 'STORAGE_URL_FAILED')
	h.storage.state.urlResult = { fileList: [{ fileID: fileRows(h)[0].file_id, status: -1, tempFileURL: 'https://files.example.test/error' }] }
	assert.equal((await h.api.getFileAccess({ id: done.file.id })).code, 'STORAGE_URL_FAILED')
})

test('failed orphan-object deletion leaves an owner-scoped cleanup record and later retry removes it', async () => {
	const h = harness(), file = describeFile(pngBytes(20), 'cleanup.png', 'image/png')
	const orphan = 'cloud://mock-private/abandoned-upload'
	h.storage.objects.set(orphan, Buffer.from('private orphan bytes'))
	const rows = h.db.tables.get('zhixu-upload-parts')
	rows.set('cleanup_pending', { _id: 'cleanup_pending', kind: 'cleanup', owner_id: UID_A, note_id: NOTE_PUBLIC,
		upload_id: 'up_' + 'f'.repeat(48), staged_file_id: orphan, expires_at: new Date(Date.now() - 1) })
	h.storage.state.failDelete = true
	const first = await h.api.beginUpload(beginPayload({ token: h.tokenA, file, attachmentId: 'cleanup_first' }))
	assert.equal(first.ok, true)
	assert.ok(rows.has('cleanup_pending'))
	assert.ok(h.storage.objects.has(orphan))
	await h.api.cancelUpload({ token: h.tokenA, uploadId: first.uploadId })
	h.storage.state.failDelete = false
	assert.equal((await h.api.beginUpload(beginPayload({ token: h.tokenA, file, attachmentId: 'cleanup_second' }))).ok, true)
	assert.equal(rows.has('cleanup_pending'), false)
	assert.equal(h.storage.objects.has(orphan), false)
})

test('expired staged sessions/parts/locks are reclaimed per owner, while completed private files survive', async () => {
	const h = harness(), file = describeFile(pdfBytes(50), 'expire.pdf', 'application/pdf')
	const completed = await fullUpload(h, { token: h.tokenA, file, attachmentId: 'keep_completed' })
	const pending = await h.api.beginUpload(beginPayload({ token: h.tokenA, file, attachmentId: 'expire_pending' }))
	await h.api.uploadPart({ token: h.tokenA, uploadId: pending.uploadId, index: 0, base64: file.bytes.toString('base64') })
	const rows = h.db.tables.get('zhixu-upload-parts'), past = new Date(Date.now() - 1000)
	for (const row of rows.values()) row.expires_at = past
	rows.set('foreign_expired', { _id: 'foreign_expired', kind: 'part', upload_id: 'up_' + 'b'.repeat(48), owner_id: UID_B, expires_at: past })
	const restarted = await h.api.beginUpload(beginPayload({ token: h.tokenA, file, attachmentId: 'after_expiry' }))
	assert.equal(restarted.ok, true)
	assert.equal(partRows(h, pending.uploadId).length, 0)
	assert.equal(rows.has('sess_' + pending.uploadId), false)
	assert.equal(rows.has('foreign_expired'), true, 'one user cannot erase another user\'s staged data')
	assert.equal(fileRows(h).find(row => row._id === completed.done.file.id).status, 'ready')
	assert.equal(h.storage.objects.size, 1)
})

test('actual client and server resume a lost response with the same protocol, then enforce private grants and deletion', async () => {
	const h = harness(), file = describeFile(pdfBytes(PART_SIZE * 2 + 21), 'end-to-end.pdf', 'application/pdf')
	let session = { token: h.tokenA, user: { uid: UID_A } }, loseResponse = true
	const records = new Map(), partCalls = []
	const bridge = { ...h.api, async uploadPart(payload) {
		partCalls.push(payload.index)
		const result = await h.api.uploadPart(payload)
		if (payload.index === 0 && loseResponse) { loseResponse = false; throw Error('response lost after server commit') }
		return result
	} }
	const deps = { readSession: () => session, getObject: () => bridge, getMeta: async key => records.get(key), setMeta: async (key, value) => records.set(key, structuredClone(value)) }
	const local = { id: 'local_e2e', name: file.name, type: file.mime, size: file.size, dataUrl: `data:${file.mime};base64,${file.bytes.toString('base64')}` }
	const original = local.dataUrl
	await assert.rejects(createAttachmentCloudClient(deps).uploadNoteAttachment(NOTE_PRIVATE, local), error => error.code === 'NETWORK_ERROR')
	const before = partCalls.length
	const client = createAttachmentCloudClient(deps)
	const remote = await client.uploadNoteAttachment(NOTE_PRIVATE, local)
	assert.deepEqual(partCalls.slice(before), [1, 2])
	assert.equal(remote.sha256, file.sha256)
	assert.equal(remote.attachmentId, local.id)
	assert.equal(local.dataUrl, original)
	assert.equal(h.storage.objects.size, 1)
	assert.ok([...h.storage.objects.values()][0].equals(file.bytes))
	session = null
	await assert.rejects(client.listCloudAttachments(NOTE_PRIVATE), error => error.code === 'NOT_AVAILABLE')
	session = { token: h.tokenA, user: { uid: UID_A } }
	assert.equal((await client.listCloudAttachments(NOTE_PRIVATE))[0].attachmentId, local.id)
	assert.match((await client.getCloudAttachmentAccess(remote.id)).url, /^https:\/\//)
	assert.equal(await client.removeCloudAttachment(remote.id), true)
	assert.equal(h.storage.objects.size, 0)
	assert.deepEqual(await client.listCloudAttachments(NOTE_PRIVATE), [])
})

test('actual client cannot bypass the private-storage deployment readiness gate', async () => {
	const h = harness({ ready: false }), file = describeFile(pdfBytes(40), 'not-ready.pdf', 'application/pdf')
	const client = createAttachmentCloudClient({ readSession: () => ({ token: h.tokenA, user: { uid: UID_A } }), getObject: () => h.api, getMeta: async () => null, setMeta: async () => {} })
	const local = { id: 'not_ready_file', name: file.name, type: file.mime, dataUrl: `data:${file.mime};base64,${file.bytes.toString('base64')}` }
	await assert.rejects(client.uploadNoteAttachment(NOTE_PUBLIC, local), error => error.code === 'STORAGE_NOT_CONFIGURED')
	assert.ok(local.dataUrl)
	assert.equal(h.storage.calls.upload.length, 0)
})

test('P52 actual client cancellation waits for delayed server begin and releases the real note reservation', async () => {
	const h = harness(), file = describeFile(pdfBytes(80), 'pending-begin.pdf', 'application/pdf')
	const records = new Map(), calls = []
	let reachedBegin, releaseBegin
	const reached = new Promise(resolve => { reachedBegin = resolve })
	const gate = new Promise(resolve => { releaseBegin = resolve })
	const bridge = { ...h.api,
		async beginUpload(payload) {
			calls.push({ method: 'beginUpload', ...payload })
			const result = await h.api.beginUpload(payload)
			reachedBegin(result)
			await gate
			return result
		},
		async cancelUpload(payload) { calls.push({ method: 'cancelUpload', ...payload }); return h.api.cancelUpload(payload) }
	}
	const dependencies = {
		readSession: () => ({ token: h.tokenA, user: { uid: UID_A } }), getObject: () => bridge,
		getMeta: async key => records.has(key) ? structuredClone(records.get(key)) : null,
		setMeta: async (key, value) => records.set(key, structuredClone(value))
	}
	const client = createAttachmentCloudClient(dependencies)
	const local = { id: 'p52_pending_begin', name: file.name, type: file.mime, size: file.size, dataUrl: `data:${file.mime};base64,${file.bytes.toString('base64')}` }
	const upload = client.uploadNoteAttachment(NOTE_PRIVATE, local).then(() => null, error => error)
	const begin = await reached
	assert.equal(begin.ok, true)
	const rows = h.db.tables.get('zhixu-upload-parts')
	assert.equal(rows.get('lock_' + NOTE_PRIVATE).upload_id, begin.uploadId)
	assert.equal([...records.values()][0].beginAttempted, true, 'recovery metadata must be durable before begin reaches the server')
	let cancelSettled = false
	const cancel = client.cancelNoteAttachmentUpload(NOTE_PRIVATE, local.id).then(result => { cancelSettled = true; return result })
	await new Promise(resolve => setImmediate(resolve))
	assert.equal(cancelSettled, false)
	assert.equal(rows.has('lock_' + NOTE_PRIVATE), true)
	releaseBegin()
	assert.equal(await cancel, true)
	assert.equal((await upload).code, 'UPLOAD_PAUSED')
	assert.equal(rows.has('lock_' + NOTE_PRIVATE), false)
	assert.equal(rows.get('sess_' + begin.uploadId).status, 'canceled')
	assert.equal(partRows(h, begin.uploadId).length, 0)
	assert.equal(h.storage.objects.size, 0)
	assert.equal(calls.filter(call => call.method === 'cancelUpload').length, 1)
	const next = await h.api.beginUpload(beginPayload({ token: h.tokenA, noteId: NOTE_PRIVATE, attachmentId: 'p52_next_attachment', file }))
	assert.equal(next.ok, true, 'a different attachment on this note must no longer be blocked')
	assert.equal(await client.cancelNoteAttachmentUpload(NOTE_PRIVATE, local.id), true, 'terminal cancel is idempotent even while another attachment holds the note lock')
	assert.equal(rows.get('lock_' + NOTE_PRIVATE).upload_id, next.uploadId)
	assert.equal(calls.filter(call => call.method === 'beginUpload').length, 1)
})

test('P52 a restarted actual client recovers a lost begin response and releases the original server lock', async () => {
	const h = harness(), file = describeFile(pngBytes(60), 'lost-begin.png', 'image/png')
	const records = new Map(), receivedIds = []
	let loseResponse = true, cancelCalls = 0
	const bridge = { ...h.api,
		async beginUpload(payload) {
			const result = await h.api.beginUpload(payload)
			receivedIds.push(result.uploadId)
			if (loseResponse) { loseResponse = false; throw Error('begin response lost after the real server committed its reservation') }
			return result
		},
		async cancelUpload(payload) { cancelCalls += 1; return h.api.cancelUpload(payload) }
	}
	const dependencies = {
		readSession: () => ({ token: h.tokenA, user: { uid: UID_A } }), getObject: () => bridge,
		getMeta: async key => records.has(key) ? structuredClone(records.get(key)) : null,
		setMeta: async (key, value) => records.set(key, structuredClone(value))
	}
	const local = { id: 'p52_lost_begin', name: file.name, type: file.mime, size: file.size, dataUrl: `data:${file.mime};base64,${file.bytes.toString('base64')}` }
	await assert.rejects(createAttachmentCloudClient(dependencies).uploadNoteAttachment(NOTE_PUBLIC, local), error => error.code === 'NETWORK_ERROR')
	const rows = h.db.tables.get('zhixu-upload-parts'), firstId = receivedIds[0]
	assert.equal(rows.get('lock_' + NOTE_PUBLIC).upload_id, firstId)
	assert.equal([...records.values()][0].uploadId, '')
	assert.equal(JSON.stringify([...records.values()]).includes(h.tokenA), false)
	const restarted = createAttachmentCloudClient(dependencies)
	assert.equal(await restarted.cancelNoteAttachmentUpload(NOTE_PUBLIC, local.id), true)
	assert.deepEqual(receivedIds, [firstId, firstId], 'idempotent recovery must recover the original reservation, not create another upload')
	assert.equal(cancelCalls, 1)
	assert.equal(rows.has('lock_' + NOTE_PUBLIC), false)
	assert.equal(rows.get('sess_' + firstId).status, 'canceled')
	assert.equal([...records.values()][0].status, 'cancelled')
	const next = await h.api.beginUpload(beginPayload({ token: h.tokenA, noteId: NOTE_PUBLIC, attachmentId: 'p52_after_recovery', file }))
	assert.equal(next.ok, true)
	assert.equal(fileRows(h).length, 0)
	assert.equal(h.storage.objects.size, 0)
})

test('P52 cancelling after actual server completion cannot delete the finished private object or metadata', async () => {
	const h = harness(), file = describeFile(pdfBytes(90), 'finished.pdf', 'application/pdf')
	const records = new Map()
	let reachedCompletion, releaseCompletion
	const completed = new Promise(resolve => { reachedCompletion = resolve })
	const gate = new Promise(resolve => { releaseCompletion = resolve })
	const bridge = { ...h.api, async completeUpload(payload) {
		const result = await h.api.completeUpload(payload)
		reachedCompletion(result)
		await gate
		return result
	} }
	const client = createAttachmentCloudClient({
		readSession: () => ({ token: h.tokenA, user: { uid: UID_A } }), getObject: () => bridge,
		getMeta: async key => records.has(key) ? structuredClone(records.get(key)) : null,
		setMeta: async (key, value) => records.set(key, structuredClone(value))
	})
	const local = { id: 'p52_finished', name: file.name, type: file.mime, size: file.size, dataUrl: `data:${file.mime};base64,${file.bytes.toString('base64')}` }
	const upload = client.uploadNoteAttachment(NOTE_PRIVATE, local).then(() => null, error => error)
	const done = await completed
	assert.equal(done.ok, true)
	assert.equal(h.storage.objects.size, 1)
	assert.equal(await client.cancelNoteAttachmentUpload(NOTE_PRIVATE, local.id), true)
	assert.equal(fileRows(h).find(row => row._id === done.file.id).status, 'ready')
	assert.equal(h.storage.objects.size, 1)
	assert.equal(h.storage.calls.delete.length, 0, 'cancelUpload must never call deleteFile on a committed object')
	releaseCompletion()
	assert.equal((await upload).code, 'UPLOAD_PAUSED')
	assert.equal((await client.listCloudAttachments(NOTE_PRIVATE))[0].id, done.file.id)
	assert.match((await client.getCloudAttachmentAccess(done.file.id)).url, /^https:\/\//)
	assert.equal(await client.cancelNoteAttachmentUpload(NOTE_PRIVATE, local.id), true)
	assert.equal(h.storage.objects.size, 1)
	assert.ok([...h.storage.objects.values()][0].equals(file.bytes))
})
