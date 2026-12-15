import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import * as treeLayout from '../src/core/treeLayout.js'
import { EDGE_ROUTE_PADDING, MAP_KINDS, knowledgeEdgeRoute, knowledgeEdgeSvg, pickKnowledgeEdge } from '../src/core/knowledgeMap.js'

// 并行开发时 treeLayout.js 可能尚未补齐层级接口；用带兜底的命名空间解构，
// 这样旧的 9 个测试仍可运行，缺失的导出由下面的契约测试明确报告。
const {
	createTreePointer,
	treeNodesInBox,
	planTreeParenting, selectedTreeRoots,
	defaultTreePositions,
	readTreePositions,
	settleTreeNode,
	treeBounds,
	zoomTreeAt,
	TOPIC_WIDTH,
	HOOK_RADIUS,
	MAX_SCALE = 2,
	MIN_SCALE = 0.08,
	readTreeParents = () => ({}),
	sanitizeTreeParents = (nodes, parents) => ({ ...(parents || {}) }),
	descendantsOf = () => new Set(),
	findHookTarget = () => '',
	hookPointOf = node => ({ x: node.x, y: node.y - 38 }),
	endPointOf = node => ({ x: node.x + (node.x < 0 ? -1 : 1) * 102, y: node.y + 27 }),
	childTreePosition = parent => ({ x: parent.x + (parent.x < 0 ? -80 : 80), y: parent.y + 120 }),
	settleChildTreeNode = (id, point) => ({ x: Math.round(point.x / 8) * 8, y: Math.round(point.y / 8) * 8 })
} = treeLayout

const LAYOUT_KEY = 'zhixu-tree-layout:v2'
const PARENTS_KEY = 'zhixu-tree-parents:v1'
const layoutWrites = writes => writes.filter(write => write.key === LAYOUT_KEY)
const parentWrites = writes => writes.filter(write => write.key === PARENTS_KEY)
const pathCount = style => (decodeURIComponent(style['--tree-link-mask']).match(/<path/g) || []).length

const event = (x, y, pointerId = 1, extra = {}) => ({ clientX: x, clientY: y, pointerId, button: 0, isPrimary: true, preventDefault() {}, ...extra })
function pointerHarness() {
	const moves = [], ends = [], cancellations = []
	const pointer = createTreePointer({ onMove: move => moves.push(move), onEnd: end => ends.push(end), onCancel: cancel => cancellations.push(cancel) })
	return { pointer, moves, ends, cancellations }
}

test('treeLayout exposes the hook hierarchy contract', () => {
	assert.equal(typeof treeLayout.HOOK_RADIUS, 'number', 'HOOK_RADIUS 尚未导出')
	for (const name of ['readTreeParents', 'sanitizeTreeParents', 'descendantsOf', 'hookPointOf', 'endPointOf', 'findHookTarget', 'childTreePosition', 'settleChildTreeNode']) {
		assert.equal(typeof treeLayout[name], 'function', name + ' 尚未导出')
	}
})

test('pointercancel and external cancellation never submit', () => {
	for (const cause of ['pointercancel', 'blur/Escape/hide']) {
		const h = pointerHarness()
		h.pointer.start({ id: 'a' }, event(10, 10))
		h.pointer.move(event(50, 50))
		h.pointer.cancel(cause === 'pointercancel' ? event(50, 50) : undefined)
		assert.equal(h.ends.length, 0)
		assert.equal(h.cancellations.length, 1)
		assert.equal(h.pointer.active, null)
	}
})

test('other pointers cannot move, end, cancel or replace an active drag', () => {
	const h = pointerHarness()
	h.pointer.start({ id: 'a' }, event(0, 0))
	assert.equal(h.pointer.start({ id: 'b' }, event(20, 20, 2)), false)
	assert.equal(h.pointer.move(event(50, 50, 2)), false)
	assert.equal(h.pointer.end(event(50, 50, 2)), false)
	assert.equal(h.pointer.cancel(event(50, 50, 2)), false)
	assert.equal(h.pointer.active.data.id, 'a')
	assert.equal(h.moves.length + h.ends.length + h.cancellations.length, 0)
})

test('secondary mouse buttons and nonprimary touch never start dragging', () => {
	const h = pointerHarness()
	for (const extra of [{ button: 1 }, { button: 2 }, { isPrimary: false }]) assert.equal(h.pointer.start({}, event(0, 0, 1, extra)), false)
	assert.equal(h.pointer.active, null)
})

test('click jitter is not a drag; release uses its own coordinates', () => {
	const h = pointerHarness()
	h.pointer.start({}, event(0, 0))
	h.pointer.move(event(2, 2))
	h.pointer.end(event(3, 3))
	assert.equal(h.ends[0].moved, false)
	assert.equal(h.moves.length, 0)
	h.pointer.start({}, event(0, 0))
	h.pointer.move(event(20, 20))
	h.pointer.end(event(80, 90))
	assert.deepEqual([h.moves.at(-1).dx, h.moves.at(-1).dy], [80, 90])
	assert.deepEqual([h.ends.at(-1).x, h.ends.at(-1).y], [80, 90])
})

