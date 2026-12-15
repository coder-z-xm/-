import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import path from 'node:path'
import { createRequire } from 'node:module'
import { findToolchain } from '../scripts/toolchain.mjs'
import * as model from '../src/core/knowledgeMap.js'
import { TOPIC_HEIGHT, TOPIC_WIDTH } from '../src/core/treeLayout.js'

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

test('routed edges are curves that avoid an intermediate card and reach node boundaries', () => {
	const nodes = [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 900, y: 0 }, { id: 'mid', x: 450, y: 0 }]
	const route = model.knowledgeEdgeRoute(nodes, { from: 'a', to: 'b' })
	assert.ok(route)
	assert.match(route.d, /\bC\b/)
	const onBoundary = (point, node) => {
		const ax = Math.abs(point.x - node.x), ay = Math.abs(point.y - node.y)
		return (Math.abs(ax - TOPIC_WIDTH / 2) < 0.01 && ay <= TOPIC_HEIGHT / 2 + 0.01) ||
			(Math.abs(ay - TOPIC_HEIGHT / 2) < 0.01 && ax <= TOPIC_WIDTH / 2 + 0.01)
	}
	assert.ok(onBoundary(route.start, nodes[0]))
	assert.ok(onBoundary(route.end, nodes[1]))
	const mid = nodes[2]
	const insideMid = point => Math.abs(point.x - mid.x) < TOPIC_WIDTH / 2 && Math.abs(point.y - mid.y) < TOPIC_HEIGHT / 2
	assert.ok(route.samples.every(point => !insideMid(point)), '曲线不得穿过中间卡片')
})

test('routing detours around a long wall of cards without crossing any', () => {
	const nodes = [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 900, y: 0 }]
	for (let index = -6; index <= 6; index++) nodes.push({ id: 'wall' + index, x: 450, y: index * 90 })
	const route = model.knowledgeEdgeRoute(nodes, { from: 'a', to: 'b' })
	assert.ok(route)
	assert.match(route.d, /\bC\b/, '长墙应使用平滑曲线绕行')
	assert.doesNotMatch(route.d, /\bQ\b/, '不应退化为折线圆角')
	for (const node of nodes.slice(2)) {
		for (const point of route.samples) {
			assert.ok(
				Math.abs(point.x - node.x) >= TOPIC_WIDTH / 2 || Math.abs(point.y - node.y) >= TOPIC_HEIGHT / 2,
				'绕行曲线不得穿过节点 ' + node.id
			)
		}
	}
	assert.doesNotMatch(route.d, /NaN|Infinity/)
})

