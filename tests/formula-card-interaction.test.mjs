import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import * as cards from '../src/core/formulaCards.js'
import * as graph from '../src/core/formulaGraph.js'
import * as section from '../src/core/surfaceSection.js'
import * as shading from '../src/core/formulaShading.js'

const setup = fs.readFileSync(new URL('../components/formula-card/formula-card.vue', import.meta.url), 'utf8').match(/<script setup>([\s\S]*?)<\/script>/)[1].replace(/import[\s\S]*?from\s+['"][^'"]+['"]/g, '')

function harness(readonly = false, type = 'quad', params = {}, imageToggle = false, workspace = false) {
	let sequence = 0
	const frames = new Map(), mounted = [], destroyed = [], hidden = [], emitted = [], listeners = new Map(), documentListeners = new Map()
	const props = { modelValue: cards.createFormulaCard(type, params), readonly, card: null, imageToggle, workspace }
	const win = {
		requestAnimationFrame(fn) { const id = ++sequence; frames.set(id, fn); return id },
		cancelAnimationFrame(id) { frames.delete(id) },
		addEventListener(name, fn) { listeners.set(name, fn) }, removeEventListener(name) { listeners.delete(name) }
	}
	const doc = { hidden: false, addEventListener(name, fn) { documentListeners.set(name, fn) }, removeEventListener(name) { documentListeners.delete(name) } }
	const context = {
		...cards, ...graph, ...section, ...shading, window: win, document: doc, performance: { now: () => 0 },
		ref: value => ({ value }), computed: fn => ({ get value() { return fn() } }),
		watch(source, callback, options) { if (options?.immediate) callback(typeof source === 'function' ? source() : source.value) },
		onMounted: callback => mounted.push(callback), onBeforeUnmount: callback => destroyed.push(callback), onHide: callback => hidden.push(callback),
		defineProps: () => props, defineEmits: () => (name, payload) => emitted.push({ name, payload }),
		isDark: { value: false }, currentAccent: () => '#4a72ca', uni: { showToast() {}, setClipboardData() {} }
	}
	const api = vm.runInNewContext(`${setup}\n;({plotViewport,complexViews,localCard,parameters,animationKey,viewWindow,viewAngles,selectedAxis,axisScale,graph,graphColor,setGraphColor,panEnabled,showGraph,toggleGraph,toggleAnimation,changeParameter,zoomView,resetView,startGraphPan,moveGraphPan,endGraphPan,cancelGraphPan,wheelZoom,inspectPoint,handleGraphKey,sectionEnabled,sectionData,sectionGraph,sectionAxis,sectionOffset,changeSection,toggleSection,sectionPlaying,toggleSectionAnimation,setSectionAxis,showArea,areaUpper,changeAreaUpper});`, context)
	mounted.forEach(callback => callback())
	return {
		api, emitted, frames, listeners, documentListeners,
		frame(time) { const pending = [...frames.values()]; frames.clear(); pending.forEach(fn => fn(time)) },
		hide() { hidden.forEach(callback => callback()) }, destroy() { destroyed.forEach(callback => callback()) }
	}
}

test('surface section controls change the independent curve and overlay without mutating saved parameters', () => {
	const h = harness(false, 'solid-sphere')
	const before = JSON.stringify(h.api.localCard.value)
	h.api.sectionEnabled.value = true
	assert.ok(h.api.sectionData.value.segments.length > 0)
	assert.match(h.api.graph.value.svg, /surface-section/)
	const initial = h.api.sectionGraph.value.svg
	h.api.changeSection({ detail: { value: 1 } })
	assert.equal(h.api.sectionOffset.value, 1)
	assert.notEqual(h.api.sectionGraph.value.svg, initial)
	assert.equal(JSON.stringify(h.api.localCard.value), before)
	assert.equal(h.emitted.length, 0)
	h.destroy()
})

