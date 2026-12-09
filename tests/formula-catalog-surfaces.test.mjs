import test from 'node:test'
import assert from 'node:assert/strict'
import quadrics from '../src/core/formulaRegistry/quadrics.js'
import solids from '../src/core/formulaRegistry/solids.js'
import { compileExpression } from '../src/core/formulaEngine.js'
import { SURFACE_DEFAULT_VIEW, buildFormulaGraph, sampleSurface, nearestFormulaPoint, panFormulaWindow } from '../src/core/formulaGraph.js'
import { createFormulaCard, formulaTemplates } from '../src/core/formulaCards.js'

const all = [...quadrics, ...solids]
const byId = Object.fromEntries(all.map(template => [template.id, template]))
const initial = template => Object.fromEntries(template.params.map(parameter => [parameter.key, parameter.initial]))
const near = (actual, expected, tolerance = 1e-7) => assert.ok(Math.abs(actual - expected) < tolerance, `${actual} should equal ${expected}`)

test('catalog adds 6 quadric surfaces and 4 solids with unique ids', () => {
	assert.equal(quadrics.length, 6)
	assert.equal(solids.length, 4)
	const ids = formulaTemplates().map(template => template.id)
	assert.equal(new Set(ids).size, ids.length)
	assert.equal(new Set(all.map(template => template.id)).size, 10)
	for (const template of all) {
		assert.equal(template.mode, 'surface3d', template.id)
		assert.ok(['parametric', 'height'].includes(template.surface), template.id)
		assert.ok(template.name && template.category && template.expression && template.note, template.id)
		assert.ok(template.window.x[0] < template.window.x[1] && template.window.y[0] < template.window.y[1], template.id)
		assert.equal(new Set(template.params.map(parameter => parameter.key)).size, template.params.length, template.id)
		for (const parameter of template.params) {
			assert.ok([parameter.min, parameter.max, parameter.step, parameter.initial].every(Number.isFinite), `${template.id}: ${parameter.key}`)
			assert.ok(parameter.min < parameter.max && parameter.step > 0, template.id)
			assert.ok(parameter.initial >= parameter.min && parameter.initial <= parameter.max, template.id)
		}
		const allowed = new Set([...(template.surface === 'height' ? ['x', 'y'] : ['u', 'v']), ...template.params.map(parameter => parameter.key)])
		for (const entry of template.surfaces || [template]) {
			for (const source of [entry.fx, entry.fy, entry.fz, template.fz].filter(Boolean)) {
				for (const variable of compileExpression(source).variables) assert.ok(allowed.has(variable), `${template.id}: unbound ${variable}`)
			}
		}
		const card = createFormulaCard(template.id)
		assert.ok(card, template.id)
	}
})

test('defaults and every slider edge produce finite meshes and non-empty SVG', () => {
	for (const template of all) {
		const defaults = initial(template)
		const configurations = [defaults]
		for (const parameter of template.params) {
			configurations.push({ ...defaults, [parameter.key]: parameter.min }, { ...defaults, [parameter.key]: parameter.max })
		}
		for (const params of configurations) {
			const sampled = sampleSurface(template, params)
			assert.ok(sampled.vertices.length >= 100, `${template.id}: too few vertices`)
			assert.ok(sampled.quads.length >= 60, `${template.id}: too few quads`)
			for (const point of sampled.vertices) assert.ok([point.x, point.y, point.z].every(Number.isFinite), template.id)
			for (const dark of [false, true]) {
				const graph = buildFormulaGraph(template, params, { dark, accent: '#4a72ca' })
				assert.ok(graph.quads > 0, `${template.id}: all faces were culled`)
				assert.equal(graph.paths.length, 0)
				assert.doesNotMatch(graph.svg, /NaN|Infinity|undefined/, template.id)
				assert.ok(graph.svg.includes('<svg') && graph.svg.includes('</svg>'), template.id)
				assert.ok(graph.dataUri.startsWith('data:image/svg+xml;charset=utf-8,'), template.id)
			}
			const meta = template.meta(params)
			assert.ok(Array.isArray(meta) && meta.length >= 2, template.id)
			assert.doesNotMatch(meta.join(' '), /NaN|Infinity|undefined/, template.id)
		}
	}
})

