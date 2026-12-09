import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import * as cards from '../src/core/formulaCards.js'
import { createFormulaCard, getFormulaTemplate, formulaTemplates } from '../src/core/formulaCards.js'
import { buildFormulaGraph, buildComplexViews, createSurfaceScene, formulaWindow, zoomFormulaWindow, panFormulaWindow, nearestFormulaPoint } from '../src/core/formulaGraph.js'
import { complexAnalysis } from '../src/core/complexAnalysis.js'
import { sliceSurface, buildSectionGraph } from '../src/core/surfaceSection.js'

const formula = id => { const card = createFormulaCard(id); return { card, template: getFormulaTemplate(card) } }
const near = (a, b, tolerance = 1e-8) => assert.ok(Math.abs(a - b) < tolerance, `${a} != ${b}`)
const bounds = (mesh, axis) => [Math.min(...mesh.vertices.map(p => p[axis])), Math.max(...mesh.vertices.map(p => p[axis]))]

test('selecting a formula closes its catalog and restores that formula’s remembered parameters', () => {
	const setup = fs.readFileSync(new URL('../pages/lab/lab.vue', import.meta.url), 'utf8').match(/<script setup>([\s\S]*?)<\/script>/)[1].replace(/import[\s\S]*?from\s+['"][^'"]+['"]/g, '')
	const context = { ...cards, user: {}, ref: value => ({ value }), computed: fn => ({ get value() { return fn() } }), watch() {}, onLoad() {}, onMounted() {}, onBeforeUnmount() {} }
	const api = vm.runInNewContext(setup + '\n;({selectFormula,showCatalog,activeCard,query,rememberCard})', context)
	api.showCatalog.value = true; api.query.value = 'formula'
	api.selectFormula('quad'); assert.equal(api.showCatalog.value, false)
	api.activeCard.value.params.a = 2.5; api.rememberCard()
	api.showCatalog.value = true; api.selectFormula('solid-torus'); assert.equal(api.showCatalog.value, false)
	api.showCatalog.value = true; api.selectFormula('quad')
	assert.equal(api.showCatalog.value, false); assert.equal(api.activeCard.value.params.a, 2.5)
	assert.equal(api.query.value, 'formula')
})

test('open 3D surfaces continue sampling when zoomed out and panned; finite solids keep their definition', () => {
	for (const id of ['q3d-hyperbolic-paraboloid', 'q3d-elliptic-paraboloid', 'q3d-hyperboloid-one', 'q3d-hyperboloid-two', 'saddle-catenoid', 'saddle-helicoid', 'saddle-enneper']) {
		const { card, template } = formula(id), base = formulaWindow(template)
		const first = createSurfaceScene(template, card.params)
		const window = panFormulaWindow(zoomFormulaWindow(base, 3), { x: 0.4, y: -0.2 })
		const extended = createSurfaceScene(template, card.params, { window })
		assert.equal(extended.extended, true, id)
		assert.ok(extended.mesh.quads.length > 100, id)
		const span = mesh => { const b = bounds(mesh, 'x'); return b[1] - b[0] }
		assert.ok(span(extended.mesh) > span(first.mesh), id)
		assert.ok(extended.mesh.vertices.every(p => [p.x, p.y, p.z].every(Number.isFinite)), id)
	}
	for (const id of ['solid-sphere', 'solid-torus', 'solid-cylinder', 'solid-cone', 'q3d-ellipsoid']) {
		const { card, template } = formula(id), a = createSurfaceScene(template, card.params)
		const b = createSurfaceScene(template, card.params, { window: zoomFormulaWindow(formulaWindow(template), 4) })
		assert.equal(b.extended, false)
		assert.deepEqual(bounds(a.mesh, 'x'), bounds(b.mesh, 'x'), id)
	}
})

test('all 3D templates render tall and wide viewports with finite cut planes at different orientations', () => {
	for (const template of formulaTemplates().filter(t => t.mode === 'surface3d' || t.complexPlane)) {
		const card = createFormulaCard(template.id)
		for (const height of [240, 720]) {
			const graph = buildFormulaGraph(template, card.params, { viewport: { width: 560, height }, view: { azimuth: 0.3, elevation: 0 }, sectionPlane: { axis: 'z', offset: 0.5 } })
			assert.equal(graph.viewport.height, height, template.id)
			assert.doesNotMatch(graph.svg, /NaN|Infinity|undefined/, template.id)
			assert.ok(graph.svg.length > 500, template.id)
		}
	}
})

