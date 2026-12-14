import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { findToolchain } from '../scripts/toolchain.mjs'
import { parseMarkdownImportPackage, readMarkdownImportPackage, MAX_IMPORT_PACKAGE_SIZE } from '../src/core/markdownImportPackage.js'
import { importFilesAsNotes } from '../src/core/batchImport.js'
import { prepareFileForImport, MAX_MARKDOWN_SIZE } from '../src/core/fileImport.js'
import { normalizeMarkdownText } from '../src/core/markdownText.js'
import { prepareDirectorySelection, buildImportFolderRows, compareImportPaths, noteInImportFolder } from '../src/core/importFolders.js'

const bytes = text => Buffer.byteLength(text, 'utf8')
const hash = text => createHash('sha256').update(text).digest('hex')
function packageOf(sources = [{ name: '中文/笔记.md', text: '# 普通 Markdown\n\n正文\n' }]) {
	const seen = new Map(), files = [], results = []
	let duplicates = 0
	for (const source of sources) {
		const markdown = normalizeMarkdownText(source.text), sha256 = hash(markdown)
		files.push({ filename: source.name.split('/').at(-1), relativePath: source.name, markdown, size: bytes(markdown), sourceSize: bytes(source.text), sha256 })
		const result = { relativePath: source.name, status: 'ready' }
		if (seen.has(sha256)) { result.duplicateOf = seen.get(sha256); duplicates++ }
		else seen.set(sha256, source.name)
		results.push(result)
	}
	return { schemaVersion: 1, files, results, summary: { scanned: sources.length, ready: sources.length, rejected: 0, duplicates } }
}
const parse = (pack, options) => parseMarkdownImportPackage(JSON.stringify(pack), options)
const prepare = file => prepareFileForImport(file, 0, { readFileAsText: current => current.text() })
async function importAndCapture(files, overrides = {}) {
	const saved = [], progress = []
	let counter = 0
	const results = await importFilesAsNotes(files, {
		prepare, currentIdentity: () => 'local:demo', createId: () => `new_note_${++counter}`,
		save: async note => { saved.push(note); return note }, onProgress: item => progress.push(item), ...overrides
	})
	return { saved, results, progress }
}

test('Go-generated demo and direct Markdown produce identical body and interactive cards', async () => {
	const exampleRoot = new URL('../tools/md-import/examples/', import.meta.url)
	const decoded = await readMarkdownImportPackage(new File([fs.readFileSync(new URL('demo.import.json', exampleRoot))], 'demo.import.json'))
	assert.equal(decoded.files.length, 3)
	assert.equal(decoded.summary.duplicates, 1)
	const direct = decoded.files.map(file => new File([fs.readFileSync(new URL('input/' + file.relativePath, exampleRoot))], file.name))
	const [fromFiles, fromGo] = await Promise.all([importAndCapture(direct), importAndCapture(decoded.files)])
	assert.deepEqual(fromGo.saved.map(({ content, cards }) => ({ content, cards })), fromFiles.saved.map(({ content, cards }) => ({ content, cards })))
	assert.equal(fromGo.saved.find(note => note.title === '二次函数').cards[0].type, 'quad')
	assert.ok(fromGo.saved.every(note => note.published === false && !Object.hasOwn(note, 'ownerId')))
	assert.equal(fromGo.results[0].relativePath, decoded.files[0].relativePath)
	assert.equal(fromGo.progress.at(-1).completed, 3)
})

test('BOM, CRLF, bare CR, Chinese paths and duplicate content are retained consistently', async () => {
	const source = '# 中文标题\n\n前文\n\n```zhixu-card\n{"id":"demo_card","version":1,"type":"quad","params":{"a":2,"b":1,"c":0}}\n```\n\n:::zhixu-card demo_card\n后文\n'
	const variants = [source, '\ufeff' + source.replaceAll('\n', '\r\n'), source.replaceAll('\n', '\r')]
	const decoded = await parse(packageOf(variants.map((text, index) => ({ name: `章节${index}/中文.md`, text }))))
	assert.equal(decoded.summary.duplicates, 2)
	const direct = await importAndCapture(variants.map(text => new File([text], '中文.md')))
	const packed = await importAndCapture(decoded.files)
	assert.deepEqual(packed.saved.map(({ content, cards }) => ({ content, cards })), direct.saved.map(({ content, cards }) => ({ content, cards })))
	assert.equal(packed.saved.length, 3)
	assert.ok(decoded.results.slice(1).every(item => item.duplicateOf === '章节0/中文.md'))
})

