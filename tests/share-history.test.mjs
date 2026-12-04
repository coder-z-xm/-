import test from 'node:test'
import assert from 'node:assert/strict'
import { buildQrShare, decodeNotePayload, encodeNotePayload, noteShareText, systemShare } from '../src/core/qrshare.js'
import { createEditHistory } from '../src/core/editHistory.js'

const baseUrl = 'https://notes.example/'
test('published long notes use a short ID QR without exposing content in the URL', () => {
	const qr = buildQrShare({ id: 'note_123456', title: '长文', content: '知识'.repeat(10000), published: true, synced: true, cloudVersion: 1 }, { baseUrl })
	assert.equal(qr.ok, true)
	assert.equal(qr.mode, 'cloud')
	assert.match(qr.link, /\?id=note_123456$/)
	assert.ok(qr.bytes < 100)
})
test('private and unsynced notes never produce a public-ID link', () => {
	for (const status of [{ published: false, synced: true }, { published: true, synced: false }]) {
		const qr = buildQrShare({ id: 'note_123456', title: '私密', content: '正文', cloudVersion: 1, ...status }, { baseUrl })
		assert.equal(qr.mode, 'snapshot')
		assert.match(qr.link, /\?d=/)
	}
})
test('snapshot QR payload includes normalized card parameters', () => {
	const note = { title: '二次函数', content: '', cards: [{ id: 'card_1', type: 'quad', version: 1, params: { a: 2, b: 1, c: 0 } }] }
	const decoded = decodeNotePayload(encodeNotePayload(note))
	assert.equal(decoded.cards[0].params.a, 2)
})
test('copy full text keeps a long note intact while an explicit preview limit is marked', async () => {
	const note = { title: '长文', content: '甲'.repeat(20000) }
	assert.equal(noteShareText(note), `长文\n\n${note.content}`)
	assert.match(noteShareText(note, 5000), /已截断/)
	const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
	Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} })
	try { assert.equal((await systemShare(note)).text, noteShareText(note)) }
	finally { if (original) Object.defineProperty(globalThis, 'navigator', original); else delete globalThis.navigator }
})
test('editor undo groups rapid input, preserves the initial state, and drops redo after a new edit', () => {
	const history = createEditHistory({ text: '' })
	history.push({ text: 'a' }, 1000)
	history.push({ text: 'ab' }, 1100)
	assert.deepEqual(history.undo(), { text: '' })
	assert.deepEqual(history.redo(), { text: 'ab' })
	history.push({ text: 'abc' }, 2000)
	assert.deepEqual(history.undo(), { text: 'ab' })
	history.push({ text: 'other' }, 3000)
	assert.equal(history.canRedo, false)
})
test('history snapshots cannot be mutated through the caller', () => {
	const first = { cards: [{ params: { a: 1 } }] }
	const history = createEditHistory(first)
	first.cards[0].params.a = 9
	history.push({ cards: [] }, 1000)
	const restored = history.undo()
	assert.equal(restored.cards[0].params.a, 1)
	restored.cards[0].params.a = 7
	assert.equal(history.redo().cards.length, 0)
	assert.equal(history.undo().cards[0].params.a, 1)
})