test('tall 2D viewports preserve equal geometric units and correctly pick sampled points', () => {
	const template = { name: 'circle', mode: 'parametric', fx: 'cos(t)', fy: 'sin(t)', window: { x: [-2, 2], y: [-2, 2], t: [0, 2 * Math.PI] } }
	const graph = buildFormulaGraph(template, {}, { viewport: { width: 560, height: 700 } })
	const view = graph.window
	near(488 / (view.x[1] - view.x[0]), 642 / (view.y[1] - view.y[0]))
	const point = graph.paths[0].points[30]
	const x = 52 + (point.x - view.x[0]) / (view.x[1] - view.x[0]) * 488
	const y = 20 + (view.y[1] - point.y) / (view.y[1] - view.y[0]) * 642
	const picked = nearestFormulaPoint(graph, { x, y }, { width: 560, height: 700 })
	near(picked.x, point.x); near(picked.y, point.y)
	const { card, template: integral } = formula('calc_variable_integral')
	assert.match(buildFormulaGraph(integral, card.params, { viewport: { width: 560, height: 700 } }).svg, /width="488" height="642"/)
})

test('independent section circles remain round and fully fitted in a tall plot', () => {
	const { card, template } = formula('solid-sphere')
	const section = sliceSurface(template, card.params)
	const graph = buildSectionGraph(section, { viewport: { height: 800 } })
	const path = graph.svg.match(/<path d="(M [^"]+)" fill="none" stroke="#4a72ca"/)[1]
	const pairs = [...path.matchAll(/[ML] ([-\d.]+) ([-\d.]+)/g)].map(m => ({ x: +m[1], y: +m[2] }))
	const span = axis => Math.max(...pairs.map(p => p[axis])) - Math.min(...pairs.map(p => p[axis]))
	assert.ok(Math.abs(span('x') / span('y') - 1) < 0.03)
	assert.ok(pairs.every(p => p.x >= 40 && p.x <= 520 && p.y >= 20 && p.y <= 760))
})

test('complex 3D focus, time signal and analytical magnitude stay synchronized', () => {
	const { card, template } = formula('complex-fourier-exp'), params = { ...card.params, a: 1.5, omega: 2 }
	const views = buildComplexViews(template, params), graph = buildFormulaGraph(template, params)
	assert.equal(graph.mode, 'complex3d')
	near(graph.focus.x, 1.5 / 6.25); near(graph.focus.y, -2 / 6.25)
	for (const point of views.analysis.time) near(point.real, point.x < 0 ? 0 : Math.exp(-1.5 * point.x))
	for (const point of views.analysis.frequency) near(point.magnitude, 1 / Math.hypot(1.5, point.x))
	assert.match(views.frequency.svg, /signal-focus/)
	assert.notEqual(buildFormulaGraph(template, params, { view: { azimuth: 1.4 } }).paths[0].path, graph.paths[0].path)
	const laplace = formula('complex-laplace-exp')
	const l = complexAnalysis(laplace.template, { a: 1.5, sigma: 0, omega: 2 })
	near(l.focus.x, graph.focus.x); near(l.focus.y, graph.focus.y)
})

test('Z sequences use discrete time and complex maps identify their finite-window DFT', () => {
	const z = formula('complex-z-geometric'), signal = complexAnalysis(z.template, z.card.params)
	assert.equal(signal.discrete, true)
	for (const point of signal.time) near(point.real, z.card.params.a ** point.x)
	const exponential = formula('complex-exp'), spectrum = complexAnalysis(exponential.template, exponential.card.params)
	assert.equal(spectrum.numericalSpectrum, true)
	const peak = spectrum.frequency.reduce((a, b) => a.magnitude > b.magnitude ? a : b)
	near(peak.x, 1); near(peak.magnitude, Math.exp(exponential.card.params.u))
	assert.match(buildComplexViews(exponential.template, exponential.card.params).analysis.description, /有限窗/)
})
