// 固定根节点，笔记只作为一级枝；这里只保存本机的坐标。
export const TOPIC_WIDTH = 204
export const TOPIC_HEIGHT = 76
export const MIN_SCALE = 0.08
export const MAX_SCALE = 2

export function treeNodesInBox(nodes, from, to) {
	if (![from?.x, from?.y, to?.x, to?.y].every(Number.isFinite)) return []
	const left = Math.min(from.x,to.x), right = Math.max(from.x,to.x), top = Math.min(from.y,to.y), bottom = Math.max(from.y,to.y)
	const crossing = to.x < from.x
	return nodes.filter(node => {
		const x1=node.x-TOPIC_WIDTH/2,x2=node.x+TOPIC_WIDTH/2,y1=node.y-TOPIC_HEIGHT/2,y2=node.y+TOPIC_HEIGHT/2
		return crossing ? x2>=left&&x1<=right&&y2>=top&&y1<=bottom : x1>=left&&x2<=right&&y1>=top&&y2<=bottom
	}).map(node=>node.id)
}

export function readTreePositions(raw) {
	try {
		const value = typeof raw === 'string' ? JSON.parse(raw) : raw
		if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
		return Object.fromEntries(Object.entries(value).filter(([id, point]) =>
			id && point && typeof point === 'object' &&
			Number.isFinite(point.x) && Number.isFinite(point.y) &&
			Math.abs(point.x) <= 6000 && Math.abs(point.y) <= 6000
		).map(([id, point]) => [id, { x: point.x, y: point.y }]))
	} catch { return {} }
}

export function defaultTreePositions(ids) {
	const result = {}
	const sides = [ids.filter((_, i) => i % 2 === 0), ids.filter((_, i) => i % 2 === 1)]
	sides.forEach((side, sideIndex) => side.forEach((id, i) => {
		const y = (i - (side.length - 1) / 2) * 126
		const x = (sideIndex === 0 ? 1 : -1) * (328 + Math.min(Math.abs(y) * 0.12, 90))
		Object.defineProperty(result, id, { value: { x, y }, enumerable: true })
	}))
	return result
}

export function treeBounds(nodes) {
	const xs = [0, ...nodes.map(node => node.x)]
	const ys = [0, ...nodes.map(node => node.y)]
	const left = Math.min(...xs) - TOPIC_WIDTH / 2 - 58
	const top = Math.min(...ys) - TOPIC_HEIGHT / 2 - 58
	return { left, top, width: Math.max(...xs) + TOPIC_WIDTH / 2 + 58 - left, height: Math.max(...ys) + TOPIC_HEIGHT / 2 + 58 - top }
}

// 松手时吸附到细网格，并避让其他枝和根节点。
export function settleTreeNode(id, point, nodes) {
	const side = point.x < 0 ? -1 : 1
	const x = side * Math.max(220, Math.min(5600, Math.abs(Math.round(point.x / 8) * 8)))
	const y = Math.max(-5600, Math.min(5600, Math.round(point.y / 8) * 8))
	const overlaps = candidate => nodes.some(node => node.id !== id &&
		Math.abs(node.x - candidate.x) < TOPIC_WIDTH + 20 && Math.abs(node.y - candidate.y) < TOPIC_HEIGHT + 20)
	for (let step = 0; step < nodes.length + 2; step++) {
		for (const offset of step === 0 ? [0] : [-step * 104, step * 104]) {
			const candidate = { x, y: y + offset }
			if (Math.abs(candidate.y) <= 6000 && !overlaps(candidate)) return candidate
		}
	}
	return { x, y }
}

export function zoomTreeAt(view, point, scale) {
	const nextScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, scale))
	const ratio = nextScale / view.scale
	return { x: point.x - (point.x - view.x) * ratio, y: point.y - (point.y - view.y) * ratio, scale: nextScale }
}

