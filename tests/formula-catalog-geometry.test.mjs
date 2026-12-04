import test from 'node:test'
import assert from 'node:assert/strict'
import geometry from '../src/core/formulaRegistry/geometry.js'
import polar from '../src/core/formulaRegistry/polar.js'
import { compileExpression } from '../src/core/formulaEngine.js'
import { sampleFormula, buildFormulaGraph } from '../src/core/formulaGraph.js'

const all = [...geometry, ...polar]
const byId = Object.fromEntries(all.map(template => [template.id, template]))
const initial = template => Object.fromEntries(template.params.map(parameter => [parameter.key, parameter.initial]))
const pointAt = (template, params, input) => {
	const scope = { ...params, t: input, theta: input }
	const value = compileExpression(template.fx).evaluate(scope)
	return template.mode === 'polar'
		? { x: value * Math.cos(input), y: value * Math.sin(input), r: value }
		: { x: value, y: compileExpression(template.fy).evaluate(scope) }
}
const near = (actual, expected, tolerance = 1e-7) => assert.ok(Math.abs(actual - expected) < tolerance, `${actual} should equal ${expected}`)

test('catalog has 18 different parameter curves and 14 different polar curves', () => {
	assert.equal(geometry.length, 18)
	assert.equal(polar.length, 14)
	assert.equal(new Set(all.map(template => template.id)).size, 32)
	assert.equal(new Set(all.map(template => `${template.mode}|${template.fx}|${template.fy || ''}`)).size, 32)
})

for (const template of all) {
	test(`${template.name}: defaults and every slider edge produce finite visible curves`, () => {
		assert.match(template.note, /[\u4e00-\u9fff]/)
		assert.ok(template.window.t[1] > template.window.t[0])
		assert.ok(template.mode === 'polar' || template.mode === 'parametric')
		const defaults = initial(template)
		const configurations = [defaults]
		for (const parameter of template.params) {
			assert.ok(parameter.min < parameter.max && parameter.step > 0)
			assert.ok(Number.isFinite(parameter.initial) && parameter.initial >= parameter.min && parameter.initial <= parameter.max)
			assert.ok(!['x', 't', 'theta', 'pi', 'e'].includes(parameter.key), 'plot variables/constants must not be sliders')
			configurations.push({ ...defaults, [parameter.key]: parameter.min }, { ...defaults, [parameter.key]: parameter.max })
		}
		const free = new Set([template.fx, template.fy, ...(template.compare || []).flatMap(curve => [curve.fx, curve.fy])].filter(Boolean).flatMap(source => compileExpression(source).variables))
		for (const variable of free) assert.ok(['t', 'theta'].includes(variable) || Object.hasOwn(defaults, variable), `unbound variable ${variable}`)
		for (const params of configurations) {
			const curves = sampleFormula(template, params, { samples: 480 })
			for (const curve of curves) {
				const finite = curve.points.filter(Boolean)
				assert.ok(finite.length >= 100, 'a useful part of every default/edge domain must exist')
				assert.ok(finite.every(point => [point.x, point.y, point.input].every(Number.isFinite)))
			}
			const graph = buildFormulaGraph(template, params, { samples: 480 })
			assert.ok(graph.paths.some(curve => curve.path.length > 10), 'a curve must actually enter the plotting window')
			assert.doesNotMatch(graph.svg, /NaN|Infinity|undefined/)
			const meta = template.meta(params)
			assert.ok(Array.isArray(meta) && meta.length >= 2)
			assert.doesNotMatch(meta.join(' '), /NaN|Infinity|undefined/)
		}
	})
}

test('circle, ellipse, hyperbola and parabola satisfy their defining conic equations', () => {
	for (const [id, identity] of [
		['param-circle', (q, v) => ((q.x - v.h) ** 2 + (q.y - v.k) ** 2) / v.a ** 2],
		['param-ellipse', (q, v) => (q.x / v.a) ** 2 + (q.y / v.b) ** 2],
		['param-hyperbola', (q, v) => (q.x / v.a) ** 2 - (q.y / v.b) ** 2]
	]) {
		const template = byId[id], params = initial(template)
		for (const curve of sampleFormula(template, params)) for (const q of curve.points.filter(Boolean)) near(identity(q, params), 1)
	}
	const template = byId['param-parabola'], params = initial(template)
	for (const q of sampleFormula(template, params)[0].points) near(q.x ** 2, 4 * params.p * q.y)
})

test('line and Bezier interpolations honor endpoints; quadratic midpoint uses Bernstein weights', () => {
	for (const [id, start, end] of [
		['param-segment', { x: -3, y: -2 }, { x: 3, y: 2 }],
		['param-bezier-quadratic', { x: -3, y: 0 }, { x: 3, y: 0 }],
		['param-bezier-cubic', { x: -3, y: -1 }, { x: 3, y: 1 }]
	]) {
		const template = byId[id], params = initial(template)
		for (const [t, expected] of [[0, start], [1, end]]) {
			const actual = pointAt(template, params, t)
			near(actual.x, expected.x); near(actual.y, expected.y)
		}
	}
	const quad = byId['param-bezier-quadratic'], params = { h: 2, k: 4 }
	const middle = pointAt(quad, params, 0.5)
	near(middle.x, 1); near(middle.y, 2)
})