test('invalid version, fields, identity injection, unsafe paths, content and digests reject the whole package', async () => {
	const mutations = [
		p => { p.schemaVersion = 2 }, p => { p.ownerId = 'other' },
		p => { p.files[0].published = true }, p => { p.files[0].id = 'existing_note' },
		p => { p.files[0].relativePath = 'C:/secret.md' }, p => { p.files[0].relativePath = '../secret.md' },
		p => { p.files[0].relativePath = '/secret.md' }, p => { p.files[0].relativePath = 'a\\secret.md' },
		p => { p.files[0].filename = 'wrong.md' }, p => { p.files[0].markdown = '' },
		p => { p.files[0].markdown = '\ufeff# BOM' }, p => { p.files[0].markdown = '# CR\r\n' },
		p => { p.files[0].markdown = '\ud800' }, p => { p.files[0].markdown = 'binary\0' },
		p => { p.files[0].size = 0 }, p => { p.files[0].sourceSize = MAX_MARKDOWN_SIZE + 1 },
		p => { p.files[0].sha256 = '0'.repeat(64) }, p => { p.files[0].markdown += 'tampered' },
		p => { p.results = [] }, p => { p.results[0].status = 'saved' },
		p => { p.results[0].duplicateOf = 'injected.md' }, p => { p.summary.ready = 99 },
		p => { p.results.push({ ...p.results[0] }) }
	]
	for (const mutate of mutations) { const pack = packageOf(); mutate(pack); await assert.rejects(parse(pack), /预处理包无效/) }
	await assert.rejects(parseMarkdownImportPackage('{broken'), /不是有效的 JSON/)
	await assert.rejects(parseMarkdownImportPackage('null'), /字段/)
})

test('byte, text, file-count and report-count limits cannot be bypassed by package metadata', async () => {
	await assert.rejects(parse(packageOf([{ name: '大文件.md', text: '中'.repeat(Math.floor(MAX_MARKDOWN_SIZE / 3) + 1) }])), /512 KB/)
	await assert.rejects(parse(packageOf(Array.from({ length: 101 }, (_, i) => ({ name: `${i}.md`, text: 'x' })))), /100/)
	await assert.rejects(parse(packageOf(Array.from({ length: 9 }, (_, i) => ({ name: `${i}.md`, text: 'x'.repeat(MAX_MARKDOWN_SIZE) })))), /4 MB/)
	const pack = packageOf(); pack.results = Array(1001).fill(pack.results[0]); await assert.rejects(parse(pack), /1000/)
	let read = false
	await assert.rejects(readMarkdownImportPackage({ size: MAX_IMPORT_PACKAGE_SIZE + 1, async arrayBuffer() { read = true } }), /8 MB/)
	assert.equal(read, false)
	await assert.rejects(readMarkdownImportPackage(new File([new Uint8Array([0xff, 0xfe])], 'bad.json')), /UTF-8/)
	await assert.rejects(readMarkdownImportPackage({ size: 1, async arrayBuffer() { return new Uint8Array(2).buffer } }), /实际包大小/)
	await assert.rejects(parseMarkdownImportPackage(' '.repeat(MAX_IMPORT_PACKAGE_SIZE + 1)), /8 MB/)
})

test('rejected preprocessing results stay visible and do not create placeholder notes', async () => {
	const pack = packageOf()
	pack.results.push({ relativePath: '空.md', status: 'rejected', code: 'empty', message: 'Empty Markdown' })
	pack.summary.scanned++; pack.summary.rejected++
	const decoded = await parse(pack), imported = await importAndCapture(decoded.files)
	assert.equal(decoded.results.at(-1).code, 'empty')
	assert.equal(imported.saved.length, 1)
	const empty = await parse(packageOf([])); assert.deepEqual(empty.files, [])
})