test('section playback moves the filled plane and fixed-scale curve, and stops on manual control and hide', () => {
	const h = harness(false, 'solid-sphere'), before = JSON.stringify(h.api.localCard.value)
	h.api.toggleSection()
	assert.match(h.api.graph.value.svg, /surface-cut-plane/)
	assert.match(h.api.graph.value.svg, /surface-section-fill/)
	const main = h.api.graph.value.svg, auxiliary = h.api.sectionGraph.value.svg, bounds = JSON.stringify(h.api.sectionGraph.value.bounds)
	h.api.toggleSectionAnimation(); assert.equal(h.frames.size, 1)
	h.frame(1400)
	assert.notEqual(h.api.sectionOffset.value, 0)
	assert.notEqual(h.api.graph.value.svg, main); assert.notEqual(h.api.sectionGraph.value.svg, auxiliary)
	assert.equal(JSON.stringify(h.api.sectionGraph.value.bounds), bounds)
	assert.equal(JSON.stringify(h.api.localCard.value), before); assert.equal(h.emitted.length, 0)
	h.api.setSectionAxis('x'); assert.equal(h.frames.size, 0); assert.equal(h.api.sectionPlaying.value, false)
	h.api.toggleSectionAnimation(); h.api.changeSection({ detail: { value: 0.4 } }); assert.equal(h.frames.size, 0)
	h.api.toggleSectionAnimation(); h.hide(); assert.equal(h.frames.size, 0)
	h.api.toggleSectionAnimation(); h.api.toggleSection(); assert.equal(h.frames.size, 0)
	h.destroy()
})

test('area visibility and integral upper limit are viewing controls and never change saved parameters', () => {
	const h = harness(false, 'calc_variable_integral'), before = JSON.stringify(h.api.localCard.value)
	const initial = h.api.graph.value.svg
	h.api.changeAreaUpper({ detail: { value: 1.7 } })
	assert.notEqual(h.api.graph.value.svg, initial)
	h.api.showArea.value = false; assert.doesNotMatch(h.api.graph.value.svg, /formula-shading/)
	assert.equal(JSON.stringify(h.api.localCard.value), before); assert.equal(h.emitted.length, 0)
	h.destroy()
})

test('complex-frequency playback moves the focus marker and persists only normalized card parameters', () => {
	const h = harness(false, 'complex-fourier-exp')
	const initial = h.api.graph.value.focus
	h.api.toggleAnimation(h.api.parameters.value.find(parameter => parameter.key === 'omega'))
	h.frame(1000)
	assert.notDeepEqual(h.api.graph.value.focus, initial)
	assert.ok(h.emitted.some(event => event.name === 'update:modelValue' && event.payload.type === 'complex-fourier-exp'))
	h.hide(); assert.equal(h.frames.size, 0); h.destroy()
})

test('component playback updates only normalized model values and pauses when the page hides', () => {
	const h = harness()
	h.api.toggleAnimation(h.api.parameters.value[0])
	assert.equal(h.frames.size, 1)
	h.frame(2000)
	assert.ok(h.emitted.some(event => event.name === 'update:modelValue'))
	for (const event of h.emitted) assert.ok(cards.normalizeFormulaCard(event.payload))
	h.hide()
	assert.equal(h.frames.size, 0)
	assert.equal(h.api.animationKey.value, '')
	assert.equal(h.emitted.filter(event => event.name === 'change').length, 1)
	h.destroy()
	assert.equal(h.listeners.size + h.documentListeners.size, 0)
})

test('read-only cards ignore slider and playback mutation attempts', () => {
	const h = harness(true)
	h.api.toggleAnimation(h.api.parameters.value[0])
	h.api.changeParameter('a', { detail: { value: -3 } }, true)
	assert.equal(h.frames.size, 0)
	assert.equal(h.emitted.length, 0)
	assert.equal(h.api.localCard.value.params.a, 1)
	h.destroy()
})

test('editor cards start collapsed and toggling the image never mutates parameters', () => {
	const h = harness(false, 'quad', {}, true)
	const before = JSON.stringify(h.api.localCard.value)
	assert.equal(h.api.showGraph.value, false)
	h.api.zoomView(0.8)
	assert.ok(h.api.viewWindow.value)
	h.api.toggleGraph()
	assert.equal(h.api.showGraph.value, true)
	h.api.toggleGraph()
	assert.equal(h.api.showGraph.value, false)
	assert.equal(JSON.stringify(h.api.localCard.value), before)
	assert.equal(h.emitted.length, 0)
	h.api.changeParameter('a', { detail: { value: 2.5 } }, true)
	assert.equal(h.api.localCard.value.params.a, 2.5)
	assert.ok(h.emitted.some(event => event.name === 'change'))
	h.destroy()
})

test('non-editor cards show the image directly; only editor mode starts collapsed', () => {
	const reader = harness(true, 'solid-sphere')
	assert.equal(reader.api.showGraph.value, true)
	assert.ok(reader.api.graph.value.svg)
	reader.destroy()

	const lab = harness(false, 'quad')
	assert.equal(lab.api.showGraph.value, true)
	lab.destroy()

	const editor = harness(false, 'quad', {}, true)
	assert.equal(editor.api.showGraph.value, false)
	editor.api.toggleGraph()
	assert.equal(editor.api.showGraph.value, true)
	assert.equal(editor.emitted.length, 0)
	editor.destroy()
})