test('rolling curves close at integer turns and cycloid cusps land on the baseline', () => {
	const cycloid = byId['param-cycloid'], params = initial(cycloid)
	const cusp = pointAt(cycloid, params, 2 * Math.PI)
	near(cusp.x, 2 * Math.PI * params.a); near(cusp.y, 0)
	for (const id of ['param-epicycloid', 'param-hypocycloid', 'param-lissajous', 'param-gerono', 'param-heart']) {
		const template = byId[id], values = initial(template)
		const start = pointAt(template, values, 0), end = pointAt(template, values, 2 * Math.PI)
		near(start.x, end.x); near(start.y, end.y)
	}
})

test('circle involute, tractrix and Descartes loop retain their geometric invariants', () => {
	const involute = byId['param-involute'], iv = initial(involute)
	for (const t of [0, 0.3, 2, 6]) {
		const q = pointAt(involute, iv, t)
		near(q.x ** 2 + q.y ** 2, iv.a ** 2 * (1 + t ** 2))
	}
	const tractrix = byId['param-tractrix'], tv = initial(tractrix)
	for (const t of [-3, -1, 0.5, 2]) {
		const q = pointAt(tractrix, tv, t)
		const slope = -1 / Math.sinh(t)
		const interceptX = q.x - q.y / slope
		near(Math.hypot(interceptX - q.x, q.y), tv.a)
	}
	const folium = byId['param-folium-loop'], fv = initial(folium)
	for (const q of sampleFormula(folium, fv)[0].points) {
		assert.ok(q.x >= -1e-10 && q.y >= -1e-10)
		near(q.x ** 3 + q.y ** 3, 3 * fv.a * q.x * q.y)
	}
})

test('spiral radial laws differ: constant spacing, exponential ratio and squared-angle product', () => {
	const arch = byId['polar-archimedean'], av = initial(arch)
	near(pointAt(arch, av, 2 * Math.PI).r - pointAt(arch, av, 0).r, 2 * Math.PI * av.b)
	const logarithmic = byId['polar-logarithmic'], lv = initial(logarithmic)
	near(pointAt(logarithmic, lv, 2 * Math.PI).r / pointAt(logarithmic, lv, 0).r, Math.exp(2 * Math.PI * lv.b))
	const lituus = byId['polar-lituus'], ltv = initial(lituus)
	for (const theta of [0.2, 1, 4, 12]) near(pointAt(lituus, ltv, theta).r ** 2 * theta, ltv.a ** 2)
})

test('rose negative radii rotate by pi; odd/even frequency metadata counts petals correctly', () => {
	const rose = byId['polar-rose']
	for (const k of [1, 2, 3, 4, 7, 8]) {
		const params = { a: 2, k }
		assert.match(rose.meta(params)[0], new RegExp(` ${k % 2 ? k : 2 * k}$`))
	}
	const point = pointAt(rose, { a: 2, k: 2 }, Math.PI / 2)
	near(point.x, 0); near(point.y, -2)
})

test('Bernoulli lemniscate keeps invalid angular sectors disconnected and satisfies its quartic', () => {
	const template = byId['polar-lemniscate'], params = initial(template)
	const points = sampleFormula(template, params, { samples: 480 })[0].points
	assert.ok(points.some(point => point === null))
	for (const point of points.filter(Boolean)) near((point.x ** 2 + point.y ** 2) ** 2, params.a ** 2 * (point.x ** 2 - point.y ** 2))
	const graph = buildFormulaGraph(template, params, { samples: 480 })
	assert.ok((graph.paths[0].path.match(/M /g) || []).length >= 3)
})

test('bounded focus ellipse never crosses a denominator pole at any permitted eccentricity', () => {
	const template = byId['polar-focus-ellipse']
	for (const ecc of [0, 0.5, 0.8]) {
		const params = { p: 1.5, ecc }
		const first = pointAt(template, params, 0), far = pointAt(template, params, Math.PI)
		near(first.r, params.p / (1 + ecc)); near(far.r, params.p / (1 - ecc))
		assert.ok(sampleFormula(template, params)[0].points.every(Boolean))
	}
})

test('cissoid and right strophoid satisfy their implicit equations without approaching cosine poles', () => {
	for (const [id, identity] of [
		['polar-cissoid', (q, a) => q.y ** 2 * (2 * a - q.x) - q.x ** 3],
		['polar-strophoid', (q, a) => q.y ** 2 * (a + q.x) - q.x ** 2 * (a - q.x)]
	]) {
		const template = byId[id], params = initial(template)
		for (const q of sampleFormula(template, params)[0].points) {
			assert.ok(q)
			near(identity(q, params.a), 0)
		}
	}
})

test('superellipse interpolates diamond, Euclidean circle and rounded square with the same defining norm', () => {
	const template = byId['polar-superellipse']
	for (const n of [0.5, 1, 2, 4, 6]) {
		const params = { a: 2, n }
		for (const point of sampleFormula(template, params)[0].points) near(Math.abs(point.x / params.a) ** n + Math.abs(point.y / params.a) ** n, 1)
	}
})
