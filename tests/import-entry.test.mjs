import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { requestBatchImport, consumeBatchImport } from '../src/core/importNavigation.js'

const home = fs.readFileSync(new URL('../pages/index/index.vue', import.meta.url), 'utf8')
const notes = fs.readFileSync(new URL('../pages/notes/notes.vue', import.meta.url), 'utf8')

test('both local-import entries request the notes import menu rather than opening a new note or IDE', () => {
	consumeBatchImport()
	const routes = []
	const goNotes = home.match(/function goNotes\(\) \{[\s\S]*?\n\}/)[0]
	const goImport = home.match(/function goImport\(\) \{[\s\S]*?\n\}/)[0]
	vm.runInNewContext(goNotes + '\n' + goImport + '\ngoImport()', { requestBatchImport, uni: { switchTab: options => routes.push(options.url) } })
	assert.deepEqual(routes, ['/pages/notes/notes'])
	assert.equal(consumeBatchImport(), true)
	assert.equal(consumeBatchImport(), false)
	assert.match(home, /<view class="lab-card" @click="goImport">[\s\S]*?<text class="lab-title">本地文件导入<\/text>/)
	assert.match(home, /class="lab-link book-link" @click="goImport">打开批量导入/)
})

test('notes consumes the import request once, exposes all three sources and opens no file picker automatically', async () => {
	consumeBatchImport()
	let show, hide, scrolls = 0
	const script = notes.match(/<script setup>([\s\S]*?)<\/script>/)[1].replace(/import[\s\S]*?from\s+['"][^'"]+['"]/g, '')
	const api = vm.runInNewContext(script + '\n;({importChooser,importControl,importSources})', {
		ref: value => ({ value }), computed: getter => ({ get value() { return getter() } }), watch() {},
		onShow: callback => { show = callback }, onHide: callback => { hide = callback }, onBeforeUnmount() {},
		nextTick: callback => Promise.resolve().then(callback),
		ensureNotesLoaded: () => Promise.resolve(), consumeBatchImport, consumeSearchFocus: () => false,
		pickFiles() { assert.fail('navigation must not open a picker without a user gesture') }
	})
	api.importControl.value = { scrollIntoView() { scrolls++ } }
	requestBatchImport(); show(); await Promise.resolve()
	assert.equal(api.importChooser.value, true)
	assert.equal(scrolls, 1)
	assert.deepEqual(Array.from(api.importSources, option => option.id), ['folder', 'files', 'package'])
	assert.match(notes, /@click="batchImport\(option.id\)"/)
	hide(); assert.equal(api.importChooser.value, false)
	show(); assert.equal(api.importChooser.value, false)
})
