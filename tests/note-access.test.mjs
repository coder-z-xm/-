import test from 'node:test'
import assert from 'node:assert/strict'
import { createNoteAccessReader } from '../src/core/noteAccess.js'

const identity = () => ({ token: 'test-token', user: { uid: 'reader-a' } })
const denied = code => Object.assign(new Error(code), { code })
test('ordinary public reads never request a private grant', async () => {
	let grants = 0
	const read = createNoteAccessReader({ getNote: async id => ({ id, published: true }), getGrantedNote: async () => { grants++ }, session: () => null })
	assert.deepEqual(await read('note_123'), { note: { id: 'note_123', published: true }, sharedFor: '' })
	assert.equal(grants, 0)
})
test('a signed-in reader can use an explicit grant after the ordinary read is denied', async () => {
	const read = createNoteAccessReader({ getNote: async () => { throw denied('FORBIDDEN') }, getGrantedNote: async ({ noteId }) => ({ id: noteId, ownerId: 'owner-b', published: false }), session: identity })
	assert.equal((await read('note_123')).sharedFor, 'reader-a')
})
test('friend-only API reads retain the current reader scope so the page rechecks revocation', async () => {
	const read=createNoteAccessReader({getNote:async id=>({id,published:false,sharedRead:true,readerId:'reader-a'}),session:identity})
	assert.equal((await read('note_123')).sharedFor,'reader-a')
	const wrong=createNoteAccessReader({getNote:async id=>({id,sharedRead:true,readerId:'another-reader'}),session:identity})
	assert.equal((await wrong('note_123')).sharedFor,'')
})
test('anonymous users and network failures never enumerate private grants', async () => {
	let grants = 0
	for (const [session, code] of [[() => null, 'FORBIDDEN'], [identity, 'NETWORK_ERROR']]) {
		const read = createNoteAccessReader({ getNote: async () => { throw denied(code) }, getGrantedNote: async () => { grants++ }, session })
		await assert.rejects(read('note_123'), { code })
	}
	assert.equal(grants, 0)
})
test('revocation and unexpected note IDs cannot create a valid private page snapshot', async () => {
	for (const getGrantedNote of [async () => { throw denied('NOT_AVAILABLE') }, async () => ({ id: 'other-note' })]) {
		const read = createNoteAccessReader({ getNote: async () => { throw denied('NOT_FOUND') }, getGrantedNote, session: identity })
		await assert.rejects(read('note_123'), { code: 'NOT_AVAILABLE' })
	}
})
test('switching token while a granted read is in flight discards the old response', async () => {
	let current = identity(), resolve
	const read = createNoteAccessReader({ getNote: async () => { throw denied('FORBIDDEN') }, getGrantedNote: () => new Promise(done => { resolve = done }), session: () => current })
	const pending = read('note_123')
	await Promise.resolve(); await Promise.resolve()
	current = { token: 'another-token', user: { uid: 'reader-a' } }
	resolve({ id: 'note_123', published: false })
	await assert.rejects(pending, { code: 'SESSION_CHANGED' })
})
