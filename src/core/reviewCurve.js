import { MEMORY_CURVE_INTERVALS } from './reviewSchedule.js'
const xs = [50, 160, 282, 410, 545, 686, 830, 925], times = [0, ...MEMORY_CURVE_INTERVALS]
const dayKey = time => { const date = new Date(time); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}` }

function curvePosition(elapsed, horizon) {
	const clock = [...times.slice(0, -1), horizon]
	elapsed = Math.min(horizon, Math.max(0, elapsed))
	let segment = clock.findIndex((value, i) => i > 0 && elapsed <= value)
	if (segment < 1) segment = clock.length - 1
	const fraction = (elapsed - clock[segment - 1]) / (clock[segment] - clock[segment - 1])
	const width = xs[segment] - xs[segment - 1], a = width - 50
	const t = (-50 + Math.sqrt(2500 + 4 * a * width * fraction)) / (2 * a)
	return { x: xs[segment - 1] + width * fraction, y: (1 - t) ** 2 * 36 + 2 * (1 - t) * t * (140 - segment * 9) + t ** 2 * (160 - segment * 10) }
}

export function reviewCurvePoints(queue, now = Date.now()) {
	const events = queue.flatMap(item => item.history.filter(time => Number.isFinite(time) && time >= item.joinedAt && time <= now).map((time, index) => ({ item, time, index, day: dayKey(time) })))
	if (!events.length) return []
	events.sort((a, b) => a.time - b.time || a.item.note.id.localeCompare(b.item.note.id) || a.index - b.index)
	// One shared clock keeps different calendar days distinct across notes.
	const origin = Math.min(...queue.map(item => item.joinedAt)), daily = new Map()
	const horizon = Math.max(times.at(-1), events.at(-1).time - origin)
	for (const event of events) daily.set(event.day, (daily.get(event.day) || 0) + 1)
	const columns = Math.max(98, Math.ceil(Math.sqrt(events.length * 875 / 182 * 1.4)))
	const rows = Math.max(21, Math.ceil(events.length * 1.4 / columns))
	const dx = 875 / (columns - 1), dy = 182 / (rows - 1), radius = Math.min(4, (Math.min(dx, dy) - 1) / 2), used = new Set()
	function place(anchor) {
		const col = Math.round((anchor.x - 50) / dx), row = Math.round((anchor.y - 28) / dy)
		for (let ring = 0; ring < Math.max(columns, rows); ring++) {
			let best = null, distance = Infinity
			function consider(x, y) {
				if (x < 0 || x >= columns || y < 0 || y >= rows || used.has(y * columns + x)) return
				const square = (50 + x * dx - anchor.x) ** 2 + (28 + y * dy - anchor.y) ** 2
				if (square < distance) { distance = square; best = { x, y } }
			}
			for (let offset = -ring; offset <= ring; offset++) {
				consider(col + offset, row - ring)
				if (ring) consider(col + offset, row + ring)
				if (Math.abs(offset) < ring) { consider(col - ring, row + offset); consider(col + ring, row + offset) }
			}
			if (best) { used.add(best.y * columns + best.x); return { x: +(50 + best.x * dx).toFixed(2), y: +(28 + best.y * dy).toFixed(2) } }
		}
	}
	return events.map(({ item, time, day }) => {
		let hash = 0; for (const char of item.note.id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
		return { ...place(curvePosition(time - origin, horizon)), r: +radius.toFixed(2), color: hash % 5, noteId: item.note.id, title: item.note.title || '未命名笔记', time, day, dayCount: daily.get(day) }
	})
}
