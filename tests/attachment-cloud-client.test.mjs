import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { ATTACHMENT_PART_SIZE, MAX_CLOUD_ATTACHMENT_SIZE, createAttachmentCloudClient, sha256AttachmentBytes } from '../src/core/attachmentCloud.js'
import { CloudError } from '../src/core/cloud.js'

const noteId = 'note_attachment_tests'
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const makeFile = (size = ATTACHMENT_PART_SIZE * 2 + 17, id = 'file_local') => {
	const bytes = Buffer.alloc(size)
	for (let index = 0; index < bytes.length; index += 1) bytes[index] = index % 251
	Buffer.from('%PDF-1.7\n').copy(bytes)
	return { file: { id, name: '笔记.pdf', type: 'application/pdf', kind: 'pdf', size, dataUrl: 'data:application/pdf;base64,' + bytes.toString('base64') }, bytes }
}

function harness(options = {}) {
	let session = { token: 'test-token-alice', user: { uid: 'test-alice' } }
	let sequence = 0
	const records = new Map(), uploads = new Map(), completed = new Map(), calls = []
	const hooks = options.hooks || {}
	const server = {
		async beginUpload(payload) {
			calls.push({ method: 'beginUpload', ...payload })
			await hooks.beginUpload?.(payload)
			const key = `${payload.token}:${payload.noteId}:${payload.attachmentId}:${payload.sha256}`
			let upload = [...uploads.values()].find(item => item.key === key)
			if (!upload) {
				upload = { ...payload, key, uploadId: `upload_${++sequence}`, parts: new Map() }
				uploads.set(upload.uploadId, upload)
			}
			return { ok: true, uploadId: upload.uploadId, received: [...upload.parts.keys()], partSize: ATTACHMENT_PART_SIZE }
		},
		async uploadPart(payload) {
			calls.push({ method: 'uploadPart', ...payload })
			await hooks.beforePart?.(payload)
			const upload = uploads.get(payload.uploadId)
			assert.ok(upload)
			upload.parts.set(payload.index, payload.base64)
			await hooks.afterPart?.(payload)
			return { ok: true }
		},
		async completeUpload(payload) {
			calls.push({ method: 'completeUpload', ...payload })
			await hooks.completeUpload?.(payload)
			const upload = uploads.get(payload.uploadId)
			assert.equal(upload.parts.size, upload.partCount)
			const data = Buffer.concat(Array.from({ length: upload.partCount }, (_, index) => Buffer.from(upload.parts.get(index), 'base64')))
			assert.equal(sha(data), upload.sha256)
			const file = { id: `remote_${payload.uploadId}`, noteId: upload.noteId, name: upload.name, type: upload.mime, size: upload.size, kind: 'pdf', sha256: upload.sha256, cloud: true }
			completed.set(file.id, file)
			return { ok: true, file }
		},
		async cancelUpload(payload) { calls.push({ method: 'cancelUpload', ...payload }); uploads.delete(payload.uploadId); return { ok: true } },
		async listFiles(payload) { calls.push({ method: 'listFiles', ...payload }); return { ok: true, files: [...completed.values()].filter(file => file.noteId === payload.noteId) } },
		async getFileAccess(payload) { calls.push({ method: 'getFileAccess', ...payload }); return { ok: true, file: completed.get(payload.id), url: 'https://files.example.test/signed-file.pdf' } },
		async removeFile(payload) { calls.push({ method: 'removeFile', ...payload }); completed.delete(payload.id); return { ok: true } }
	}
	const dependencies = {
		readSession: () => session,
		getObject: () => server,
		getMeta: async key => records.has(key) ? structuredClone(records.get(key)) : null,
		setMeta: async (key, value) => { records.set(key, structuredClone(value)) },
		hashBytes: async bytes => sha(bytes),
		...options.dependencies
	}
	return { client: createAttachmentCloudClient(dependencies), dependencies, records, uploads, completed, calls, server, switchTo(value) { session = value } }
}

