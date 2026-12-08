import { sampleSurface } from './formulaGraph.js'

const axes = ['x', 'y', 'z']
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)

/** Intersect each mesh triangle with an axis-aligned plane. Never bridge holes. */
export function sliceSurface(template, params, { axis = 'z', offset = 0 } = {}) {
	if (template.mode !== 'surface3d' || !axes.includes(axis) || !Number.isFinite(offset)) throw new Error('剖面参数无效')
	const mesh = sampleSurface(template, params), segments = [], seen = new Set()
	let coincident = 0
	for (const quad of mesh.quads) for (const indices of [[0, 1, 2], [0, 2, 3]]) {
		const triangle = indices.map(index => quad.points[index])
		const epsilon = 1e-9 * Math.max(1, Math.abs(offset), ...triangle.map(point => Math.abs(point[axis])))
		const values = triangle.map(point => point[axis] - offset)
		if (values.every(value => Math.abs(value) <= epsilon)) { coincident++; continue }
		const points = []
		const add = point => { if (!points.some(existing => distance(existing, point) <= epsilon)) points.push({ ...point, [axis]: offset }) }
		for (let index = 0; index < 3; index++) {
			const next = (index + 1) % 3, a = triangle[index], b = triangle[next], da = values[index], db = values[next]
			if (Math.abs(da) <= epsilon) add(a)
			if (da * db < 0 && Math.abs(da) > epsilon && Math.abs(db) > epsilon) {
				const t = da / (da - db)
				add(Object.fromEntries(axes.map(key => [key, a[key] + t * (b[key] - a[key])])))
			}
		}
		if (points.length !== 2 || distance(points[0], points[1]) <= epsilon) continue
		const key = points.map(point => axes.map(key => point[key].toFixed(7)).join(',')).sort().join('|')
		if (!seen.has(key)) { seen.add(key); segments.push(points) }
	}
	return { axis, offset, axes: axes.filter(key => key !== axis), segments, coincident, length: segments.reduce((sum, points) => sum + distance(...points), 0) }
}

export function buildSectionGraph(section, { accent = '#4a72ca', dark = false } = {}) {
	const color = /^#[0-9a-f]{6}$/i.test(accent) ? accent : '#4a72ca'
	const [horizontal, vertical] = section.axes, points = section.segments.flat()
	const xs = points.map(point => point[horizontal]), ys = points.map(point => point[vertical])
	let left = xs.reduce((min, value) => Math.min(min, value), Infinity), right = xs.reduce((max, value) => Math.max(max, value), -Infinity)
	let bottom = ys.reduce((min, value) => Math.min(min, value), Infinity), top = ys.reduce((max, value) => Math.max(max, value), -Infinity)
	if (!points.length) { left = bottom = -1; right = top = 1 }
	const centerX = (left + right) / 2, centerY = (bottom + top) / 2
	const scale = Math.max((right - left) / 460, (top - bottom) / 220, 1e-4) * 1.12
	const map = point => ({ x: 280 + (point[horizontal] - centerX) / scale, y: 140 - (point[vertical] - centerY) / scale })
	const zero = map({ [horizontal]: 0, [vertical]: 0 })
	const path = section.segments.map(pair => pair.map((point, index) => { const p = map(point); return `${index ? 'L' : 'M'} ${p.x.toFixed(2)} ${p.y.toFixed(2)}` }).join(' ')).join(' ')
	const text = dark ? '#c7c4ce' : '#6e6e75'
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 560 300"><defs><clipPath id="section"><rect x="40" y="20" width="480" height="240"/></clipPath></defs><g clip-path="url(#section)"><path d="M 40 ${zero.y} H 520 M ${zero.x} 20 V 260" fill="none" stroke="${text}" stroke-opacity=".3"/><path d="${path}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round"/></g><g fill="${text}" font-family="sans-serif" font-size="12"><text x="520" y="284">${horizontal}</text><text x="20" y="24">${vertical}</text><text x="40" y="284">${section.axis} = ${Number(section.offset.toFixed(3))}</text></g></svg>`
	return { svg, dataUri: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg), bounds: { left, right, bottom, top } }
}
