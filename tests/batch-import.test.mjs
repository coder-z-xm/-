import test from 'node:test'
import assert from 'node:assert/strict'
import { importFilesAsNotes, MAX_BATCH_FILES } from '../src/core/batchImport.js'
import { createFormulaCard } from '../src/core/formulaCards.js'
import { cardMarker } from '../src/core/noteDocument.js'
import { pickFiles } from '../src/core/fileImport.js'

function harness(overrides = {}) {
	const saved = [], progress = []
	let id = 0
	const options = {
		currentIdentity: () => 'cloud:alice', createId: () => 'note_' + (++id), author: '作者',
		prepare: async file => ({ ok: true, kind: 'markdown', text: '# ' + file.name }),
		save: async note => { saved.push(note); return note }, onProgress: value => progress.push(value), ...overrides
	}
	return { saved, progress, run: files => importFilesAsNotes(files, options) }
}
const files = [{ name: '一.md' }, { name: '二.md' }, { name: '三.pdf' }]

test('batch imports each file privately, serially and reports every persisted note', async () => {
	const card = createFormulaCard('quad', {}, { id: 'c' }), order = []
	const h = harness({ prepare: async file => {
		order.push(file.name)
		return file.name.endsWith('.pdf') ? { ok: true, kind: 'pdf', attachment: { id: 'pdf', kind: 'pdf' } } : { ok: true, kind: 'markdown', text: '前\n\n```zhixu-card\n' + JSON.stringify(card) + '\n```\n后' }
	} })
	const result = await h.run(files)
	assert.deepEqual(order, files.map(file => file.name))
	assert.deepEqual(result.map(item => item.status), ['saved', 'saved', 'saved'])
	assert.equal(new Set(h.saved.map(note => note.id)).size, 3)
	assert.ok(h.saved.every(note => note.published === false && note.author === '作者'))
	assert.ok(h.saved[0].content.includes(cardMarker('c')))
	assert.deepEqual(h.saved[0].cards, [card]); assert.equal(h.saved[2].attachments[0].id, 'pdf')
	assert.equal(h.progress.at(-1).completed, 3)
})

test('unsupported, empty and failed writes get individual errors while later files continue', async () => {
	const h = harness({
		prepare: async file => file.name === 'bad.exe' ? { ok: false, error: '不支持格式' } : { ok: true, kind: 'markdown', text: file.name === 'empty.md' ? ' ' : '正文' },
		save: async note => { if (note.title === 'quota') throw new Error('存储已满'); return note }
	})
	const result = await h.run(['bad.exe', 'empty.md', 'quota.md', 'ok.md'].map(name => ({ name })))
	assert.deepEqual(result.map(item => item.status), ['failed', 'failed', 'failed', 'saved'])
	assert.deepEqual(result.slice(0, 3).map(item => item.error), ['不支持格式', '文件为空，未创建笔记', '存储已满'])
})

test('account switch while reading prevents all subsequent writes', async () => {
	let identity = 'alice'
	const h = harness({ currentIdentity: () => identity, prepare: async () => { identity = 'bob'; return { ok: true, kind: 'markdown', text: 'private' } } })
	const result = await h.run(files)
	assert.equal(h.saved.length, 0); assert.ok(result.every(item => item.status === 'cancelled'))
})

test('cancellation preserves confirmed earlier saves and leaves remaining files untouched', async () => {
	const controller = new AbortController(), writes = []
	const h = harness({ signal: controller.signal, save: async note => { writes.push(note); controller.abort(); return note } })
	const result = await h.run(files)
	assert.deepEqual(result.map(item => item.status), ['saved', 'cancelled', 'cancelled'])
	assert.equal(writes.length, 1)
})

test('switching during a save never starts another save in the new account', async () => {
	let identity = 'alice', count = 0
	const h = harness({ currentIdentity: () => identity, save: async note => { count++; identity = 'bob'; return note } })
	const result = await h.run(files)
	assert.equal(count, 1); assert.equal(result[0].status, 'saved'); assert.equal(result[1].status, 'cancelled')
})

test('over-limit selections are rejected without silently dropping files', async () => {
	const h = harness()
	await assert.rejects(h.run(Array(MAX_BATCH_FILES + 1).fill(files[0])), /100/)
	assert.equal(h.saved.length, 0)
})

test('multi-file picker returns all selected files, and cancellation cleans up the input', async () => {
	const original = Object.getOwnPropertyDescriptor(globalThis, 'document'), inputs = []
	Object.defineProperty(globalThis, 'document', { configurable: true, value: {
		body: { appendChild() {} }, createElement() {
			const input = { style: {}, click() {}, remove() { this.removed = true } }; inputs.push(input); return input
		}
	} })
	try {
		const pending = pickFiles()
		assert.equal(inputs[0].multiple, true)
		inputs[0].files = files; inputs[0].onchange()
		assert.deepEqual(await pending, files); assert.equal(inputs[0].removed, true)
		const controller = new AbortController(), cancelled = pickFiles({ signal: controller.signal })
		controller.abort(); assert.deepEqual(await cancelled, []); assert.equal(inputs[1].removed, true)
	} finally { if (original) Object.defineProperty(globalThis, 'document', original); else delete globalThis.document }
})