test('invalid coordinates cancel rather than corrupting the layout', () => {
	const h = pointerHarness()
	assert.equal(h.pointer.start({}, event(NaN, 10)), false)
	h.pointer.start({}, event(0, 0))
	h.pointer.move(event(20, 20))
	h.pointer.end(event(Infinity, 20))
	assert.equal(h.ends.length, 0)
	assert.equal(h.cancellations.length, 1)
})

test('corrupt storage and wrong shapes recover safely', () => {
	for (const raw of ['{', '[]', 'null', '1', null, []]) assert.deepEqual(readTreePositions(raw), {})
	assert.deepEqual(readTreePositions({ good: { x: 50, y: 60 }, invalid: { x: '1', y: 2 }, huge: { x: 9000, y: 0 } }), { good: { x: 50, y: 60 } })
	const raw = JSON.parse('{"__proto__":{"x":20,"y":30}}')
	assert.equal(Object.hasOwn(readTreePositions(raw), '__proto__'), true)
})

test('first level branches alternate around the fixed root with readable spacing', () => {
	const ids = Array.from({ length: 31 }, (_, i) => 'note-' + i)
	const points = defaultTreePositions(ids)
	assert.equal(Object.keys(points).length, ids.length)
	for (let i = 0; i < ids.length; i++) assert.equal(Math.sign(points[ids[i]].x), i % 2 ? -1 : 1)
	assert.deepEqual(defaultTreePositions([]), {})
	assert.ok(Number.isFinite(treeBounds([]).width))
	assert.ok(defaultTreePositions(['constructor']).constructor.x > 0)
})

test('drop avoids the root, adjacent notes and clamps extreme positions', () => {
	const other = { id: 'b', x: 328, y: 0 }
	const position = settleTreeNode('a', { x: 328, y: 0 }, [other])
	assert.ok(Math.abs(position.y - other.y) >= 96)
	assert.ok(settleTreeNode('a', { x: 0, y: 0 }, []).x >= 220)
	const extreme = settleTreeNode('a', { x: -9000, y: 20000 }, [])
	assert.ok(Math.abs(extreme.x) <= 6000 && Math.abs(extreme.y) <= 6000)
})

test('zoom preserves the world point under the cursor and has limits', () => {
	const view = { x: 80, y: 100, scale: 0.6 }, cursor = { x: 210, y: 240 }
	const next = zoomTreeAt(view, cursor, 1.2)
	assert.equal((cursor.x - view.x) / view.scale, (cursor.x - next.x) / next.scale)
	assert.equal((cursor.y - view.y) / view.scale, (cursor.y - next.y) / next.scale)
	assert.equal(zoomTreeAt(view, cursor, 100).scale, 2)
	assert.equal(zoomTreeAt(view, cursor, 0).scale, 0.08)
})

