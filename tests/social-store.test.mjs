import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { authorIdentity, createSocialController, emptySocial, LEGACY_SOCIAL_KEY, normalizeSocialSnapshot, SOCIAL_STORAGE_PREFIX, sortPublicNotes } from '../src/core/socialModel.js'
import { createSocialSynchronizer, emptySocialSyncState } from '../src/core/socialCloud.js'

function harness(initial = {}) {
	const records = new Map(Object.entries(initial))
	let identity = {}
	const state = emptySocial()
	const storage = { getItem: key => records.get(key), setItem: (key, value) => records.set(key, value) }
	const store = createSocialController({ state, identity: () => identity, storage: () => storage })
	return { store, state, records, switchTo(value) { identity = value; store.activate() } }
}
const cloud = id => ({ loggedIn: true, cloud: true, id })
const local = id => ({ loggedIn: true, cloud: false, id })

test('account switches isolate likes, favorites and follows and restore the returning account', () => {
	const h = harness()
	h.switchTo(cloud('a'))
	h.store.toggleLike('n1')
	h.store.toggleFavorite('n2')
	h.store.toggleFollow({ ownerId: 'author-a', author: 'same name' })
	assert.equal(h.store.likeCount('n1'), 129)
	h.switchTo(cloud('b'))
	assert.equal(h.store.isLiked('n1'), false)
	assert.equal(h.store.likeCount('n1'), 128)
	assert.equal(h.store.favoriteCount(), 0)
	assert.equal(h.store.isFollowing({ ownerId: 'author-a', name: 'same name' }), false)
	h.store.toggleFavorite('b-only')
	h.switchTo(cloud('a'))
	assert.equal(h.store.isLiked('n1'), true)
	assert.equal(h.store.isFavorite('n2'), true)
	assert.equal(h.store.isFavorite('b-only'), false)
	assert.equal(h.store.isFollowing({ ownerId: 'author-a' }), true)
	assert.ok(h.records.has(SOCIAL_STORAGE_PREFIX + 'cloud:a'))
	assert.ok(h.records.has(SOCIAL_STORAGE_PREFIX + 'cloud:b'))
})

test('guest and local identity never borrow cloud account data even when ids match', () => {
	const h = harness()
	h.store.toggleFavorite('guest')
	h.switchTo(local('same-id'))
	assert.equal(h.store.isFavorite('guest'), false)
	h.store.toggleLike('n3')
	h.switchTo(cloud('same-id'))
	assert.equal(h.store.isLiked('n3'), false)
	h.switchTo({})
	assert.equal(h.store.isFavorite('guest'), true)
	h.switchTo(local('same-id'))
	assert.equal(h.store.likeCount('n3'), 13)
})

test('legacy unattributed data migrates only into guest and keeps the original backup', () => {
	const legacy = JSON.stringify({ liked: { n1: true }, likes: { n1: 129 }, favorites: { old: true }, follows: { 'old author': true } })
	const h = harness({ [LEGACY_SOCIAL_KEY]: legacy })
	h.switchTo(cloud('first-login'))
	assert.equal(h.store.isFavorite('old'), false)
	assert.equal(h.store.isFollowing('old author'), false)
	h.switchTo({})
	assert.equal(h.store.isFavorite('old'), true)
	assert.equal(h.store.isFollowing('old author'), true)
	assert.equal(h.store.likeCount('n1'), 129)
	assert.equal(h.records.get(LEGACY_SOCIAL_KEY), legacy)
	const reloaded = harness(Object.fromEntries(h.records))
	assert.equal(reloaded.store.isFollowing('old author'), true)
	assert.equal(reloaded.store.toggleFollow('old author'), false)
})

test('uid follows distinguish identical names, survive renames and list only public notes', () => {
	const h = harness()
	h.store.toggleFollow({ ownerId: 'u1', name: 'shared name' })
	assert.equal(h.store.isFollowing({ ownerId: 'u2', name: 'shared name' }), false)
	assert.equal(h.store.isFollowing({ ownerId: 'u1', name: 'renamed' }), true)
	const [author] = h.store.followedAuthors([
		{ id: 'old', ownerId: 'u1', author: 'shared name', published: true, updatedAt: 1 },
		{ id: 'new', ownerId: 'u1', author: 'renamed', published: true, updatedAt: 4 },
		{ id: 'private', ownerId: 'u1', author: 'renamed', published: false, updatedAt: 5 },
		{ id: 'other', ownerId: 'u2', author: 'shared name', published: true, updatedAt: 6 }
	])
	assert.equal(author.name, 'renamed')
	assert.deepEqual(author.notes.map(note => note.id), ['new', 'old'])
	assert.equal(h.store.toggleFollow(author), false)
	assert.equal(h.store.followedAuthors().length, 0)
})