test('portable and Web Crypto hashes match SHA-256 vectors across padding and maximum attachment boundaries', async () => {
	for (const size of [0, 3, 55, 56, 63, 64, 65, 1000, MAX_CLOUD_ATTACHMENT_SIZE]) {
		const bytes = Buffer.alloc(size, 0x61)
		assert.equal(await sha256AttachmentBytes(bytes, null), sha(bytes))
		assert.equal(await sha256AttachmentBytes(bytes), sha(bytes))
	}
})

test('192 KiB parts reconstruct the original bytes, report progress and never mutate the local attachment', async () => {
	const h = harness(), { file, bytes } = makeFile(), original = structuredClone(file), progress = []
	const remote = await h.client.uploadNoteAttachment(noteId, file, { onProgress: value => progress.push(value) })
	assert.equal(remote.sha256, sha(bytes))
	assert.equal(remote.attachmentId, file.id)
	assert.equal(remote.noteId, noteId)
	assert.deepEqual(file, original)
	const parts = h.calls.filter(call => call.method === 'uploadPart')
	assert.equal(parts.length, 3)
	assert.ok(parts.every(part => part.base64.length <= 262144))
	assert.deepEqual(parts.map(part => Buffer.from(part.base64, 'base64').length), [ATTACHMENT_PART_SIZE, ATTACHMENT_PART_SIZE, 17])
	assert.equal(progress.at(-1).status, 'complete')
	assert.equal(progress.at(-1).percent, 100)
	assert.equal(progress.at(-1).loaded, bytes.length)
	assert.ok(progress.filter(item => item.status !== 'complete').every(item => item.percent < 100))
	assert.ok(progress.every(item => item.persistent))
	const serialized = JSON.stringify([...h.records.values()])
	assert.ok(serialized.length < 2500)
	assert.doesNotMatch(serialized, /base64|dataUrl|test-token|"bytes"/)
})

test('network failure retains completed part progress, and a new client resumes against server received indexes', async () => {
	let failed = false
	const h = harness({ hooks: { beforePart(payload) { if (payload.index === 1 && !failed) { failed = true; throw new Error('offline') } } } })
	const { file } = makeFile(), progress = []
	await assert.rejects(h.client.uploadNoteAttachment(noteId, file, { onProgress: value => progress.push(value) }), error => error.code === 'NETWORK_ERROR')
	assert.equal(progress.at(-1).status, 'failed')
	assert.equal(progress.at(-1).receivedParts, 1)
	assert.deepEqual([...h.records.values()][0].received, [0])
	const restarted = createAttachmentCloudClient(h.dependencies)
	const before = h.calls.length
	const remote = await restarted.uploadNoteAttachment(noteId, file, { onProgress: value => progress.push(value) })
	assert.ok(remote.cloud)
	assert.deepEqual(h.calls.slice(before).filter(call => call.method === 'uploadPart').map(call => call.index), [1, 2])
	assert.ok(progress.some(value => value.resumed && value.receivedParts === 1))
})

test('explicit abort pauses after a part and retry skips it', async () => {
	const h = harness(), { file } = makeFile(), controller = new AbortController()
	await assert.rejects(h.client.uploadNoteAttachment(noteId, file, {
		signal: controller.signal,
		onProgress(value) { if (value.status === 'uploading' && value.receivedParts === 1) controller.abort() }
	}), error => error.code === 'UPLOAD_PAUSED')
	assert.equal([...h.records.values()][0].status, 'paused')
	const before = h.calls.length
	await h.client.uploadNoteAttachment(noteId, file)
	assert.deepEqual(h.calls.slice(before).filter(call => call.method === 'uploadPart').map(call => call.index), [1, 2])
})

