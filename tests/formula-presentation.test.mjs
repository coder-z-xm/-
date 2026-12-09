import test from 'node:test'
import assert from 'node:assert/strict'
import katex from '../src/vendor/katex/katex.mjs'
import { formulaTemplates, createFormulaCard, getFormulaTemplate } from '../src/core/formulaCards.js'
import { formulaToLatex, formulaLatexDefinitions, mathTextToLatex, expressionToLatex } from '../src/core/formulaLatex.js'
import { renderLatex } from '../src/core/renderLatex.js'
import { buildFormulaGraph } from '../src/core/formulaGraph.js'
import { sliceSurface, buildSectionGraph } from '../src/core/surfaceSection.js'

test('every catalog formula and default result compiles as LaTeX without error fallbacks', () => {
	for (const template of formulaTemplates()) {
		assert.ok(formulaLatexDefinitions[template.id], template.id)
		const card = createFormulaCard(template.id)
		const sources = [formulaToLatex(template), formulaToLatex(card), ...(typeof template.meta === 'function' ? template.meta(card.params) : template.meta || []).map(mathTextToLatex)]
		for (const source of sources) {
			assert.doesNotThrow(() => katex.renderToString(source, { strict: 'ignore', throwOnError: true }), template.id + ': ' + source)
			assert.doesNotMatch(renderLatex(source), /katex-error/)
		}
	}
})

test('custom fractions and powers use the parsed expression and unsafe TeX cannot create executable HTML', () => {
	const latex = expressionToLatex('sqrt(x^2+1)/(a*x+b)')
	assert.match(latex, /\\frac/); assert.match(latex, /\\sqrt/)
	assert.doesNotMatch(renderLatex(latex), /katex-error/)
	assert.doesNotMatch(renderLatex(String.raw`\href{javascript:alert(1)}{x}`), /href="javascript:/)
	const initial = formulaToLatex(createFormulaCard('quad'))
	assert.notEqual(formulaToLatex(createFormulaCard('quad', { a: 2 })), initial)
})

test('Riemann rectangles have exact left heights, sum, and no extra endpoint rectangle', () => {
	for (const n of [1, 5, 20]) {
		const card = createFormulaCard('calc_riemann', { n }), template = getFormulaTemplate(card)
		const graph = buildFormulaGraph(template, card.params)
		assert.equal(graph.shading.rectangles.length, n)
		assert.equal(graph.shading.rectangles.at(-1).x1, 1)
		const sum = graph.shading.rectangles.reduce((total, rect) => total + rect.area, 0)
		assert.ok(Math.abs(sum - (1 / 3 - 1 / (2 * n) + 1 / (6 * n * n))) < 1e-12)
		for (const rect of graph.shading.rectangles) assert.equal(rect.y, rect.x0 ** 2)
		assert.match(graph.svg, /fill-opacity="\.13"/)
		assert.doesNotMatch(buildFormulaGraph(template, card.params, { fillArea: false }).svg, /formula-shading/)
	}
})

test('shaded derivative curves separate negative regions and break at invalid domains', () => {
	const card = createFormulaCard('calc_cosine_primitive'), template = getFormulaTemplate(card)
	const graph = buildFormulaGraph(template, card.params)
	assert.match(graph.svg, /calculus-area is-negative/); assert.match(graph.svg, /calculus-area is-positive/)
	const log = createFormulaCard('calc_log_derivative')
	assert.doesNotMatch(buildFormulaGraph(getFormulaTemplate(log), log.params).svg, /NaN|Infinity/)
})

test('closed sections keep their world bounds across a sweep and open sections are never filled', () => {
	const card = createFormulaCard('solid-sphere'), template = getFormulaTemplate(card)
	const center = sliceSurface(template, card.params), smaller = sliceSurface(template, card.params, { offset: 1 })
	assert.ok(center.contours.some(contour => contour.closed))
	assert.deepEqual(buildSectionGraph(center).bounds, buildSectionGraph(smaller).bounds)
	assert.match(buildSectionGraph(center).svg, /section-area/)
	const open = sliceSurface({ mode: 'surface3d', surface: 'height', fz: 'x^2-y^2', window: { x: [-2, 2], y: [-2, 2] } }, {}, { axis: 'x' })
	assert.ok(open.contours.every(contour => !contour.closed))
	assert.doesNotMatch(buildSectionGraph(open).svg, /class="section-area"/)
})
