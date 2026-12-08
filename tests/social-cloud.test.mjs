import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { createRequire } from 'node:module'
import { createSocialSynchronizer, SOCIAL_OUTBOX_PREFIX } from '../src/core/socialCloud.js'
import { createSocialController, emptySocial } from '../src/core/socialModel.js'

const require = createRequire(import.meta.url)
const auth = require('../uniCloud-alipay/cloudfunctions/common/zhixu-auth-core/index.js')
const UID_A = 'u_aaaaaaaaaaaaaaaaaaaaaaaa', UID_B = 'u_bbbbbbbbbbbbbbbbbbbbbbbb'
const PUB = 'note_public_001', PRIVATE = 'note_private_a'

function mockDatabase(initial) {
	const tables = new Map(Object.entries(initial).map(([name, rows]) => [name, new Map(rows.map(row => [row._id, structuredClone(row)]))]))
	function collection(name) {
		if (!tables.has(name)) tables.set(name, new Map())
		const rows = tables.get(name)
		const query = (filter = {}, offset = 0, limit = 100, order = null) => ({
			where: next => query(next, offset, limit, order),
			orderBy: (key, direction) => query(filter, offset, limit, { key, direction }),
			skip: next => query(filter, next, limit, order), limit: next => query(filter, offset, next, order),
			async get() {
				let result = [...rows.values()].filter(row => Object.entries(filter).every(([key, value]) => row[key] === value))
				if (order) result.sort((a, b) => String(a[order.key]).localeCompare(String(b[order.key])) * (order.direction === 'desc' ? -1 : 1))
				return { data: structuredClone(result.slice(offset, offset + limit)) }
			},
			async count() { return { total: [...rows.values()].filter(row => Object.entries(filter).every(([key, value]) => row[key] === value)).length } },
			doc(id) {
				return {
					async get() { return { data: rows.has(id) ? [structuredClone(rows.get(id))] : [] } },
					async set(value) { rows.set(id, { ...structuredClone(value), _id: id }); return { updated: 1 } }
				}
			}
		})
		return query()
	}
	return { collection, tables }
}

function serverHarness() {
	const db = mockDatabase({
		'zhixu-users': [{ _id: UID_A, nickname: '同名作者' }, { _id: UID_B, nickname: '同名作者' }],
		notes: [{ _id: PUB, shared: true, owner_id: UID_A }, { _id: PRIVATE, shared: false, owner_id: UID_A }],
		'zhixu-social': []
	})
	const context = { require: name => name === 'zhixu-auth-core' ? auth : require(name), uniCloud: { database: () => db }, module: { exports: {} } }
	vm.createContext(context)
	vm.runInContext(fs.readFileSync(new URL('../uniCloud-alipay/cloudfunctions/zhixu-social/index.obj.js', import.meta.url), 'utf8'), context)
	return { api: context.module.exports, db, tokenA: auth.signToken({ uid: UID_A }), tokenB: auth.signToken({ uid: UID_B }) }
}

test('server validates tokens and strict operation inputs before writing', async () => {
	const h = serverHarness()
	assert.equal((await h.api.set({ kind: 'like', targetId: PUB, active: true })).code, 'TOKEN_INVALID')
	for (const input of [{ kind: 'other', targetId: PUB, active: true }, { kind: 'like', targetId: 'short', active: true }, { kind: 'like', targetId: PUB, active: 'true' }]) {
		assert.equal((await h.api.set({ token: h.tokenA, ...input })).code, 'INVALID_PARAM')
	}
	assert.equal(h.db.tables.get('zhixu-social').size, 0)
	assert.equal((await h.api.counts({ noteIds: Array(51).fill(PUB) })).code, 'INVALID_PARAM')
	assert.equal((await h.api.listMine({ token: h.tokenA, skip: -1 })).code, 'INVALID_PARAM')
})