test('graph controls are rendered only inside the expandable graph stage', () => {
	const source = fs.readFileSync(new URL('../components/formula-card/formula-card.vue', import.meta.url), 'utf8')
	assert.match(source, /class="formula-zone"[\s\S]*?查看图像/)
	assert.match(source, /收起图像/)
	assert.match(source, /class="graph-locate-icon"[\s\S]*?<svg/)
	assert.match(source, /<circle[^>]*stroke="currentColor"/)
	assert.match(source, /class="graph"[\s\S]*?class="graph-locate-row"/)
	assert.match(source, /v-if="imageToggle" class="graph-toggle"/)
	assert.match(source, /v-if="showGraph" class="graph-stage"/)
	const stage = source.slice(source.indexOf('class="graph-stage"'), source.indexOf('class="formula-note"'))
	assert.match(stage, /class="graph-toolbar"/)
	assert.match(stage, /ref="graphEl"/)
	assert.match(stage, /class="color-picker"/)
	assert.match(stage, /class="section-panel"/)
})

function pointer(pointerId, x, y, element, button = 0) {
	return { pointerId, clientX: x, clientY: y, button, isPrimary: true, currentTarget: element, preventDefault() {} }
}

test('workspace resized plots keep pan aligned and expose synchronized sections and complex views', () => {
	const h = harness(false, 'solid-torus', {}, false, true)
	h.api.plotViewport.value = { width: 560, height: 640 }
	assert.equal(h.api.graph.value.viewport.height, 640)
	assert.ok(h.api.sectionGraph.value.svg.includes('0 0 560 640'))
	const element = { getBoundingClientRect: () => ({ width: 560, height: 640 }), setPointerCapture() {}, releasePointerCapture() {} }
	h.api.startGraphPan(pointer(1, 100, 100, element))
	h.api.moveGraphPan(pointer(1, 160, 140, element))
	assert.ok(Math.abs(h.api.graph.value.offset.x - 60) < 1e-6)
	assert.ok(Math.abs(h.api.graph.value.offset.y - 40) < 1e-6)
	h.api.endGraphPan(pointer(1, 160, 140, element)); h.destroy()
	const complex = harness(false, 'complex-exp', {}, false, true)
	complex.api.plotViewport.value = { width: 560, height: 640 }
	const before = complex.api.graph.value.paths[0].path
	complex.api.startGraphPan(pointer(2, 100, 100, element, 2))
	complex.api.moveGraphPan(pointer(2, 160, 140, element, 2))
	assert.notEqual(complex.api.graph.value.paths[0].path, before)
	assert.match(complex.api.complexViews.value.time.svg, /<path/)
	assert.equal(complex.api.complexViews.value.analysis.numericalSpectrum, true)
	complex.destroy()
})

test('zoom and pointer pan only change the viewing window, with cancellation and reset restoring it', () => {
	const h = harness()
	const captured = new Set()
	const element = { getBoundingClientRect: () => ({ width: 560, height: 300 }), setPointerCapture: id => captured.add(id), releasePointerCapture: id => captured.delete(id) }
	h.api.zoomView(0.5)
	const initialWindow = h.api.viewWindow.value
	h.api.panEnabled.value = true
	h.api.startGraphPan(pointer(1, 200, 100, element))
	h.api.moveGraphPan(pointer(2, 300, 200, element))
	assert.deepEqual(h.api.viewWindow.value, initialWindow)
	h.api.moveGraphPan(pointer(1, 250, 125, element))
	assert.notDeepEqual(h.api.viewWindow.value, initialWindow)
	h.api.cancelGraphPan(pointer(1, 250, 125, element))
	assert.deepEqual(h.api.viewWindow.value, initialWindow)
	assert.equal(captured.size, 0)
	assert.equal(h.emitted.length, 0)
	h.api.resetView()
	assert.equal(h.api.viewWindow.value, null)
	h.destroy()
})

test('surface card pan turns a pointer drag into the same screen offset', () => {
	const h = harness(false, 'solid-sphere')
	const element = { getBoundingClientRect: () => ({ width: 560, height: 300 }), setPointerCapture() {}, releasePointerCapture() {} }
	h.api.panEnabled.value = true
	h.api.startGraphPan(pointer(1, 100, 100, element))
	h.api.moveGraphPan(pointer(1, 160, 140, element))
	const template = cards.getFormulaTemplate(cards.createFormulaCard('solid-sphere'))
	const rendered = graph.buildFormulaGraph(template, { R: 2 }, { window: h.api.viewWindow.value })
	assert.ok(Math.abs(rendered.offset.x - 60) < 1e-6, `x offset ${rendered.offset.x}`)
	assert.ok(Math.abs(rendered.offset.y - 40) < 1e-6, `y offset ${rendered.offset.y}`)
	h.api.endGraphPan(pointer(1, 160, 140, element))
	h.destroy()
})

