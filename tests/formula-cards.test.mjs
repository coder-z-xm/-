import test from 'node:test'
import assert from 'node:assert/strict'
import { compileExpression, inferExpressionParameters, FormulaSyntaxError } from '../src/core/formulaEngine.js'
import { buildFormulaGraph, sampleFormula, clipFormulaSegment, nearestFormulaPoint } from '../src/core/formulaGraph.js'
import {
	createFormulaCard, normalizeFormulaCard, normalizeFormulaCards, encodeFormulaCard, decodeFormulaCard,
	getFormulaTemplate, buildFormulaCardView, parseShmFormula, validateCustomFormula, formulaTemplates,
	buildFormulaCardLink, formulaFavoritesKey, formulaAnimationValue
} from '../src/core/formulaCards.js'

const evaluate = (source, scope) => compileExpression(source).evaluate(scope)
const near = (actual, expected, tolerance = 1e-10) => assert.ok(Math.abs(actual - expected) < tolerance, `${actual} should equal ${expected}`)

for (const [source, expected] of [
	['2+3*4', 14], ['(2+3)*4', 20], ['2^3^2', 512], ['-2^2', -4],
	['(-2)^2', 4], ['2^-2', 0.25], ['-2*-3+4', 10], ['8/2/2', 2],
	['2(3+4)', 14], ['(2+1)(4-1)', 9], ['2pi', 2 * Math.PI],
	['sin(pi/2)', 1], ['cos(0)+tan(0)', 1], ['ln(e)', 1], ['log(100)', 2],
	['sqrt(9)+cbrt(-8)', 1], ['abs(-2)+sign(-3)', 1], ['min(4,2,3)', 2],
	['max(4,2,3)', 4], ['pow(2,3)', 8], ['floor(2.8)+ceil(2.2)', 5],
	['2e-3+1', 1.002], ['π+1', Math.PI + 1], ['2×3+4·2', 14]
]) test(`expression evaluates ${source}`, () => near(evaluate(source), expected))

test('variables, implicit multiplication and free-slider inference preserve case', () => {
	near(evaluate('2x+a(x+1)', { x: 3, a: 2 }), 14)
	assert.deepEqual(compileExpression('A*sin(B*x+phi)+c').variables, ['A', 'B', 'c', 'phi', 'x'])
	assert.deepEqual(inferExpressionParameters('a*x^2+b*x+c+sin(t)+theta').map(item => item.key), ['a', 'b', 'c'])
	assert.ok(Number.isNaN(evaluate('missing+1', {})))
})

for (const source of ['x.foo', 'process.exit()', 'constructor', '__proto__', 'window', 'x;alert(1)', 'x=1', '"x"', '[1]', '{x:1}', '2**3', 'sin()', 'sin(1,2)', '(x+1', 'x+']) {
	test(`unsafe or malformed input is rejected: ${source}`, () => assert.throws(() => compileExpression(source), FormulaSyntaxError))
}

test('expression limits prevent pathological nesting and excessive input', () => {
	assert.throws(() => compileExpression('('.repeat(80) + '1' + ')'.repeat(80)), FormulaSyntaxError)
	assert.throws(() => compileExpression('1+'.repeat(260) + '1'), FormulaSyntaxError)
	assert.throws(() => compileExpression('1e9999'), FormulaSyntaxError)
})

test('outside-domain and infinite values are non-finite samples rather than exceptions', () => {
	for (const source of ['sqrt(-1)', 'ln(0)', '1/0', '(-1)^0.5', 'exp(1000)']) assert.ok(Number.isNaN(evaluate(source)))
})

test('normalization whitelists fields, clamps parameters and rounds integer sliders', () => {
	const card = normalizeFormulaCard({ id: 'safe', type: 'power', params: { n: -1.4, unwanted: 5 }, content: '<script>', owner: 'other' })
	assert.deepEqual(card, { id: 'safe', type: 'power', version: 1, params: { n: -1 } })
	assert.equal(createFormulaCard('exp', { a: 100 }).params.a, 3)
	assert.equal(createFormulaCard('exp', { a: -1 }).params.a, 0.2)
	assert.equal(createFormulaCard('shm', { amplitude: NaN }).params.amplitude, 2)
	assert.equal(normalizeFormulaCard({ type: 'missing' }), null)
	assert.equal(normalizeFormulaCard({ type: 'quad', version: 2 }), null)
})

