import { REVIEW_INTERVALS } from './reviewSchedule.js'
const xs = [50, 160, 282, 410, 545, 686, 830, 925], times = [0, ...REVIEW_INTERVALS]

export function reviewCurvePoints(queue, now = Date.now()) {
	const used = new Map(), points = []
	for (const item of queue) for (const time of item.history) {
		if (time < item.joinedAt || time > now) continue
		const elapsed = Math.min(times.at(-1), time - item.joinedAt)
		let segment = times.findIndex((value, i) => i > 0 && elapsed <= value)
		if (segment < 1) segment = times.length - 1
		const fraction = (elapsed - times[segment - 1]) / (times[segment] - times[segment - 1])
		const x = xs[segment - 1] + (xs[segment] - xs[segment - 1]) * fraction
		// Sample the same quadratic used by the illustrated review curve.
		const width = xs[segment] - xs[segment - 1], controlX = 25
		const a = width - 2 * controlX, b = 2 * controlX
		const t = (-b + Math.sqrt(b * b + 4 * a * width * fraction)) / (2 * a)
		const y = (1 - t) ** 2 * 36 + 2 * (1 - t) * t * (140 - segment * 9) + t ** 2 * (160 - segment * 10)
		const bucket = Math.round(x / 8), overlap = used.get(bucket) || 0
		used.set(bucket, overlap + 1)
		const jitter = overlap ? (overlap % 2 ? 1 : -1) * Math.min(24, Math.ceil(overlap / 2) * 5) : 0
		let hash = 0; for (const char of item.note.id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
		points.push({ x: Math.round(x * 100) / 100, y: Math.round(Math.max(28, Math.min(210, y + jitter)) * 100) / 100, color: hash % 5, title: item.note.title || '未命名笔记', time })
	}
	return points
}
