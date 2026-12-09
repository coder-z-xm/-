import test from 'node:test'
import assert from 'node:assert/strict'
import calculus from '../src/core/formulaRegistry/calculus.js'
import waves from '../src/core/formulaRegistry/waves.js'
import { compileExpression } from '../src/core/formulaEngine.js'
import { buildFormulaGraph, sampleFormula, formulaWindow, limitFormulaWindow, numericalFormulaDerivative, zoomFormulaWindow, panFormulaWindow } from '../src/core/formulaGraph.js'
import { formulaTemplates, createFormulaCard, buildFormulaCardView } from '../src/core/formulaCards.js'

const all = [...calculus, ...waves]
const defaults = template => Object.fromEntries(template.params.map(parameter => [parameter.key, parameter.initial]))
const value = (template, x, params = defaults(template)) => compileExpression(template.fx).evaluate({ ...params, x })
const near = (actual, expected, tolerance = 1e-7) => assert.ok(Math.abs(actual - expected) < tolerance, `${actual} != ${expected}`)

test('the mathematics directory contains 100 unique formulas plus preserved SHM', () => {
	const templates = formulaTemplates()
	assert.ok(templates.length >= 101)
	assert.equal(new Set(templates.map(template => template.id)).size, templates.length)
	assert.equal(templates.filter(template => template.id === 'shm').length, 1)
	assert.equal(all.length, 30)
})

test('all 30 calculus and series entries render default and every parameter corner', () => {
	for (const template of all) {
		const initial = defaults(template)
		const cases = [initial]
		for (let mask = 0; mask < 2 ** template.params.length; mask += 1) {
			cases.push(Object.fromEntries(template.params.map((parameter, index) => [parameter.key, mask & (1 << index) ? parameter.max : parameter.min])))
		}
		for (const params of cases) {
			const graph = buildFormulaGraph(template, params, { derivative: true })
			assert.ok(graph.paths[0].path.length > 0, `${template.id} has no visible curve: ${JSON.stringify(params)}`)
			assert.doesNotMatch(graph.svg, /NaN|Infinity|undefined/, template.id)
			const description = template.meta(params)
			assert.ok(description.length > 0 && description.every(line => typeof line === 'string'), template.id)
		}
	}
})

test('derivative overlays agree with known derivatives and reject corners or invalid domains', () => {
	for (const x of [-2, -1, 0, 1, 2]) {
		near(numericalFormulaDerivative('x^3', x), 3 * x * x)
		near(numericalFormulaDerivative('sin(x)', x), Math.cos(x))
	}
	assert.ok(Number.isNaN(numericalFormulaDerivative('abs(x)', 0)))
	assert.ok(Number.isNaN(numericalFormulaDerivative('sqrt(x)', 0)))
	assert.ok(Number.isNaN(numericalFormulaDerivative('1/x', 0)))
	const graph = buildFormulaCardView(createFormulaCard('quad', { a: 1, b: 2, c: 1 }), { derivative: true }).graph
	assert.equal(graph.paths.length, 2)
	assert.equal(graph.paths[1].derivative, true)
	assert.match(graph.paths[1].label, /数值导数/)
	const parametric = formulaTemplates().find(template => template.mode === 'parametric')
	assert.equal(sampleFormula(parametric, defaults(parametric), { derivative: true }).length, 1)
})

test('the tangent, secant, primitive and difference-quotient teaching curves have the stated relationships', () => {
	const tangent = calculus.find(template => template.id === 'calc_tangent')
	const secant = calculus.find(template => template.id === 'calc_secant')
	for (const h of [-1, 0, 1.5]) {
		near(compileExpression(tangent.compare[0].fx).evaluate({ x: h, h }), h * h)
		for (const d of [0.05, 0.5, 2]) {
			const expression = compileExpression(secant.compare[0].fx)
			near(expression.evaluate({ x: h, h, d }), h * h)
			near(expression.evaluate({ x: h + d, h, d }), (h + d) ** 2)
		}
	}
	const integral = calculus.find(template => template.id === 'calc_variable_integral')
	near(value(integral, 1, { h: 1 }), 0)
	near(numericalFormulaDerivative(integral.fx, 1.5, { h: 1 }), 1.5 ** 2)
	const difference = calculus.find(template => template.id === 'calc_difference_quotient')
	assert.ok(Math.abs(value(difference, 0.7, { h: 0.02 }) - Math.cos(0.7)) < Math.abs(value(difference, 0.7, { h: 1 }) - Math.cos(0.7)))
})

test('Taylor approximations improve near their expansion center and Riemann sum values are exact', () => {
	const sine = calculus.find(template => template.id === 'calc_sine_taylor')
	const exponential = calculus.find(template => template.id === 'calc_exp_taylor')
	near(value(sine, 0.5, { n: 4 }), Math.sin(0.5), 1e-8)
	near(value(exponential, 0.2, { n: 5 }), Math.exp(0.2), 1e-7)
	for (const n of [1, 2, 5, 20]) {
		const sum = Array.from({ length: n }, (_, index) => (index / n) ** 2 / n).reduce((a, b) => a + b, 0)
		near(sum, 1 / 3 - 1 / (2 * n) + 1 / (6 * n * n))
	}
})