function pageHarness({ layout = '', parents = '', storageFails = false } = {}) {
	const source = fs.readFileSync(new URL('../pages/tree/tree.vue', import.meta.url), 'utf8')
	const script = source.match(/<script setup>([\s\S]*?)<\/script>/)[1]
		.replace(/^import[\s\S]*?from\s+['"][^'"]+['"];?[ \t]*$/gm, '')
	const writes = [], listeners = new Map(), hooks = {}
	const note = { id: 'a', title: 'test', category: 'unchanged', content: 'unchanged', ownerId: 'demo-other' }
	const context = {
		computed: fn => ({ get value() { return fn() } }), reactive: value => value, ref: value => ({ value }), watch() {},
		onMounted: fn => { hooks.mounted = fn }, onShow: fn => { hooks.show = fn }, onHide: fn => { hooks.hide = fn }, onUnmounted() {},
		nextTick: () => Promise.resolve(), ensureNotesLoaded: () => Promise.resolve(), notes: [note],
		isDark: { value: false }, currentAccent: () => '#333333', paletteClass: { value: '' },
		createTreePointer, treeNodesInBox, defaultTreePositions, readTreePositions, settleTreeNode, treeBounds, zoomTreeAt,
		MAX_SCALE, MIN_SCALE,
		readTreeParents, sanitizeTreeParents, descendantsOf, findHookTarget, hookPointOf, endPointOf, childTreePosition, settleChildTreeNode, planTreeParenting, selectedTreeRoots,
		EDGE_ROUTE_PADDING, MAP_KINDS, knowledgeEdgeRoute, knowledgeEdgeSvg, pickKnowledgeEdge,
		window: {
			innerWidth: 1024,
			innerHeight: 768,
			addEventListener: (name, fn) => listeners.set(name, fn),
			removeEventListener: name => listeners.delete(name),
			matchMedia: () => ({ matches: true }),
			cancelAnimationFrame() {},
			requestAnimationFrame: fn => { fn(0); return 1 },
			getSelection: () => null
		},
		uni: {
			getStorageSync: key => key === PARENTS_KEY ? parents : layout,
			setStorageSync: (key, value) => { if (storageFails) throw Error('full'); writes.push({ key, value }) }
		}
	}
	vm.createContext(context)
	const api = vm.runInContext(script + '\n;({selectionMode,selectedNodeIds,selectionRect,groupPreview,searchText,searchMatches,searchFocused,focusSearchNode,findNextNode,clearSearch,nodes,positions,parents,parentMap,view,pointer,preview,storageWarning,undoStack,redoStack,onPointerDown,onPointerMove,onPointerUp,onPointerCancel,onBlur,onDragKey,onCanvasKey,onToolsPanel,onWheel,toolsOpen,undoLayout,redoLayout,resetLayout,fitTree,mapData,mapToolsRef,openNote,customLinkStyle,linkStyle,canvasHint,menu,menuItems,parentOptions,hookTargetId,selectedId,selectedEdgeId,edgeRoutes,draggingId,openNodeMenu,openCanvasMenu,openEdgeMenu,onNodeSaved,onNodeRemoved,persistLayout,menuInsert,runMenu,attachToParent,detachParent});', context)
	hooks.mounted()
	const nodeTarget = id => {
		const element = {
			getAttribute: () => id,
			focus() {},
			setPointerCapture() {},
			releasePointerCapture() {},
			hasPointerCapture: () => false
		}
		element.closest = selector => selector === '[data-tree-node]' ? element : null
		return element
	}
	const down = (e, id = 'a') => api.onPointerDown({ ...e, target: nodeTarget(id) })
	return { api, writes, note, hooks, listeners, down, nodeTarget }
}

function addMapNode(h, id = 'map_1', title = '子节点') {
	h.api.mapData.value = { nodes: [{ id, title, kind: 'word', body: '', url: '' }], edges: [] }
	return h.api.nodes.value.find(node => node.id === id)
}

function dragOntoHook(h, childId, parentId) {
	const child = h.api.nodes.value.find(node => node.id === childId)
	const parent = h.api.nodes.value.find(node => node.id === parentId)
	const end = endPointOf(parent)
	// 子卡片挂钩在朝根一侧的边缘：中心需比目标末端再向外半张卡宽。
	const center = { x: end.x + (parent.x < 0 ? -1 : 1) * TOPIC_WIDTH / 2, y: end.y }
	const dx = center.x - child.x
	const dy = center.y - child.y
	h.down(event(0, 0), childId)
	h.api.onPointerMove(event(dx, dy))
	const hit = h.api.hookTargetId.value
	const hint = h.api.canvasHint.value
	h.api.onPointerUp(event(dx, dy))
	return { hit, hint }
}

test('page integrates scaled dragging, reload, undo and redo without changing notes', () => {
	const h = pageHarness()
	h.api.view.scale = 0.5
	const origin = { x: h.api.nodes.value[0].x, y: h.api.nodes.value[0].y }
	h.down(event(0, 0)); h.api.onPointerMove(event(30, 30)); h.api.onPointerUp(event(80, 40))
	assert.equal(layoutWrites(h.writes).length, 1)
	assert.equal(parentWrites(h.writes).length, 1)
	const saved = JSON.parse(layoutWrites(h.writes)[0].value).a
	assert.equal(saved.x, Math.round((origin.x + 160) / 8) * 8)
	assert.equal(saved.y, 80)
	assert.equal(h.note.category, 'unchanged')
	assert.equal(h.note.content, 'unchanged')
	assert.equal(h.api.preview.value, null)
	assert.ok('positions' in h.api.undoStack.value[0] && 'parents' in h.api.undoStack.value[0])
	h.api.undoLayout(); assert.equal(Object.keys(h.api.positions.value).length, 0)
	h.api.redoLayout(); assert.deepEqual({ ...h.api.positions.value.a }, saved)
	const reloaded = pageHarness({ layout: JSON.stringify(h.api.positions.value) })
	assert.deepEqual({ x: reloaded.api.nodes.value[0].x, y: reloaded.api.nodes.value[0].y }, saved)
})

test('custom nodes enter the actual tree canvas and colored arrows follow dragged coordinates', () => {
	const h = pageHarness(), inspected = []
	h.api.mapData.value = { nodes: [{ id: 'map_1', title: '公式', kind: 'formula', body: 'a+b', url: '' }], edges: [{ id: 'edge_1', from: 'a', to: 'map_1', style: 'dashed', color: '#00824e', width: 4, arrow: true }] }
	h.api.mapToolsRef.value = { inspectNode: id => inspected.push(id) }
	assert.equal(h.api.nodes.value.length, 2)
	const initial = h.api.customLinkStyle.value.backgroundImage
	h.api.positions.value = { map_1: { x: 600, y: 100 } }
	assert.notEqual(h.api.customLinkStyle.value.backgroundImage, initial)
	assert.match(decodeURIComponent(h.api.customLinkStyle.value.backgroundImage), /marker-end/)
	h.api.openNote(h.api.nodes.value.find(node => node.id === 'map_1').note)
	assert.deepEqual(inspected, ['map_1']); assert.equal(h.note.content, 'unchanged')
})

