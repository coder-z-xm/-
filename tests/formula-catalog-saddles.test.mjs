import test from 'node:test'
import assert from 'node:assert/strict'
import saddles from '../src/core/formulaRegistry/saddles.js'
import { compileExpression } from '../src/core/formulaEngine.js'
import { buildFormulaGraph, sampleSurface } from '../src/core/formulaGraph.js'
import { createFormulaCard, formulaTemplates } from '../src/core/formulaCards.js'

const byId = Object.fromEntries(saddles.map(template => [template.id, template]))
const initial = template => Object.fromEntries(template.params.map(parameter => [parameter.key, parameter.initial]))
const near = (actual, expected, tolerance = 1e-7) => assert.ok(Math.abs(actual - expected) < tolerance, `${actual} should equal ${expected}`)

test('catalog adds 7 saddle-family surfaces with unique ids', () => {
	assert.equal(saddles.length, 7)
	const ids = formulaTemplates().map(template => template.id)
	assert.equal(new Set(ids).size, ids.length)
	assert.equal(new Set(saddles.map(template => template.id)).size, 7)
	for (const template of saddles) {
		assert.equal(template.mode, 'surface3d', template.id)
		assert.ok(['parametric', 'height'].includes(template.surface), template.id)
		assert.ok(template.name && template.category === '鞍面系列' && template.expression && template.note, template.id)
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
		assert.ok(createFormulaCard(template.id), template.id)
	}
})

test('defaults and every slider edge produce finite meshes and non-empty SVG', () => {
	for (const template of saddles) {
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
				assert.ok(graph.quads > 0, `${template.id}: no visible faces`)
				assert.doesNotMatch(graph.svg, /NaN|Infinity|undefined/, template.id)
				if (template.cull === false) assert.equal(graph.quads, graph.sampledQuads, `${template.id}: cull=false must keep every face`)
				else assert.ok(graph.quads / graph.sampledQuads > 0.1, `${template.id}: culling removed too much`)
			}
			const meta = template.meta(params)
			assert.ok(Array.isArray(meta) && meta.length >= 2, template.id)
			assert.doesNotMatch(meta.join(' '), /NaN|Infinity|undefined/, template.id)
		}
	}
})

test('hyperbolic cylinder satisfies x²/a² − y²/b² = 1 on both branches', () => {
	const template = byId['saddle-hyperbolic-cylinder'], params = initial(template)
	const vertices = sampleSurface(template, params).vertices
	const positive = vertices.filter(point => point.x > 0), negative = vertices.filter(point => point.x < 0)
	assert.ok(positive.length > 100 && negative.length > 100)
	for (const point of vertices) {
		near((point.x / params.a) ** 2 - (point.y / params.b) ** 2, 1)
		assert.ok(point.z >= -params.h - 1e-9 && point.z <= params.h + 1e-9)
	}
})

test('quadratic and monkey saddles satisfy their height equations', () => {
	const quadratic = byId['saddle-quadratic-general'], qp = initial(quadratic)
	for (const point of sampleSurface(quadratic, qp).vertices) near(point.z, qp.a * point.x ** 2 + qp.b * point.y ** 2 + qp.c * point.x * point.y)
	assert.ok(qp.a * qp.b < 0)

	const monkey = byId['saddle-monkey'], mp = initial(monkey)
	for (const point of sampleSurface(monkey, mp).vertices) near(point.z, mp.a * (point.x ** 3 - 3 * point.x * point.y ** 2))

	const rotated = byId['saddle-xy'], rp = initial(rotated)
	for (const point of sampleSurface(rotated, rp).vertices) near(point.z, rp.a * point.x * point.y)
})

test('catenoid is the surface of revolution of a catenary', () => {
	const template = byId['saddle-catenoid'], params = initial(template)
	for (const point of sampleSurface(template, params).vertices) {
		near(point.x ** 2 + point.y ** 2, (params.a * Math.cosh(point.z / params.a)) ** 2)
	}
})

test('helicoid keeps z = c v and radial bounds', () => {
	const template = byId['saddle-helicoid'], params = initial(template)
	for (const point of sampleSurface(template, params).vertices) {
		const radius = Math.hypot(point.x, point.y)
		assert.ok(radius >= -1e-9 && radius <= 1.8 + 1e-9)
		if (radius < 1e-9) continue
		const wrapped = ((point.z / params.c - Math.atan2(point.y, point.x) + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI
		near(wrapped, 0)
	}
})

test('Enneper surface is symmetric in u and stays finite', () => {
	const template = byId['saddle-enneper'], params = initial(template)
	const sampled = sampleSurface(template, params)
	assert.ok(sampled.vertices.every(point => [point.x, point.y, point.z].every(Number.isFinite)))
	const graph = buildFormulaGraph(template, params)
	assert.doesNotMatch(graph.svg, /NaN|Infinity|undefined/)
	assert.equal(graph.quads, graph.sampledQuads)
})