test('server set is idempotent under retries and public counts aggregate distinct accounts', async () => {
	const h = serverHarness()
	await Promise.all(Array.from({ length: 8 }, () => h.api.set({ token: h.tokenA, kind: 'like', targetId: PUB, active: true })))
	assert.equal(h.db.tables.get('zhixu-social').size, 1)
	assert.equal((await h.api.counts({ noteIds: [PUB] })).counts[PUB], 1)
	await h.api.set({ token: h.tokenB, kind: 'like', targetId: PUB, active: true })
	assert.equal((await h.api.counts({ noteIds: [PUB] })).counts[PUB], 2)
	await h.api.set({ token: h.tokenA, kind: 'like', targetId: PUB, active: false })
	await h.api.set({ token: h.tokenA, kind: 'like', targetId: PUB, active: false })
	assert.equal((await h.api.counts({ noteIds: [PUB] })).counts[PUB], 1)
})

test('private notes cannot be enumerated or favorited by another account', async () => {
	const h = serverHarness()
	assert.equal((await h.api.set({ token: h.tokenA, kind: 'favorite', targetId: PRIVATE, active: true })).ok, true)
	const hidden = await h.api.set({ token: h.tokenB, kind: 'favorite', targetId: PRIVATE, active: true })
	const missing = await h.api.set({ token: h.tokenB, kind: 'favorite', targetId: 'missing_note', active: true })
	assert.equal(hidden.code, 'NOT_AVAILABLE')
	assert.equal(hidden.code, missing.code)
	assert.equal(hidden.message, missing.message)
	assert.equal((await h.api.listMine({ token: h.tokenB, uid: UID_A })).entries.length, 0)
	assert.equal((await h.api.counts({ token: h.tokenB, noteIds: [PRIVATE] })).counts[PRIVATE], undefined)
	assert.equal((await h.api.counts({ noteIds: [PRIVATE] })).counts[PRIVATE], undefined)
	assert.equal((await h.api.counts({ token: h.tokenA, noteIds: [PRIVATE] })).counts[PRIVATE], 0)
})

test('following uses verified author uid and snapshots expose only the requesting owner', async () => {
	const h = serverHarness()
	assert.equal((await h.api.set({ token: h.tokenA, kind: 'follow', targetId: UID_A, active: true })).code, 'NOT_AVAILABLE')
	assert.equal((await h.api.set({ token: h.tokenA, kind: 'follow', targetId: 'nickname', active: true })).code, 'NOT_AVAILABLE')
	await h.api.set({ token: h.tokenA, uid: UID_B, kind: 'follow', targetId: UID_B, active: true })
	const a = await h.api.listMine({ token: h.tokenA })
	assert.equal(a.entries[0].targetId, UID_B)
	assert.equal(a.entries[0].name, '同名作者')
	assert.equal((await h.api.listMine({ token: h.tokenB })).entries.length, 0)
})

test('revoked notes disappear from other users snapshots and false can still clean old state', async () => {
	const h = serverHarness()
	await h.api.set({ token: h.tokenB, kind: 'favorite', targetId: PUB, active: true })
	h.db.tables.get('notes').get(PUB).shared = false
	assert.equal((await h.api.listMine({ token: h.tokenB })).entries.length, 0)
	assert.equal((await h.api.counts({ token: h.tokenB, noteIds: [PUB] })).counts[PUB], undefined)
	assert.equal((await h.api.set({ token: h.tokenB, kind: 'favorite', targetId: PUB, active: false })).ok, true)
	assert.equal([...h.db.tables.get('zhixu-social').values()][0].active, false)
})

test('filtered pagination advances by raw rows and cannot truncate a snapshot at an empty visible page', async () => {
	const h = serverHarness()
	const table = h.db.tables.get('zhixu-social')
	for (let i = 0; i < 3; i += 1) table.set(`s_${i}`, { _id: `s_${i}`, owner_id: UID_B, kind: 'favorite', target_id: i === 2 ? PUB : PRIVATE, active: true })
	const first = await h.api.listMine({ token: h.tokenB, limit: 2 })
	assert.equal(first.entries.length, 0)
	assert.equal(first.hasMore, true)
	assert.equal(first.nextSkip, 2)
	const next = await h.api.listMine({ token: h.tokenB, limit: 2, skip: first.nextSkip })
	assert.equal(next.entries[0].targetId, PUB)
	assert.equal(next.hasMore, false)
})