test('page cancel, Escape, blur and hide do not save or leave a preview/listeners', () => {
	for (const finish of [h => h.api.onPointerCancel(event(50, 60)), h => h.api.onDragKey({ key: 'Escape', preventDefault() {} }), h => h.api.onBlur(), h => h.hooks.hide()]) {
		const h = pageHarness()
		h.down(event(0, 0)); h.api.onPointerMove(event(50, 60)); finish(h)
		assert.equal(h.writes.length, 0)
		assert.equal(h.api.preview.value, null)
		assert.equal(h.api.pointer.active, null)
		assert.equal(h.listeners.size, 0)
	}
})

test('opening a tool cancels any canvas gesture and blocks canvas input until closed', () => {
	const h = pageHarness()
	h.down(event(0, 0)); h.api.onPointerMove(event(50, 60))
	h.api.onToolsPanel(true)
	assert.equal(h.api.pointer.active, null); assert.equal(h.api.preview.value, null)
	assert.equal(h.writes.length, 0)
	const view = { ...h.api.view }
	h.down(event(0, 0)); h.api.onPointerMove(event(100, 100)); h.api.onPointerUp(event(100, 100))
	h.api.onWheel({ deltaX: 20, deltaY: 50, preventDefault() { throw new Error('tool scroll must not pan canvas') } })
	h.api.onCanvasKey({ key: 'ArrowRight', target: h.nodeTarget('a'), preventDefault() {} })
	assert.equal(h.writes.length, 0); assert.deepEqual({ ...h.api.view }, view)
	h.api.onToolsPanel(false)
	h.down(event(0, 0)); h.api.onPointerUp(event(100, 100))
	assert.equal(layoutWrites(h.writes).length, 1)
})

test('storage failure is visible and does not prevent adjusting the current view', () => {
	const h = pageHarness({ storageFails: true })
	h.down(event(0, 0)); h.api.onPointerUp(event(80, 40))
	assert.equal(Object.keys(h.api.positions.value).length, 1)
	assert.match(h.api.storageWarning.value, /存储不可用/)
})

test('interrupting a settling animation with a click or cancellation restores the committed position', () => {
	for (const cancel of [false, true]) {
		const h = pageHarness()
		h.api.preview.value = { id: 'a', x: 420, y: 34 }
		h.down(event(0, 0))
		assert.equal(h.api.nodes.value[0].x, 420)
		if (cancel) h.api.onPointerCancel(event(0, 0))
		else h.api.onPointerUp(event(0, 0))
		assert.equal(h.api.nodes.value[0].x, 328)
		assert.equal(h.api.preview.value, null)
		assert.equal(h.writes.length, 0)
	}
})

test('native Ctrl/Cmd shortcuts undo and redo the focused branch adjustment', () => {
	for (const modifier of ['ctrlKey', 'metaKey']) {
		const h = pageHarness()
		h.down(event(0, 0)); h.api.onPointerUp(event(80, 40))
		const saved = { ...h.api.positions.value.a }
		assert.ok('parents' in h.api.undoStack.value[0])
		h.api.onCanvasKey({ key: 'z', [modifier]: true, preventDefault() {} })
		assert.equal(Object.keys(h.api.positions.value).length, 0)
		h.api.onCanvasKey({ key: 'Z', [modifier]: true, shiftKey: true, preventDefault() {} })
		assert.deepEqual({ ...h.api.positions.value.a }, saved)
	}
})

test('dragging a card onto another node hook records a parent, persists it and draws a child curve', () => {
	const h = pageHarness()
	addMapNode(h)
	const drag = dragOntoHook(h, 'map_1', 'a')
	assert.equal(drag.hit, 'a')
	assert.equal(drag.hint, '松开挂到「test」下')
	assert.equal(h.api.parents.value.map_1, 'a')
	assert.equal(h.api.parentMap.value.map_1, 'a')
	const stored = JSON.parse(parentWrites(h.writes).at(-1).value)
	assert.equal(stored.map_1, 'a')
	const saved = JSON.parse(layoutWrites(h.writes).at(-1).value)
	assert.ok(Number.isFinite(saved.map_1.x) && Number.isFinite(saved.map_1.y))
	const svg = decodeURIComponent(h.api.linkStyle.value['--tree-link-mask'])
	assert.equal(pathCount(h.api.linkStyle.value), 2)
	const box = treeBounds(h.api.nodes.value)
	const childNow = h.api.nodes.value.find(node => node.id === 'map_1')
	const parentNow = h.api.nodes.value.find(node => node.id === 'a')
	const hook = hookPointOf(childNow)
	const start = endPointOf(parentNow)
	assert.ok(svg.includes(`M ${start.x - box.left} ${start.y - box.top}`), '父子曲线应从父节点末端出发')
	assert.ok(svg.includes(`${hook.x - box.left} ${hook.y - box.top}`), '父子曲线应落在子节点挂钩')
	const hookDistance = Math.hypot(hook.x - start.x, hook.y - start.y)
	assert.ok(hookDistance >= 8 && hookDistance <= HOOK_RADIUS, '吸附后挂钩与父节点末端应留出可见短线')
	assert.equal(h.api.hookTargetId.value, '')
	assert.equal(h.api.undoStack.value.at(-1).parents.map_1, undefined)
})

