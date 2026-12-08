import test from 'node:test'
import assert from 'node:assert/strict'
import { sliceSurface, buildSectionGraph } from '../src/core/surfaceSection.js'
import { buildFormulaGraph } from '../src/core/formulaGraph.js'
import { formulaTemplates, createFormulaCard, getFormulaTemplate } from '../src/core/formulaCards.js'

test('sphere equator produces a closed circular section with the expected circumference', () => {
	const card = createFormulaCard('solid-sphere', { R: 2 }), section = sliceSurface(getFormulaTemplate(card), card.params)
	assert.ok(section.segments.length >= 32)
	assert.ok(Math.abs(section.length - 4 * Math.PI) < 0.1)
	for (const point of section.segments.flat()) {
		assert.equal(point.z, 0); assert.ok(Math.abs(Math.hypot(point.x, point.y) - 2) < 0.02)
	}
	const degrees = new Map()
	for (const point of section.segments.flat()) { const key = [point.x, point.y].map(value => Math.round(value * 1e6)).join(','); degrees.set(key, (degrees.get(key) || 0) + 1) }
	assert.ok([...degrees.values()].every(count => count === 2), 'mesh edges should form one closed polyline')
})

test('moving the plane changes the section and a disjoint plane returns no curve', () => {
	const card = createFormulaCard('solid-sphere', { R: 2 }), template = getFormulaTemplate(card)
	const center = sliceSurface(template, card.params), smaller = sliceSurface(template, card.params, { offset: 1 })
	assert.ok(smaller.length < center.length); assert.ok(Math.abs(smaller.length - 2 * Math.PI * Math.sqrt(3)) < 0.2)
	assert.equal(sliceSurface(template, card.params, { offset: 3 }).segments.length, 0)
})

test('height fields intersect the requested plane and keep holes disconnected', () => {
	const template = { id: 'test', mode: 'surface3d', surface: 'height', fz: 'x^2-y^2', window: { x: [-2, 2], y: [-2, 2] } }
	const section = sliceSurface(template, {}, { axis: 'x', offset: 0 })
	assert.deepEqual(section.axes, ['y', 'z'])
	for (const point of section.segments.flat()) { assert.equal(point.x, 0); assert.ok(Math.abs(point.z + point.y ** 2) < 0.02) }
	const hole = sliceSurface({ ...template, fz: 'sqrt(x^2-1)' }, {}, { axis: 'y', offset: 0 })
	assert.ok(hole.segments.length > 0)
	assert.ok(hole.segments.every(pair => pair[0].x * pair[1].x > 0))
})

test('coplanar triangles are reported instead of inventing a unique section', () => {
	const section = sliceSurface({ mode: 'surface3d', surface: 'height', fz: '0', window: { x: [-1, 1], y: [-1, 1] } }, {})
	assert.ok(section.coincident > 0); assert.equal(section.segments.length, 0)
})

test('all registered surfaces yield finite sections on all axes and safe standalone graphs', () => {
	for (const template of formulaTemplates().filter(template => template.mode === 'surface3d')) {
		const params = createFormulaCard(template.id).params
		for (const axis of ['x', 'y', 'z']) {
			const section = sliceSurface(template, params, { axis })
			assert.ok(Number.isFinite(section.length), template.id)
			assert.ok(section.segments.flat().every(point => ['x', 'y', 'z'].every(key => Number.isFinite(point[key]))), template.id)
			for (const dark of [false, true]) assert.doesNotMatch(buildSectionGraph(section, { dark }).svg, /NaN|Infinity/)
		}
	}
})

test('section overlay follows the actual surface projection and rejects invalid options', () => {
	const card = createFormulaCard('solid-sphere'), template = getFormulaTemplate(card), section = sliceSurface(template, card.params)
	const graph = buildFormulaGraph(template, card.params, { sectionSegments: section.segments })
	assert.match(graph.svg, /class="surface-section"/)
	assert.doesNotMatch(graph.svg, /NaN|Infinity/)
	assert.throws(() => sliceSurface(template, card.params, { axis: 'bad' }), /无效/)
	assert.throws(() => sliceSurface(template, card.params, { offset: Infinity }), /无效/)
	assert.ok(!buildSectionGraph(section, { accent: '\"><script>' }).svg.includes('<script>'))
})