test('note metrics retry IDs are idempotent and do not mutate note versions', async () => {
	const h = serverHarness(), before = structuredClone(h.db.tables.get('notes').get(PUB))
	const event = { targetId: PUB, kind: 'view', eventId: 'browser_random_event_0001' }
	await Promise.all(Array.from({ length: 8 }, () => h.api.recordMetric(event)))
	assert.equal(h.db.tables.get('zhixu-note-metrics').size, 1)
	assert.equal((await h.api.metricCounts({ targetId: PUB })).metrics.views, 1)
	await h.api.recordMetric({ ...event, kind: 'download' })
	await h.api.recordMetric({ ...event, kind: 'download', eventId: 'browser_random_event_0002' })
	assert.equal((await h.api.metricCounts({ targetId: PUB })).metrics.downloads, 2)
	assert.deepEqual(h.db.tables.get('notes').get(PUB), before)
})

test('private metrics require the author token and do not reveal existence to strangers', async () => {
	const h = serverHarness(), event = { targetId: PRIVATE, kind: 'view', eventId: 'browser_random_event_0001' }
	assert.equal((await h.api.recordMetric(event)).code, 'NOT_AVAILABLE')
	assert.equal((await h.api.recordMetric({ ...event, token: h.tokenB })).code, 'NOT_AVAILABLE')
	assert.equal((await h.api.metricCounts({ targetId: PRIVATE })).code, (await h.api.metricCounts({ targetId: 'missing_note' })).code)
	assert.equal((await h.api.recordMetric({ ...event, token: h.tokenA })).ok, true)
	assert.equal((await h.api.metricCounts({ targetId: PRIVATE, token: h.tokenA })).metrics.views, 1)
	assert.equal((await h.api.metricCounts({ targetId: PRIVATE, token: 'bad' })).ok, false)
})

test('metric inputs are strict and withdrawing public access hides previous totals', async () => {
	const h = serverHarness(), event = { targetId: PUB, kind: 'view', eventId: 'browser_random_event_0001' }
	for (const patch of [{ kind: 'like' }, { eventId: '../bad' }, { targetId: 'bad' }]) assert.equal((await h.api.recordMetric({ ...event, ...patch })).code, 'INVALID_PARAM')
	await h.api.recordMetric(event)
	h.db.tables.get('notes').get(PUB).shared = false
	assert.equal((await h.api.metricCounts({ targetId: PUB })).code, 'NOT_AVAILABLE')
	assert.equal((await h.api.metricCounts({ targetId: PUB, token: h.tokenA })).metrics.views, 1)
})

function clientHarness(request = async () => ({}), records = new Map()) {
	let identity = { loggedIn: true, cloud: true, id: UID_A }
	let saved = { token: 'token-a', user: { uid: UID_A } }
	const state = emptySocial(), status = {}, timers = new Map()
	const storage = { getItem: key => records.get(key), setItem: (key, value) => records.set(key, value) }
	const local = createSocialController({ state, identity: () => identity, storage: () => storage })
	let nextTimer = 0
	const calls = []
	const sync = createSocialSynchronizer({
		identity: () => identity, session: () => saved, storage: () => storage,
		readLocal: () => local.activate(), applyRemote: (...args) => local.applyCloud(...args),
		request: (...args) => { calls.push(args); return request(...args) }, onState: patch => Object.assign(status, patch),
		setTimer: callback => { timers.set(++nextTimer, callback); return nextTimer }, clearTimer: id => timers.delete(id)
	})
	sync.activate()
	return {
		state, status, records, local, sync, calls, timers,
		switchTo(uid, token = 'token-' + uid) {
			identity = uid ? { loggedIn: true, cloud: true, id: uid } : {}
			saved = uid ? { token, user: { uid } } : null
			local.activate(); sync.activate()
		}
	}
}
const emptyRemote = (method, payload) => method === 'listMine' ? { entries: [], hasMore: false } : method === 'counts' ? { counts: Object.fromEntries(payload.noteIds.map(id => [id, 0])) } : { ok: true }
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done }); return { promise, resolve } }