test('a bound child keeps its parent unless Alt is held on release', () => {
	const h = pageHarness()
	addMapNode(h)
	h.api.parents.value = { map_1: 'a' }
	h.api.positions.value = { map_1: { x: 600, y: -200 } }
	assert.equal(h.api.parentMap.value.map_1, 'a')

	// 普通拖离：保持父子关系，不轻易断联。
	h.down(event(0, 0), 'map_1')
	h.api.onPointerMove(event(-30, 420))
	assert.equal(h.api.hookTargetId.value, '')
	h.api.onPointerUp(event(-30, 420))
	assert.equal(h.api.parents.value.map_1, 'a')
	assert.equal(h.api.parentMap.value.map_1, 'a')
	assert.equal(JSON.parse(parentWrites(h.writes).at(-1).value).map_1, 'a')

	// 按住 Alt 拖离：解绑回一级。
	h.down(event(0, 0, 1, { altKey: true }), 'map_1')
	h.api.onPointerMove(event(-30, 420, 1, { altKey: true }))
	h.api.onPointerUp(event(-30, 420, 1, { altKey: true }))
	assert.equal('map_1' in h.api.parents.value, false)
	assert.equal(h.api.parentMap.value.map_1, undefined)
	assert.equal('map_1' in JSON.parse(parentWrites(h.writes).at(-1).value), false)
	assert.equal(pathCount(h.api.linkStyle.value), 2)
})

test('Ctrl/Cmd click chains an edge from the selected start without disturbing it', () => {
	const h = pageHarness()
	addMapNode(h)
	const edges = []
	h.api.mapToolsRef.value = { createEdge: (from, to) => { edges.push([from, to]); return true } }
	// 没有起点：首次 Ctrl+点击只选中，不误连。
	h.down(event(0, 0, 1, { ctrlKey: true }), 'a')
	h.api.onPointerUp(event(0, 0, 1, { ctrlKey: true }))
	assert.deepEqual(edges, [])
	assert.equal(h.api.selectedId.value, 'a')
	// 已有起点：起点不被 pointerdown 覆盖，松手时创建连线。
	h.down(event(0, 0, 2, { metaKey: true }), 'map_1')
	assert.equal(h.api.selectedId.value, 'a')
	h.api.onPointerUp(event(0, 0, 2, { metaKey: true }))
	assert.deepEqual(edges, [['a', 'map_1']])
	assert.equal(h.api.selectedId.value, 'map_1')
	// 同节点与无起点都不误连。
	h.api.selectedId.value = 'a'
	h.down(event(0, 0, 3, { ctrlKey: true }), 'a')
	h.api.onPointerUp(event(0, 0, 3, { ctrlKey: true }))
	h.api.selectedId.value = ''
	h.down(event(0, 0, 4, { ctrlKey: true }), 'a')
	h.api.onPointerUp(event(0, 0, 4, { ctrlKey: true }))
	assert.deepEqual(edges, [['a', 'map_1']])
	assert.equal(h.writes.length, 0)
})

test('node menu exposes node actions while note nodes delete only the note itself', () => {
	const h = pageHarness()
	addMapNode(h)
	const custom = h.api.nodes.value.find(node => node.id === 'map_1')
	h.api.openNodeMenu(custom, event(120, 90))
	assert.equal(h.api.menu.open, true)
	assert.equal(h.api.menu.x, 120)
	assert.equal(h.api.menu.y, 90)
	const customKeys = h.api.menuItems.value.map(item => item.key)
	assert.ok(customKeys.includes('inspect'))
	assert.ok(customKeys.includes('edit'))
	assert.ok(customKeys.includes('insert'))
	assert.ok(customKeys.includes('delete'))
	for (const key of ['start-edge', 'links', 'undo-layout', 'redo-layout', 'undo-graph', 'redo-graph', 'reset', 'reload']) assert.ok(customKeys.includes(key), key)
	const note = h.api.nodes.value.find(node => node.id === 'a')
	h.api.openNodeMenu(note, event(5000, 5000))
	assert.equal(h.api.menu.open, true)
	assert.equal(h.api.menu.x, 1024 - 220 - 8)
	assert.equal(h.api.menu.y, 768 - 380 - 8)
	const noteKeys = h.api.menuItems.value.map(item => item.key)
	assert.ok(noteKeys.includes('open-note'))
	assert.ok(noteKeys.includes('insert'))
	assert.ok(noteKeys.includes('delete-note'))
	assert.ok(!noteKeys.includes('delete'))
	assert.ok(!noteKeys.includes('inspect'))
	// 画布菜单只有手动插入。
	h.api.openCanvasMenu(event(300, 200))
	assert.deepEqual([...h.api.menuItems.value.map(item => item.key)], ['insert'])
})