test('an unobstructed edge is still drawn as a curve and the SVG keeps its style', () => {
	const nodes = [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 600, y: 0 }]
	const route = model.knowledgeEdgeRoute(nodes, { from: 'a', to: 'b' })
	assert.ok(route)
	assert.match(route.d, /\bC\b/)
	assert.ok(route.samples.every(point => point.x >= -80 && point.x <= 680 && Math.abs(point.y) <= 80), '无障碍连线不应绕卡片一圈')
	const svg = model.knowledgeEdgeSvg(nodes, [{ ...edge, from: 'a', to: 'b' }], { left: -200, top: -200, width: 1200, height: 600 })
	assert.match(svg, /marker-end/)
	assert.match(svg, /stroke-width="4"/)
	assert.doesNotMatch(svg, /NaN|Infinity/)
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
	const props = vue.reactive({ notes: [{ id: 'note_1', title: '已有笔记' }], selectedId: '' })
	const source = fs.readFileSync(new URL('../components/knowledge-map-tools/knowledge-map-tools.vue', import.meta.url), 'utf8')
	const setup = source.match(/<script setup>([\s\S]*?)<\/script>/)[1].replace(/import[\s\S]*?from\s+['"][^'"]+['"]/g, '')
	let fail = false
	const context = { ...model, ...vue, console, user, ensureUserLoaded() {}, openNewNote() {},
		defineProps: () => props, defineEmits: () => (name, value) => emitted.push([name, plain(value)]), defineExpose() {},
		uni: { getStorageSync: key => records.get(key), setStorageSync(key, value) { if (fail) throw new Error('quota'); records.set(key, value) }, showModal(options) { modals.push(options) } }
	}
	const api = vm.runInNewContext(setup + '\n;({state,draft,startNode,saveNode,message,key,deleteNode,deleteNodeById,editNodeById,inspectNode,load,openLinks,undoGraph,redoGraph,createEdge,saveDefaults,defaultWidth,defaultColor,editing,showLinks,inspected,panelOpen,closePanels,resetEdgeDraft,saveEdge,editEdge,editEdgeById,deleteEdge,editingEdge,fromId,toId,lineWidth,lineColor,lineStyle,arrow,edgeValidation,swapEndpoints});', context)
	return { api, user, props, records, modals, emitted, tick: vue.nextTick, fail(value = true) { fail = value } }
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

test('createEdge uses the current default width and color and refuses empty, self and duplicate links', () => {
	const h = harness(); h.api.startNode(); h.api.draft.value.title = '目标节点'; h.api.saveNode()
	const id = h.api.state.value.nodes[0].id
	h.api.defaultWidth.value = 5; h.api.defaultColor.value = '#00824e'
	assert.equal(h.api.createEdge('note_1', id), true)
	const created = h.api.state.value.edges[0]
	assert.equal(created.from, 'note_1'); assert.equal(created.to, id)
	assert.equal(created.style, 'solid'); assert.equal(created.width, 5); assert.equal(created.color, '#00824e'); assert.equal(created.arrow, true)
	assert.equal(JSON.parse(h.records.get(h.api.key.value)).edges[0].width, 5)
	assert.equal(h.api.createEdge('note_1', id), false)
	assert.match(h.api.message.value, /同方向/)
	assert.equal(h.api.createEdge(id, id), false)
	assert.equal(h.api.createEdge('', id), false)
	assert.equal(h.api.createEdge('note_1', ''), false)
	assert.equal(h.api.state.value.edges.length, 1)
})

test('saveDefaults persists only valid styles under the fixed key and reports real failures', () => {
	const h = harness()
	h.api.defaultWidth.value = 4; h.api.defaultColor.value = '#4A72CA'
	assert.equal(h.api.saveDefaults(), true)
	assert.equal(h.api.message.value, '默认连线样式已保存')
	assert.deepEqual(plain(h.records.get('zhixu-tree-link-defaults:v1')), { width: 4, color: '#4A72CA' })
	const restarted = harness(h.records)
	assert.equal(restarted.api.defaultWidth.value, 4); assert.equal(restarted.api.defaultColor.value, '#4A72CA')
	restarted.api.defaultWidth.value = 7
	assert.equal(restarted.api.saveDefaults(), false)
	assert.match(restarted.api.message.value, /1|线宽/)
	restarted.api.defaultWidth.value = 3; restarted.api.defaultColor.value = 'red'
	assert.equal(restarted.api.saveDefaults(), false)
	assert.match(restarted.api.message.value, /#rrggbb/)
	restarted.api.defaultColor.value = '#6853ff'; restarted.fail()
	assert.equal(restarted.api.saveDefaults(), false)
	assert.match(restarted.api.message.value, /quota/)
	assert.deepEqual(plain(restarted.records.get('zhixu-tree-link-defaults:v1')), { width: 4, color: '#4A72CA' })
	const seeded = new Map([['zhixu-tree-link-defaults:v1', { width: 99, color: 'not-a-color' }]])
	const sanitized = harness(seeded)
	assert.equal(sanitized.api.defaultWidth.value, 2); assert.equal(sanitized.api.defaultColor.value, '')
})

test('saving a new node emits saved with parentId and editing an old node reports created:false', () => {
	const h = harness()
	h.api.startNode('note_1'); h.api.draft.value.title = '子节点'; h.api.saveNode()
	const id = h.api.state.value.nodes[0].id
	const first = h.emitted.filter(([name]) => name === 'saved').at(-1)[1]
	assert.deepEqual(first, { id, created: true, parentId: 'note_1' })
	assert.equal(h.api.editNodeById(id), true)
	h.api.draft.value.title = '改过的子节点'; h.api.saveNode()
	const edited = h.emitted.filter(([name]) => name === 'saved').at(-1)[1]
	assert.deepEqual(edited, { id, created: false, parentId: '' })
	assert.equal(h.api.state.value.nodes[0].title, '改过的子节点')
	assert.equal(h.api.editNodeById('missing_node'), false)
})

test('deleteNodeById emits removed only after a confirmed, successfully persisted deletion', () => {
	const h = harness(); h.api.startNode(); h.api.draft.value.title = '要删除的节点'; h.api.saveNode()
	const id = h.api.state.value.nodes[0].id
	h.fail(); h.api.deleteNodeById(id); h.modals.at(-1).success({ confirm: true })
	assert.equal(h.api.state.value.nodes.length, 1)
	assert.equal(h.emitted.some(([name]) => name === 'removed'), false)
	h.fail(false); h.api.deleteNodeById(id); h.modals.at(-1).success({ confirm: false })
	assert.equal(h.api.state.value.nodes.length, 1)
	assert.equal(h.emitted.some(([name]) => name === 'removed'), false)
	h.api.deleteNodeById(id); h.modals.at(-1).success({ confirm: true })
	assert.equal(h.api.state.value.nodes.length, 0)
	assert.equal(h.emitted.filter(([name]) => name === 'removed').at(-1)[1], id)
})

test('openLinks opens the link panel and load closes it again', () => {
	const h = harness()
	assert.equal(h.api.showLinks.value, false)
	h.api.openLinks(); assert.equal(h.api.showLinks.value, true)
	h.api.load(); assert.equal(h.api.showLinks.value, false)
})

test('opening node, inspector and link tools never stacks multiple panels', () => {
	const h = harness(), a = h.api
	a.startNode(); a.draft.value.title = '节点'; a.saveNode()
	const id = a.state.value.nodes[0].id
	assert.ok(a.inspected.value)
	a.editNodeById(id)
	assert.equal(a.editing.value, true); assert.equal(a.inspected.value, undefined)
	a.openLinks()
	assert.equal(a.editing.value, false); assert.equal(a.inspected.value, undefined); assert.equal(a.showLinks.value, true)
	a.inspectNode(id)
	assert.equal(a.showLinks.value, false); assert.ok(a.inspected.value)
	a.startNode()
	assert.equal(a.inspected.value, undefined); assert.equal(a.showLinks.value, false)
	a.closePanels()
	assert.equal(a.panelOpen.value, false)
	assert.equal(h.emitted.filter(([name]) => name === 'panel').at(-1)[1], false)
})

test('link form selects, swaps and saves endpoints and styles, rejecting invalid and duplicate links', () => {
	const h = harness(), a = h.api
	a.startNode(); a.draft.value.title = '目标'; a.saveNode()
	const id = a.state.value.nodes[0].id
	h.props.selectedId = 'note_1'; a.defaultWidth.value = 4; a.defaultColor.value = '#00824e'; a.openLinks()
	assert.equal(a.fromId.value, 'note_1'); assert.equal(a.lineWidth.value, 4); assert.equal(a.lineColor.value, '#00824e')
	assert.match(a.edgeValidation.value, /终点/); assert.equal(a.saveEdge(), false)
	a.toId.value = 'note_1'; assert.match(a.edgeValidation.value, /不能相同/)
	a.toId.value = id; a.lineColor.value = 'oops'; assert.match(a.edgeValidation.value, /颜色/)
	a.lineColor.value = '#dd0064'; a.lineStyle.value = 'dashed'; a.lineWidth.value = 6; a.arrow.value = false
	a.swapEndpoints(); assert.equal(a.fromId.value, id); assert.equal(a.toId.value, 'note_1')
	assert.equal(a.saveEdge(), true)
	const edge = a.state.value.edges[0]
	assert.deepEqual(plain({ from: edge.from, to: edge.to, width: edge.width, color: edge.color, style: edge.style, arrow: edge.arrow }),
		{ from: id, to: 'note_1', width: 6, color: '#dd0064', style: 'dashed', arrow: false })
	a.fromId.value = id; a.toId.value = 'note_1'
	assert.match(a.edgeValidation.value, /已.*存在/); assert.equal(a.saveEdge(), false)
	a.editEdge(edge); assert.equal(a.edgeValidation.value, '')
	a.lineWidth.value = 1; assert.equal(a.saveEdge(), true)
	assert.equal(a.state.value.edges.length, 1); assert.equal(a.state.value.edges[0].width, 1)
})

test('background selection cannot overwrite an open link edit and failed deletes keep it editable', async () => {
	const h = harness(), a = h.api
	a.startNode(); a.draft.value.title = '目标'; a.saveNode()
	const id = a.state.value.nodes[0].id
	a.createEdge('note_1', id); a.openLinks(); a.editEdge(a.state.value.edges[0])
	h.props.selectedId = id; await h.tick()
	assert.equal(a.fromId.value, 'note_1')
	h.fail(); assert.equal(a.deleteEdge(a.editingEdge.value), false)
	assert.ok(a.editingEdge.value); assert.equal(a.state.value.edges.length, 1)
	h.fail(false); assert.equal(a.deleteEdge(a.editingEdge.value), true)
	assert.equal(a.editingEdge.value, ''); assert.equal(a.state.value.edges.length, 0)
})

test('the canvas can open a particular edge style and delete it with persistent undo', () => {
	const h = harness(), a = h.api
	a.startNode(); a.draft.value.title = '目标'; a.saveNode()
	a.createEdge('note_1', a.state.value.nodes[0].id)
	const id = a.state.value.edges[0].id
	a.closePanels(); assert.equal(a.editEdgeById(id), true)
	assert.equal(a.showLinks.value, true); assert.equal(a.editingEdge.value, id)
	a.lineColor.value = '#b24d0a'; a.lineWidth.value = 5; a.lineStyle.value = 'dashed'; a.arrow.value = false
	assert.equal(a.saveEdge(), true); assert.equal(a.state.value.edges.length, 1)
	assert.equal(a.state.value.edges[0].color, '#b24d0a')
	assert.equal(a.deleteEdge(id), true); assert.equal(a.state.value.edges.length, 0)
	a.undoGraph(); assert.equal(a.state.value.edges[0].id, id); assert.equal(a.state.value.edges[0].width, 5)
	const restarted = harness(h.records); assert.equal(restarted.api.state.value.edges[0].color, '#b24d0a')
	assert.equal(a.editEdgeById('missing_edge'), false)
})

test('curve and arrow picking keeps a screen-space margin across zoom and ignores blank space', () => {
	const points = [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 600, y: 150 }]
	const edge = { id: 'pick', from: 'a', to: 'b', width: 6, arrow: true }, route = model.knowledgeEdgeRoute(points, edge)
	const routes = [{ edge, route }], mid = route.samples[Math.floor(route.samples.length / 2)]
	for (const scale of [.2, 1, 2]) assert.equal(model.pickKnowledgeEdge(routes, { x: mid.x, y: mid.y + 5 / scale }, scale), 'pick')
	const end = route.samples.at(-1), before = route.samples.at(-2), dx = end.x - before.x, dy = end.y - before.y, length = Math.hypot(dx, dy)
	assert.equal(model.pickKnowledgeEdge(routes, { x: end.x - 4 * edge.width * dx / length - 2 * edge.width * dy / length, y: end.y - 4 * edge.width * dy / length + 2 * edge.width * dx / length }, 2), 'pick')
	assert.equal(model.pickKnowledgeEdge(routes, { x: mid.x, y: mid.y + 100 }, 1), '')
	assert.equal(model.pickKnowledgeEdge(routes, { x: NaN, y: 10 }), '')
	assert.equal(model.pickKnowledgeEdge([{ edge: { ...edge, id: 'hidden' }, route: null }], mid), '')
})