test('back-face culling keeps a sensible share of closed surfaces', () => {
	for (const id of ['q3d-ellipsoid', 'q3d-hyperboloid-one', 'q3d-hyperboloid-two', 'q3d-elliptic-cone', 'solid-sphere', 'solid-cylinder', 'solid-cone', 'solid-torus']) {
		const template = byId[id]
		const graph = buildFormulaGraph(template, initial(template))
		assert.ok(graph.quads / graph.sampledQuads > 0.15, `${id}: too much culled`)
		assert.ok(graph.quads / graph.sampledQuads < 0.95, `${id}: culling did not remove back faces`)
	}
	// Mean visible depth is meaningful for finite shells. An extended open
	// hyperboloid can expose the lower sheet's outward normals from this camera.
	for (const id of ['q3d-ellipsoid', 'solid-sphere', 'solid-cylinder', 'solid-cone', 'solid-torus']) {
		const template = byId[id]
		const graph = buildFormulaGraph(template, initial(template))
		assert.ok(graph.depth.visible > graph.depth.sampled, `${id}: culling kept the far side`)
	}
})

test('quadric vertices satisfy their defining implicit equations', () => {
	const identities = {
		'q3d-ellipsoid': (q, v) => (q.x / v.a) ** 2 + (q.y / v.b) ** 2 + (q.z / v.c) ** 2,
		'q3d-hyperboloid-one': (q, v) => (q.x / v.a) ** 2 + (q.y / v.b) ** 2 - (q.z / v.c) ** 2,
		'q3d-hyperboloid-two': (q, v) => (q.z / v.c) ** 2 - (q.x / v.a) ** 2 - (q.y / v.b) ** 2
	}
	for (const [id, identity] of Object.entries(identities)) {
		const template = byId[id], params = initial(template)
		for (const point of sampleSurface(template, params).vertices) near(identity(point, params), 1)
	}
	const cone = byId['q3d-elliptic-cone'], cv = initial(cone)
	for (const point of sampleSurface(cone, cv).vertices) near((point.x / cv.a) ** 2 + (point.y / cv.b) ** 2, (point.z / cv.c) ** 2)
	const paraboloid = byId['q3d-elliptic-paraboloid'], pv = initial(paraboloid)
	for (const point of sampleSurface(paraboloid, pv).vertices) near(point.z, (point.x / pv.a) ** 2 + (point.y / pv.b) ** 2)
	const saddle = byId['q3d-hyperbolic-paraboloid'], sv = initial(saddle)
	for (const point of sampleSurface(saddle, sv).vertices) near(point.z, (point.x / sv.a) ** 2 - (point.y / sv.b) ** 2)
})

test('solid vertices satisfy their defining equations and ranges', () => {
	const sphere = byId['solid-sphere'], s = initial(sphere)
	for (const point of sampleSurface(sphere, s).vertices) near(point.x ** 2 + point.y ** 2 + point.z ** 2, s.R ** 2)

	const cylinder = byId['solid-cylinder'], c = initial(cylinder)
	for (const point of sampleSurface(cylinder, c).vertices) {
		near(point.x ** 2 + point.y ** 2, c.R ** 2)
		assert.ok(point.z >= -1e-9 && point.z <= c.h + 1e-9)
	}

	const cone = byId['solid-cone'], k = initial(cone)
	for (const point of sampleSurface(cone, k).vertices) {
		near(point.x ** 2 + point.y ** 2, (k.R * (1 - point.z / k.h)) ** 2)
		assert.ok(point.z >= -1e-9 && point.z <= k.h + 1e-9)
	}

	const torus = byId['solid-torus'], t = initial(torus)
	for (const point of sampleSurface(torus, t).vertices) {
		near((Math.sqrt(point.x ** 2 + point.y ** 2) - t.R) ** 2 + point.z ** 2, t.r ** 2)
	}
})