test('failed and undeployed operations remain durable, retry on demand and restore after reload', async () => {
	let online = false
	const records = new Map()
	const h = clientHarness(async (method, payload) => {
		if (!online) throw Object.assign(Error('not deployed'), { code: 'CLOUD_NOT_DEPLOYED' })
		return emptyRemote(method, payload)
	}, records)
	h.local.toggleFavorite(PUB)
	h.sync.enqueue('favorite', PUB, true)
	assert.equal((await h.sync.sync()).ok, false)
	assert.equal(h.status.status, 'not-deployed')
	assert.equal(JSON.parse(records.get(SOCIAL_OUTBOX_PREFIX + UID_A)).items.length, 1)
	assert.equal(h.timers.size, 0, 'errors must not start an unbounded automatic retry loop')
	const reloaded = clientHarness(async (method, payload) => emptyRemote(method, payload), records)
	await reloaded.sync.sync()
	assert.equal(reloaded.calls[0][0], 'set')
	assert.equal(reloaded.calls[0][1].targetId, PUB)
	assert.equal(JSON.parse(records.get(SOCIAL_OUTBOX_PREFIX + UID_A)).items.length, 0)
	online = true
})

test('a superseded in-flight set cannot drop the newer intent for the same target', async () => {
	const first = deferred()
	let sets = 0
	const h = clientHarness(async (method, payload) => {
		if (method === 'set' && sets++ === 0) return first.promise
		return emptyRemote(method, payload)
	})
	h.local.toggleFavorite(PUB); h.sync.enqueue('favorite', PUB, true)
	const running = h.sync.sync()
	h.local.toggleFavorite(PUB); h.sync.enqueue('favorite', PUB, false)
	first.resolve({ ok: true })
	await running
	assert.deepEqual(h.calls.filter(call => call[0] === 'set').map(call => call[1].active), [true, false])
	assert.equal(h.local.isFavorite(PUB), false)
	assert.equal(h.status.pending, 0)
})

test('switching accounts while a request waits neither reuses the new token nor merges old data', async () => {
	const waiting = deferred()
	const h = clientHarness(async method => method === 'set' ? waiting.promise : { entries: [{ kind: 'favorite', targetId: PUB, active: true }], hasMore: false })
	h.local.toggleFavorite(PUB); h.sync.enqueue('favorite', PUB, true)
	const running = h.sync.sync()
	h.switchTo(UID_B, 'token-b')
	waiting.resolve({ ok: true })
	assert.equal((await running).reason, 'session-changed')
	assert.equal(h.local.isFavorite(PUB), false)
	assert.equal(h.calls[0][2].token, 'token-a')
	assert.equal(JSON.parse(h.records.get(SOCIAL_OUTBOX_PREFIX + UID_A)).items.length, 1)
	assert.equal(JSON.parse(h.records.get(SOCIAL_OUTBOX_PREFIX + UID_B)).items.length, 0)
})

test('an action created during a snapshot pull overlays the remote result and survives to the next flush', async () => {
	const waiting = deferred()
	const h = clientHarness(async (method, payload) => method === 'listMine' ? waiting.promise : emptyRemote(method, payload))
	const running = h.sync.sync([PUB])
	h.local.toggleLike(PUB); h.sync.enqueue('like', PUB, true)
	waiting.resolve({ entries: [], hasMore: false })
	await running
	assert.equal(h.local.isLiked(PUB), true)
	assert.equal(h.local.likeCount(PUB), 1)
	assert.equal(h.status.pending, 1)
	assert.equal(JSON.parse(h.records.get(SOCIAL_OUTBOX_PREFIX + UID_A)).items[0].active, true)
})

