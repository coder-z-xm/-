import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
function harness() {
	const source = fs.readFileSync(new URL('../src/core/noteActions.js', import.meta.url), 'utf8').replace(/^import .*$/gm, '').replace(/export /g, '')
	const modals = [], deleted = [], toasts = [], user = { loggedIn: true, cloud: true, id: 'A' }
	const api = vm.runInNewContext(source + ';({ requestNoteDelete })', {
		user, canEditNote: () => true, deleteNote: async id => { deleted.push(id); return { ok: true } },
		uni: { showModal: modal => modals.push(modal), showToast: toast => toasts.push(toast) }
	})
	return { api, modals, deleted, toasts, user }
}
test('one click opens confirmation; repeated clicks share a single delete; cancel permits retry', async () => {
	const h = harness(), note = { id: 'one' }
	const first = h.api.requestNoteDelete(note)
	assert.equal(h.modals.length, 1); assert.equal(h.api.requestNoteDelete(note), first)
	await h.modals[0].success({ confirm: true })
	assert.equal(await first, true); assert.deepEqual(h.deleted, ['one'])
	const second = h.api.requestNoteDelete(note)
	await h.modals[1].success({ confirm: false }); assert.equal(await second, false)
	const retry = h.api.requestNoteDelete(note)
	assert.equal(h.modals.length, 3); h.modals[2].fail(); assert.equal(await retry, false)
})
test('switching accounts before confirmation aborts deletion', async () => {
	const h = harness(), pending = h.api.requestNoteDelete({ id: 'one' })
	h.user.id = 'B'; await h.modals[0].success({ confirm: true })
	assert.equal(await pending, false); assert.deepEqual(h.deleted, [])
	assert.match(h.toasts[0].title, /切换/)
})