test('pan is on by default and two-finger wheel pans 2D cards', () => {
	const h = harness(false)
	assert.equal(h.api.panEnabled.value, true)
	const angles = { ...h.api.viewAngles.value }
	const defaultWindow = JSON.parse(JSON.stringify(h.api.graph.value.window))
	const element = { getBoundingClientRect: () => ({ width: 560, height: 300 }) }
	const event = { ctrlKey: false, metaKey: false, deltaX: 0, deltaY: 40, deltaMode: 0, currentTarget: element, preventDefault() {} }
	h.api.wheelZoom(event)
	const first = JSON.parse(JSON.stringify(h.api.viewWindow.value))
	assert.ok(first)
	assert.ok(first.y[0] < defaultWindow.y[0], 'positive wheel deltaY should pan the 2D view upward')
	h.api.wheelZoom({ ...event, deltaX: 30, deltaY: 0 })
	const horizontal = JSON.parse(JSON.stringify(h.api.viewWindow.value))
	assert.ok(horizontal.x[0] > defaultWindow.x[0], 'positive wheel deltaX should pan the 2D view horizontally like scrolling')
	assert.equal(h.api.viewAngles.value.azimuth, angles.azimuth)
	assert.equal(h.api.viewAngles.value.elevation, angles.elevation)
	h.destroy()
})

test('2D right-button viewpoint pan is opposite to left-button pan', () => {
	const element = { getBoundingClientRect: () => ({ width: 560, height: 300 }), setPointerCapture() {}, releasePointerCapture() {} }
	const pan = button => {
		const h = harness(false)
		h.api.startGraphPan(pointer(1, 100, 100, element, button))
		h.api.moveGraphPan(pointer(1, 160, 140, element, button))
		h.api.endGraphPan(pointer(1, 160, 140, element, button))
		const window = JSON.parse(JSON.stringify(h.api.viewWindow.value))
		h.destroy()
		return window
	}
	const left = pan(0), right = pan(2)
	assert.ok(right.x[0] > left.x[0], 'right-button drag should pan x opposite to left-button drag')
	assert.ok(right.y[0] < left.y[0], 'right-button drag should pan y opposite to left-button drag')
})

test('surface cards: wheel and right-button drag orbit; left-button drag pans', () => {
	const h = harness(false, 'solid-sphere')
	const element = { getBoundingClientRect: () => ({ width: 560, height: 300 }), setPointerCapture() {}, releasePointerCapture() {} }
	const initial = { ...h.api.viewAngles.value }
	h.api.wheelZoom({ ctrlKey: false, metaKey: false, deltaX: 40, deltaY: 20, deltaMode: 0, currentTarget: element, preventDefault() {} })
	assert.ok(h.api.viewAngles.value.azimuth < initial.azimuth)
	assert.ok(h.api.viewAngles.value.elevation < initial.elevation)
	assert.equal(h.api.viewWindow.value, null)
	const beforeRight = { ...h.api.viewAngles.value }
	h.api.startGraphPan(pointer(2, 100, 100, element, 2))
	h.api.moveGraphPan(pointer(2, 160, 130, element, 2))
	assert.ok(h.api.viewAngles.value.azimuth < beforeRight.azimuth)
	assert.ok(h.api.viewAngles.value.elevation < beforeRight.elevation)
	assert.equal(h.api.viewWindow.value, null)
	h.api.endGraphPan(pointer(2, 160, 130, element, 2))
	const beforeLeft = { ...h.api.viewAngles.value }
	h.api.startGraphPan(pointer(3, 100, 100, element, 0))
	h.api.moveGraphPan(pointer(3, 160, 140, element, 0))
	assert.ok(h.api.viewWindow.value)
	assert.equal(h.api.viewAngles.value.azimuth, beforeLeft.azimuth)
	assert.equal(h.api.viewAngles.value.elevation, beforeLeft.elevation)
	h.api.endGraphPan(pointer(3, 160, 140, element, 0))
	h.api.resetView()
	assert.equal(h.api.viewAngles.value.azimuth, initial.azimuth)
	assert.equal(h.api.viewAngles.value.elevation, initial.elevation)
	h.destroy()
})