test('JSON card state survives encoded and already-decoded route values', () => {
	const card = createFormulaCard('quad', { a: -2, b: 3, c: 4 })
	assert.deepEqual(decodeFormulaCard(encodeFormulaCard(card)), card)
	assert.deepEqual(decodeFormulaCard(JSON.stringify(card)), card)
	assert.equal(decodeFormulaCard('%E0%A4%A'), null)
	assert.equal(decodeFormulaCard('x'.repeat(6001)), null)
	assert.equal(decodeFormulaCard('null'), null)
})

test('normalization deduplicates cards and bounds note block count', () => {
	const first = createFormulaCard('quad')
	assert.equal(normalizeFormulaCards([first, first, { type: 'missing' }]).length, 1)
	assert.equal(normalizeFormulaCards(Array.from({ length: 35 }, () => createFormulaCard('power'))).length, 20)
})

test('quadratic degeneracies have mathematically correct metadata', () => {
	const meta = params => buildFormulaCardView(createFormulaCard('quad', params)).meta.join(' ')
	assert.match(meta({ a: 0, b: 2, c: -4 }), /退化为一次函数.*x = 2/)
	assert.match(meta({ a: 0, b: 0, c: 0 }), /所有实数都是零点/)
	assert.match(meta({ a: 0, b: 0, c: 3 }), /无零点/)
	assert.match(meta({ a: 1, b: 0, c: 1 }), /无实数零点/)
	assert.match(meta({ a: 1, b: 0, c: 0 }), /重根/)
})

test('exponential mirror and base-one degeneracy are correct', () => {
	const card = createFormulaCard('exp', { a: 2 })
	const curves = sampleFormula(getFormulaTemplate(card), card.params)
	for (let index = 0; index < curves[0].points.length; index += 1) near(curves[0].points[index].y, curves[1].points.at(-1 - index).y)
	assert.match(buildFormulaCardView(createFormulaCard('exp', { a: 1 })).meta.join(' '), /常函数 y = 1/)
})

test('negative and zero powers exclude zero and keep branches separate', () => {
	for (const n of [-2, -1, 0]) {
		const card = createFormulaCard('power', { n })
		const template = getFormulaTemplate(card)
		const sampled = sampleFormula(template, card.params)[0].points
		assert.equal(sampled[120], null)
		const graph = buildFormulaGraph(template, card.params)
		assert.equal((graph.paths[0].path.match(/M /g) || []).length, 2)
		assert.doesNotMatch(graph.svg, /NaN|Infinity/)
	}
})

test('off-grid poles do not draw a false vertical line between branches', () => {
	const template = { id: 'rational', name: '倒数', mode: 'cartesian', fx: '1/(x-0.13)', window: { x: [-1, 1], y: [-8, 8] } }
	const graph = buildFormulaGraph(template)
	assert.equal((graph.paths[0].path.match(/M /g) || []).length, 2)
})

test('segment clipping never returns points outside the plot rectangle', () => {
	const window = { x: [-1, 1], y: [-2, 2] }
	assert.deepEqual(clipFormulaSegment({ x: -5, y: 0 }, { x: 5, y: 0 }, window), [{ x: -1, y: 0 }, { x: 1, y: 0 }])
	assert.equal(clipFormulaSegment({ x: -5, y: 3 }, { x: 5, y: 3 }, window), null)
	assert.equal(clipFormulaSegment({ x: -1e308, y: 0 }, { x: 1e308, y: 0 }, window), null)
})

test('parametric and polar modes produce expected circle coordinates', () => {
	const base = { id: 'circle', name: '圆', window: { x: [-2, 2], y: [-2, 2], t: [0, 2 * Math.PI] } }
	for (const template of [{ ...base, mode: 'parametric', fx: 'cos(t)', fy: 'sin(t)' }, { ...base, mode: 'polar', fx: '1' }]) {
		const point = sampleFormula(template)[0].points[60]
		near(point.x, 0)
		near(point.y, 1)
		assert.ok(buildFormulaGraph(template).paths[0].path.length > 0)
	}
})

