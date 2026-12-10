import test from 'node:test'
import assert from 'node:assert/strict'
import { pickFiles } from '../src/core/fileImport.js'
import { importFilesAsNotes } from '../src/core/batchImport.js'
import { prepareDirectorySelection, importFolderCategory, buildImportFolderRows, noteInImportFolder } from '../src/core/importFolders.js'
import { fromCloudNote, toCloudPayload } from '../src/core/cloudModel.js'

const file = (name, path) => ({ name, webkitRelativePath: path, size: 10 })

test('directory files keep nested categories, repeated filenames and natural order', async () => {
	const selection = prepareDirectorySelection([
		file('10.md', '离散数学/第2章/10.md'), file('说明.txt', '离散数学/说明.txt'),
		file('2.md', '离散数学/第2章/2.md'), file('2.md', '离散数学/第1章/2.md')
	])
	assert.equal(selection.ignored, 1)
	assert.deepEqual(selection.files.map(item => item.webkitRelativePath), ['离散数学/第1章/2.md', '离散数学/第2章/2.md', '离散数学/第2章/10.md'])
	const saved = []
	const result = await importFilesAsNotes(selection.files, {
		currentIdentity: () => 'alice', createId: () => 'new_note_' + saved.length,
		prepare: async () => ({ ok: true, kind: 'markdown', text: '# 正文' }),
		save: async note => { saved.push(note); return note }
	})
	assert.deepEqual(saved.map(note => note.category), ['离散数学/第1章', '离散数学/第2章', '离散数学/第2章'])
	assert.equal(new Set(saved.map(note => note.id)).size, 3)
	assert.ok(saved.every(note => note.published === false))
	assert.deepEqual(result.map(item => item.relativePath), selection.files.map(item => item.webkitRelativePath))
	for (const note of saved) assert.equal(fromCloudNote({ ...toCloudPayload(note), id: note.id }).category, note.category)
})

test('directory rows reconstruct hierarchy from persisted category paths and filter descendants', () => {
	const notes = [{ category: '离散数学/第1章' }, { category: '离散数学/第1章/习题' }, { category: '离散数学/第2章' }, { category: '其他' }]
	const rows = buildImportFolderRows(JSON.parse(JSON.stringify(notes)))
	assert.equal(rows.find(row => row.path === '离散数学').count, 3)
	assert.equal(rows.find(row => row.path === '离散数学/第1章').count, 2)
	assert.equal(rows.find(row => row.path === '离散数学/第1章/习题').depth, 2)
	assert.deepEqual(notes.filter(note => noteInImportFolder(note, '离散数学/第1章')), notes.slice(0, 2))
	assert.equal(noteInImportFolder({ category: '离散数学/第10章' }, '离散数学/第1章'), false)
	assert.equal(importFolderCategory({ name: '普通.md' }), '未分类')
})

test('unsafe paths fail individually and directory/file-count limits still apply', async () => {
	for (const path of ['../x.md', '/x.md', 'C:/x.md', 'root/../x.md', 'root\\x.md']) assert.throws(() => importFolderCategory(file('x.md', path)), /相对路径/)
	assert.throws(() => prepareDirectorySelection(Array(1001).fill(file('a.md', 'root/a.md'))), /1000/)
	let count = 0
	const options = { currentIdentity: () => 'a', createId: () => 'new_note', prepare: async () => ({ ok: true, kind: 'markdown', text: 'text' }), save: async note => { count++; return note } }
	const results = await importFilesAsNotes([file('x.md', '../x.md'), file('a.md', 'root/a.md')], options)
	assert.deepEqual(results.map(item => item.status), ['failed', 'saved']); assert.equal(count, 1)
	await assert.rejects(importFilesAsNotes(Array(101).fill(file('a.md', 'root/a.md')), options), /100/)
})

test('folder picker requests a recursive directory and cleans up after selection', async () => {
	const original = Object.getOwnPropertyDescriptor(globalThis, 'document'), inputs = []
	Object.defineProperty(globalThis, 'document', { configurable: true, value: {
		body: { appendChild() {} }, createElement() { const input = { webkitdirectory: false, style: {}, click() {}, remove() { this.removed = true } }; inputs.push(input); return input }
	} })
	try {
		const files = [file('a.md', 'root/sub/a.md')]
		const pending = pickFiles({ directory: true })
		assert.equal(inputs[0].webkitdirectory, true); assert.equal(inputs[0].multiple, true)
		inputs[0].files = files; inputs[0].onchange()
		assert.deepEqual(await pending, files); assert.equal(inputs[0].removed, true)
		const controller = new AbortController(), cancelled = pickFiles({ directory: true, signal: controller.signal })
		controller.abort(); assert.deepEqual(await cancelled, []); assert.equal(inputs[1].removed, true)
	} finally { if (original) Object.defineProperty(globalThis, 'document', original); else delete globalThis.document }
})
