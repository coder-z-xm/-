import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { createTreePointer, defaultTreePositions, readTreePositions, settleTreeNode, treeBounds, zoomTreeAt } from '../src/core/treeLayout.js'
import { MAP_KINDS, knowledgeEdgeSvg } from '../src/core/knowledgeMap.js'

const event = (x, y, pointerId = 1, extra = {}) => ({ clientX: x, clientY: y, pointerId, button: 0, isPrimary: true, preventDefault() {}, ...extra })
function pointerHarness() {
	const moves = [], ends = [], cancellations = []
	const pointer = createTreePointer({ onMove: move => moves.push(move), onEnd: end => ends.push(end), onCancel: cancel => cancellations.push(cancel) })
	return { pointer, moves, ends, cancellations }
}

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

function pageHarness(raw = '', storageFails = false) {
	const source = fs.readFileSync(new URL('../pages/tree/tree.vue', import.meta.url), 'utf8')
	const script = source.match(/<script setup>([\s\S]*?)<\/script>/)[1].replace(/^import .*$/gm, '')
	const writes = [], listeners = new Map(), hooks = {}
	const note = { id: 'a', title: 'test', category: 'unchanged', content: 'unchanged', ownerId: 'demo-other' }
	const context = {
		computed: fn => ({ get value() { return fn() } }), reactive: value => value, ref: value => ({ value }), watch() {},
		onMounted: fn => { hooks.mounted = fn }, onShow: fn => { hooks.show = fn }, onHide: fn => { hooks.hide = fn }, onUnmounted() {},
		nextTick: () => Promise.resolve(), ensureNotesLoaded: () => Promise.resolve(), notes: [note],
		isDark: { value: false }, currentAccent: () => '#333333', paletteClass: { value: '' },
		createTreePointer, defaultTreePositions, readTreePositions, settleTreeNode, treeBounds, zoomTreeAt, MAP_KINDS, knowledgeEdgeSvg,
		window: { addEventListener: (name, fn) => listeners.set(name, fn), removeEventListener: name => listeners.delete(name), matchMedia: () => ({ matches: true }), cancelAnimationFrame() {} },
		uni: { getStorageSync: () => raw, setStorageSync: (key, value) => { if (storageFails) throw Error('full'); writes.push({ key, value }) } }
	}
	vm.createContext(context)
	const api = vm.runInContext(script + '\n;({nodes,positions,view,pointer,preview,storageWarning,undoStack,redoStack,onPointerDown,onPointerMove,onPointerUp,onPointerCancel,onBlur,onDragKey,onCanvasKey,undoLayout,redoLayout,resetLayout,mapData,mapToolsRef,openNote,customLinkStyle});', context)
	hooks.mounted()
	const target = { closest: selector => selector === '[data-tree-node]' ? target : null, getAttribute: () => 'a', focus() {} }
	return { api, writes, note, hooks, listeners, down: e => api.onPointerDown({ ...e, target }) }
}

test('page integrates scaled dragging, reload, undo and redo without changing notes', () => {
	const h = pageHarness()
	h.api.view.scale = 0.5
	const origin = { x: h.api.nodes.value[0].x, y: h.api.nodes.value[0].y }
	h.down(event(0, 0)); h.api.onPointerMove(event(30, 30)); h.api.onPointerUp(event(80, 40))
	assert.equal(h.writes.length, 1)
	const saved = JSON.parse(h.writes[0].value).a
	assert.equal(saved.x, Math.round((origin.x + 160) / 8) * 8)
	assert.equal(saved.y, 80)
	assert.equal(h.note.category, 'unchanged')
	assert.equal(h.note.content, 'unchanged')
	assert.equal(h.api.preview.value, null)
	h.api.undoLayout(); assert.equal(Object.keys(h.api.positions.value).length, 0)
	h.api.redoLayout(); assert.deepEqual({ ...h.api.positions.value.a }, saved)
	const reloaded = pageHarness(JSON.stringify(h.api.positions.value))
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

test('storage failure is visible and does not prevent adjusting the current view', () => {
	const h = pageHarness('', true)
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
		h.api.onCanvasKey({ key: 'z', [modifier]: true, preventDefault() {} })
		assert.equal(Object.keys(h.api.positions.value).length, 0)
		h.api.onCanvasKey({ key: 'Z', [modifier]: true, shiftKey: true, preventDefault() {} })
		assert.deepEqual({ ...h.api.positions.value.a }, saved)
	}
})
