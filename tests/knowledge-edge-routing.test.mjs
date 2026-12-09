import test from 'node:test'
import assert from 'node:assert/strict'
import { knowledgeEdgeRoute } from '../src/core/knowledgeMap.js'

// Independently inspect the rendered SVG, including endpoint segments. Router
// samples alone previously missed the spikes where L and C commands joined.
function inspectPath(d) {
	const tokens = d.match(/[MLCQ]|-?\d+(?:\.\d+)?/g)
	let index = 0, current
	const segments = [], points = []
	const point = () => ({ x: Number(tokens[index++]), y: Number(tokens[index++]) })
	const delta = (a, b) => ({ x: b.x - a.x, y: b.y - a.y })
	while (index < tokens.length) {
		const command = tokens[index++]
		if (command === 'M') { current = point(); points.push(current); continue }
		const start = current
		const c1 = point(), c2 = command === 'C' ? point() : null
		const end = command === 'L' ? c1 : point()
		segments.push({ start: delta(start, c1), end: delta(c2 || (command === 'Q' ? c1 : start), end) })
		for (let step = 1; step <= 160; step++) {
			const t = step / 160, u = 1 - t
			points.push(command === 'C'
				? { x: u ** 3 * start.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t ** 3 * end.x,
					y: u ** 3 * start.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t ** 3 * end.y }
				: command === 'Q'
					? { x: u * u * start.x + 2 * u * t * c1.x + t * t * end.x, y: u * u * start.y + 2 * u * t * c1.y + t * t * end.y }
					: { x: u * start.x + t * end.x, y: u * start.y + t * end.y })
		}
		current = end
	}
	return { points, segments }
}

function assertSmooth(route) {
	const { segments } = inspectPath(route.d)
	for (let index = 1; index < segments.length; index++) {
		const a = segments[index - 1].end, b = segments[index].start
		const length = Math.hypot(a.x, a.y) * Math.hypot(b.x, b.y)
		assert.ok(length > 0 && (a.x * b.x + a.y * b.y) / length > 0.99,
			`接入段/曲线连接处不得尖折或反向: ${route.d}`)
	}
}

function assertOutside(route, nodes) {
	for (const p of inspectPath(route.d).points) {
		for (const n of nodes) {
			assert.ok(Math.abs(p.x - n.x) >= (n.width || 204) / 2 - 0.15 ||
				Math.abs(p.y - n.y) >= (n.height || 76) / 2 - 0.15,
				`完整 SVG 路径不得穿过 ${n.id}: ${JSON.stringify(p)}`)
		}
	}
}

test('screenshot diagonal and nearby cards have smooth endpoints without backtracking', () => {
	for (const [x, y] of [[224, -154], [300, -200], [240, 160], [220, 0], [0, 90], [210, 20]]) {
		for (const side of [-1, 1]) {
			const nodes = [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: x * side, y }]
			for (const edge of [{ from: 'a', to: 'b' }, { from: 'b', to: 'a' }]) {
				const route = knowledgeEdgeRoute(nodes, edge)
				assert.ok(route)
				assertSmooth(route)
				assertOutside(route, nodes)
				const dx = nodes.find(n => n.id === edge.to).x - nodes.find(n => n.id === edge.from).x
				const dy = nodes.find(n => n.id === edge.to).y - nodes.find(n => n.id === edge.from).y
				const points = inspectPath(route.d).points
				for (let i = 1; i < points.length; i++) {
					assert.ok((points[i].x - points[i - 1].x) * dx + (points[i].y - points[i - 1].y) * dy >= -0.01,
						'没有遮挡时不得在端口处折返')
				}
			}
		}
	}
})

test('route samples cover the whole displayed path from boundary to boundary', () => {
	const route = knowledgeEdgeRoute([{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 600, y: 0 }], { from: 'a', to: 'b' })
	assert.deepEqual(route.samples[0], route.start)
	assert.deepEqual(route.samples.at(-1), route.end)
})

test('obstacle detours stay smooth at every join and avoid source, target and wall', () => {
	const nodes = [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 900, y: 0 }]
	for (let i = -6; i <= 6; i++) nodes.push({ id: 'wall' + i, x: 450, y: i * 90 })
	const route = knowledgeEdgeRoute(nodes, { from: 'a', to: 'b' })
	assert.ok(route)
	assertSmooth(route)
	assertOutside(route, nodes)
})

test('endpoint anchors honor explicit node dimensions and SVG origin', () => {
	const nodes = [{ id: 'a', x: -100, y: -100, width: 96, height: 96 }, { id: 'b', x: 300, y: 200 }]
	const route = knowledgeEdgeRoute(nodes, { from: 'a', to: 'b' }, { x: -250, y: -350 })
	assert.ok(Math.abs(route.start.x + 100) <= 48 && Math.abs(route.start.y + 100) <= 48)
	const rendered = inspectPath(route.d).points
	assert.ok(Math.hypot(rendered[0].x - (route.start.x + 250), rendered[0].y - (route.start.y + 350)) < 0.1)
	assertSmooth(route)
})