test('a part received just before abort is discovered by beginUpload instead of being retransmitted', async () => {
	const controller = new AbortController()
	const h = harness({ hooks: { afterPart(payload) { if (payload.index === 1) controller.abort() } } }), { file } = makeFile()
	await assert.rejects(h.client.uploadNoteAttachment(noteId, file, { signal: controller.signal }), error => error.code === 'UPLOAD_PAUSED')
	assert.deepEqual([...h.records.values()][0].received, [0])
	const before = h.calls.length
	await h.client.uploadNoteAttachment(noteId, file)
	assert.deepEqual(h.calls.slice(before).filter(call => call.method === 'uploadPart').map(call => call.index), [2])
})

test('changing bytes under the same attachment ID cancels old staging and begins with a new content hash', async () => {
	let failed = false
	const h = harness({ hooks: { beforePart(payload) { if (payload.index === 1 && !failed) { failed = true; throw new Error('offline') } } } })
	const first = makeFile(), second = makeFile()
	second.bytes[30] ^= 0xff
	second.file.dataUrl = 'data:application/pdf;base64,' + second.bytes.toString('base64')
	await assert.rejects(h.client.uploadNoteAttachment(noteId, first.file))
	const remote = await h.client.uploadNoteAttachment(noteId, second.file)
	assert.equal(remote.sha256, sha(second.bytes))
	assert.equal(h.calls.filter(call => call.method === 'cancelUpload').length, 1)
	const begins = h.calls.filter(call => call.method === 'beginUpload')
	assert.notEqual(begins[0].sha256, begins[1].sha256)
	assert.equal(h.uploads.size, 1)
})

test('failed cancellation during a content change retains the old staging id so the next retry can release its reservation', async () => {
	let failPart = true
	const h = harness({ hooks: { beforePart(payload) { if (payload.index === 1 && failPart) { failPart = false; throw Error('offline part') } } } })
	const { file, bytes } = makeFile()
	await assert.rejects(h.client.uploadNoteAttachment(noteId, file))
	const old = structuredClone([...h.records.values()][0])
	bytes[51] ^= 0x5f
	file.dataUrl = 'data:application/pdf;base64,' + bytes.toString('base64')
	const cancel = h.server.cancelUpload
	h.server.cancelUpload = async () => { throw Error('offline during cancellation') }
	await assert.rejects(h.client.uploadNoteAttachment(noteId, file), error => error.code === 'NETWORK_ERROR')
	assert.equal([...h.records.values()][0].uploadId, old.uploadId)
	assert.equal([...h.records.values()][0].sha256, old.sha256)
	h.server.cancelUpload = cancel
	assert.equal((await h.client.uploadNoteAttachment(noteId, file)).sha256, sha(bytes))
})

test('in-flight edits cannot attach an old upload response to changed local bytes', async () => {
	const h = harness(), { file, bytes } = makeFile()
	bytes[45] ^= 0x7f
	let changed = false
	await assert.rejects(h.client.uploadNoteAttachment(noteId, file, {
		onProgress(value) {
			if (!changed && value.status === 'uploading' && value.receivedParts === 1) {
				changed = true
				file.dataUrl = 'data:application/pdf;base64,' + bytes.toString('base64')
			}
		}
	}), error => error.code === 'ATTACHMENT_CHANGED')
	assert.equal(h.calls.filter(call => call.method === 'completeUpload').length, 0)
	const remote = await h.client.uploadNoteAttachment(noteId, file)
	assert.equal(remote.sha256, sha(bytes))
	assert.equal(h.calls.filter(call => call.method === 'cancelUpload').length, 1)
})