test('saved nodes inherit a parent position and removed nodes release their children', () => {
	const h = pageHarness()
	addMapNode(h)
	h.api.onNodeSaved({ id: 'map_2', created: true, parentId: 'a' })
	assert.equal(h.api.parents.value.map_2, 'a')
	assert.ok(Number.isFinite(h.api.positions.value.map_2.x))
	assert.ok(Number.isFinite(h.api.positions.value.map_2.y))
	assert.equal(h.api.selectedId.value, 'map_2')
	h.api.parents.value = { map_1: 'a', map_2: 'map_1' }
	h.api.onNodeRemoved('map_1')
	assert.equal('map_1' in h.api.parents.value, false)
	assert.equal('map_2' in h.api.parents.value, false)
	assert.equal(h.api.parentMap.value.map_2, undefined)
	assert.equal('map_2' in JSON.parse(parentWrites(h.writes).at(-1).value), false)
	assert.equal(h.api.selectedId.value, 'map_2')
})

test('canvas insert places the new node near the clicked world point', () => {
	const h = pageHarness()
	const started = []
	h.api.mapToolsRef.value = { startNode: id => started.push(id) }
	h.api.openCanvasMenu(event(300, 200))
	h.api.menuInsert()
	assert.deepEqual(started, [''])
	assert.equal(h.api.menu.open, false)
	h.api.onNodeSaved({ id: 'map_9', created: true, parentId: '' })
	const point = h.api.positions.value.map_9
	assert.ok(Math.abs(point.x + 150) <= 24, 'x 应靠近点击位置')
	assert.ok(Math.abs(point.y + 100) <= 24, 'y 应靠近点击位置')
})

test('layout undo restores positions and parent links together', () => {
	const h = pageHarness()
	addMapNode(h)
	dragOntoHook(h, 'map_1', 'a')
	assert.equal(h.api.parents.value.map_1, 'a')
	const entry = h.api.undoStack.value.at(-1)
	assert.deepEqual({ ...entry.positions }, {})
	assert.deepEqual({ ...entry.parents }, {})
	h.api.undoLayout()
	assert.equal('map_1' in h.api.parents.value, false)
	assert.equal(h.api.positions.value.map_1, undefined)
	h.api.redoLayout()
	assert.equal(h.api.parents.value.map_1, 'a')
	assert.ok(h.api.positions.value.map_1)
})

test('opening the tree fits all nodes into the canvas and may zoom in past 100%', async () => {
	const h = pageHarness()
	h.api.view.scale = 0.1
	h.api.fitTree()
	assert.ok(h.api.view.scale > 1, '少量节点应放大填充画布')
	assert.ok(h.api.view.scale <= MAX_SCALE)
	h.api.view.scale = 0.1
	await h.hooks.show()
	assert.ok(h.api.view.scale > 1, '重新进入页面应再次自适应，而不是沿用旧缩放')
})

test('any two nodes can be linked as parent and child from the context menu', () => {
	const h = pageHarness()
	addMapNode(h)
	const noteNode = () => h.api.nodes.value.find(node => node.id === 'a')
	const mapNode = () => h.api.nodes.value.find(node => node.id === 'map_1')

	// 笔记作为子节点，自定义节点作为父节点。
	h.api.openNodeMenu(noteNode(), event(100, 100))
	assert.ok(h.api.menuItems.value.some(item => item.key === 'set-parent'))
	h.api.runMenu('set-parent')
	assert.equal(h.api.menu.pickParent, true)
	assert.match(h.api.menu.title, /父节点/)
	assert.ok(h.api.parentOptions.value.some(option => option.id === 'map_1'))
	h.api.attachToParent('map_1')
	assert.equal(h.api.parents.value.a, 'map_1')
	assert.equal(h.api.parentMap.value.a, 'map_1')
	assert.ok(Number.isFinite(h.api.positions.value.a.x))

	// 不能把自己的后代设为父节点，避免成环。
	h.api.openNodeMenu(mapNode(), event(100, 100))
	h.api.runMenu('set-parent')
	assert.equal(h.api.parentOptions.value.some(option => option.id === 'a'), false)
	h.api.runMenu('cancel-parent')
	assert.equal(h.api.menu.pickParent, false)

	// 解除父子关系后，反方向也可以挂。
	h.api.openNodeMenu(noteNode(), event(100, 100))
	assert.ok(h.api.menuItems.value.some(item => item.key === 'detach-parent'))
	h.api.runMenu('detach-parent')
	assert.equal('a' in h.api.parents.value, false)

	h.api.openNodeMenu(mapNode(), event(100, 100))
	h.api.runMenu('set-parent')
	assert.ok(h.api.parentOptions.value.some(option => option.id === 'a'))
	h.api.attachToParent('a')
	assert.equal(h.api.parents.value.map_1, 'a')
	assert.equal(h.api.parentMap.value.map_1, 'a')
	assert.ok(Number.isFinite(h.api.positions.value.map_1.y))
})