// 取消永不提交；只允许开始拖动的那根指针移动和结束它。
export function createTreePointer({ onStart, onMove, onEnd, onCancel }) {
	let active = null
	const validPoint = event => event && Number.isFinite(event.clientX) && Number.isFinite(event.clientY)
	const matches = event => active && event && event.pointerId === active.pointerId
	function move(event) {
		if (!matches(event) || !validPoint(event)) return false
		const dx = event.clientX - active.x
		const dy = event.clientY - active.y
		if (!active.moved && Math.hypot(dx, dy) < 6) return true
		if (!active.moved) { active.moved = true; onStart?.(active.data) }
		onMove?.({ data: active.data, dx, dy, x: event.clientX, y: event.clientY })
		return true
	}
	return {
		get active() { return active },
		start(data, event) {
			if (active || !validPoint(event) || event.isPrimary === false || (event.button !== undefined && event.button !== 0)) return false
			active = { data, pointerId: event.pointerId, x: event.clientX, y: event.clientY, moved: false }
			return true
		},
		move,
		end(event) {
			if (!matches(event)) return false
			if (!validPoint(event)) return this.cancel(event)
			move(event) // 最终位置取松手坐标。
			const finished = active
			active = null
			onEnd?.({ data: finished.data, moved: finished.moved, x: event.clientX, y: event.clientY })
			return true
		},
		cancel(event) {
			if (!active || (event && !matches(event))) return false
			const cancelled = active
			active = null
			onCancel?.({ data: cancelled.data, moved: cancelled.moved })
			return true
		}
	}
}

// 父子关系：卡片挂到另一张卡片末端时读取 / 保存的本机映射。
export const HOOK_RADIUS = 72

const TREE_ID = /^[A-Za-z0-9_-]{1,120}$/
const UNSAFE_TREE_KEY = new Set(['__proto__', 'constructor', 'prototype'])

// 读取本机保存的父子关系。raw 可为 JSON 字符串或对象。
export function readTreeParents(raw) {
	try {
		const value = typeof raw === 'string' ? JSON.parse(raw) : raw
		if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
		return Object.fromEntries(Object.entries(value).filter(([child, parent]) =>
			TREE_ID.test(child) && typeof parent === 'string' && TREE_ID.test(parent) &&
			!UNSAFE_TREE_KEY.has(child) && !UNSAFE_TREE_KEY.has(parent)
		))
	} catch { return {} }
}

// 只保留两端都存在、且不成环的父子关系；每个节点最多一个 parent。
export function sanitizeTreeParents(nodes, parents) {
	try {
		const list = Array.isArray(nodes) ? nodes : []
		if (!parents || typeof parents !== 'object' || Array.isArray(parents)) return {}
		const ids = new Set(list.filter(node => node && node.id !== undefined && node.id !== null).map(node => node.id))
		const map = new Map(Object.entries(parents).filter(([child, parent]) =>
			ids.has(child) && typeof parent === 'string' && ids.has(parent) && child !== parent))
		const result = {}
		for (const child of map.keys()) {
			let cursor = map.get(child)
			let steps = 0
			let cyclic = false
			while (cursor !== undefined && steps <= map.size) {
				if (cursor === child) { cyclic = true; break }
				cursor = map.get(cursor)
				steps++
			}
			if (!cyclic) Object.defineProperty(result, child, { value: map.get(child), enumerable: true, writable: true, configurable: true })
		}
		return result
	} catch { return {} }
}

// 返回 id 的所有后代 id；成环或重复指向时也不会死循环。
export function descendantsOf(id, parents) {
	const result = new Set()
	try {
		if (!id || !parents || typeof parents !== 'object' || Array.isArray(parents)) return result
		const children = new Map()
		for (const [child, parent] of Object.entries(parents)) {
			if (typeof parent !== 'string') continue
			if (!children.has(parent)) children.set(parent, [])
			children.get(parent).push(child)
		}
		const seen = new Set([id])
		const stack = [...(children.get(id) || [])]
		while (stack.length) {
			const current = stack.pop()
			if (seen.has(current)) continue
			seen.add(current)
			result.add(current)
			for (const next of children.get(current) || []) stack.push(next)
		}
	} catch { /* 脏数据按无后代处理 */ }
	return result
}

// A selected branch keeps its internal hierarchy; only its topmost selected
// ancestors are reparented. Walk through unselected ancestors as well.
export function selectedTreeRoots(ids, parents = {}) {
	const selected = new Set(Array.isArray(ids) ? ids : [])
	return [...selected].filter(id => {
		let cursor = parents[id]
		const visited = new Set([id])
		while (cursor && !visited.has(cursor)) {
			if (selected.has(cursor)) return false
			visited.add(cursor); cursor = parents[cursor]
		}
		return true
	})
}

export function planTreeParenting(ids, parentId, nodes, parents = {}) {
	const existing = new Set((Array.isArray(nodes) ? nodes : []).filter(node => node && TREE_ID.test(node.id) && !UNSAFE_TREE_KEY.has(node.id)).map(node => node.id)), selected = [...new Set(Array.isArray(ids) ? ids : [])].filter(id => existing.has(id))
	if (!selected.length || parentId && (!existing.has(parentId) || selected.includes(parentId))) return null
	const roots = selectedTreeRoots(selected, parents)
	if (!roots.length) return null
	if (parentId && roots.some(id => descendantsOf(id, parents).has(parentId))) return null
	const result = { ...parents }
	for (const id of roots) { if (parentId) result[id] = parentId; else delete result[id] }
	return { parents: result, roots, selected }
}

