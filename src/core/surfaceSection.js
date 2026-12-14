import { sampleSurface } from './formulaGraph.js'
import { lightFormulaColor } from './formulaShading.js'

const axes = ['x', 'y', 'z']
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)

// Join mesh edges without connecting separate components or closing open cuts.
function sectionContours(segments) {
	const key = point => axes.map(axis => Math.round(point[axis] * 1e7)).join(',')
	const vertices = new Map(), edges = segments.map(pair => pair.map(key)), adjacent = new Map()
	segments.forEach((pair, index) => pair.forEach(point => {
		const id = key(point)
		vertices.set(id, point)
		if (!adjacent.has(id)) adjacent.set(id, [])
		adjacent.get(id).push(index)
	}))
	const used = new Set(), contours = []
	const walk = (start, edge) => {
		const points = [vertices.get(start)]
		let current = start, next = edge
		while (next !== undefined && !used.has(next)) {
			used.add(next)
			current = edges[next].find(id => id !== current)
			if (!current) break
			points.push(vertices.get(current))
			if (current === start || adjacent.get(current).length !== 2) break
			next = adjacent.get(current).find(index => !used.has(index))
		}
		contours.push({ points, closed: current === start && points.length > 3 })
	}
	for (const [id, connected] of adjacent) if (connected.length !== 2) for (const edge of connected) if (!used.has(edge)) walk(id, edge)
	edges.forEach((pair, index) => { if (!used.has(index)) walk(pair[0], index) })
	return contours
}

/** Intersect each mesh triangle with an axis-aligned plane. Never bridge holes. */
export function sliceSurface(template, params, { axis = 'z', offset = 0, mesh } = {}) {
	if (template.mode !== 'surface3d' || !axes.includes(axis) || !Number.isFinite(offset)) throw new Error('剖面参数无效')
	mesh ||= sampleSurface(template, params)
	const segments = [], seen = new Set()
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
	const bounds = Object.fromEntries(axes.map(axis => {
		let min = Infinity, max = -Infinity
		for (const point of mesh.vertices) { min = Math.min(min, point[axis]); max = Math.max(max, point[axis]) }
		return [axis, Number.isFinite(min) && Number.isFinite(max) ? [min, max] : [-1, 1]]
	}))
	return { axis, offset, axes: axes.filter(key => key !== axis), segments, contours: sectionContours(segments), bounds, coincident, length: segments.reduce((sum, points) => sum + distance(...points), 0) }
}

export function buildSectionGraph(section, { accent = '#4a72ca', dark = false, viewport } = {}) {
	const height = Math.max(180, Math.min(1600, Number(viewport?.height) || 300))
	const color = /^#[0-9a-f]{6}$/i.test(accent) ? accent : '#4a72ca'
	const [horizontal, vertical] = section.axes, points = section.segments.flat()
	const xs = points.map(point => point[horizontal]), ys = points.map(point => point[vertical])
	let left = xs.reduce((min, value) => Math.min(min, value), Infinity), right = xs.reduce((max, value) => Math.max(max, value), -Infinity)
	let bottom = ys.reduce((min, value) => Math.min(min, value), Infinity), top = ys.reduce((max, value) => Math.max(max, value), -Infinity)
	if (!points.length) { left = bottom = -1; right = top = 1 }
	// Keep the same world scale throughout a sweep. A shrinking circle must not
	// be enlarged back to the viewport after every frame.
	if (section.bounds?.[horizontal]?.every(Number.isFinite) && section.bounds?.[vertical]?.every(Number.isFinite)) {
		left = section.bounds[horizontal][0]; right = section.bounds[horizontal][1]
		bottom = section.bounds[vertical][0]; top = section.bounds[vertical][1]
	}
	const centerX = (left + right) / 2, centerY = (bottom + top) / 2
	const scale = Math.max((right - left) / 460, (top - bottom) / (height - 80), 1e-4) * 1.12
	const map = point => ({ x: 280 + (point[horizontal] - centerX) / scale, y: height / 2 - 10 - (point[vertical] - centerY) / scale })
	const zero = map({ [horizontal]: 0, [vertical]: 0 })
	const path = section.segments.map(pair => pair.map((point, index) => { const p = map(point); return `${index ? 'L' : 'M'} ${p.x.toFixed(2)} ${p.y.toFixed(2)}` }).join(' ')).join(' ')
	const text = dark ? '#c7c4ce' : '#6e6e75'
	const fill = (section.contours || []).filter(contour => contour.closed).map(contour => contour.points.map((point, index) => { const p = map(point); return `${index ? 'L' : 'M'} ${p.x.toFixed(2)} ${p.y.toFixed(2)}` }).join(' ') + ' Z').join(' ')
	const svg = `<svg font-family="Sohne, sans-serif" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 560 ${height}"><defs><clipPath id="section"><rect x="40" y="20" width="480" height="${height - 60}"/></clipPath></defs><g clip-path="url(#section)"><path d="M 40 ${zero.y} H 520 M ${zero.x} 20 V ${height - 40}" fill="none" stroke="${text}" stroke-opacity=".3"/>${fill ? `<path class="section-area" d="${fill}" fill="${lightFormulaColor(color)}" fill-opacity=".12" fill-rule="evenodd"/>` : ''}<path d="${path}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linecap="round"/></g><g fill="${text}" font-family="Sohne, sans-serif" font-size="12"><text x="520" y="${height - 16}">${horizontal}</text><text x="20" y="24">${vertical}</text><text x="40" y="${height - 16}">${section.axis} = ${Number(section.offset.toFixed(3))}</text></g></svg>`
	return { svg, dataUri: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg), bounds: { left, right, bottom, top } }
}
