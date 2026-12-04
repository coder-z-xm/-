import test from 'node:test'
import assert from 'node:assert/strict'
import { buildKnowledgeGraph, extractKnowledgeTopics, knowledgePositions, selectOwnNotes } from '../src/core/knowledge.js'
import { activityDayKey, activityIdentityKey, getActivityCounts, getActivitySnapshot, recordNoteActivity, subscribeActivity } from '../src/core/activity.js'

const stored = new Map()
globalThis.localStorage = {
	getItem: key => stored.get(key) ?? null,
	setItem: (key, value) => stored.set(key, value)
}
const cloud = id => ({ cloud: true, loggedIn: true, id })
const local = id => ({ cloud: false, loggedIn: true, id })
const at = day => new Date(2026, 11, day, 12).getTime()
const note = (id, ownerId, extra = {}) => ({ id, ownerId, title: '学习记录', category: '未分类', tags: [], content: '', createdAt: at(1), updatedAt: at(1), ...extra })

test('personal maps exclude readable public notes from other authors and cloud/local identities stay separate', () => {
	const notes = [note('a', 'alice'), note('b', 'bob', { published: true }), note('c', 'local'), note('d', 'demo-other', { published: true })]
	assert.deepEqual(selectOwnNotes(notes, cloud('alice')).map(item => item.id), ['a'])
	assert.deepEqual(selectOwnNotes(notes, local('local-user')).map(item => item.id), ['c'])
	assert.deepEqual(selectOwnNotes(notes, { cloud: true, loggedIn: false, id: 'alice' }), [])
})

test('explicit custom tags/categories and dictionary text produce real knowledge topics, deduplicated per note', () => {
	const topics = extractKnowledgeTopics(note('a', 'local', { title: '矩阵与 Python', category: '矩阵', tags: ['矩阵', '#自定义知识', 'python'], content: '矩阵乘法 #复习' }))
	assert.equal(topics.filter(topic => topic === '矩阵').length, 1)
	assert.ok(topics.includes('自定义知识'))
	assert.ok(topics.includes('复习'))
	assert.equal(topics.filter(topic => topic.toLowerCase() === 'python').length, 1)
	assert.deepEqual(extractKnowledgeTopics(note('b', 'local')), [])
	assert.ok(!extractKnowledgeTopics({ content: 'metapythonizer' }).includes('Python'))
})

test('zero/one topics have no demonstration bubbles and finite centered layout', () => {
	assert.deepEqual(buildKnowledgeGraph([]), { nodes: [], totalTopics: 0 })
	const graph = buildKnowledgeGraph([note('a', 'local', { tags: ['专题'] })], { now: at(4) })
	assert.equal(graph.nodes.length, 1)
	assert.equal(graph.nodes[0].x, 50)
	assert.equal(graph.nodes[0].y, 50)
	assert.equal(graph.nodes[0].count, 1)
	assert.deepEqual(graph.nodes[0].noteIds, ['a'])
	assert.deepEqual(knowledgePositions([]), {})
})

test('more than 24 topics get distinct safe IDs and bounded positions; collision work is capped and disclosed', () => {
	const notes = Array.from({ length: 70 }, (_, index) => note(`n${index}`, 'local', { tags: [`专题${index}`] }))
	const graph = buildKnowledgeGraph(notes)
	assert.equal(graph.totalTopics, 70)
	assert.equal(graph.nodes.length, 48)
	assert.equal(new Set(graph.nodes.map(node => node.id)).size, 48)
	for (const node of graph.nodes) {
		assert.match(node.id, /^[a-z0-9_]+$/)
		assert.ok(Number.isFinite(node.x) && node.x > 10 && node.x < 90)
		assert.ok(Number.isFinite(node.y) && node.y > 10 && node.y < 90)
	}
})

