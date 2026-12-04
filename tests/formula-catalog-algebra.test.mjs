import test from 'node:test'
import assert from 'node:assert/strict'
import algebra from '../src/core/formulaRegistry/algebra.js'
import trigonometry from '../src/core/formulaRegistry/trigonometry.js'
import core from '../src/core/formulaRegistry/core.js'
import { compileExpression } from '../src/core/formulaEngine.js'
import { buildFormulaGraph, sampleFormula } from '../src/core/formulaGraph.js'

const catalog = [...algebra, ...trigonometry]
const initialValues = formula => Object.fromEntries(formula.params.map(param => [param.key, param.initial]))
const find = id => catalog.find(formula => formula.id === id)
const valueAt = (id, x, overrides = {}) => {
	const formula = find(id)
	return compileExpression(formula.fx).evaluate({ ...initialValues(formula), ...overrides, x })
}
const near = (actual, expected, tolerance = 1e-10) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} should be near ${expected}`)

test('35 documented formulas have unique ids, complete sliders and supported expressions', () => {
	assert.equal(algebra.length, 22)
	assert.equal(trigonometry.length, 13)
	const ids = [...core, ...catalog].map(formula => formula.id)
	assert.equal(new Set(ids).size, ids.length)
	for (const formula of catalog) {
		assert.equal(formula.mode, 'cartesian', formula.id)
		assert.ok(formula.name && formula.category && formula.expression && formula.note, formula.id)
		assert.equal(new Set(formula.params.map(param => param.key)).size, formula.params.length, formula.id)
		for (const param of formula.params) {
			assert.ok([param.min, param.max, param.step, param.initial].every(Number.isFinite), `${formula.id}: ${param.key}`)
			assert.ok(param.min < param.max && param.step > 0, formula.id)
			assert.ok(param.initial >= param.min && param.initial <= param.max, formula.id)
			const steps = (param.initial - param.min) / param.step
			near(steps, Math.round(steps), 1e-8)
		}
		for (const axis of ['x', 'y']) {
			assert.ok(formula.window[axis].every(Number.isFinite), formula.id)
			assert.ok(formula.window[axis][0] < formula.window[axis][1], formula.id)
		}
		const allowed = new Set(['x', ...formula.params.map(param => param.key)])
		for (const curve of [formula, ...(formula.compare || [])]) {
			const compiled = compileExpression(curve.fx)
			assert.ok(compiled.variables.every(variable => allowed.has(variable)), `${formula.id}: undeclared parameter`)
		}
	}
})

test('initial values and every parameter corner sample visibly and render finite SVG coordinates', () => {
	for (const formula of catalog) {
		const corners = Array.from({ length: 2 ** formula.params.length }, (_, mask) => Object.fromEntries(
			formula.params.map((param, index) => [param.key, mask & (1 << index) ? param.max : param.min])
		))
		for (const params of [initialValues(formula), ...corners]) {
			const curves = sampleFormula(formula, params, { samples: 128 })
			const primary = curves[0]
			const visible = primary.points.filter(point => point && point.y >= formula.window.y[0] && point.y <= formula.window.y[1])
			assert.ok(visible.length > 0, `${formula.id}: no visible samples at ${JSON.stringify(params)}`)
			for (const curve of curves) {
				assert.ok(curve.points.every(point => point === null || [point.x, point.y, point.input].every(Number.isFinite)), formula.id)
			}
			const graph = buildFormulaGraph(formula, params, { samples: 128 })
			assert.ok(graph.paths[0].path.length, `${formula.id}: primary path is empty`)
			assert.doesNotMatch(graph.svg, /NaN|Infinity|undefined/, formula.id)
		}
	}
})

test('root and logarithm cards respect their real domains and shifted anchor points', () => {
	assert.ok(Number.isNaN(valueAt('sqrt-shift', 0, { h: 1 })))
	near(valueAt('sqrt-shift', 1, { h: 1, k: 2 }), 2)
	near(valueAt('cbrt-shift', -8), -2)
	assert.ok(Number.isNaN(valueAt('log-base', 0)))
	assert.ok(Number.isNaN(valueAt('log-base', -1)))
	near(valueAt('log-base', 1), 0)
	near(valueAt('log-base', 2), 1)
	assert.ok(Number.isNaN(valueAt('log-shift', 1, { h: 1 })))
	near(valueAt('log-shift', 2, { h: 1, k: -2 }), -2)
	near(valueAt('upper-semicircle', 3), 0)
	assert.ok(Number.isNaN(valueAt('upper-semicircle', 3.1)))
})

test('rational cards retain excluded points rather than silently filling removable holes', () => {
	assert.ok(Number.isNaN(valueAt('reciprocal-shift', 0)))
	assert.ok(Number.isNaN(valueAt('inverse-square', 0)))
	assert.ok(Number.isNaN(valueAt('rational-removable', 1)))
	near(valueAt('rational-removable', 1.5), 2.5)
	const sampled = sampleFormula(find('rational-removable'), { a: 1 }, { samples: 128 })
	assert.equal(sampled[0].points[80], null)
	assert.ok(sampled[1].points[80])
})

test('absolute-value piecewise cards agree with their stated pieces and widths', () => {
	near(valueAt('positive-part', -2), 0)
	near(valueAt('positive-part', 0), 0)
	near(valueAt('positive-part', 3), 3)
	near(valueAt('tent-function', 0), 1)
	near(valueAt('tent-function', 1), 0.5)
	near(valueAt('tent-function', -1), 0.5)
	near(valueAt('tent-function', 2), 0)
	near(valueAt('tent-function', 4), 0)
})

test('Gaussian, sigmoid and hyperbolic cards preserve their explained landmarks', () => {
	near(valueAt('gaussian-bell', 1.5, { m: 1.5, s: 0.3 }), 1)
	near(valueAt('gaussian-bell', 2, { m: 1, s: 1 }), Math.exp(-1))
	near(valueAt('logistic-sigmoid', 1, { h: 1, k: 3 }), 0.5)
	assert.ok(valueAt('logistic-sigmoid', -6) > 0)
	assert.ok(valueAt('logistic-sigmoid', 6) < 1)
	near(valueAt('softplus', 0, { k: 2 }), Math.log(2) / 2)
	near(valueAt('hyperbolic-sine', -1), -valueAt('hyperbolic-sine', 1))
	near(valueAt('catenary', 0, { a: 2 }), 2)
	near(valueAt('catenary', -1), valueAt('catenary', 1))
})

test('trigonometric identities and modulation envelopes hold throughout the view', () => {
	for (let x = -6; x <= 6; x += 0.125) {
		near(valueAt('sine-squared', x), (1 - Math.cos(2 * x)) / 2)
		near(valueAt('sine-cosine-product', x), Math.sin(2 * x) / 2)
		near(valueAt('beat-envelope', x), 2 * Math.sin(x) * Math.cos(0.2 * x))
		assert.ok(Math.abs(valueAt('amplitude-modulation', x)) <= 1 + 0.6 * Math.cos(x) + 1e-12)
		assert.ok(Math.abs(valueAt('frequency-modulation', x)) <= 1)
		assert.ok(valueAt('rectified-sine', x) >= 0)
	}
	for (let x = 0; x <= 12; x += 0.125) {
		assert.ok(Math.abs(valueAt('damped-sine-function', x)) <= Math.exp(-0.3 * x) + 1e-12)
	}
	assert.ok(Number.isNaN(valueAt('cotangent', 0)))
})