test('a second browser pulls favorites, uid follows and genuine shared counts', async () => {
	const server = serverHarness()
	await server.api.set({ token: server.tokenA, kind: 'favorite', targetId: PUB, active: true })
	await server.api.set({ token: server.tokenA, kind: 'follow', targetId: UID_B, active: true })
	await server.api.set({ token: server.tokenB, kind: 'like', targetId: PUB, active: true })
	const h = clientHarness(async (method, payload) => {
		const result = await server.api[method]({ ...payload, token: server.tokenA })
		if (!result.ok) throw Object.assign(Error(result.message), { code: result.code })
		return result
	})
	assert.equal((await h.sync.sync([PUB])).ok, true)
	assert.equal(h.local.isFavorite(PUB), true)
	assert.equal(h.local.isFollowing({ ownerId: UID_B }), true)
	assert.equal(h.local.isLiked(PUB), false)
	assert.equal(h.local.likeCount(PUB), 1)
	assert.equal(h.status.status, 'synced')
})

test('pending false overlays an older remote true without reviving the removed favorite or like', async () => {
	const waiting = deferred()
	const h = clientHarness(async (method, payload) => {
		if (method === 'listMine') return waiting.promise
		if (method === 'counts') return { counts: { [PUB]: 4 } }
		return emptyRemote(method, payload)
	})
	h.local.applyCloud([{ kind: 'favorite', targetId: PUB, active: true }, { kind: 'like', targetId: PUB, active: true }], { [PUB]: 4 }, [])
	const running = h.sync.sync([PUB])
	h.local.toggleFavorite(PUB); h.sync.enqueue('favorite', PUB, false)
	h.local.toggleLike(PUB); h.sync.enqueue('like', PUB, false)
	waiting.resolve({ entries: [{ kind: 'favorite', targetId: PUB, active: true }, { kind: 'like', targetId: PUB, active: true }], hasMore: false })
	await running
	assert.equal(h.local.isFavorite(PUB), false)
	assert.equal(h.local.isLiked(PUB), false)
	assert.equal(h.local.likeCount(PUB), 3)
	assert.equal(h.status.pending, 2)
})

test('a temporarily unavailable target keeps its durable intent while other targets finish', async () => {
	const h = clientHarness(async (method, payload) => {
		if (method === 'set' && payload.targetId === PRIVATE) throw Object.assign(Error('not available'), { code: 'NOT_AVAILABLE' })
		return emptyRemote(method, payload)
	})
	h.local.toggleFavorite(PRIVATE); h.sync.enqueue('favorite', PRIVATE, true)
	h.local.toggleFavorite(PUB); h.sync.enqueue('favorite', PUB, true)
	await h.sync.sync()
	const queued = JSON.parse(h.records.get(SOCIAL_OUTBOX_PREFIX + UID_A)).items
	assert.equal(queued.length, 1)
	assert.equal(queued[0].targetId, PRIVATE)
	assert.equal(h.local.isFavorite(PRIVATE), true)
	assert.equal(h.status.pending, 1)
	assert.equal(h.timers.size, 0)
})

test('snapshot pages with no readable rows still continue and count requests respect the 50-id bound', async () => {
	const h = clientHarness(async (method, payload) => {
		if (method === 'listMine') return payload.skip === 0 ? { entries: [], hasMore: true, nextSkip: 100 }
			: { entries: [{ kind: 'favorite', targetId: PUB, active: true }], hasMore: false }
		return emptyRemote(method, payload)
	})
	await h.sync.sync(Array.from({ length: 121 }, (_, index) => `note_${index.toString().padStart(4, '0')}`))
	assert.equal(h.local.isFavorite(PUB), true)
	assert.equal(h.calls.filter(call => call[0] === 'listMine').length, 2)
	assert.deepEqual(h.calls.filter(call => call[0] === 'counts').map(call => call[1].noteIds.length), [50, 50, 21])
})

test('incomplete remote pages do not replace a complete local snapshot', async () => {
	const h = clientHarness(async () => ({ entries: [], hasMore: true, nextSkip: 0 }))
	h.local.toggleFavorite(PUB)
	const result = await h.sync.sync()
	assert.equal(result.ok, false)
	assert.equal(result.error.code, 'INCOMPLETE_SNAPSHOT')
	assert.equal(h.local.isFavorite(PUB), true)
})