test('linked count drives size while recency contributes heat; repeated note records do not inflate either', () => {
	const first = note('a', 'local', { tags: ['常见', '旧专题'], updatedAt: at(1) })
	const second = note('b', 'local', { tags: ['常见', '新专题'], updatedAt: at(4) })
	const graph = buildKnowledgeGraph([first, first, second], { now: at(4) })
	const byLabel = Object.fromEntries(graph.nodes.map(node => [node.label, node]))
	assert.equal(byLabel['常见'].count, 2)
	assert.ok(byLabel['常见'].weight > byLabel['新专题'].weight)
	assert.ok(byLabel['新专题'].heat > byLabel['旧专题'].heat)
	assert.deepEqual(byLabel['常见'].noteIds, ['a', 'b'])
})

test('same-day repeated saves count once, and distinct notes count individually', () => {
	const identity = cloud('daily-tests')
	const first = note('daily-one', identity.id)
	assert.equal(recordNoteActivity(first, identity, at(2)).added, true)
	assert.equal(recordNoteActivity(first, identity, at(2) + 1000).added, false)
	recordNoteActivity(note('daily-two', identity.id), identity, at(2))
	assert.equal(getActivityCounts([], identity)[activityDayKey(at(2))], 2)
})

test('middle edit days survive later edits and deletion; legacy endpoints are deduplicated against recorded days', () => {
	const identity = cloud('history-tests')
	const item = note('history-note', identity.id)
	recordNoteActivity(item, identity, at(2))
	recordNoteActivity(item, identity, at(3))
	const counts = getActivityCounts([{ ...item, updatedAt: at(3) }], identity)
	assert.deepEqual(counts, { [activityDayKey(at(2))]: 1, [activityDayKey(at(3))]: 1, [activityDayKey(at(1))]: 1 })
	assert.equal(getActivityCounts([], identity)[activityDayKey(at(2))], 1)
	assert.equal(getActivitySnapshot([], identity).observedSince, at(2))
})

test('activity cannot be written for another author and cannot leak between identities', () => {
	const alice = cloud('activity-alice'), bob = cloud('activity-bob')
	const item = note('private-activity', alice.id)
	assert.equal(recordNoteActivity(item, bob, at(4)).ok, false)
	assert.equal(recordNoteActivity(item, alice, at(4)).ok, true)
	assert.deepEqual(getActivityCounts([], bob), {})
	assert.deepEqual(getActivityCounts([item], bob), {})
	assert.notEqual(activityIdentityKey(local('same-id')), activityIdentityKey(cloud('same-id')))
	assert.equal(recordNoteActivity(note('local-record', 'local'), alice, at(4)).ok, false)
})

test('activity remains available in memory on storage failure and reports its persistence boundary', () => {
	const identity = cloud('storage-failure-tests')
	const original = globalThis.localStorage
	globalThis.localStorage = { getItem() { throw new Error('denied') }, setItem() { throw new Error('quota') } }
	try {
		const result = recordNoteActivity(note('fallback-record', identity.id), identity, at(4))
		assert.equal(result.persistent, false)
		const snapshot = getActivitySnapshot([], identity)
		assert.equal(snapshot.persistent, false)
		assert.equal(snapshot.counts[activityDayKey(at(4))], 1)
	} finally { globalThis.localStorage = original }
})

test('corrupt stored dates/IDs are ignored and subscribers can unsubscribe without affecting saving', () => {
	const identity = cloud('corruption-tests')
	stored.set('zhixu:activity:v1:' + encodeURIComponent(activityIdentityKey(identity)), JSON.stringify({ days: { '2026-02-31': ['bad'], [activityDayKey(at(1))]: ['valid', null, 'valid'] } }))
	assert.deepEqual(getActivityCounts([], identity), { [activityDayKey(at(1))]: 1 })
	let notifications = 0
	const unsubscribe = subscribeActivity(() => { notifications += 1 })
	recordNoteActivity(note('subscriber-note', identity.id), identity, at(2))
	unsubscribe()
	recordNoteActivity(note('subscriber-note', identity.id), identity, at(3))
	assert.equal(notifications, 1)
})