// 卡片朝向树根一侧的边缘中央：“挂钩”点。右侧卡片在左缘，左侧卡片在右缘。
export function hookPointOf(node) {
	const x = node && Number.isFinite(node.x) ? node.x : 0
	const y = node && Number.isFinite(node.y) ? node.y : 0
	const side = x < 0 ? -1 : 1
	return { x: x - side * TOPIC_WIDTH / 2, y }
}

// 卡片朝外一端的“末端”点，与页面现有连线终点一致。
export function endPointOf(node) {
	const x = node && Number.isFinite(node.x) ? node.x : 0
	const y = node && Number.isFinite(node.y) ? node.y : 0
	return { x: x + (x < 0 ? -1 : 1) * TOPIC_WIDTH / 2, y: y + 27 }
}

// 拖动中的挂钩点靠近哪张卡片的外侧末端或卡片本体；排除自己和自己的后代。
// 除了“挂钩对准末端”，也允许把卡片直接拖到另一张卡片附近/上面，降低连接难度。
const CARD_DROP_RADIUS = 28

function pointToNodeRectDistance(point, node) {
	const halfWidth = TOPIC_WIDTH / 2
	const halfHeight = TOPIC_HEIGHT / 2
	const dx = Math.max(node.x - halfWidth - point.x, 0, point.x - (node.x + halfWidth))
	const dy = Math.max(node.y - halfHeight - point.y, 0, point.y - (node.y + halfHeight))
	return Math.hypot(dx, dy)
}

export function findHookTarget(id, point, nodes, parents = {}) {
	try {
		const hook = hookPointOf(point)
		const excluded = descendantsOf(id, parents)
		let best = ''
		let bestDistance = Infinity
		for (const node of Array.isArray(nodes) ? nodes : []) {
			if (!node || node.id === id || excluded.has(node.id)) continue
			if (!Number.isFinite(node.x) || !Number.isFinite(node.y)) continue
			const end = endPointOf(node)
			const endpointDistance = Math.hypot(hook.x - end.x, hook.y - end.y)
			const cardDistance = pointToNodeRectDistance(hook, node)
			const endpointHit = endpointDistance <= HOOK_RADIUS
			const cardHit = cardDistance <= CARD_DROP_RADIUS
			if (!endpointHit && !cardHit) continue
			// 末端命中优先；卡片本体命中只在没有更近的末端目标时兜底。
			const score = endpointHit ? endpointDistance : 1000 + cardDistance
			if (score < bestDistance) {
				best = node.id
				bestDistance = score
			}
		}
		return best
	} catch { return '' }
}

// 新插入子节点时的默认位置：子卡片的内侧挂钩正对 parent 外侧末端下方。
export function childTreePosition(parent) {
	const x = parent && Number.isFinite(parent.x) ? parent.x : 0
	const y = parent && Number.isFinite(parent.y) ? parent.y : 0
	const side = x < 0 ? -1 : 1
	// 中心向外移一张卡宽，挂钩才落在 parent 的末端；纵向略低于末端，形成短垂线。
	return { x: x + side * TOPIC_WIDTH, y: y + 67 }
}

// 子节点落位：与 settleTreeNode 一样取整避让，但不套用 |x|>=220 的下限。
export function settleChildTreeNode(id, point, nodes) {
	const list = Array.isArray(nodes) ? nodes : []
	const px = point && Number.isFinite(point.x) ? point.x : 0
	const py = point && Number.isFinite(point.y) ? point.y : 0
	const x = Math.max(-6000, Math.min(6000, Math.round(px / 8) * 8)) || 0
	const y = Math.max(-6000, Math.min(6000, Math.round(py / 8) * 8)) || 0
	const overlaps = candidate => list.some(node => node && node.id !== id &&
		Number.isFinite(node.x) && Number.isFinite(node.y) &&
		Math.abs(node.x - candidate.x) < TOPIC_WIDTH + 20 && Math.abs(node.y - candidate.y) < TOPIC_HEIGHT + 20)
	for (let step = 0; step < list.length + 2; step++) {
		for (const offset of step === 0 ? [0] : [-step * 104, step * 104]) {
			const candidate = { x, y: y + offset }
			if (Math.abs(candidate.y) <= 6000 && !overlaps(candidate)) return candidate
		}
	}
	return { x, y }
}
