import test from 'node:test'
import assert from 'node:assert/strict'
import { createNoteMetrics } from '../src/core/noteMetrics.js'
const cloudNote = { id: 'note_public_001', ownerId: 'owner_001' }
const localNote = { id: 'local_001', ownerId: 'local' }
function harness(overrides = {}) {
	const records = overrides.records || new Map(), calls = []
	let scope = 'alice', clock = 1800000, nonce = 0
	const options = {
		identity: () => scope, now: () => clock, randomId: () => 'random_event_' + String(++nonce).padStart(12, '0'),
		storage: () => ({ getItem: key => records.get(key), setItem: (key, value) => records.set(key, value) }),
		request: async (method, payload) => { calls.push({ method, ...payload, scope }); throw new Error('offline') }, ...overrides
	}
	const client = createNoteMetrics(options)
	return { client, records, calls, options, switchTo(value) { scope = value }, advance(ms) { clock += ms } }
}

test('local views are deduplicated for 30 minutes and downloads remain distinct', async () => {
	const h = harness()
	await h.client.record(localNote, 'view'); await h.client.record(localNote, 'view')
	await h.client.record(localNote, 'download'); await h.client.record(localNote, 'download')
	assert.equal(h.client.snapshot(localNote).views, 1); assert.equal(h.client.snapshot(localNote).downloads, 2)
	h.advance(1800000); await h.client.record(localNote, 'view')
	assert.equal(h.client.snapshot(localNote).views, 2); assert.equal(h.calls.length, 0)
	const restarted = createNoteMetrics(h.options)
	await restarted.record(localNote, 'view'); assert.equal(restarted.snapshot(localNote).views, 2)
})

test('offline cloud events survive reload with the same retry ID and become global counts', async () => {
	const h = harness()
	await h.client.record(cloudNote, 'view')
	assert.equal(h.client.snapshot(cloudNote).pending, 1)
	const queuedId = h.calls[0].eventId, sent = []
	const restarted = createNoteMetrics({ ...h.options, request: async (method, payload) => { sent.push({ method, ...payload }); return { targetId: payload.targetId, metrics: { views: 12, downloads: 4 } } } })
	const result = await restarted.refresh(cloudNote)
	assert.equal(sent[0].eventId, queuedId); assert.equal(result.views, 12)
	assert.equal(result.pending, 0); assert.equal(result.source, 'cloud')
})

test('switching accounts does not send an old pending event under the new scope', async () => {
	const h = harness()
	await h.client.record(cloudNote, 'view'); h.switchTo('bob')
	assert.equal(h.client.snapshot(cloudNote).views, 0)
	await h.client.record(cloudNote, 'view')
	assert.deepEqual(h.calls.map(call => call.scope), ['alice', 'bob'])
	h.switchTo('alice'); assert.equal(h.client.snapshot(cloudNote).pending, 1)
})

test('late responses after an account change are discarded from visible results', async () => {
	let resolve
	const h = harness({ request: () => new Promise(done => { resolve = done }) })
	const work = h.client.record(cloudNote, 'view')
	h.switchTo('bob'); resolve({ targetId: cloudNote.id, metrics: { views: 50, downloads: 5 } })
	assert.equal(await work, null)
	assert.equal(h.client.snapshot(cloudNote).views, 0)
	h.switchTo('alice'); assert.equal(h.client.snapshot(cloudNote).pending, 1)
})

test('a full queue rejects a new event and preserves all accepted events', async () => {
	const h = harness()
	for (let index = 0; index < 100; index++) await h.client.record(cloudNote, 'download')
	const result = await h.client.record(cloudNote, 'download')
	assert.equal(result.downloads, 100); assert.equal(result.pending, 100); assert.equal(result.limited, true)
	const saved = JSON.parse([...h.records.values()][0]); assert.equal(saved.pending.length, 100)
})

test('quota and missing storage are reported honestly without claiming persistence', async () => {
	for (const storage of [() => null, () => ({ getItem() { return null }, setItem() { throw new Error('quota') } })]) {
		const h = harness({ storage })
		const result = await h.client.record(localNote, 'download')
		assert.equal(result.downloads, 1); assert.equal(result.durable, false)
	}
})

test('new events arriving during a request are flushed without replacing earlier events', async () => {
	let release, first = true, total = 0
	const h = harness({ request: async (method, payload) => {
		if (first) { first = false; await new Promise(resolve => { release = resolve }) }
		return { targetId: payload.targetId, metrics: { views: 0, downloads: ++total } }
	} })
	const a = h.client.record(cloudNote, 'download'), b = h.client.record(cloudNote, 'download')
	release(); await Promise.all([a, b])
	assert.equal(total, 2); assert.equal(h.client.snapshot(cloudNote).pending, 0)
})

test('counting never fabricates an original-note identity for an inline snapshot', async () => {
	const h = harness()
	await assert.rejects(h.client.record({ title: '快照' }, 'view'), /参数无效/)
	assert.equal(h.calls.length, 0)
})
