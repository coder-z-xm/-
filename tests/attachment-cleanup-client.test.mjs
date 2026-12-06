import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'

const noteId = 'note_cleanup_123'
const stats = extra => ({ ok: true, noteId, aborted: false, hasMore: false, filesRemoved: 1, sessionsRemoved: 0, partsRemoved: 0, locksRemoved: 0, cleanupRecordsRemoved: 0, pending: 0, ...extra })

function harness({ result = stats(), handler, missing = false } = {}) {
	const calls = [], storage = new Map()
	const files = missing ? {} : { purgeDeletedNoteFiles: async payload => { calls.push(payload); return handler ? handler(payload) : result } }
	const context = {
		console, Promise, Object, Number, String, Error,
		localStorage: { getItem: key => storage.get(key) || null, setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) },
		uniCloud: { importObject: name => { assert.equal(name, 'zhixu-files'); return files } }
	}
	const source = fs.readFileSync(new URL('../src/core/cloud.js', import.meta.url), 'utf8').replace(/^export /gm, '')
	const api = vm.runInNewContext(source + '\n;({ cloudPurgeDeletedNoteFiles, saveCloudSession, clearCloudSession });', context)
	api.saveCloudSession({ token: 'test-original-token', user: { uid: 'user-a' } })
	return { ...api, calls }
}

test('cleanup SDK sends only the captured token and bounded note request, returns whitelisted statistics', async () => {
	const h = harness({ result: stats({ fileID: 'private-storage-reference', path: 'private/path' }) })
	const result = await h.cloudPurgeDeletedNoteFiles(noteId)
	assert.equal(result.filesRemoved, 1)
	assert.deepEqual(JSON.parse(JSON.stringify(h.calls)), [{ token: 'test-original-token', noteId, limit: 20 }])
	assert.doesNotMatch(JSON.stringify(result), /fileID|private|path|test-original-token/)
})

test('malformed IDs, limits, statistics and cross-note results are rejected', async () => {
	const h = harness()
	await assert.rejects(h.cloudPurgeDeletedNoteFiles('bad/path'), { code: 'INVALID_PARAM' })
	await assert.rejects(h.cloudPurgeDeletedNoteFiles(noteId, { limit: 101 }), { code: 'INVALID_PARAM' })
	assert.equal(h.calls.length, 0)
	for (const result of [stats({ noteId: 'other_note' }), stats({ pending: -1 }), stats({ hasMore: 'false' }), stats({ filesRemoved: 1.5 })]) {
		await assert.rejects(harness({ result }).cloudPurgeDeletedNoteFiles(noteId), { code: 'INVALID_RESPONSE' })
	}
})

test('missing deployment and the private-storage gate are visible, never fabricated cleanup success', async () => {
	await assert.rejects(harness({ missing: true }).cloudPurgeDeletedNoteFiles(noteId), { code: 'CLOUD_NOT_DEPLOYED' })
	await assert.rejects(harness({ result: { ok: false, code: 'STORAGE_NOT_CONFIGURED' } }).cloudPurgeDeletedNoteFiles(noteId), { code: 'STORAGE_NOT_CONFIGURED' })
})

test('identity or token changes invalidate an in-flight cleanup response', async () => {
	let release
	const gate = new Promise(resolve => { release = resolve })
	const h = harness({ handler: () => gate })
	const pending = h.cloudPurgeDeletedNoteFiles(noteId)
	h.saveCloudSession({ token: 'test-replacement-token', user: { uid: 'user-a' } })
	release(stats())
	await assert.rejects(pending, { code: 'SESSION_CHANGED' })
	h.clearCloudSession()
	await assert.rejects(h.cloudPurgeDeletedNoteFiles(noteId), { code: 'NO_SESSION' })
})