test('Fourier kernels have the stated center heights and continuous sinc limit', () => {
	const dirichlet = waves.find(template => template.id === 'series_dirichlet')
	const fejer = waves.find(template => template.id === 'series_fejer')
	for (const n of [1, 2, 3, 4, 5]) {
		near(value(dirichlet, 0, { n }), 2 * n + 1)
		near(value(fejer, 0, { n }), n + 1)
		for (let x = -Math.PI; x < Math.PI; x += 0.05) assert.ok(value(fejer, x, { n }) >= -1e-10)
	}
	const sinc = waves.find(template => template.id === 'series_sinc')
	near(value(sinc, 0, { b: 1 }), 1)
	near(value(sinc, Math.PI / 2, { b: 2 }), 0)
})

test('all eight density definitions are nonnegative and numerically normalize to one', () => {
	const densities = waves.filter(template => template.category === '概率与统计')
	assert.equal(densities.length, 8)
	for (const template of densities) {
		const fn = compileExpression(template.fx)
		const params = defaults(template)
		const limit = template.id === 'series_cauchy' ? 1000 : 50
		const count = template.id === 'series_cauchy' ? 24000 : 20000
		const dx = 2 * limit / count
		let area = 0
		for (let index = 0; index < count; index += 1) {
			const y = fn.evaluate({ ...params, x: -limit + (index + 0.5) * dx })
			assert.ok(Number.isFinite(y) && y >= -1e-12, `${template.id} returned ${y}`)
			area += y * dx
		}
		near(area, 1, 0.002)
	}
})

test('geometry uses equal pixels per coordinate unit and zoom preserves its aspect', () => {
	const template = formulaTemplates().find(item => item.id === 'param-circle')
	const window = formulaWindow(template)
	near(488 / (window.x[1] - window.x[0]), 242 / (window.y[1] - window.y[0]))
	const zoomed = zoomFormulaWindow(window, 0.8)
	near((zoomed.x[1] - zoomed.x[0]) / (zoomed.y[1] - zoomed.y[0]), 488 / 242)
})

test('zoom keeps the pointer anchor fixed and pan offsets can be reversed', () => {
	const window = { x: [-4, 6], y: [-2, 8], t: [0, 1] }
	const zoomed = zoomFormulaWindow(window, 0.5, { x: 0.2, y: 0.8 })
	near(zoomed.x[0] + (zoomed.x[1] - zoomed.x[0]) * 0.2, -2)
	near(zoomed.y[0] + (zoomed.y[1] - zoomed.y[0]) * 0.8, 6)
	const moved = panFormulaWindow(window, { x: 0.3, y: -0.5 })
	const restored = panFormulaWindow(moved, { x: -0.3, y: 0.5 })
	assert.deepEqual(restored, window)
	let bounded = window
	for (let index = 0; index < 200; index += 1) bounded = zoomFormulaWindow(bounded, 0.25)
	assert.ok(bounded.x[1] - bounded.x[0] >= 0.001 - 1e-10)
	for (let index = 0; index < 200; index += 1) bounded = zoomFormulaWindow(bounded, 4)
	assert.ok(bounded.x[1] - bounded.x[0] <= 10000 + 1e-8)
})

test('2D view windows stay in a large but bounded area and reset to the base view', () => {
	const template = formulaTemplates().find(item => item.id === 'param-circle')
	const base = formulaWindow(template)
	let zoomed = base
	for (let index = 0; index < 200; index += 1) zoomed = zoomFormulaWindow(zoomed, 4)
	const limited = limitFormulaWindow(zoomed, base)
	assert.ok(limited.x[1] - limited.x[0] <= (base.x[1] - base.x[0]) * 5 + 1e-8)
	assert.ok(limited.y[1] - limited.y[0] <= (base.y[1] - base.y[0]) * 5 + 1e-8)
	near((limited.x[1] - limited.x[0]) / (limited.y[1] - limited.y[0]), (base.x[1] - base.x[0]) / (base.y[1] - base.y[0]), 1e-6)

	const panned = limitFormulaWindow(panFormulaWindow(base, { x: 100, y: -100 }), base)
	const baseCenterX = (base.x[0] + base.x[1]) / 2
	const baseCenterY = (base.y[0] + base.y[1]) / 2
	assert.ok(Math.abs((panned.x[0] + panned.x[1]) / 2 - baseCenterX) <= (base.x[1] - base.x[0]) * 1.5 + 1e-8)
	assert.ok(Math.abs((panned.y[0] + panned.y[1]) / 2 - baseCenterY) <= (base.y[1] - base.y[0]) * 1.5 + 1e-8)
})