test('demo authors use name fallback instead of sharing demo-other identity', () => {
	const h = harness()
	h.store.toggleFollow({ ownerId: 'demo-other', author: 'one' })
	assert.equal(h.store.isFollowing('one'), true)
	assert.equal(h.store.isFollowing({ ownerId: 'demo-other', author: 'two' }), false)
})

test('corrupt storage, unsafe keys and write failures cannot leak a prior account', () => {
	const h = harness({ [SOCIAL_STORAGE_PREFIX + 'cloud:b']: '{broken' })
	h.switchTo(cloud('a'))
	h.store.toggleFavorite('secret')
	h.switchTo(cloud('b'))
	assert.equal(h.store.isFavorite('secret'), false)
	const normalized = normalizeSocialSnapshot(JSON.parse('{"liked":{"__proto__":true},"likes":{"bad":-1,"constructor":7},"favorites":{"truthy":"yes"}}'))
	assert.equal(normalized.liked.__proto__, true)
	assert.equal(normalized.likes.constructor, 7)
	assert.equal(normalized.likes.bad, undefined)
	assert.equal(normalized.favorites.truthy, undefined)
	const errors = []
	const store = createSocialController({ storage: () => ({ getItem() { throw Error('read') }, setItem() { throw Error('quota') } }), onError: error => errors.push(error.message) })
	assert.equal(store.toggleFavorite('kept-in-memory'), true)
	assert.equal(store.isFavorite('kept-in-memory'), true)
	assert.deepEqual(errors, ['read', 'read', 'quota'])
})

test('deleting a note cleans only current account likes and favorites', () => {
	const h = harness()
	for (const id of ['a', 'b']) {
		h.switchTo(cloud(id))
		h.store.toggleLike('shared')
		h.store.toggleFavorite('shared')
	}
	h.store.forgetNote('shared')
	assert.equal(h.store.isFavorite('shared'), false)
	h.switchTo(cloud('a'))
	assert.equal(h.store.isFavorite('shared'), true)
	assert.equal(h.store.isLiked('shared'), true)
})

test('all feed modes sort public notes without mutating the source', () => {
	const notes = [
		{ id: 'older-followed', ownerId: 'followed', published: true, updatedAt: 2 },
		{ id: 'popular', ownerId: 'other', published: true, updatedAt: 1 },
		{ id: 'latest', ownerId: 'other', published: true, updatedAt: 4 },
		{ id: 'private', ownerId: 'followed', published: false, updatedAt: 8 }
	]
	const deps = { likeCount: id => id === 'popular' ? 20 : 0, isFollowing: note => note.ownerId === 'followed' }
	assert.deepEqual(sortPublicNotes(notes, 'recommended', deps).map(note => note.id), ['older-followed', 'latest', 'popular'])
	assert.deepEqual(sortPublicNotes(notes, 'latest', deps).map(note => note.id), ['latest', 'older-followed', 'popular'])
	assert.deepEqual(sortPublicNotes(notes, 'popular', deps).map(note => note.id), ['popular', 'latest', 'older-followed'])
	assert.deepEqual(notes.map(note => note.id), ['older-followed', 'popular', 'latest', 'private'])
})

test('Vue adapter updates raw social consumers immediately when the identity changes', () => {
	const source = fs.readFileSync(new URL('../src/core/socialStore.js', import.meta.url), 'utf8').replace(/^import .*$/gm, '').replace(/export /g, '')
	const records = new Map()
	const user = {}
	let onIdentityChange
	const context = {
		reactive: value => value,
		watch: (getter, callback, options) => { assert.equal(options.flush, 'sync'); onIdentityChange = callback },
		ensureUserLoaded() {}, user, readCloudSession: () => null,
		authorIdentity, createSocialSynchronizer, emptySocialSyncState,
		createSocialController, emptySocial, socialScope: identity => !identity.loggedIn || !identity.id ? 'guest' : `${identity.cloud ? 'cloud' : 'local'}:${identity.id}`,
		recordWebActivity: () => {},
		localStorage: { getItem: key => records.get(key), setItem: (key, value) => records.set(key, value) }, console
	}
	vm.createContext(context)
	const api = vm.runInContext(source + '\n;({social,ensureSocialLoaded,toggleFollow,isFollowing});', context)
	api.ensureSocialLoaded()
	Object.assign(user, cloud('a')); onIdentityChange()
	api.toggleFollow({ ownerId: 'u1', name: 'author' })
	assert.equal(Object.keys(api.social.follows).length, 1)
	Object.assign(user, cloud('b')); onIdentityChange()
	assert.equal(Object.keys(api.social.follows).length, 0)
	Object.assign(user, cloud('a')); onIdentityChange()
	assert.equal(Object.keys(api.social.follows).length, 1)
})