test('clicking a scaled curve selects it without panning and its menu edits or deletes only that edge', () => {
	const h = pageHarness(); addMapNode(h)
	const a = h.api
	a.positions.value = { a: { x: 328, y: 0 }, map_1: { x: 800, y: 200 } }
	a.mapData.value.edges = [{ id: 'edge_pick', from: 'a', to: 'map_1', style: 'solid', color: '', width: 4, arrow: true }]
	a.view.scale = .5
	const { samples } = a.edgeRoutes.value[0].route, midpoint = samples[Math.floor(samples.length / 2)]
	const target = { closest: () => null }
	const click = event(midpoint.x * a.view.scale + a.view.x, midpoint.y * a.view.scale + a.view.y, 1, { target })
	a.onPointerDown(click)
	assert.equal(a.selectedEdgeId.value, 'edge_pick'); assert.equal(a.pointer.active, null)
	assert.match(a.canvasHint.value, /已选中连线/)
	assert.match(decodeURIComponent(a.customLinkStyle.value.backgroundImage), /stroke-opacity="\.3"/)
	const edited = []
	a.mapToolsRef.value = {
		editEdgeById: id => edited.push(id),
		deleteEdge: id => { a.mapData.value = { ...a.mapData.value, edges: a.mapData.value.edges.filter(edge => edge.id !== id) }; return true }
	}
	a.openCanvasMenu(click)
	assert.equal(a.menu.edgeId, 'edge_pick'); assert.ok(a.menuItems.value.some(item => item.key === 'delete-edge'))
	a.runMenu('edit-edge'); assert.deepEqual(edited, ['edge_pick'])
	a.openEdgeMenu('edge_pick', click); a.runMenu('delete-edge')
	assert.equal(a.mapData.value.edges.length, 0); assert.equal(a.selectedEdgeId.value, '')
	assert.equal(a.nodes.value.length, 2); assert.equal(h.note.content, 'unchanged'); assert.equal(h.writes.length, 0)
})

test('CAD window/crossing selection differs at boundaries and rejects invalid rectangles',()=>{
	const nodes=[{id:'inside',x:200,y:100},{id:'touch',x:420,y:100}]
	assert.deepEqual(treeNodesInBox(nodes,{x:80,y:50},{x:400,y:150}),['inside'])
	assert.deepEqual(treeNodesInBox(nodes,{x:400,y:50},{x:80,y:150}),['inside','touch'])
	assert.deepEqual(treeNodesInBox(nodes,{x:NaN,y:50},{x:80,y:150}),[])
})

test('marquee selection moves a group together with one undo and cancellation never writes',()=>{
	const h=pageHarness();addMapNode(h);const a=h.api
	a.positions.value={a:{x:328,y:0},map_1:{x:800,y:200}};a.view.scale=.5
	const initial=JSON.parse(JSON.stringify(a.positions.value)),target={closest:()=>null}
	const screen=(x,y)=>event(x*a.view.scale+a.view.x,y*a.view.scale+a.view.y,1,{target})
	a.selectionMode.value=true;a.onPointerDown(screen(200,-60));a.onPointerMove(screen(920,260));assert.equal(a.selectedNodeIds.value.length,2);assert.ok(a.selectionRect.value)
	a.onPointerUp(screen(920,260));assert.equal(a.selectionRect.value,null);assert.equal(h.writes.length,0);assert.equal(a.selectionMode.value,false)
	h.down(event(100,100),'a');a.onPointerMove(event(140,130));a.onPointerUp(event(140,130))
	assert.equal(a.positions.value.a.x,408);assert.equal(a.positions.value.map_1.x,880)
	assert.equal(a.positions.value.a.y,60);assert.equal(a.positions.value.map_1.y,260)
	assert.equal(layoutWrites(h.writes).length,1);a.undoLayout();assert.deepEqual(JSON.parse(JSON.stringify(a.positions.value)),initial)
	const writes=h.writes.length;a.selectionMode.value=true;a.onPointerDown(screen(0,0));a.onPointerMove(screen(1000,500));a.onPointerCancel(screen(1000,500));assert.equal(h.writes.length,writes);assert.equal(a.selectionRect.value,null)
})

