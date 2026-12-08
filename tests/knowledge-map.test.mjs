import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import path from 'node:path'
import { createRequire } from 'node:module'
import { findToolchain } from '../scripts/toolchain.mjs'
import * as model from '../src/core/knowledgeMap.js'

const node = (id = 'map_word', kind = 'word') => ({ id, kind, title: '节点', body: '正文', url: ['link', 'image', 'document'].includes(kind) ? 'https://example.com/file' : '' })
const edge = { id: 'edge_1', from: 'map_word', to: 'note_1', style: 'dashed', color: '#00824e', width: 4, arrow: true }
const plain = value => JSON.parse(JSON.stringify(value))

test('all requested custom kinds round-trip without executable or extra fields', () => {
	for (const kind of Object.keys(model.MAP_KINDS)) {
		const map = model.putMapNode({ nodes: [], edges: [] }, { ...node('map_' + kind, kind), html: '<script>', ownerId: 'other' })
		assert.deepEqual(model.normalizeKnowledgeMap(JSON.parse(JSON.stringify(map))), map)
		assert.equal(map.nodes[0].html, undefined); assert.equal(map.nodes[0].ownerId, undefined)
	}
})

test('node deletion cleans its edges while preserving all unrelated note references', () => {
	const map = model.putMapEdge({ nodes: [node()], edges: [] }, edge, ['map_word', 'note_1'])
	const updated = model.putMapEdge(map, { ...edge, width: 6, style: 'solid' }, ['map_word', 'note_1'])
	assert.equal(updated.edges.length, 1); assert.equal(updated.edges[0].width, 6)
	assert.deepEqual(model.removeMapNode(updated, 'map_word'), { nodes: [], edges: [] })
	assert.equal(map.nodes.length, 1, 'operations are immutable')
	assert.throws(() => model.putMapEdge(map, { ...edge, to: 'private_note' }, ['map_word', 'note_1']), /当前可见/)
})

test('invalid links, self-loops, styling injection and excessive contents are rejected', () => {
	for (const url of ['javascript:alert(1)', 'data:text/html,bad', 'file:///secret', 'https://user:pass@example.com']) assert.equal(model.safeMapUrl(url), '')
	for (const patch of [{ title: '' }, { id: '__proto__' }, { kind: 'constructor' }, { body: 'x'.repeat(20001) }, { url: 'javascript:alert(1)' }]) assert.throws(() => model.normalizeMapNode({ ...node(), ...patch }))
	for (const patch of [{ to: edge.from }, { width: 7 }, { color: '\"><script>' }, { style: 'bad' }]) assert.throws(() => model.normalizeKnowledgeMap({ nodes: [], edges: [{ ...edge, ...patch }] }))
	assert.throws(() => model.normalizeKnowledgeMap({ nodes: Array.from({ length: 101 }, (_, i) => node('map_' + i)), edges: [] }), /100/)
})

test('colored arrows follow positions and do not expose missing or invalid node paths', () => {
	const box = { left: -100, top: -100, width: 1000, height: 500 }
	const points = [{ id: 'map_word', x: 0, y: 0 }, { id: 'note_1', x: 400, y: 150 }]
	const svg = model.knowledgeEdgeSvg(points, [edge], box)
	assert.match(svg, /stroke-dasharray="7 5"/); assert.match(svg, /stroke-width="4"/)
	assert.match(svg, /#00824e/); assert.match(svg, /marker-end/)
	assert.notEqual(model.knowledgeEdgeSvg([{ ...points[0], x: 30 }, points[1]], [edge], box), svg)
	assert.ok(!model.knowledgeEdgeSvg([], [edge], box).includes('marker-end'))
	assert.doesNotMatch(model.knowledgeEdgeSvg(points, [{ ...edge, color: '<script>', width: '<script>' }], box), /<script>|NaN|Infinity/)
})

test('writes check the exact previous snapshot and refuse stale or silently failed storage', () => {
	const records = new Map(), storage = { getItem: key => records.get(key), setItem: (key, value) => records.set(key, value) }
	const map = { nodes: [node()], edges: [] }, raw = model.writeKnowledgeMap(storage, 'alice', map, '')
	assert.deepEqual(JSON.parse(raw), map)
	assert.throws(() => model.writeKnowledgeMap(storage, 'alice', { nodes: [], edges: [] }, ''), /其他页面/)
	assert.throws(() => model.writeKnowledgeMap({ getItem() { return '' }, setItem() {} }, 'x', map, ''), /可靠保存/)
	assert.equal(records.get('bob'), undefined)
})

function harness(records = new Map()) {
	const require = createRequire(path.join(findToolchain(), 'package.json')), vue = require('vue')
	const user = vue.reactive({ loggedIn: true, cloud: true, id: 'alice' }), modals = [], emitted = []
	const source = fs.readFileSync(new URL('../components/knowledge-map-tools/knowledge-map-tools.vue', import.meta.url), 'utf8')
	const setup = source.match(/<script setup>([\s\S]*?)<\/script>/)[1].replace(/import[\s\S]*?from\s+['"][^'"]+['"]/g, '')
	let fail = false
	const context = { ...model, ...vue, console, user, ensureUserLoaded() {}, openNewNote() {},
		defineProps: () => ({ notes: [{ id: 'note_1', title: '已有笔记' }], selectedId: '' }), defineEmits: () => (name, value) => emitted.push([name, plain(value)]), defineExpose() {},
		uni: { getStorageSync: key => records.get(key), setStorageSync(key, value) { if (fail) throw new Error('quota'); records.set(key, value) }, showModal(options) { modals.push(options) } }
	}
	const api = vm.runInNewContext(setup + '\n;({state,draft,startNode,saveNode,message,key,deleteNode,undoGraph,redoGraph,load});', context)
	return { api, user, records, modals, emitted, fail(value = true) { fail = value } }
}

test('actual toolbar stores nodes, undoes/redoes and reloads independently for each account', () => {
	const h = harness(); h.api.startNode(); h.api.draft.value.title = 'Alice词语'; h.api.saveNode()
	assert.equal(h.api.state.value.nodes.length, 1)
	h.api.undoGraph(); assert.equal(h.api.state.value.nodes.length, 0)
	h.api.redoGraph(); assert.equal(h.api.state.value.nodes[0].title, 'Alice词语')
	const restarted = harness(h.records); assert.equal(restarted.api.state.value.nodes[0].title, 'Alice词语')
	h.user.id = 'bob'; assert.equal(h.api.state.value.nodes.length, 0)
	h.api.startNode(); h.api.draft.value.title = 'Bob公式'; h.api.saveNode()
	h.user.id = 'alice'; assert.equal(h.api.state.value.nodes[0].title, 'Alice词语')
})

test('a failed write never adds a node or falsely reports success, and late deletion cannot cross accounts', () => {
	const h = harness(); h.fail(); h.api.startNode(); h.api.draft.value.title = '不可持久化'; h.api.saveNode()
	assert.equal(h.api.state.value.nodes.length, 0); assert.match(h.api.message.value, /quota/)
	h.fail(false); h.api.saveNode(); const id = h.api.state.value.nodes[0].id
	h.api.deleteNode(id); h.user.id = 'bob'; h.modals[0].success({ confirm: true })
	assert.equal(h.api.state.value.nodes.length, 0)
	h.user.id = 'alice'; assert.equal(h.api.state.value.nodes.length, 1)
})
