import { TOPIC_HEIGHT, TOPIC_WIDTH } from './treeLayout.js'

export const MAP_KINDS = { word: '词语', formula: '公式', article: '文章', link: '链接', image: '图片', document: '文档', code: '代码', program: '程序' }
const ID = /^[A-Za-z0-9_-]{1,80}$/
const validId = id => typeof id === 'string' && ID.test(id) && !['constructor', '__proto__', 'prototype'].includes(id)
export const newMapId = prefix => `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
export function safeMapUrl(raw) {
	if (!raw) return ''
	try { const url = new URL(String(raw)); return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && url.href.length <= 2048 ? url.href : '' }
	catch { return '' }
}
export function normalizeMapNode(raw) {
	if (!raw || !validId(raw.id) || !Object.hasOwn(MAP_KINDS, raw.kind) || typeof raw.title !== 'string' || !raw.title.trim() || raw.title.length > 80 || typeof raw.body !== 'string' || raw.body.length > 20000) throw new Error('节点内容无效：标题最多80字，正文最多20000字')
	const url = safeMapUrl(raw.url)
	if (raw.url && !url || ['link', 'image', 'document'].includes(raw.kind) && !url) throw new Error('链接/图片/文档节点需要有效的 http 或 https 地址')
	return { id: raw.id, kind: raw.kind, title: raw.title.trim(), body: raw.body, url }
}
export function normalizeKnowledgeMap(raw = { nodes: [], edges: [] }) {
	if (!raw || !Array.isArray(raw.nodes) || !Array.isArray(raw.edges) || raw.nodes.length > 100 || raw.edges.length > 300) throw new Error('知识图最多100个自定义节点和300条连线')
	const ids = new Set(), edgeIds = new Set()
	const nodes = raw.nodes.map(node => {
		const result = normalizeMapNode(node)
		if (ids.has(result.id)) throw new Error('节点ID重复')
		ids.add(result.id); return result
	})
	const edges = raw.edges.map(edge => {
		if (!edge || !validId(edge.id) || edgeIds.has(edge.id) || !validId(edge.from) || !validId(edge.to) || edge.from === edge.to || !['solid', 'dashed'].includes(edge.style) || !(edge.color === '' || /^#[0-9a-f]{6}$/i.test(edge.color)) || !Number.isInteger(edge.width) || edge.width < 1 || edge.width > 6 || typeof edge.arrow !== 'boolean') throw new Error('连线参数无效')
		edgeIds.add(edge.id)
		return { id: edge.id, from: edge.from, to: edge.to, style: edge.style, color: edge.color, width: edge.width, arrow: edge.arrow }
	})
	return { nodes, edges }
}
export function putMapNode(map, input) {
	const node = normalizeMapNode(input), exists = map.nodes.some(item => item.id === node.id)
	return normalizeKnowledgeMap({ ...map, nodes: exists ? map.nodes.map(item => item.id === node.id ? node : item) : [...map.nodes, node] })
}
export function removeMapNode(map, id) { return normalizeKnowledgeMap({ nodes: map.nodes.filter(node => node.id !== id), edges: map.edges.filter(edge => edge.from !== id && edge.to !== id) }) }
export function putMapEdge(map, edge, availableIds) {
	const allowed = new Set(availableIds)
	if (!allowed.has(edge.from) || !allowed.has(edge.to)) throw new Error('请选择当前可见节点作为起点和终点')
	const exists = map.edges.some(item => item.id === edge.id)
	return normalizeKnowledgeMap({ ...map, edges: exists ? map.edges.map(item => item.id === edge.id ? edge : item) : [...map.edges, edge] })
}
export function writeKnowledgeMap(storage, key, map, expectedRaw) {
	const normalized = normalizeKnowledgeMap(map)
	if ((storage.getItem(key) || '') !== (expectedRaw || '')) throw new Error('其他页面已更新知识图，请重新读取后再修改')
	const raw = JSON.stringify(normalized)
	storage.setItem(key, raw)
	if (storage.getItem(key) !== raw) throw new Error('知识图未能可靠保存，请检查本机存储空间')
	return raw
}

/**
 * 连线路由：先尝试不穿过任何节点的贝塞尔曲线；被挡住时在边端点附近
 * 用网格 A* 绕行，再把折线圆角成曲线。返回的 samples 用于回归测试。
 */
export const EDGE_ROUTE_PADDING = 900
const EDGE_NODE_MARGIN = 12
const EDGE_PORT_MARGIN = 16
const EDGE_CURVE_STEPS = 20
const EDGE_GRID_CELL = 24
const EDGE_GRID_MAX = 110
const EDGE_GRID_PAD = 220
const EDGE_SEARCH_LIMIT = 24000

const edgeFinite = node => node && Number.isFinite(node.x) && Number.isFinite(node.y)
const edgeNumber = value => {
	const rounded = Math.round(value * 10) / 10
	return Object.is(rounded, -0) ? 0 : rounded
}
const edgeText = (point, origin) => `${edgeNumber(point.x - origin.x)} ${edgeNumber(point.y - origin.y)}`

function edgeNodeRect(node) {
	const halfWidth = Number.isFinite(node.width) ? node.width / 2 : TOPIC_WIDTH / 2
	const halfHeight = Number.isFinite(node.height) ? node.height / 2 : TOPIC_HEIGHT / 2
	return { cx: node.x, cy: node.y, hw: halfWidth + EDGE_NODE_MARGIN, hh: halfHeight + EDGE_NODE_MARGIN }
}

function edgeBoundaryPoint(node, toward) {
	const dx = toward.x - node.x, dy = toward.y - node.y
	const ax = Math.abs(dx), ay = Math.abs(dy)
	if (!ax && !ay) return { x: node.x + TOPIC_WIDTH / 2, y: node.y }
	const scale = Math.min(
		ax ? (TOPIC_WIDTH / 2) / ax : Infinity,
		ay ? (TOPIC_HEIGHT / 2) / ay : Infinity
	)
	return { x: node.x + dx * scale, y: node.y + dy * scale }
}

function edgePortPoint(node, toward) {
	const boundary = edgeBoundaryPoint(node, toward)
	const dx = toward.x - node.x, dy = toward.y - node.y
	const length = Math.hypot(dx, dy) || 1
	return { x: boundary.x + dx / length * EDGE_PORT_MARGIN, y: boundary.y + dy / length * EDGE_PORT_MARGIN }
}

const edgeInside = (point, rect) =>
	Math.abs(point.x - rect.cx) < rect.hw - 0.001 && Math.abs(point.y - rect.cy) < rect.hh - 0.001

const edgeSamplesClear = (points, rects) => points.every(point => rects.every(rect => !edgeInside(point, rect)))

function edgeCubicPoint(start, c1, c2, end, t) {
	const u = 1 - t
	return {
		x: u * u * u * start.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * end.x,
		y: u * u * u * start.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * end.y
	}
}

function edgeCubic(start, end, offset) {
	const dx = end.x - start.x, dy = end.y - start.y
	const length = Math.hypot(dx, dy) || 1
	const nx = -dy / length, ny = dx / length
	return {
		c1: { x: start.x + dx * 0.32 + nx * offset, y: start.y + dy * 0.32 + ny * offset },
		c2: { x: start.x + dx * 0.68 + nx * offset, y: start.y + dy * 0.68 + ny * offset }
	}
}

function edgeCurveCandidates(start, end) {
	const length = Math.hypot(end.x - start.x, end.y - start.y)
	const base = Math.max(18, Math.min(72, length * 0.12))
	return [
		base * 0.45, -base * 0.45, base, -base, base * 1.6, -base * 1.6,
		base * 2.4, -base * 2.4, base * 3.6, -base * 3.6, base * 5, -base * 5, 0
	]
}

function edgeCubicSamples(start, c1, c2, end) {
	return Array.from({ length: EDGE_CURVE_STEPS + 1 }, (_, index) =>
		edgeCubicPoint(start, c1, c2, end, index / EDGE_CURVE_STEPS))
}

function edgeSegmentHitsRect(a, b, rect) {
	const dx = b.x - a.x, dy = b.y - a.y
	let t0 = 0, t1 = 1
	const clip = (p, q) => {
		if (Math.abs(p) < 1e-9) return q >= 0
		const t = q / p
		if (p < 0) {
			if (t > t1) return false
			if (t > t0) t0 = t
		} else {
			if (t < t0) return false
			if (t < t1) t1 = t
		}
		return true
	}
	return clip(-dx, a.x - (rect.cx - rect.hw)) &&
		clip(dx, (rect.cx + rect.hw) - a.x) &&
		clip(-dy, a.y - (rect.cy - rect.hh)) &&
		clip(dy, (rect.cy + rect.hh) - a.y) &&
		t0 <= t1
}

const edgeSegmentClear = (a, b, rects) => rects.every(rect => !edgeSegmentHitsRect(a, b, rect))

function edgeHeapPush(heap, item) {
	let index = heap.length
	heap.push(item)
	while (index > 0) {
		const parent = (index - 1) >> 1
		if (heap[parent].f <= item.f) break
		heap[index] = heap[parent]
		index = parent
	}
	heap[index] = item
}

function edgeHeapPop(heap) {
	const top = heap[0]
	const last = heap.pop()
	if (heap.length) {
		let index = 0
		while (true) {
			const left = index * 2 + 1
			if (left >= heap.length) break
			const right = left + 1
			const child = right < heap.length && heap[right].f < heap[left].f ? right : left
			if (heap[child].f >= last.f) break
			heap[index] = heap[child]
			index = child
		}
		heap[index] = last
	}
	return top
}

function edgeHeuristic(x, y, goalX, goalY) {
	const dx = Math.abs(x - goalX), dy = Math.abs(y - goalY)
	return Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy)
}

function edgeDedupe(points) {
	const result = []
	for (const point of points) {
		const last = result[result.length - 1]
		if (!last || Math.hypot(point.x - last.x, point.y - last.y) > 0.5) result.push(point)
	}
	return result
}

function edgeGridRoute(start, end, rects) {
	const baseMinX = Math.min(start.x, end.x) - EDGE_GRID_PAD
	const baseMaxX = Math.max(start.x, end.x) + EDGE_GRID_PAD
	const baseMinY = Math.min(start.y, end.y) - EDGE_GRID_PAD
	const baseMaxY = Math.max(start.y, end.y) + EDGE_GRID_PAD
	let minX = baseMinX, maxX = baseMaxX, minY = baseMinY, maxY = baseMaxY
	// 把挡住走廊的整片节点纳入搜索范围，否则长墙只能从网格外绕行。
	const limit = 1800
	for (let pass = 0; pass < 20; pass++) {
		let expanded = false
		for (const rect of rects) {
			if (rect.cx + rect.hw < minX || rect.cx - rect.hw > maxX ||
				rect.cy + rect.hh < minY || rect.cy - rect.hh > maxY) continue
			const nextMinX = Math.max(baseMinX - limit, Math.min(minX, rect.cx - rect.hw - EDGE_GRID_PAD / 2))
			const nextMaxX = Math.min(baseMaxX + limit, Math.max(maxX, rect.cx + rect.hw + EDGE_GRID_PAD / 2))
			const nextMinY = Math.max(baseMinY - limit, Math.min(minY, rect.cy - rect.hh - EDGE_GRID_PAD / 2))
			const nextMaxY = Math.min(baseMaxY + limit, Math.max(maxY, rect.cy + rect.hh + EDGE_GRID_PAD / 2))
			if (nextMinX !== minX || nextMaxX !== maxX || nextMinY !== minY || nextMaxY !== maxY) {
				minX = nextMinX; maxX = nextMaxX; minY = nextMinY; maxY = nextMaxY
				expanded = true
			}
		}
		if (!expanded) break
	}
	const cell = Math.max(EDGE_GRID_CELL,
		Math.ceil((maxX - minX) / EDGE_GRID_MAX),
		Math.ceil((maxY - minY) / EDGE_GRID_MAX))
	const cols = Math.max(2, Math.ceil((maxX - minX) / cell))
	const rows = Math.max(2, Math.ceil((maxY - minY) / cell))
	const startX = Math.max(0, Math.min(cols - 1, Math.round((start.x - minX) / cell - 0.5)))
	const startY = Math.max(0, Math.min(rows - 1, Math.round((start.y - minY) / cell - 0.5)))
	const goalX = Math.max(0, Math.min(cols - 1, Math.round((end.x - minX) / cell - 0.5)))
	const goalY = Math.max(0, Math.min(rows - 1, Math.round((end.y - minY) / cell - 0.5)))
	const blocked = new Uint8Array(cols * rows)
	for (const rect of rects) {
		const x0 = Math.max(0, Math.ceil((rect.cx - rect.hw - minX) / cell - 0.5))
		const x1 = Math.min(cols - 1, Math.floor((rect.cx + rect.hw - minX) / cell - 0.5))
		const y0 = Math.max(0, Math.ceil((rect.cy - rect.hh - minY) / cell - 0.5))
		const y1 = Math.min(rows - 1, Math.floor((rect.cy + rect.hh - minY) / cell - 0.5))
		for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) blocked[y * cols + x] = 1
		// 格子很大时至少挡住节点中心所在的格子，避免小节点被网格跳过。
		const centerX = Math.round((rect.cx - minX) / cell - 0.5)
		const centerY = Math.round((rect.cy - minY) / cell - 0.5)
		if (centerX >= 0 && centerX < cols && centerY >= 0 && centerY < rows) blocked[centerY * cols + centerX] = 1
	}
	const startIndex = startY * cols + startX, goalIndex = goalY * cols + goalX
	blocked[startIndex] = 0
	blocked[goalIndex] = 0
	const total = cols * rows
	const gScore = new Float64Array(total).fill(Infinity)
	const cameFrom = new Int32Array(total).fill(-1)
	const closed = new Uint8Array(total)
	const heap = []
	gScore[startIndex] = 0
	edgeHeapPush(heap, { index: startIndex, f: edgeHeuristic(startX, startY, goalX, goalY) })
	let expanded = 0
	while (heap.length && expanded < EDGE_SEARCH_LIMIT) {
		const current = edgeHeapPop(heap)
		if (closed[current.index]) continue
		closed[current.index] = 1
		expanded++
		if (current.index === goalIndex) break
		const cx = current.index % cols, cy = (current.index - cx) / cols
		for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
			const nx = cx + dx, ny = cy + dy
			if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue
			const index = ny * cols + nx
			if (blocked[index]) continue
			if (dx && dy && (blocked[cy * cols + nx] || blocked[ny * cols + cx])) continue
			const nextG = gScore[current.index] + (dx && dy ? Math.SQRT2 : 1)
			if (nextG >= gScore[index]) continue
			gScore[index] = nextG
			cameFrom[index] = current.index
			edgeHeapPush(heap, { index, f: nextG + edgeHeuristic(nx, ny, goalX, goalY) })
		}
	}
	if (goalIndex !== startIndex && cameFrom[goalIndex] < 0) return null
	const indices = []
	let cursor = goalIndex
	while (cursor >= 0) {
		indices.push(cursor)
		if (cursor === startIndex) break
		cursor = cameFrom[cursor]
	}
	if (indices[indices.length - 1] !== startIndex) return null
	indices.reverse()
	const points = [start]
	for (const index of indices) {
		const x = index % cols, y = (index - x) / cols
		points.push({ x: minX + (x + 0.5) * cell, y: minY + (y + 0.5) * cell })
	}
	points.push(end)
	return edgeDedupe(points)
}

function edgeSimplify(points, rects) {
	const result = [points[0]]
	let index = 0
	while (index < points.length - 1) {
		let next = points.length - 1
		while (next > index + 1 && !edgeSegmentClear(points[index], points[next], rects)) next--
		result.push(points[next])
		index = next
	}
	return result
}

function edgeQuadraticPoint(a, control, b, t) {
	const u = 1 - t
	return {
		x: u * u * a.x + 2 * u * t * control.x + t * t * b.x,
		y: u * u * a.y + 2 * u * t * control.y + t * t * b.y
	}
}

function edgeRoundedBody(points, radius, origin) {
	let body = ''
	const samples = [points[0]]
	let last = points[0]
	const midpoint = (from, to) => ({ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 })
	for (let index = 1; index < points.length; index++) {
		const corner = points[index]
		if (index === points.length - 1) {
			body += ` L ${edgeText(corner, origin)}`
			samples.push(midpoint(last, corner), corner)
			break
		}
		const previous = points[index - 1], next = points[index + 1]
		const l1 = Math.hypot(corner.x - previous.x, corner.y - previous.y)
		const l2 = Math.hypot(next.x - corner.x, next.y - corner.y)
		if (!l1 || !l2) continue
		const r = Math.min(radius, l1 / 2, l2 / 2)
		if (r < 0.5) {
			body += ` L ${edgeText(corner, origin)}`
			samples.push(midpoint(last, corner), corner)
			last = corner
			continue
		}
		const a = { x: corner.x + (previous.x - corner.x) / l1 * r, y: corner.y + (previous.y - corner.y) / l1 * r }
		const b = { x: corner.x + (next.x - corner.x) / l2 * r, y: corner.y + (next.y - corner.y) / l2 * r }
		body += ` L ${edgeText(a, origin)} Q ${edgeText(corner, origin)} ${edgeText(b, origin)}`
		samples.push(midpoint(last, a), a)
		for (let step = 1; step <= 4; step++) samples.push(edgeQuadraticPoint(a, corner, b, step / 4))
		last = b
	}
	return { body, samples }
}

function edgeRoundedRoute(points, rects, origin) {
	for (const radius of [14, 8, 4, 0]) {
		const result = edgeRoundedBody(points, radius, origin)
		if (edgeSamplesClear(result.samples, rects)) return result
	}
	return edgeRoundedBody(points, 0, origin)
}

/** 返回一条避开所有卡片的路由；d 为相对 origin 的 SVG path，samples 为世界坐标采样点。 */
export function knowledgeEdgeRoute(nodes, edge, origin = { x: 0, y: 0 }) {
	const list = Array.isArray(nodes) ? nodes : []
	const byId = new Map()
	for (const node of list) if (edgeFinite(node) && typeof node.id === 'string') byId.set(node.id, node)
	const from = byId.get(edge?.from), to = byId.get(edge?.to)
	if (!from || !to || from === to) return null
	if (!Number.isFinite(Math.hypot(to.x - from.x, to.y - from.y)) || Math.hypot(to.x - from.x, to.y - from.y) < 1) return null
	const startBoundary = edgeBoundaryPoint(from, to)
	const endBoundary = edgeBoundaryPoint(to, from)
	const start = edgePortPoint(from, to)
	const end = edgePortPoint(to, from)
	const rects = list.filter(edgeFinite).map(edgeNodeRect)
	const ox = Number.isFinite(origin?.x) ? origin.x : 0
	const oy = Number.isFinite(origin?.y) ? origin.y : 0
	const point = { x: ox, y: oy }
	const prefix = `M ${edgeText(startBoundary, point)} L ${edgeText(start, point)}`
	const suffix = ` L ${edgeText(endBoundary, point)}`
	for (const offset of edgeCurveCandidates(start, end)) {
		const { c1, c2 } = edgeCubic(start, end, offset)
		const samples = edgeCubicSamples(start, c1, c2, end)
		if (edgeSamplesClear(samples, rects)) {
			return {
				d: `${prefix} C ${edgeText(c1, point)} ${edgeText(c2, point)} ${edgeText(end, point)}${suffix}`,
				samples, start: startBoundary, end: endBoundary
			}
		}
	}
	const grid = edgeGridRoute(start, end, rects)
	if (grid) {
		const simplified = edgeSimplify(grid, rects)
		const rounded = edgeRoundedRoute(simplified, rects, point)
		return {
			d: `${prefix}${rounded.body}${suffix}`,
			samples: rounded.samples, start: startBoundary, end: endBoundary
		}
	}
	// 搜索上限或完全封死时仍返回平滑曲线，避免连线消失；此极端情形不保证避让。
	const { c1, c2 } = edgeCubic(start, end, edgeCurveCandidates(start, end)[0])
	return {
		d: `${prefix} C ${edgeText(c1, point)} ${edgeText(c2, point)} ${edgeText(end, point)}${suffix}`,
		samples: edgeCubicSamples(start, c1, c2, end), start: startBoundary, end: endBoundary
	}
}

/** Colored arrows use a separate SVG; the existing root-branch mask is preserved. */
export function knowledgeEdgeSvg(nodes, edges, box, accent = '#6853ff') {
	const definitions = [], paths = []
	const defaultColor = /^#[0-9a-f]{6}$/i.test(accent) ? accent : '#6853ff'
	const origin = { x: Number.isFinite(box?.left) ? box.left : 0, y: Number.isFinite(box?.top) ? box.top : 0 }
	for (const [index, edge] of (Array.isArray(edges) ? edges : []).entries()) {
		const route = knowledgeEdgeRoute(nodes, edge, origin)
		if (!route) continue
		const color = /^#[0-9a-f]{6}$/i.test(edge.color) ? edge.color : defaultColor
		if (edge.arrow) definitions.push(`<marker id="edge-${index}" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M 0 0 L 7 3.5 L 0 7 Z" fill="${color}"/></marker>`)
		const width = Number.isInteger(edge.width) && edge.width >= 1 && edge.width <= 6 ? edge.width : 2
		paths.push(`<path d="${route.d}" fill="none" stroke="${color}" stroke-width="${width}"${edge.style === 'dashed' ? ' stroke-dasharray="7 5"' : ''}${edge.arrow ? ` marker-end="url(#edge-${index})"` : ''}/>`)
	}
	const width = Number.isFinite(box?.width) ? box.width : 1
	const height = Number.isFinite(box?.height) ? box.height : 1
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><defs>${definitions.join('')}</defs>${paths.join('')}</svg>`
}
