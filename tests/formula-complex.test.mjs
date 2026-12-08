import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import complex from '../src/core/formulaRegistry/complex.js'
import { compileExpression } from '../src/core/formulaEngine.js'
import { buildFormulaGraph, sampleFormula } from '../src/core/formulaGraph.js'
import { createFormulaCard, getFormulaTemplate, encodeFormulaCard, decodeFormulaCard } from '../src/core/formulaCards.js'
import { noteToMarkdown, extractFormulaCardsFromMarkdown } from '../src/core/export.js'
const byId = Object.fromEntries(complex.map(template => [template.id, template]))
const near = (a, b, tolerance = 1e-7) => assert.ok(Math.abs(a - b) <= tolerance, `${a} != ${b}`)
const focus = (id, params) => {
	const t = byId[id]
	return { x: compileExpression(t.focus.fx).evaluate(params), y: compileExpression(t.focus.fy).evaluate(params) }
}

test('all six complex cards are registered, whitelisted and render finite graphs at slider extremes', () => {
	assert.equal(complex.length, 6)
	const allowed = JSON.parse(fs.readFileSync(new URL('../uniCloud-alipay/cloudfunctions/zhixu-notes/formula-types.json', import.meta.url), 'utf8'))
	for (const template of complex) {
		assert.ok(allowed.includes(template.id))
		const card = createFormulaCard(template.id), definitions = new Set(template.params.map(p => p.key))
		for (const expr of [template.focus.fx, template.focus.fy]) assert.ok(compileExpression(expr).variables.every(key => definitions.has(key)))
		for (const configuration of [card.params, ...template.params.flatMap(p => [{ ...card.params, [p.key]: p.min }, { ...card.params, [p.key]: p.max }])]) {
			for (const dark of [false, true]) {
				const graph = buildFormulaGraph(template, configuration, { dark })
				assert.ok(graph.paths[0].path.length > 100); assert.doesNotMatch(graph.svg, /NaN|Infinity/)
				assert.match(graph.svg, /Re\(w\)/); assert.match(graph.svg, /Im\(w\)/)
				assert.ok([graph.focus.x, graph.focus.y].every(Number.isFinite))
			}
		}
	}
})

test('Fourier exponential focus matches direct numerical integration with the stated sign convention', () => {
	const a = 1.25, omega = 1.4, limit = 30 / a, count = 6000, step = limit / count
	let real = 0, imaginary = 0
	for (let i = 0; i <= count; i++) {
		const t = i * step, weight = i === 0 || i === count ? 1 : i % 2 ? 4 : 2
		real += weight * Math.exp(-a * t) * Math.cos(omega * t)
		imaginary -= weight * Math.exp(-a * t) * Math.sin(omega * t)
	}
	const point = focus('complex-fourier-exp', { a, omega })
	near(point.x, real * step / 3); near(point.y, imaginary * step / 3)
	const conjugate = focus('complex-fourier-exp', { a, omega: -omega })
	near(conjugate.x, point.x); near(conjugate.y, -point.y)
})

test('Laplace sigma=0 agrees with Fourier and the allowed scans stay inside the ROC', () => {
	for (const a of [0.2, 1, 3]) for (const omega of [-8, 0, 8]) {
		const l = focus('complex-laplace-exp', { a, sigma: 0, omega }), f = focus('complex-fourier-exp', { a, omega })
		near(l.x, f.x); near(l.y, f.y)
	}
	const t = byId['complex-laplace-exp']
	assert.ok(t.params.find(p => p.key === 'sigma').min > -t.params.find(p => p.key === 'a').min)
})

test('Z-transform focus matches a convergent unilateral geometric sum', () => {
	const a = 0.7, gap = 0.2, theta = 1.2, rho = a + gap
	let real = 0, imaginary = 0
	for (let n = 0; n < 200; n++) { real += (a / rho) ** n * Math.cos(n * theta); imaginary -= (a / rho) ** n * Math.sin(n * theta) }
	const value = focus('complex-z-geometric', { a, gap, theta })
	near(value.x, real); near(value.y, imaginary)
	const zero = focus('complex-z-geometric', { a: 0, gap, theta }); near(zero.x, 1); near(zero.y, 0)
})

test('square, exponential and reciprocal mappings satisfy their complex identities', () => {
	const q = { cx: 0.5, cy: -0.2, r: 1.1, theta: -2 }, x = q.cx + q.r * Math.cos(q.theta), y = q.cy + q.r * Math.sin(q.theta)
	const square = focus('complex-square', q); near(square.x, x * x - y * y); near(square.y, 2 * x * y)
	const exponential = focus('complex-exp', { u: 1.5, theta: 2 }); near(Math.hypot(exponential.x, exponential.y), Math.exp(1.5))
	const reciprocal = focus('complex-reciprocal', { a: 2, omega: -3 })
	near(reciprocal.x * 2 - reciprocal.y * -3, 1); near(reciprocal.x * -3 + reciprocal.y * 2, 0)
})

test('scan markers change without changing the locus, and periodic mappings close', () => {
	const card = createFormulaCard('complex-z-geometric'), t = getFormulaTemplate(card)
	const a = buildFormulaGraph(t, card.params), b = buildFormulaGraph(t, { ...card.params, theta: 1.5 })
	assert.equal(a.paths[0].path, b.paths[0].path); assert.notDeepEqual(a.focus, b.focus)
	assert.match(b.svg, /class="complex-focus"/)
	const points = sampleFormula(t, card.params)[0].points
	near(points[0].x, points.at(-1).x); near(points[0].y, points.at(-1).y)
})

test('complex cards preserve their scanning parameters through note export/import and route payloads', () => {
	for (const t of complex) {
		const card = createFormulaCard(t.id)
		assert.deepEqual(decodeFormulaCard(encodeFormulaCard(card)), card)
		const imported = extractFormulaCardsFromMarkdown(noteToMarkdown({ title: t.name, content: '公式\n\n:::zhixu-card ' + card.id, cards: [card] }))
		assert.deepEqual(imported.cards, [card])
	}
})
