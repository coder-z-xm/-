import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'

const source = fs.readFileSync(new URL('../components/note-actions/note-actions.vue', import.meta.url), 'utf8')

function harness({ editable = true, local = true, note = { id: 'note_1', title: '测试' } } = {}) {
	const script = source.match(/<script setup>([\s\S]*?)<\/script>/)[1].replace(/^import .*$/gm, '')
	const calls = []
	const context = {
		ref: value => ({ value }),
		computed: fn => ({ get value() { return fn() } }),
		defineProps: () => ({ note, compact: false }),
		canEditNote: () => editable,
		getNoteById: () => local ? note : null,
		requestNoteDelete: target => calls.push(['delete', target.id]),
		uni: { navigateTo: options => calls.push(['edit', options.url]) }
	}
	const api = vm.runInNewContext(script + '\n;({ manageable, editNote, removeNote });', context)
	return { api, calls, note }
}

test('note actions only appear for editable notes that exist locally', () => {
	assert.equal(harness().api.manageable.value, true)
	assert.equal(harness({ editable: false }).api.manageable.value, false)
	assert.equal(harness({ local: false }).api.manageable.value, false)
	assert.equal(harness({ note: { id: '' } }).api.manageable.value, false)
})

test('edit opens the editor and delete delegates to the shared confirmation flow', () => {
	const { api, calls, note } = harness()
	api.editNote()
	api.removeNote()
	assert.deepEqual(calls[0], ['edit', '/pages/editor/editor?id=' + encodeURIComponent(note.id)])
	assert.deepEqual(calls[1], ['delete', note.id])
	assert.equal(calls.some(([kind]) => kind === 'detail'), false)
})

test('the template stops row navigation and right-click menus around the buttons', () => {
	assert.match(source, /@pointerdown\.stop/)
	assert.match(source, /@click\.stop/)
	assert.match(source, /@contextmenu\.stop\.prevent/)
	assert.match(source, /@click\.stop="removeNote"/)
	assert.match(source, /@click\.stop="editNote"/)
	assert.doesNotMatch(source, /pages\/detail\/detail/)
})