test('cancellation or account change during package imports stops all later saves', async () => {
	const decoded = await parse(packageOf([{ name: '一.md', text: 'a' }, { name: '二.md', text: 'b' }]))
	for (const mode of ['cancel', 'account']) {
		const controller = new AbortController(); let identity = 'alice', writes = 0
		const imported = await importAndCapture(decoded.files, {
			signal: controller.signal, currentIdentity: () => identity,
			save: async note => { writes++; if (mode === 'cancel') controller.abort(); else identity = 'bob'; return note }
		})
		assert.equal(writes, 1); assert.deepEqual(imported.results.map(item => item.status), ['saved', 'cancelled'])
	}
	const controller = new AbortController()
	await assert.rejects(readMarkdownImportPackage({ size: 1, async arrayBuffer() { controller.abort(); return new Uint8Array([0]).buffer } }, { signal: controller.signal }), { name: 'AbortError' })
})

function pageHarness({ switchDuringRead = false, invalid = false, directoryFiles = [], notes = [], chooseFiles, processFiles } = {}) {
	const require = createRequire(path.join(findToolchain(), 'package.json')), vue = require('vue')
	const source = fs.readFileSync(new URL('../pages/notes/notes.vue', import.meta.url), 'utf8')
	const script = source.match(/<script setup>([\s\S]*?)<\/script>/)[1].replace(/^import[\s\S]*?from ['"][^'"]+['"]\r?\n/gm, '')
	const user = vue.reactive({ id: 'alice', cloud: true, loggedIn: true }), calls = []
	const context = {
		...vue, console, AbortController, user, notes, storeState: {}, DEFAULT_CATEGORIES: [],
		prepareDirectorySelection, buildImportFolderRows, compareImportPaths, noteInImportFolder,
		onShow() {}, onHide() {}, onBeforeUnmount() {}, ensureUserLoaded() {}, ensureNotesLoaded: async () => {},
		consumeSearchFocus: () => false, searchNotes: () => [], currentAuthorName: () => '作者', saveNote() {}, createNoteId() {},
		pickFiles: async options => { calls.push(options.directory ? 'folder' : 'direct'); return chooseFiles ? chooseFiles(options) : options.directory ? directoryFiles : [] },
		pickFile: async options => { calls.push(options.accept); return new File(['{}'], 'pack.json') },
		readMarkdownImportPackage: async () => { if (invalid) throw new Error('包校验失败'); if (switchDuringRead) user.id = 'bob'; return { files: [new File(['# text'], '一.md')], results: [{ relativePath: '一.md', status: 'ready' }] } },
		importFilesAsNotes: async (files, options) => {
			calls.push('save')
			if (processFiles) return processFiles(files, options)
			const results = files.map(file => ({ name: file.name, id: file.name, status: 'saved' }))
			options.onProgress({ completed: files.length, total: files.length, name: '', results })
			return results
		}
	}
	const api = vm.runInNewContext(script + ';({batchImport,cancelImport,importPhase,importSummary,importResults,importNotice,importReport,importError,importing,selectFolder,folderRows,filtered,hasImportFolders})', context)
	return { api, calls, user }
}

test('empty or unsupported folder selections cannot be presented as a completed zero-item import', async () => {
	for (const directoryFiles of [[], [{ name: '课件.ppt', webkitRelativePath: '课程/课件.ppt' }]]) {
		const h = pageHarness({ directoryFiles })
		await h.api.batchImport('folder')
		assert.equal(h.api.importPhase.value, 'empty')
		assert.doesNotMatch(h.api.importSummary.value, /导入结束/)
		assert.ok(h.api.importNotice.value || h.api.importError.value)
		assert.deepEqual(h.calls, ['folder'])
	}
})