test('cancelling staging during an in-flight part cannot resurrect cancelled local progress', async () => {
	let reachedPart, releasePart
	const reached = new Promise(resolve => { reachedPart = resolve })
	const gate = new Promise(resolve => { releasePart = resolve })
	let held = false
	const h = harness({ hooks: { async afterPart() { if (!held) { held = true; reachedPart(); await gate } } } })
	const { file } = makeFile()
	const upload = h.client.uploadNoteAttachment(noteId, file)
	await reached
	await h.client.cancelNoteAttachmentUpload(noteId, file.id)
	releasePart()
	await assert.rejects(upload, error => error.code === 'UPLOAD_PAUSED')
	const state = [...h.records.values()][0]
	assert.equal(state.status, 'cancelled')
	assert.equal(state.uploadId, '')
	assert.deepEqual(state.received, [])
	await h.client.uploadNoteAttachment(noteId, file)
	assert.equal([...h.records.values()][0].status, 'complete')
})

test('switching accounts while awaiting begin prevents further calls, progress writes and completion callbacks', async () => {
	let h
	h = harness({ hooks: { beginUpload() { h.switchTo({ token: 'test-token-bob', user: { uid: 'test-bob' } }) } } })
	const { file } = makeFile(), progress = []
	await assert.rejects(h.client.uploadNoteAttachment(noteId, file, { onProgress: value => progress.push(value) }), error => error.code === 'SESSION_CHANGED')
	assert.equal(h.calls.length, 1)
	assert.equal(h.records.size, 0)
	assert.deepEqual(progress.map(value => value.status), ['starting'])
})

test('switching identity during a part cannot write that old response into the new identity scope', async () => {
	let h
	h = harness({ hooks: { afterPart() { h.switchTo({ token: 'test-token-bob', user: { uid: 'test-bob' } }) } } })
	const { file } = makeFile(), progress = []
	await assert.rejects(h.client.uploadNoteAttachment(noteId, file, { onProgress: value => progress.push(value) }), error => error.code === 'SESSION_CHANGED')
	assert.equal(h.calls.filter(call => call.method === 'completeUpload').length, 0)
	assert.deepEqual([...h.records.values()][0].received, [])
	assert.ok([...h.records.keys()].every(key => key.includes('test-alice') && !key.includes('test-bob')))
	assert.equal(progress.at(-1).receivedParts, 0)
})

test('progress storage failure and UI callback errors do not discard local content or interrupt upload', async () => {
	const h = harness({ dependencies: { getMeta: async () => { throw new Error('storage denied') }, setMeta: async () => { throw new Error('quota') } } })
	const { file } = makeFile(25), original = file.dataUrl
	const progress = []
	const remote = await h.client.uploadNoteAttachment(noteId, file, { onProgress(value) { progress.push(value); throw new Error('UI callback') } })
	assert.ok(remote.cloud)
	assert.equal(progress.at(-1).persistent, false)
	assert.equal(file.dataUrl, original)
})

test('2 MiB uploads stay within the chunk protocol and larger/invalid/unsupported input is rejected locally', async () => {
	const h = harness(), valid = makeFile(MAX_CLOUD_ATTACHMENT_SIZE)
	await h.client.uploadNoteAttachment(noteId, valid.file)
	assert.equal(h.calls.filter(call => call.method === 'uploadPart').length, 11)
	const before = h.calls.length
	for (const file of [
		makeFile(MAX_CLOUD_ATTACHMENT_SIZE + 1).file,
		{ ...valid.file, dataUrl: 'data:application/pdf;base64,!!!' },
		{ ...valid.file, type: 'text/plain', name: 'file.txt', dataUrl: 'data:text/plain;base64,YWJj' },
		{ id: 'missing_data', name: 'missing.pdf', type: 'application/pdf', size: 100 }
	]) await assert.rejects(h.client.uploadNoteAttachment(noteId, file), error => error instanceof CloudError)
	assert.equal(h.calls.length, before)
})

