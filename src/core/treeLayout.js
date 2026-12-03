// 固定根节点，笔记只作为一级枝；这里只保存本机的坐标。
export const TOPIC_WIDTH = 204
export const TOPIC_HEIGHT = 76
export const MIN_SCALE = 0.08
export const MAX_SCALE = 2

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