test('finding a node by title or category centers and highlights it without editing the note',()=>{
	const h=pageHarness();addMapNode(h,'map_1','目标节点');const a=h.api
	a.searchText.value='目标';assert.equal(a.searchMatches.value.length,1);a.findNextNode()
	assert.equal(a.searchFocused.value,'map_1');assert.equal(a.selectedNodeIds.value[0],'map_1')
	const node=a.nodes.value.find(node=>node.id==='map_1');assert.equal(node.x*a.view.scale+a.view.x,450);assert.equal(node.y*a.view.scale+a.view.y,300)
	a.clearSearch();assert.equal(a.searchMatches.value.length,0)
	a.searchText.value='UNCHANGED';assert.equal(a.searchMatches.value[0].id,'a')
	assert.equal(h.writes.length,0);assert.equal(h.note.content,'unchanged')
})

function groupHierarchyHarness() {
	const h=pageHarness(),a=h.api
	a.mapData.value={nodes:['map_1','map_2','map_3'].map(id=>({id,title:id,kind:'word',body:'',url:''})),edges:[]}
	a.positions.value={a:{x:328,y:0},map_1:{x:328,y:240},map_2:{x:1000,y:0},map_3:{x:-900,y:400}}
	a.selectedNodeIds.value=['a','map_1'];a.selectedId.value='a'
	return h
}

test('a boxed selection hooks to a common parent in one undo and canceling writes nothing',()=>{
	for(const cancel of [false,true]){
		const h=groupHierarchyHarness(),a=h.api,initial=JSON.parse(JSON.stringify(a.positions.value))
		const parent=a.nodes.value.find(node=>node.id==='map_2'),end=endPointOf(parent)
		const dx=(end.x+TOPIC_WIDTH/2-initial.a.x)*a.view.scale,dy=(end.y-initial.a.y)*a.view.scale
		h.down(event(0,0),'a');a.onPointerMove(event(dx,dy));assert.equal(a.hookTargetId.value,'map_2')
		if(cancel){a.onPointerCancel(event(dx,dy));assert.equal(h.writes.length,0);assert.deepEqual(JSON.parse(JSON.stringify(a.parents.value)),{});continue}
		a.onPointerUp(event(dx,dy));assert.equal(a.parents.value.a,'map_2');assert.equal(a.parents.value.map_1,'map_2')
		assert.equal(layoutWrites(h.writes).length,1);assert.equal(parentWrites(h.writes).length,1);assert.ok(Math.abs(a.positions.value.a.y-a.positions.value.map_1.y)>=96)
		a.undoLayout();assert.deepEqual(JSON.parse(JSON.stringify(a.parents.value)),{});assert.deepEqual(JSON.parse(JSON.stringify(a.positions.value)),initial)
		a.redoLayout();assert.equal(a.parents.value.a,'map_2');assert.equal(a.parents.value.map_1,'map_2')
	}
})

test('selection menu can choose a common external parent or make a selected node the parent',()=>{
	const h=groupHierarchyHarness(),a=h.api
	a.openNodeMenu(a.nodes.value.find(node=>node.id==='a'),event(100,100));a.runMenu('set-parent')
	assert.ok(a.parentOptions.value.some(node=>node.id==='map_2'));assert.equal(a.parentOptions.value.some(node=>node.id==='map_1'),false)
	a.attachToParent('map_2');assert.equal(a.parents.value.a,'map_2');assert.equal(a.parents.value.map_1,'map_2')
	a.undoLayout();a.selectedNodeIds.value=['a','map_1','map_2'];a.openNodeMenu(a.nodes.value.find(node=>node.id==='map_2'),event(100,100))
	assert.ok(a.menuItems.value.some(item=>item.key==='parent-of-selection'&&!item.disabled));a.runMenu('parent-of-selection')
	assert.equal(a.parents.value.a,'map_2');assert.equal(a.parents.value.map_1,'map_2');assert.equal(a.parents.value.map_2,undefined)
})

test('batch menus keep selected internal descendants and refuse to create a cycle',()=>{
	const h=groupHierarchyHarness(),a=h.api;a.parents.value={map_1:'a',map_3:'map_1'}
	a.openNodeMenu(a.nodes.value.find(node=>node.id==='a'),event(100,100));a.runMenu('set-parent')
	assert.equal(a.parentOptions.value.some(node=>node.id==='map_3'),false)
	a.attachToParent('map_3');assert.equal(h.writes.length,0)
	a.openNodeMenu(a.nodes.value.find(node=>node.id==='a'),event(100,100));a.attachToParent('map_2')
	assert.equal(a.parents.value.a,'map_2');assert.equal(a.parents.value.map_1,'a');assert.equal(a.parents.value.map_3,'map_1')
})