test('list/access may read anonymous public attachments, while deletion requires a session', async () => {
	const h = harness(), { file } = makeFile(40)
	const remote = await h.client.uploadNoteAttachment(noteId, file)
	h.switchTo(null)
	assert.equal((await h.client.listCloudAttachments(noteId))[0].id, remote.id)
	const access = await h.client.getCloudAttachmentAccess(remote.id)
	assert.equal(access.file.id, remote.id)
	assert.match(access.url, /^https:\/\//)
	assert.ok(h.calls.slice(-2).every(call => !Object.hasOwn(call, 'token')))
	await assert.rejects(h.client.removeCloudAttachment(remote.id), error => error.code === 'NO_SESSION')
	h.switchTo({ token: 'test-token-alice', user: { uid: 'test-alice' } })
	assert.equal(await h.client.removeCloudAttachment(remote.id), true)
})

test('all ok:false results become CloudError, and missing deployment maps to a useful error code', async () => {
	const h = harness(), { file } = makeFile(30)
	h.server.beginUpload = async () => ({ ok: false, code: 'FORBIDDEN', message: 'not the author' })
	await assert.rejects(h.client.uploadNoteAttachment(noteId, file), error => error instanceof CloudError && error.code === 'FORBIDDEN')
	h.server.listFiles = async () => ({ ok: false, code: 'NOT_FOUND', message: 'missing note' })
	await assert.rejects(h.client.listCloudAttachments(noteId), error => error.code === 'NOT_FOUND')
	h.server.getFileAccess = async () => { throw { code: 'CLOUD_FUNCTION_NOT_FOUND' } }
	await assert.rejects(h.client.getCloudAttachmentAccess('remote_file'), error => error.code === 'CLOUD_NOT_DEPLOYED')
})

test('unsafe access URLs, cross-note metadata and wrong complete hashes are rejected', async () => {
	const h = harness(), { file } = makeFile(30)
	const remote = await h.client.uploadNoteAttachment(noteId, file)
	h.server.getFileAccess = async () => ({ ok: true, file: remote, url: 'javascript:alert(1)' })
	await assert.rejects(h.client.getCloudAttachmentAccess(remote.id), error => error.code === 'INVALID_RESPONSE')
	h.server.listFiles = async () => ({ ok: true, files: [{ ...remote, noteId: 'another_note' }] })
	await assert.rejects(h.client.listCloudAttachments(noteId), error => error.code === 'INVALID_RESPONSE')
	const complete = h.server.completeUpload
	h.server.completeUpload = async payload => ({ ...await complete(payload), file: { ...remote, sha256: '0'.repeat(64) } })
	await assert.rejects(h.client.uploadNoteAttachment(noteId, file), error => error.code === 'INVALID_RESPONSE')
})

test('incompatible chunk sizes and out-of-range received indexes never advance into uploading parts', async () => {
	for (const result of [
		{ ok: true, uploadId: 'upload_bad', partSize: 262144, received: [] },
		{ ok: true, uploadId: 'upload_bad', partSize: ATTACHMENT_PART_SIZE, received: [1] }
	]) {
		const h = harness(), { file } = makeFile(30)
		h.server.beginUpload = async () => result
		await assert.rejects(h.client.uploadNoteAttachment(noteId, file), error => error.code === 'INVALID_RESPONSE')
		assert.equal(h.calls.filter(call => call.method === 'uploadPart').length, 0)
	}
})

test('abort before starting makes no cloud requests and concurrent duplicates cannot race the same staging record', async () => {
	const h = harness(), { file } = makeFile(40), controller = new AbortController()
	controller.abort()
	await assert.rejects(h.client.uploadNoteAttachment(noteId, file, { signal: controller.signal }), error => error.code === 'UPLOAD_PAUSED')
	assert.equal(h.calls.length, 0)
	let release
	const gate = new Promise(resolve => { release = resolve })
	h.server.beginUpload = async () => { await gate; return { ok: false, code: 'FORBIDDEN' } }
	const first = h.client.uploadNoteAttachment(noteId, file)
	await assert.rejects(h.client.uploadNoteAttachment(noteId, file), error => error.code === 'UPLOAD_IN_PROGRESS')
	release()
	await assert.rejects(first, error => error.code === 'FORBIDDEN')
})
