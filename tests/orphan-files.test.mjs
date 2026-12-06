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
	const faults = { failPartRemoval: false, partRemovalCalls: 0, docReads: [] }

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
					if (name === 'zhixu-upload-parts' && filter.kind === 'part') {
						faults.partRemovalCalls += 1
						if (faults.failPartRemoval) throw Error('injected parts remove failure')
					}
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
						async get() { faults.docReads.push({ collection: name, id }); return { data: rows.has(id) ? [structuredClone(rows.get(id))] : [] } },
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

	return { collection, tables, faults }
}

function createMockStorage() {
	const objects = new Map()
	const calls = { upload: [], delete: [], url: [] }
	const state = { failUpload: false, failDelete: false, failUrl: false, failDeleteFor: new Set(), beforeDelete: null, deleteResult: null }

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
			if (state.beforeDelete) await state.beforeDelete(input)
			if (state.deleteResult) return structuredClone(state.deleteResult)
			if (state.failDelete || state.failDeleteFor.has(input.fileList[0])) {
				return { fileList: [{ fileID: input.fileList[0], status: -1, errMsg: 'mock delete failed' }] }
			}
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


// --- helpers for orphan cleanup tests ---------------------------------------

function deleteNote(h, noteId = NOTE_PUBLIC) {
	h.db.tables.get('notes').delete(noteId)
}

function fileRow(h, id) {
	return h.db.tables.get('zhixu-files').get(id)
}

function uploadRows(h) {
	return [...h.db.tables.get('zhixu-upload-parts').values()]
}

function seedFile(h, { id, owner = UID_A, note = NOTE_PUBLIC, status = 'ready', fileID, size = 10 }) {
	h.db.tables.get('zhixu-files').set(id, {
		_id: id, owner_id: owner, note_id: note, attachment_id: 'seed_' + id, name: 'seed.png',
		type: 'image/png', ext: 'png', kind: 'image', size, sha256: 'a'.repeat(64),
		file_id: fileID, storage_path: 'zhixu-private/' + owner + '/' + note + '/' + id + '.png',
		status, created_at: new Date(), updated_at: new Date()
	})
	if (fileID) h.storage.objects.set(fileID, Buffer.from('seed bytes ' + id))
}

function seedSession(h, {
	id, uploadId, owner = UID_A, note = NOTE_PUBLIC, status = 'open',
	staged = '', fileId = '', completionExpiresAt = null, updatedAt = new Date(),
	expiresAt = new Date(Date.now() + 600000)
}) {
	h.db.tables.get('zhixu-upload-parts').set(id, {
		_id: id, kind: 'session', upload_id: uploadId, owner_id: owner, note_id: note,
		attachment_id: 'seed_' + uploadId, status, staged_file_id: staged, file_id: fileId,
		completion_token: status === 'completing' ? 'tok_' + uploadId.slice(-6) : '',
		completion_expires_at: completionExpiresAt, updated_at: updatedAt, expires_at: expiresAt
	})
	if (staged) h.storage.objects.set(staged, Buffer.from('staged bytes ' + uploadId))
}

function seedLock(h, { uploadId, owner = UID_A, note = NOTE_PUBLIC }) {
	h.db.tables.get('zhixu-upload-parts').set('lock_' + note, {
		_id: 'lock_' + note, kind: 'lock', note_id: note, owner_id: owner,
		upload_id: uploadId, reserved_size: 1024, created_at: new Date(),
		expires_at: new Date(Date.now() + 600000)
	})
}

function seedPart(h, { uploadId, owner = UID_A, index = 0 }) {
	h.db.tables.get('zhixu-upload-parts').set('part_' + uploadId + '_' + String(index).padStart(3, '0'), {
		_id: 'part_' + uploadId + '_' + String(index).padStart(3, '0'), kind: 'part', upload_id: uploadId,
		owner_id: owner, index, size: 10, part_sha256: 'b'.repeat(64),
		data: Buffer.from('x'.repeat(10)).toString('base64'),
		created_at: new Date(), expires_at: new Date(Date.now() + 600000)
	})
}

// --- purgeDeletedNoteFiles --------------------------------------------------

test('purge refuses missing deployment/auth, invalid input and own live notes; foreign live notes are safe no-ops', async () => {
	const disabled = harness({ ready: false })
	const gated = await disabled.api.purgeDeletedNoteFiles({ token: disabled.tokenA, noteId: NOTE_PUBLIC })
	assert.equal(gated.ok, false)
	assert.equal(gated.code, 'STORAGE_NOT_CONFIGURED')
	assert.equal(disabled.storage.calls.delete.length, 0)

	const h = harness()
	seedFile(h, { id: 'f_' + 'a'.repeat(32), fileID: 'cloud://mock-private/owned-by-live-note' })

	assert.equal((await h.api.purgeDeletedNoteFiles({ noteId: NOTE_PUBLIC })).code, 'TOKEN_INVALID')
	assert.equal((await h.api.purgeDeletedNoteFiles({ token: h.tokenA, noteId: 'bad id!' })).code, 'INVALID_PARAM')
	assert.equal((await h.api.purgeDeletedNoteFiles({ token: h.tokenA, noteId: NOTE_PUBLIC, limit: 0 })).code, 'INVALID_PARAM')
	assert.equal((await h.api.purgeDeletedNoteFiles({ token: h.tokenA, noteId: NOTE_PUBLIC, limit: 101 })).code, 'INVALID_PARAM')
	assert.equal((await h.api.purgeDeletedNoteFiles({ token: h.tokenA, noteId: NOTE_PUBLIC, limit: 1.5 })).code, 'INVALID_PARAM')

	// Owners may not purge a live note. Unrelated accounts get the same zero
	// statistics as a nonexistent empty target, without revealing private existence.
	assert.equal((await h.api.purgeDeletedNoteFiles({ token: h.tokenA, noteId: NOTE_PUBLIC })).code, 'NOT_AVAILABLE')
	assert.equal((await h.api.purgeDeletedNoteFiles({ token: h.tokenB, noteId: NOTE_PUBLIC })).filesRemoved, 0)
	assert.equal((await h.api.purgeDeletedNoteFiles({ token: h.tokenB, noteId: NOTE_PRIVATE })).aborted, false)
	assert.equal(h.storage.calls.delete.length, 0)
	assert.equal(fileRow(h, 'f_' + 'a'.repeat(32)).status, 'ready')
	assert.ok(h.storage.objects.has('cloud://mock-private/owned-by-live-note'))
})

test('purge only cleans the caller own note-scoped data, never leaks ids/paths, and is idempotent', async () => {
	const h = harness()
	seedFile(h, { id: 'f_' + '1'.repeat(32), owner: UID_A, fileID: 'cloud://mock-private/a-owned' })
	seedFile(h, { id: 'f_' + '2'.repeat(32), owner: UID_B, fileID: 'cloud://mock-private/b-owned' })
	deleteNote(h)

	const first = await h.api.purgeDeletedNoteFiles({ token: h.tokenA, noteId: NOTE_PUBLIC })
	assert.equal(first.ok, true)
	assert.equal(first.aborted, false)
	assert.equal(first.filesRemoved, 1)
	assert.equal(first.sessionsRemoved, 0)
	assert.equal(first.pending, 0)
	assert.equal(first.hasMore, false)
	assert.equal(fileRow(h, 'f_' + '1'.repeat(32)).status, 'removed')
	assert.equal(h.storage.objects.has('cloud://mock-private/a-owned'), false)
	assert.equal(fileRow(h, 'f_' + '2'.repeat(32)).status, 'ready', 'another account data must not be touched')
	assert.equal(h.storage.objects.has('cloud://mock-private/b-owned'), true)

	// No storage fileID, path or cloud:// URL may appear in the response.
	const serialized = JSON.stringify(first)
	for (const forbidden of ['file_id', 'storage_path', 'cloud://', 'f_' + '1'.repeat(32)]) {
		assert.equal(serialized.includes(forbidden), false, forbidden)
	}

	const deletes = h.storage.calls.delete.length
	const again = await h.api.purgeDeletedNoteFiles({ token: h.tokenA, noteId: NOTE_PUBLIC })
	assert.equal(again.ok, true)
	assert.equal(again.filesRemoved, 0)
	assert.equal(again.pending, 0)
	assert.equal(again.hasMore, false)
	assert.equal(h.storage.calls.delete.length, deletes, 'a second purge must not repeat a confirmed delete')

	const b = await h.api.purgeDeletedNoteFiles({ token: h.tokenB, noteId: NOTE_PUBLIC })
	assert.equal(b.ok, true)
	assert.equal(b.filesRemoved, 1)
	assert.equal(fileRow(h, 'f_' + '2'.repeat(32)).status, 'removed')
	assert.equal(h.storage.objects.size, 0)
})

test('purge paginates without skipping pages and converges across repeated calls', async () => {
	const h = harness()
	for (let index = 0; index < 5; index += 1) {
		seedFile(h, { id: 'f_' + String(index).repeat(32), fileID: 'cloud://mock-private/page-' + index })
	}
	deleteNote(h)

	const first = await h.api.purgeDeletedNoteFiles({ token: h.tokenA, noteId: NOTE_PUBLIC, limit: 2 })
	assert.equal(first.filesRemoved, 2)
	assert.equal(first.hasMore, true)
	const second = await h.api.purgeDeletedNoteFiles({ token: h.tokenA, noteId: NOTE_PUBLIC, limit: 2 })
	assert.equal(second.filesRemoved, 2)
	assert.equal(second.hasMore, true)
	const third = await h.api.purgeDeletedNoteFiles({ token: h.tokenA, noteId: NOTE_PUBLIC, limit: 2 })
	assert.equal(third.filesRemoved, 1)
	assert.equal(third.hasMore, false)
	const fourth = await h.api.purgeDeletedNoteFiles({ token: h.tokenA, noteId: NOTE_PUBLIC, limit: 2 })
	assert.equal(fourth.filesRemoved, 0)
	assert.equal(fourth.hasMore, false)

	const remaining = [...h.db.tables.get('zhixu-files').values()].filter(row => row.status === 'ready')
	assert.equal(remaining.length, 0)
	assert.equal(h.storage.objects.size, 0)
})

test('cleaned ready files require a matching storage-delete success, otherwise they stay retryable', async () => {
	const h = harness()
	const target = 'cloud://mock-private/mismatch-target'
	seedFile(h, { id: 'f_' + '3'.repeat(32), fileID: target })
	deleteNote(h)

	h.storage.state.deleteResult = { fileList: [{ fileID: 'cloud://unrelated-object', status: 0 }] }
	const mismatch = await h.api.purgeDeletedNoteFiles({ token: h.tokenA, noteId: NOTE_PUBLIC })
	assert.equal(mismatch.ok, true)
	assert.equal(mismatch.filesRemoved, 0)
	assert.equal(mismatch.pending, 1)
	assert.equal(fileRow(h, 'f_' + '3'.repeat(32)).status, 'ready')
	assert.ok(h.storage.objects.has(target), 'an unrelated SDK result must not fabricate success')

	h.storage.state.deleteResult = null
	h.storage.state.failDeleteFor = new Set([target])
	const failed = await h.api.purgeDeletedNoteFiles({ token: h.tokenA, noteId: NOTE_PUBLIC })
	assert.equal(failed.filesRemoved, 0)
	assert.equal(failed.pending, 1)
	assert.equal(fileRow(h, 'f_' + '3'.repeat(32)).status, 'ready')

	h.storage.state.failDeleteFor.clear()
	const retried = await h.api.purgeDeletedNoteFiles({ token: h.tokenA, noteId: NOTE_PUBLIC })
	assert.equal(retried.filesRemoved, 1)
	assert.equal(fileRow(h, 'f_' + '3'.repeat(32)).status, 'removed')
	assert.equal(h.storage.objects.has(target), false)
})

test('open uploads release their real parts and owner lock after the note is gone', async () => {
	const h = harness()
	const file = describeFile(pdfBytes(200000), 'open.pdf', 'application/pdf')
	assert.equal(file.partCount, 2)
	const begin = await h.api.beginUpload(beginPayload({ token: h.tokenA, file, attachmentId: 'open_session' }))
	assert.equal(begin.ok, true)
	assert.equal((await h.api.uploadPart({ token: h.tokenA, uploadId: begin.uploadId, index: 0, base64: file.bytes.subarray(0, PART_SIZE).toString('base64') })).ok, true)
	assert.ok(h.db.tables.get('zhixu-upload-parts').has('lock_' + NOTE_PUBLIC))
	assert.equal(partRows(h, begin.uploadId).length, 1)

	deleteNote(h)
	const result = await h.api.purgeDeletedNoteFiles({ token: h.tokenA, noteId: NOTE_PUBLIC })
	assert.equal(result.ok, true)
	assert.equal(result.sessionsRemoved, 1)
	assert.equal(result.partsRemoved, 1)
	assert.equal(result.locksRemoved, 1)
	assert.equal(result.filesRemoved, 0)
	assert.equal(h.db.tables.get('zhixu-upload-parts').has('sess_' + begin.uploadId), false)
	assert.equal(h.db.tables.get('zhixu-upload-parts').has('lock_' + NOTE_PUBLIC), false)
	assert.equal(partRows(h, begin.uploadId).length, 0)
	assert.equal(h.storage.objects.size, 0)

	const again = await h.api.purgeDeletedNoteFiles({ token: h.tokenA, noteId: NOTE_PUBLIC })
	assert.equal(again.sessionsRemoved, 0)
	assert.equal(again.partsRemoved, 0)
	assert.equal(again.locksRemoved, 0)
})

test('completed sessions delete their ready storage object before removing metadata', async () => {
	const h = harness()
	const file = describeFile(pngBytes(120), 'done.png', 'image/png')
	const { begin, done } = await fullUpload(h, { token: h.tokenA, file, attachmentId: 'completed_file' })
	assert.equal(done.ok, true)
	assert.equal(h.storage.objects.size, 1)
	assert.equal(h.db.tables.get('zhixu-upload-parts').get('sess_' + begin.uploadId).status, 'completed')

	deleteNote(h)
	const result = await h.api.purgeDeletedNoteFiles({ token: h.tokenA, noteId: NOTE_PUBLIC })
	assert.equal(result.ok, true)
	assert.equal(result.filesRemoved, 1)
	assert.equal(result.sessionsRemoved, 1)
	assert.equal(fileRow(h, done.file.id).status, 'removed')
	assert.equal(h.db.tables.get('zhixu-upload-parts').has('sess_' + begin.uploadId), false)
	assert.equal(h.storage.objects.size, 0)
	assert.equal(h.storage.calls.delete.length, 1)

	const again = await h.api.purgeDeletedNoteFiles({ token: h.tokenA, noteId: NOTE_PUBLIC })
	assert.equal(again.filesRemoved, 0)
	assert.equal(again.sessionsRemoved, 0)
})

test('an active completing lease is protected, other accounts/new locks are untouched, and expiry converges', async () => {
	const h = harness()
	const uploadA = 'up_' + 'a'.repeat(48)
	const sidA = 'sess_' + uploadA
	const stagedA = 'cloud://mock-private/staged-active-a'
	seedSession(h, {
		id: sidA, uploadId: uploadA, status: 'completing', staged: stagedA,
		completionExpiresAt: new Date(Date.now() + 60000)
	})
	seedPart(h, { uploadId: uploadA, owner: UID_A, index: 0 })
	seedLock(h, { uploadId: uploadA, owner: UID_A, note: NOTE_PUBLIC })

	// Another account's completing session on the same deleted note, and a live-note lock, must survive.
	const uploadB = 'up_' + 'b'.repeat(48)
	const stagedB = 'cloud://mock-private/staged-active-b'
	seedSession(h, {
		id: 'sess_' + uploadB, uploadId: uploadB, owner: UID_B, status: 'completing', staged: stagedB,
		completionExpiresAt: new Date(Date.now() + 60000)
	})
	const uploadLive = 'up_' + 'c'.repeat(48)
	seedLock(h, { uploadId: uploadLive, owner: UID_A, note: NOTE_PRIVATE })

	deleteNote(h)
	const protectedRun = await h.api.purgeDeletedNoteFiles({ token: h.tokenA, noteId: NOTE_PUBLIC })
	assert.equal(protectedRun.ok, true)
	assert.equal(protectedRun.sessionsRemoved, 0)
	assert.ok(protectedRun.pending >= 1, 'an active completing lease must be reported as pending')
	assert.equal(h.db.tables.get('zhixu-upload-parts').has(sidA), true)
	assert.equal(h.db.tables.get('zhixu-upload-parts').has('lock_' + NOTE_PUBLIC), true)
	assert.ok(h.storage.objects.has(stagedA), 'an active completing object must never be deleted')
	assert.equal(partRows(h, uploadA).length, 1)
	assert.equal(h.db.tables.get('zhixu-upload-parts').has('sess_' + uploadB), true)
	assert.ok(h.storage.objects.has(stagedB))
	assert.equal(h.db.tables.get('zhixu-upload-parts').has('lock_' + NOTE_PRIVATE), true)

	// Expire the completing lease; the next pass takes over cleanly.
	h.db.tables.get('zhixu-upload-parts').get(sidA).completion_expires_at = new Date(Date.now() - 1)
	const converged = await h.api.purgeDeletedNoteFiles({ token: h.tokenA, noteId: NOTE_PUBLIC })
	assert.equal(converged.ok, true)
	assert.equal(converged.sessionsRemoved, 1)
	assert.equal(converged.partsRemoved, 1)
	assert.equal(converged.locksRemoved, 1)
	assert.equal(h.db.tables.get('zhixu-upload-parts').has(sidA), false)
	assert.equal(h.storage.objects.has(stagedA), false)
	assert.equal(h.db.tables.get('zhixu-upload-parts').has('lock_' + NOTE_PUBLIC), false)
	// Foreign account and live-note reservation are still intact.
	assert.equal(h.db.tables.get('zhixu-upload-parts').has('sess_' + uploadB), true)
	assert.ok(h.storage.objects.has(stagedB))
	assert.equal(h.db.tables.get('zhixu-upload-parts').has('lock_' + NOTE_PRIVATE), true)
})

test('a note that reappears mid-purge stops the run immediately and is reported as aborted', async () => {
	const h = harness()
	seedFile(h, { id: 'f_' + '4'.repeat(32), fileID: 'cloud://mock-private/reappear-1' })
	seedFile(h, { id: 'f_' + '5'.repeat(32), fileID: 'cloud://mock-private/reappear-2' })
	deleteNote(h)

	let recreated = false
	h.storage.state.beforeDelete = () => {
		if (recreated) return
		recreated = true
		h.db.tables.get('notes').set(NOTE_PUBLIC, { _id: NOTE_PUBLIC, shared: true, owner_id: UID_A, title: 'recreated' })
	}
	const result = await h.api.purgeDeletedNoteFiles({ token: h.tokenA, noteId: NOTE_PUBLIC })
	assert.equal(result.ok, true)
	assert.equal(result.aborted, true)
	assert.equal(result.hasMore, false)
	assert.equal(h.storage.calls.delete.length, 1, 'the run must stop after the first destructive delete')
	const statuses = ['f_' + '4'.repeat(32), 'f_' + '5'.repeat(32)].map(id => fileRow(h, id).status).sort()
	assert.deepEqual(statuses, ['ready', 'removed'])
	assert.equal(h.storage.objects.size, 1)

	// Now that the note exists, the API refuses to continue cleaning.
	const refused = await h.api.purgeDeletedNoteFiles({ token: h.tokenA, noteId: NOTE_PUBLIC })
	assert.equal(refused.ok, false)
	assert.equal(refused.code, 'NOT_AVAILABLE')
})

test('partial multi-object failure keeps a retryable cleanup record and later converges', async () => {
	const h = harness()
	const target = 'cloud://mock-private/cleanup-orphan'
	h.db.tables.get('zhixu-upload-parts').set('cleanup_' + 'a'.repeat(40), {
		_id: 'cleanup_' + 'a'.repeat(40), kind: 'cleanup', owner_id: UID_A, note_id: NOTE_PUBLIC,
		upload_id: 'up_' + 'd'.repeat(48), staged_file_id: target, expires_at: new Date(Date.now() - 1)
	})
	h.storage.objects.set(target, Buffer.from('orphan bytes'))
	seedFile(h, { id: 'f_' + '6'.repeat(32), fileID: 'cloud://mock-private/partial-file' })
	deleteNote(h)

	h.storage.state.failDeleteFor = new Set([target])
	const first = await h.api.purgeDeletedNoteFiles({ token: h.tokenA, noteId: NOTE_PUBLIC })
	assert.equal(first.ok, true)
	assert.equal(first.filesRemoved, 1, 'the healthy object is still removed')
	assert.equal(first.cleanupRecordsRemoved, 0)
	assert.equal(first.pending, 1)
	assert.ok(h.storage.objects.has(target))
	assert.ok(h.db.tables.get('zhixu-upload-parts').has('cleanup_' + 'a'.repeat(40)))

	h.storage.state.failDeleteFor.clear()
	const second = await h.api.purgeDeletedNoteFiles({ token: h.tokenA, noteId: NOTE_PUBLIC })
	assert.equal(second.cleanupRecordsRemoved, 1)
	assert.equal(h.storage.objects.has(target), false)
	assert.equal(h.db.tables.get('zhixu-upload-parts').has('cleanup_' + 'a'.repeat(40)), false)
})

test('a budget exhausted by one category reports hasMore and advances to later categories next call', async () => {
	const h = harness()
	const staged = 'cloud://mock-private/cleanup-first'
	h.db.tables.get('zhixu-upload-parts').set('cleanup_' + 'b'.repeat(40), {
		_id: 'cleanup_' + 'b'.repeat(40), kind: 'cleanup', owner_id: UID_A, note_id: NOTE_PUBLIC,
		upload_id: 'up_' + 'e'.repeat(48), staged_file_id: staged, expires_at: new Date(Date.now() - 1)
	})
	h.storage.objects.set(staged, Buffer.from('cleanup first'))
	seedFile(h, { id: 'f_' + '7'.repeat(32), fileID: 'cloud://mock-private/file-second' })
	deleteNote(h)

	const first = await h.api.purgeDeletedNoteFiles({ token: h.tokenA, noteId: NOTE_PUBLIC, limit: 1 })
	assert.equal(first.cleanupRecordsRemoved, 1)
	assert.equal(first.filesRemoved, 0)
	assert.equal(first.hasMore, true, 'later categories may still hold work')

	const second = await h.api.purgeDeletedNoteFiles({ token: h.tokenA, noteId: NOTE_PUBLIC, limit: 1 })
	assert.equal(second.filesRemoved, 1)
	assert.equal(second.hasMore, false)
	assert.equal(h.storage.objects.size, 0)
})

test('a ready file written by an in-flight completion is protected until the lease expires', async () => {
	const h = harness()
	const uploadId = 'up_' + 'f'.repeat(48)
	const fileId = 'f_' + crypto.createHash('sha256').update('zhixu-file\0' + uploadId).digest('hex').slice(0, 32)
	const staged = 'cloud://mock-private/in-flight-completion'
	seedFile(h, { id: fileId, fileID: staged })
	seedSession(h, {
		id: 'sess_' + uploadId, uploadId, status: 'completing', staged, fileId,
		completionExpiresAt: new Date(Date.now() + 60000)
	})
	deleteNote(h)

	const protectedRun = await h.api.purgeDeletedNoteFiles({ token: h.tokenA, noteId: NOTE_PUBLIC })
	assert.equal(protectedRun.ok, true)
	assert.equal(protectedRun.filesRemoved, 0)
	assert.equal(protectedRun.sessionsRemoved, 0)
	assert.ok(protectedRun.pending >= 1)
	assert.equal(fileRow(h, fileId).status, 'ready')
	assert.ok(h.storage.objects.has(staged), 'the file a live completion will return must survive')

	h.db.tables.get('zhixu-upload-parts').get('sess_' + uploadId).completion_expires_at = new Date(Date.now() - 1)
	const converged = await h.api.purgeDeletedNoteFiles({ token: h.tokenA, noteId: NOTE_PUBLIC })
	assert.equal(converged.ok, true)
	assert.equal(converged.filesRemoved, 1)
	assert.equal(converged.sessionsRemoved, 1)
	assert.equal(fileRow(h, fileId).status, 'removed')
	assert.equal(h.storage.objects.has(staged), false)
	assert.equal(h.db.tables.get('zhixu-upload-parts').has('sess_' + uploadId), false)
})

test('expired completing sessions retain their session, parts and lock when deleting parts fails', async () => {
	const h = harness(), uploadId = 'up_' + '1'.repeat(48), sid = 'sess_' + uploadId
	seedSession(h, { id: sid, uploadId, status: 'completing', completionExpiresAt: new Date(Date.now() - 1) })
	seedPart(h, { uploadId })
	seedLock(h, { uploadId })
	deleteNote(h)
	h.db.faults.failPartRemoval = true
	const failed = await h.api.purgeDeletedNoteFiles({ token: h.tokenA, noteId: NOTE_PUBLIC, limit: 10 })
	assert.equal(failed.sessionsRemoved, 0)
	assert.equal(failed.partsRemoved, 0)
	assert.equal(failed.locksRemoved, 0)
	assert.ok(failed.pending >= 1)
	assert.equal(failed.hasMore, true, 'a database failure must not be reported as convergence')
	assert.ok(h.db.tables.get('zhixu-upload-parts').has(sid))
	assert.ok(h.db.tables.get('zhixu-upload-parts').has('lock_' + NOTE_PUBLIC))
	assert.equal(partRows(h, uploadId).length, 1)
	assert.equal(h.db.faults.partRemovalCalls, 1, 'lock cleanup must not retry past the failed session in the same request')
	h.db.faults.failPartRemoval = false
	const retried = await h.api.purgeDeletedNoteFiles({ token: h.tokenA, noteId: NOTE_PUBLIC, limit: 10 })
	assert.equal(retried.sessionsRemoved, 1)
	assert.equal(retried.partsRemoved, 1)
	assert.equal(retried.locksRemoved, 1)
	assert.equal(retried.pending, 0)
	assert.equal(retried.hasMore, false)
})

test('failed ready-file deletion consumes the top-level budget and reports remaining work', async () => {
	const h = harness()
	for (let index = 0; index < 6; index += 1) seedFile(h, { id: `f_failed_${index}`, fileID: `cloud://mock-private/failure-budget-${index}` })
	deleteNote(h)
	h.storage.state.failDelete = true
	const first = await h.api.purgeDeletedNoteFiles({ token: h.tokenA, noteId: NOTE_PUBLIC, limit: 1 })
	assert.equal(h.storage.calls.delete.length, 1, 'limit=1 must not try all six failing objects')
	assert.equal(first.filesRemoved, 0)
	assert.equal(first.pending, 1)
	assert.equal(first.hasMore, true)
	assert.equal(fileRows(h).filter(row => row.status === 'ready').length, 6)
	const second = await h.api.purgeDeletedNoteFiles({ token: h.tokenA, noteId: NOTE_PUBLIC, limit: 1 })
	assert.equal(h.storage.calls.delete.length, 2)
	assert.equal(second.hasMore, true)
})

test('failed cleanup objects also consume budget instead of scanning every cleanup candidate', async () => {
	const h = harness(), rows = h.db.tables.get('zhixu-upload-parts')
	for (let index = 0; index < 6; index += 1) {
		const id = `cleanup_failure_${index}`, staged = `cloud://mock-private/cleanup-budget-${index}`
		rows.set(id, { _id: id, kind: 'cleanup', owner_id: UID_A, note_id: NOTE_PUBLIC,
			upload_id: 'up_' + String(index).repeat(48), staged_file_id: staged, expires_at: new Date(Date.now() - 1) })
		h.storage.objects.set(staged, Buffer.from('pending'))
	}
	deleteNote(h)
	h.storage.state.failDelete = true
	const result = await h.api.purgeDeletedNoteFiles({ token: h.tokenA, noteId: NOTE_PUBLIC, limit: 1 })
	assert.equal(h.storage.calls.delete.length, 1)
	assert.equal(result.cleanupRecordsRemoved, 0)
	assert.equal(result.pending, 1)
	assert.equal(result.hasMore, true)
	assert.equal([...rows.values()].filter(row => row.kind === 'cleanup').length, 6)
})

test('active completion leases consume budget while preserving every object and reporting pending work', async () => {
	const h = harness()
	for (let index = 0; index < 6; index += 1) {
		const uploadId = 'up_' + String(index).repeat(48)
		seedSession(h, { id: 'sess_' + uploadId, uploadId, status: 'completing', completionExpiresAt: new Date(Date.now() + 60000) })
	}
	deleteNote(h)
	h.db.faults.docReads.length = 0
	const result = await h.api.purgeDeletedNoteFiles({ token: h.tokenA, noteId: NOTE_PUBLIC, limit: 1 })
	const reads = h.db.faults.docReads.filter(row => row.collection === 'zhixu-upload-parts' && row.id.startsWith('sess_'))
	assert.equal(reads.length, 1, 'only one top-level session may be attempted with limit=1')
	assert.equal(result.sessionsRemoved, 0)
	assert.equal(result.pending, 1)
	assert.equal(result.hasMore, true)
	assert.equal(h.storage.calls.delete.length, 0)
	assert.equal(uploadRows(h).filter(row => row.kind === 'session').length, 6)
})

test('foreign live private targets and nonexistent empty targets expose identical zero statistics without deletion', async () => {
	const h = harness()
	seedFile(h, { id: 'f_private_oracle', note: NOTE_PRIVATE, fileID: 'cloud://mock-private/private-oracle' })
	const live = await h.api.purgeDeletedNoteFiles({ token: h.tokenB, noteId: NOTE_PRIVATE })
	assert.equal(live.ok, true)
	assert.equal(live.aborted, false)
	assert.equal(live.pending, 0)
	assert.equal(live.hasMore, false)
	for (const field of ['filesRemoved', 'sessionsRemoved', 'partsRemoved', 'locksRemoved', 'cleanupRecordsRemoved']) assert.equal(live[field], 0)
	const random = await h.api.purgeDeletedNoteFiles({ token: h.tokenB, noteId: 'random_nonexistent_note' })
	assert.deepEqual({ ...live, noteId: random.noteId }, random, 'the only different field is the caller-provided id echo')
	assert.equal((await h.api.purgeDeletedNoteFiles({ token: h.tokenA, noteId: NOTE_PRIVATE })).code, 'NOT_AVAILABLE', 'the real owner must still be refused on a live note')
	deleteNote(h, NOTE_PRIVATE)
	const absentSameId = await h.api.purgeDeletedNoteFiles({ token: h.tokenB, noteId: NOTE_PRIVATE })
	assert.deepEqual(live, absentSameId, 'changing only private note existence must not change a stranger response')
	assert.equal(h.storage.calls.delete.length, 0)
	assert.ok(h.storage.objects.has('cloud://mock-private/private-oracle'))
})

test('a foreign live target with this caller old associations aborts safely instead of purging old files', async () => {
	const h = harness()
	seedFile(h, { id: 'f_old_association', owner: UID_B, note: NOTE_PRIVATE, fileID: 'cloud://mock-private/old-owner-association' })
	const result = await h.api.purgeDeletedNoteFiles({ token: h.tokenB, noteId: NOTE_PRIVATE })
	assert.equal(result.ok, true)
	assert.equal(result.aborted, true)
	assert.equal(result.filesRemoved, 0)
	assert.equal(result.hasMore, false)
	assert.equal(h.storage.calls.delete.length, 0)
	assert.equal(fileRow(h, 'f_old_association').status, 'ready')
})