test('solid metadata reports the standard volume and area formulas', () => {
	const meta = id => byId[id].meta(initial(byId[id])).join(' ')
	assert.match(meta('solid-sphere'), /V = 33\.51.*S = 50\.265.*12\.566/)
	assert.match(meta('solid-cylinder'), /V = 21\.206.*28\.274.*42\.412/)
	assert.match(meta('solid-cone'), /l = 3\.354.*V = 7\.069.*15\.806/)
	assert.match(meta('solid-torus'), /V = 14\.212.*S = 47\.374.*内径 1\.4.*外径 2\.6/)
})

test('zoom and pan change only the projected view, not the sampled surface', () => {
	const template = byId['solid-sphere'], params = initial(template)
	const base = buildFormulaGraph(template, params)
	const zoomed = buildFormulaGraph(template, params, { window: { x: [-1.7, 1.7], y: [-1.7, 1.7] } })
	const panned = buildFormulaGraph(template, params, { window: { x: [0.4, 3.8], y: [-3.4, 3.4] } })
	assert.notEqual(base.svg, zoomed.svg)
	assert.notEqual(base.svg, panned.svg)
	assert.equal(base.quads, zoomed.quads)
	assert.equal(base.quads, panned.quads)
})

test('surface graphs do not expose misleading 2D sample points', () => {
	const graph = buildFormulaGraph(byId['solid-sphere'], initial(byId['solid-sphere']))
	assert.equal(graph.paths.length, 0)
	assert.equal(nearestFormulaPoint(graph, { x: 280, y: 150 }, { width: 560, height: 300 }), null)
})

test('changing view angles rotates the projection without breaking culling or SVG output', () => {
	const template = byId['solid-sphere'], params = initial(template)
	const base = buildFormulaGraph(template, params)
	assert.equal(base.svg, buildFormulaGraph(template, params, { view: SURFACE_DEFAULT_VIEW }).svg)
	for (const view of [
		{ azimuth: 0, elevation: 0.4 },
		{ azimuth: Math.PI / 3, elevation: 1.1 },
		{ azimuth: -Math.PI / 2, elevation: -0.6 },
		{ azimuth: Math.PI, elevation: 0 }
	]) {
		const rotated = buildFormulaGraph(template, params, { view })
		assert.notEqual(rotated.svg, base.svg)
		assert.ok(rotated.quads > 0)
		assert.ok(rotated.quads / rotated.sampledQuads > 0.1)
		assert.doesNotMatch(rotated.svg, /NaN|Infinity|undefined/)
	}
})

test('axis scaling stretches the surface, its axis line and the height-field grid', () => {
	const template = byId['q3d-elliptic-paraboloid'], params = initial(template)
	const base = buildFormulaGraph(template, params)
	const scaled = buildFormulaGraph(template, params, { axisScale: { x: 1.5, y: 1, z: 1 }, selectedAxis: 'x' })
	assert.notEqual(scaled.svg, base.svg)
	assert.ok(scaled.axes.x.b.x > base.axes.x.b.x, 'the x axis should extend with its scale')
	assert.equal(scaled.axisScale.x, 1.5)
	assert.ok(scaled.quads > 0)
	assert.doesNotMatch(scaled.svg, /NaN|Infinity|undefined/)
})

test('surface panning follows the pointer in screen space, not along world axes', () => {
	const template = byId['solid-sphere'], params = initial(template)
	const base = buildFormulaGraph(template, params)
	near(base.offset.x, 0)
	near(base.offset.y, 0)
	// These are exactly the fractions formula-card.vue derives from a drag.
	for (const [pixelsX, pixelsY] of [[40, 0], [-30, 0], [0, 50], [0, -50], [25, 35], [-60, -20], [120, 90]]) {
		const view = panFormulaWindow(base.window, { x: -pixelsX / 488, y: pixelsY / 242 })
		const panned = buildFormulaGraph(template, params, { window: view })
		near(panned.offset.x, pixelsX)
		near(panned.offset.y, pixelsY)
	}
})