test('directory selection remains pending with a clear reading status, then completes after actual processing', async () => {
	let select
	const h = pageHarness({ chooseFiles: () => new Promise(resolve => { select = resolve }) })
	const pending = h.api.batchImport('folder')
	assert.equal(h.api.importing.value, true); assert.match(h.api.importSummary.value, /读取目录/)
	select([{ name: '笔记.md', webkitRelativePath: '课程/笔记.md' }]); await pending
	assert.equal(h.api.importPhase.value, 'done'); assert.match(h.api.importSummary.value, /1 篇已保存/)
	assert.equal(h.api.importing.value, false)
})

test('system cancellation and explicit cancellation while selecting report cancellation without a fake completion', async () => {
	const system = pageHarness({ chooseFiles: options => { options.onCancel(); return [] } })
	await system.api.batchImport('folder')
	assert.equal(system.api.importPhase.value, 'cancelled'); assert.match(system.api.importSummary.value, /已取消/)
	const explicit = pageHarness({ chooseFiles: options => new Promise(resolve => {
		options.signal.addEventListener('abort', () => resolve([]))
	}) })
	const pending = explicit.api.batchImport('folder'); explicit.api.cancelImport(); await pending
	assert.equal(explicit.api.importPhase.value, 'cancelled')
	assert.deepEqual(explicit.calls, ['folder']); assert.equal(explicit.api.importing.value, false)
})

test('preflight failure retains its reason and never shows completed zero-item counts', async () => {
	const h = pageHarness({ directoryFiles: [{ name: '笔记.md' }], processFiles: () => { throw new Error('一次最多导入 100 个文件，请分批选择') } })
	await h.api.batchImport('folder')
	assert.equal(h.api.importPhase.value, 'error'); assert.match(h.api.importError.value, /100/)
	assert.match(h.api.importSummary.value, /导入未开始/)
})

test('late progress and completion after account switching cannot restore the previous import panel', async () => {
	let finish, started
	const processing = new Promise(resolve => { started = resolve })
	const h = pageHarness({ directoryFiles: [{ name: '笔记.md' }], processFiles: async (files, options) => {
		started(); await new Promise(resolve => { finish = resolve })
		options.onProgress({ completed: 1, total: 1, results: [{ status: 'saved', id: 'old-account-note' }] })
	} })
	const pending = h.api.batchImport('folder'); await processing
	h.user.id = 'bob'; finish(); await pending
	assert.equal(h.api.importPhase.value, 'idle'); assert.equal(h.api.importResults.value.length, 0)
	assert.equal(h.api.importing.value, false)
})

test('actual library page preserves direct import and stops before saving invalid or switched-account packages', async () => {
	const normal = pageHarness(); await normal.api.batchImport('package')
	assert.deepEqual(normal.calls, ['.json', 'save']); assert.equal(normal.api.importReport.value.length, 1)
	await normal.api.batchImport(); assert.equal(normal.calls.at(-1), 'direct')
	const switched = pageHarness({ switchDuringRead: true }); await switched.api.batchImport('package')
	assert.deepEqual(switched.calls, ['.json']); assert.equal(switched.api.importReport.value.length, 0)
	const invalid = pageHarness({ invalid: true }); await invalid.api.batchImport('package')
	assert.deepEqual(invalid.calls, ['.json']); assert.equal(invalid.api.importError.value, '包校验失败')
	assert.equal(invalid.api.importing.value, false)
})

test('library folder action uses the directory picker and browsing follows original nested paths', async () => {
	const h = pageHarness({
		directoryFiles: [{ name: '第一篇.md', webkitRelativePath: '课程/章节/第一篇.md' }],
		notes: [{ id: 'a', title: '10', category: '课程/章节' }, { id: 'b', title: '2', category: '课程/章节' }, { id: 'c', title: '其他', category: '另一个课程' }]
	})
	await h.api.batchImport('folder'); assert.deepEqual(h.calls, ['folder', 'save'])
	assert.equal(h.api.hasImportFolders.value, true)
	h.api.selectFolder('课程'); assert.deepEqual(Array.from(h.api.filtered.value, note => note.id), ['b', 'a'])
})