test('queue storage failures are visible while in-memory intent stays available for a later retry', async () => {
	const state = emptySocial(), status = {}
	const sync = createSocialSynchronizer({
		identity: () => ({ loggedIn: true, cloud: true, id: UID_A }), session: () => ({ token: 'a', user: { uid: UID_A } }),
		storage: () => ({ getItem: () => null, setItem: () => { throw Error('quota') } }), readLocal: () => state,
		request: async () => { throw Object.assign(Error('offline'), { code: 'NETWORK_ERROR' }) },
		onState: patch => Object.assign(status, patch), setTimer: () => 1, clearTimer() {}
	})
	sync.activate()
	sync.enqueue('like', PUB, true)
	assert.equal(status.pending, 1)
	assert.match(status.message, /仅保留在本次会话/)
	await sync.sync()
	assert.equal(status.pending, 1)
	assert.match(status.message, /仅保留在本次会话/)
})

test('deleting false state for a target never used does not create storage tombstones', async () => {
	const h = serverHarness()
	assert.equal((await h.api.set({ token: h.tokenA, kind: 'favorite', targetId: 'missing_note', active: false })).ok, true)
	assert.equal(h.db.tables.get('zhixu-social').size, 0)
})

function favoritesPageHarness(ids, fetchNote) {
	const user = { loggedIn: true, cloud: true, id: UID_A }
	let onIdentityChange
	const social = { favorites: Object.fromEntries(ids.map(id => [id, true])) }
	const context = {
		computed: getter => ({ get value() { return getter() } }), ref: value => ({ value }),
		watch: (getter, callback) => { onIdentityChange = callback }, onShow() {},
		notes: [], social, user, ensureNotesLoaded: () => Promise.resolve(), ensureSocialLoaded() {},
		socialSyncState: {}, syncSocialFromCloud: async () => ({ ok: true }),
		cloudGetNote: fetchNote, fromCloudNote: note => note,
		isFavorite: id => Boolean(social.favorites[id]), socialScope: user => user.cloud && user.id ? `cloud:${user.id}` : 'guest'
	}
	vm.createContext(context)
	const source = fs.readFileSync(new URL('../pages/favorites/favorites.vue', import.meta.url), 'utf8').match(/<script setup>([\s\S]*?)<\/script>/)[1].replace(/^import .*$/gm, '')
	const api = vm.runInContext(source + '\n;({refreshSocial,loadMoreFavorites,favoriteNotes,unloadedIds,loadingFavorites});', context)
	return { api, switchTo(uid) { user.id = uid; onIdentityChange() } }
}

test('favorites page resolves notes missing from a new device in bounded batches', async () => {
	const ids = Array.from({ length: 21 }, (_, index) => `favorite_${index.toString().padStart(3, '0')}`)
	let concurrent = 0, maximum = 0
	const h = favoritesPageHarness(ids, async id => {
		concurrent += 1; maximum = Math.max(maximum, concurrent)
		await Promise.resolve()
		concurrent -= 1
		return { id, title: id, published: true }
	})
	await h.api.refreshSocial()
	assert.equal(h.api.favoriteNotes.value.length, 20)
	assert.equal(h.api.unloadedIds.value.length, 1)
	assert.ok(maximum <= 5)
	await h.api.loadMoreFavorites()
	assert.equal(h.api.favoriteNotes.value.length, 21)
	assert.equal(h.api.unloadedIds.value.length, 0)
})

test('favorites page ignores private note responses that complete after an account switch', async () => {
	const waiting = deferred()
	const h = favoritesPageHarness([PRIVATE], () => waiting.promise)
	const running = h.api.refreshSocial()
	await Promise.resolve(); await Promise.resolve()
	h.switchTo(UID_B)
	waiting.resolve({ id: PRIVATE, title: 'private', ownerId: UID_A, published: false })
	await running
	assert.equal(h.api.favoriteNotes.value.length, 0)
	assert.equal(h.api.loadingFavorites.value, false)
})
