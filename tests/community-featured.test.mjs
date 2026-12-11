import test from 'node:test'
import assert from 'node:assert/strict'
import { communityNotes, featuredCommunityNotes, getSharedSample } from '../src/data/sharedSamples.js'
test('featured contains only public notes belonging to others, with read-only labeled samples as needed', () => {
	const input = [
		{ id: 'mine', ownerId: 'A', published: true }, { id: 'private', ownerId: 'B', published: false },
		{ id: 'local', ownerId: 'local', published: true }, { id: 'other', ownerId: 'B', published: true }
	]
	const result = featuredCommunityNotes(input, 'A')
	assert.equal(result.length, 5)
	assert.equal(result[0].id, 'other')
	assert.ok(result.every(note => note.published && !['local', 'A'].includes(note.ownerId)))
	assert.ok(result.slice(1).every(note => /演示/.test(note.author) && note.ownerId === 'demo-other' && getSharedSample(note.id)?.content))
	assert.equal(input.length, 4)
	assert.equal(communityNotes(input, 'A').filter(note => note.id === 'mine').length, 1)
})
test('enough shared notes require no samples; repeated derivation never duplicates them', () => {
	const input = Array.from({ length: 8 }, (_, i) => ({ id: 'other_' + i, ownerId: 'B', published: true }))
	assert.deepEqual(featuredCommunityNotes(input, 'A'), input)
	const once = communityNotes([], 'A'), twice = communityNotes(once, 'A')
	assert.equal(new Set(twice.map(note => note.id)).size, twice.length)
	assert.deepEqual(twice, once)
})