test('control-wheel still zooms instead of panning', () => {
	const h = harness(false, 'solid-sphere')
	const element = { getBoundingClientRect: () => ({ width: 560, height: 300 }) }
	h.api.wheelZoom({ ctrlKey: true, metaKey: false, deltaX: 0, deltaY: -40, deltaMode: 0, clientX: 280, clientY: 150, currentTarget: element, preventDefault() {} })
	const span = h.api.viewWindow.value.x[1] - h.api.viewWindow.value.x[0]
	assert.ok(span < 6.8, `expected zoom-in span, got ${span}`)
	h.destroy()
})

test('clicking a 3D axis selects it and Ctrl +/- scales that axis', () => {
	const h = harness(false, 'solid-sphere')
	const element = { left: 0, top: 0, getBoundingClientRect: () => ({ left: 0, top: 0, width: 560, height: 300 }), focus() {}, setPointerCapture() {}, releasePointerCapture() {} }
	const endpoint = h.api.graph.value.axes.x.b
	h.api.inspectPoint({ currentTarget: element, clientX: endpoint.x, clientY: endpoint.y })
	assert.equal(h.api.selectedAxis.value, 'x')
	h.api.handleGraphKey({ ctrlKey: true, key: '+', preventDefault() {} })
	assert.ok(h.api.axisScale.value.x > 1)
	const scaled = h.api.axisScale.value.x
	h.api.handleGraphKey({ ctrlKey: true, key: '-', preventDefault() {} })
	assert.ok(h.api.axisScale.value.x < scaled)
	h.api.inspectPoint({ currentTarget: element, clientX: 5, clientY: 5 })
	assert.equal(h.api.selectedAxis.value, null)
	h.api.resetView()
	assert.equal(h.api.axisScale.value.x, 1)
	h.destroy()
})

test('the z axis stays selectable where all three axes cross', () => {
	const h = harness(false, 'solid-sphere')
	const element = { left: 0, top: 0, getBoundingClientRect: () => ({ left: 0, top: 0, width: 560, height: 300 }), focus() {}, setPointerCapture() {}, releasePointerCapture() {} }
	const zAxis = h.api.graph.value.axes.z
	h.api.inspectPoint({ currentTarget: element, clientX: (zAxis.a.x + zAxis.b.x) / 2, clientY: (zAxis.a.y + zAxis.b.y) / 2 })
	assert.equal(h.api.selectedAxis.value, 'z')
	h.api.handleGraphKey({ ctrlKey: true, key: '+', preventDefault() {} })
	assert.ok(h.api.axisScale.value.z > 1)
	h.destroy()
})

test('graph interactions bind native DOM listeners because uni-app strips pointer coordinates', () => {
	const source = fs.readFileSync(new URL('../components/formula-card/formula-card.vue', import.meta.url), 'utf8')
	assert.match(source, /addEventListener\('pointerdown', startGraphPan\)/)
	assert.match(source, /addEventListener\('pointermove', moveGraphPan\)/)
	assert.match(source, /addEventListener\('wheel', wheelZoom, \{ passive: false \}\)/)
	assert.match(source, /addEventListener\('keydown', handleGraphKey\)/)
	assert.match(source, /removeEventListener\('pointerdown', startGraphPan\)/)
	assert.match(source, /tabindex="0"/)
	assert.doesNotMatch(source, /@pointerdown="startGraphPan"/)
})

test('color picker overrides the graph accent and resets to the theme', () => {
	const h = harness()
	assert.equal(h.api.graphColor.value, null)
	h.api.setGraphColor('#123456')
	assert.equal(h.api.graphColor.value, '#123456')
	assert.match(h.api.graph.value.svg, /#123456/)
	h.api.setGraphColor(null)
	assert.equal(h.api.graphColor.value, null)
	assert.match(h.api.graph.value.svg, /#4a72ca/)
	h.destroy()
})

test('destroying a running card cancels animation and releases an active pointer', () => {
	const h = harness()
	let released = false
	const element = { getBoundingClientRect: () => ({ width: 560, height: 300 }), setPointerCapture() {}, releasePointerCapture() { released = true } }
	h.api.panEnabled.value = true
	h.api.startGraphPan(pointer(1, 200, 100, element))
	h.api.toggleAnimation(h.api.parameters.value[0])
	assert.equal(h.frames.size, 1)
	h.destroy()
	assert.equal(h.frames.size, 0)
	assert.equal(released, true)
	assert.equal(h.listeners.size + h.documentListeners.size, 0)
})