test('SHM sin/cos formula input preserves existing limits and optional phase', () => {
	const parsed = parseShmFormula('2*sin(6.28*t+1.57)')
	assert.equal(parsed.ok, true)
	assert.equal(parsed.params.waveType, 'sin')
	assert.equal(parsed.params.phase, 1.57)
	assert.equal(parseShmFormula('2*cos(6.28*t)').params.phase, 0)
	for (const source of ['0.1*cos(6.28*t)', '5*cos(6.28*t)', '2*cos(30*t)', '2*cos(6.28*t+9)', 'alert(1)']) assert.equal(parseShmFormula(source).ok, false)
	const card = createFormulaCard('shm', parsed.params)
	assert.match(getFormulaTemplate(card).fx, /sin\(/)
	assert.equal(parseShmFormula('2*cos(12.57*t)').ok, true, 'slider endpoint frequency 2 must accept its own rounded formula')
})

test('experiment links carry the exact card state without changing the site base', () => {
	const card = createFormulaCard('power', { n: -2 })
	const link = buildFormulaCardLink(card, 'https://example.test/zhixu/index.html#/old')
	assert.match(link, /^https:\/\/example\.test\/zhixu\/index\.html#\/pages\/lab\/lab\?card=/)
	assert.deepEqual(decodeFormulaCard(link.split('?card=')[1]), card)
	assert.equal(buildFormulaCardLink(card, 'file:///local'), '')
})

test('formula favorites use isolated keys for guests, local identities and cloud accounts', () => {
	const keys = [{}, { id: 'same' }, { cloud: true, id: 'same' }, { cloud: true, id: 'another' }].map(formulaFavoritesKey)
	assert.equal(new Set(keys).size, 4)
	assert.equal(formulaFavoritesKey({ cloud: true, id: 'same', name: 'before' }), formulaFavoritesKey({ cloud: true, id: 'same', name: 'after' }))
})

test('nearest-sample inspection respects rendered size and does not pick distant or hidden points', () => {
	const graph = buildFormulaCardView(createFormulaCard('quad')).graph
	for (const scale of [1, 0.5, 1.5]) {
		const point = nearestFormulaPoint(graph, { x: 296 * scale, y: 141 * scale }, { width: 560 * scale, height: 300 * scale })
		near(point.x, 0)
		near(point.y, 0)
	}
	assert.equal(nearestFormulaPoint(graph, { x: 20, y: 290 }, { width: 560, height: 300 }), null)
	assert.equal(nearestFormulaPoint(graph, { x: NaN, y: 10 }, { width: 560, height: 300 }), null)
})

test('slider playback bounces within bounds, honors integer steps and resumes from the current value', () => {
	const parameter = { min: -2, max: 4, step: 1, initial: 2 }
	assert.equal(formulaAnimationValue(parameter, -2, 0), -2)
	assert.equal(formulaAnimationValue(parameter, -2, 5000), 4)
	assert.equal(formulaAnimationValue(parameter, -2, 10000), -2)
	assert.equal(formulaAnimationValue(parameter, 1, 0), 1)
	for (let elapsed = 0; elapsed < 30000; elapsed += 37) {
		const value = formulaAnimationValue(parameter, 1, elapsed)
		assert.ok(Number.isInteger(value) && value >= -2 && value <= 4)
	}
})

test('custom input generates parameters and rejects unsupported input before replacement', () => {
	assert.deepEqual(validateCustomFormula('y = a*x^2+b*x+c'), { ok: true, expression: 'a*x^2+b*x+c' })
	const card = createFormulaCard('custom', { a: 2 }, { expression: 'a*x^2+b' })
	assert.deepEqual(card.params, { a: 2, b: 1 })
	assert.deepEqual(decodeFormulaCard(encodeFormulaCard(card)), card)
	assert.equal(validateCustomFormula('a+b+c+d+f+g+h+x').ok, false)
	assert.equal(createFormulaCard('custom', {}, { expression: 'window.x' }), null)
})

test('every registered default produces finite SVG paths in light and dark themes', () => {
	const ids = new Set()
	for (const template of formulaTemplates()) {
		assert.ok(!ids.has(template.id), `duplicate id ${template.id}`)
		ids.add(template.id)
		const card = createFormulaCard(template.id)
		assert.ok(card, template.id)
		for (const dark of [false, true]) {
			const view = buildFormulaCardView(card, { dark })
			const drawn = template.mode === 'surface3d'
				? view.graph.quads > 0
				: view.graph.paths.some(curve => curve.path.length)
			assert.ok(drawn, `${template.id}: no visible default drawing`)
			assert.doesNotMatch(view.graph.svg, /NaN|Infinity|undefined/)
		}
	}
})
