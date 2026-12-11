import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
const source = fs.readFileSync(new URL('../src/core/cloud.js', import.meta.url), 'utf8').replace(/export /g, '')
function harness() {
	const storage = new Map(), listeners = new Map()
	let finish, broken = false
	const api = vm.runInNewContext(source + ';({ cloudMe, cloudUpdateProfile, saveCloudSession, readCloudSession, clearCloudSession, subscribeCloudSession })', {
		window: { addEventListener: (type, fn) => listeners.set(type, fn) },
		localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value), removeItem: key => { if (broken) throw new Error('storage blocked'); storage.delete(key) } },
		uniCloud: { importObject: () => ({ me: () => new Promise(resolve => { finish = resolve }), updateProfile: () => new Promise(resolve => { finish = resolve }) }) }
	})
	return { api, finish: value => finish(value), storage, listeners, breakStorage: () => { broken = true } }
}
const session = uid => ({ token: 'token-' + uid, user: { uid, nickname: uid } })
test('late me/profile responses cannot restore a previous account', async () => {
	for (const method of ['cloudMe', 'cloudUpdateProfile']) {
		const h = harness(); h.api.saveCloudSession(session('A'))
		const pending = h.api[method]({ nickname: 'old name' })
		h.api.saveCloudSession(session('B'))
		h.finish({ ok: true, user: session('A').user })
		await assert.rejects(pending, error => error.code === 'SESSION_CHANGED')
		assert.equal(h.api.readCloudSession().user.uid, 'B')
	}
})
test('logout remains effective when storage deletion fails and an earlier request finishes late', async () => {
	const h = harness(); h.api.saveCloudSession(session('A'))
	const pending = h.api.cloudMe(), events = []
	h.api.subscribeCloudSession(value => events.push(value))
	h.breakStorage(); h.api.clearCloudSession()
	assert.equal(h.api.readCloudSession(), null); assert.equal(events[0], null)
	h.finish({ ok: true, user: session('A').user })
	await assert.rejects(pending, error => error.code === 'SESSION_CHANGED')
	assert.equal(h.api.readCloudSession(), null)
})
test('cross-tab storage changes invalidate the memory session and notify identity subscribers', () => {
	const h = harness(); h.api.saveCloudSession(session('A'))
	const seen = []; h.api.subscribeCloudSession(value => seen.push(value?.user.uid || null))
	h.storage.set('zhixu:cloud-session:v1', JSON.stringify(session('B')))
	h.listeners.get('storage')({ key: 'zhixu:cloud-session:v1' })
	assert.equal(h.api.readCloudSession().user.uid, 'B'); assert.deepEqual(seen, ['B'])
	h.storage.clear(); h.listeners.get('storage')({ key: null })
	assert.deepEqual(seen, ['B', null])
})
