import { compileExpression } from './formulaEngine.js'
import { buildFormulaShading, lightFormulaColor } from './formulaShading.js'
import { complexAnalysis } from './complexAnalysis.js'

const compiled = new Map()
const finite = value => Number.isFinite(Number(value))
const round = value => Number(value.toFixed(2))
const xml = value => String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[ch]))

function expression(source) {
	if (!compiled.has(source)) {
		if (compiled.size > 240) compiled.clear()
		compiled.set(source, compileExpression(source))
	}
	return compiled.get(source)
}

function range(pair, fallback) {
	return Array.isArray(pair) && pair.length === 2 && pair.every(finite) && Number(pair[1]) > Number(pair[0]) && Number.isFinite(Number(pair[1]) - Number(pair[0]))
		? pair.map(Number) : fallback
}

export function formulaWindow(template, override = {}, viewport = { width: 560, height: 300 }) {
	const window = {
		x: range(override.x || template.window?.x, [-6, 6]),
		y: range(override.y || template.window?.y, [-6, 6]),
		t: range(override.t || template.window?.t, [0, 2 * Math.PI])
	}
	// Geometric curves must use equal pixels per unit; otherwise a circle turns
	// into an ellipse solely because the SVG plot is wider than it is tall.
	if (template.mode === 'parametric' || template.mode === 'polar' || template.equalAspect) {
		const ratio = (viewport.width - 72) / (viewport.height - 58)
		const xSpan = window.x[1] - window.x[0], ySpan = window.y[1] - window.y[0]
		if (xSpan / ySpan < ratio) {
			const center = (window.x[0] + window.x[1]) / 2
			window.x = [center - ySpan * ratio / 2, center + ySpan * ratio / 2]
		} else {
			const center = (window.y[0] + window.y[1]) / 2
			window.y = [center - xSpan / ratio / 2, center + xSpan / ratio / 2]
		}
	}
	return window
}

/** Central differences with two step sizes; discard unstable values and corner points. */
export function numericalFormulaDerivative(sourceOrCompiled, input, params = {}, step = 1e-4) {
	const compiledExpression = typeof sourceOrCompiled === 'string' ? expression(sourceOrCompiled) : sourceOrCompiled
	const h = Math.max(1e-7, Math.abs(step))
	const value = x => compiledExpression.evaluate({ ...params, x, t: x, theta: x })
	const center = value(input), lower = value(input - h), upper = value(input + h)
	const halfLower = value(input - h / 2), halfUpper = value(input + h / 2)
	if (![center, lower, upper, halfLower, halfUpper].every(Number.isFinite)) return NaN
	const left = (center - lower) / h, right = (upper - center) / h
	const coarse = (upper - lower) / (2 * h), fine = (halfUpper - halfLower) / h
	if (Math.abs(left - right) > 0.03 * Math.max(1, Math.abs(left), Math.abs(right))) return NaN
	if (Math.abs(coarse - fine) > 0.03 * Math.max(1, Math.abs(coarse), Math.abs(fine))) return NaN
	return Number.isFinite(fine) ? fine : NaN
}

/** Zoom around a fractional anchor; window state is a viewing preference, not note content. */
export function zoomFormulaWindow(current, factor, anchor = { x: 0.5, y: 0.5 }) {
	const normalized = formulaWindow({ window: current })
	const amount = Math.min(4, Math.max(0.25, Number(factor) || 1))
	const result = { ...normalized }
	const spans = ['x', 'y'].map(axis => normalized[axis][1] - normalized[axis][0])
	const minimum = Math.max(...spans.map(span => 0.001 / span))
	const maximum = Math.min(...spans.map(span => 10000 / span))
	const scale = Math.min(maximum, Math.max(minimum, amount))
	for (const axis of ['x', 'y']) {
		const coordinate = Number(anchor[axis])
		const point = Number.isFinite(coordinate) ? Math.min(1, Math.max(0, coordinate)) : 0.5
		const span = normalized[axis][1] - normalized[axis][0]
		const nextSpan = span * scale
		const fixed = normalized[axis][0] + span * point
		result[axis] = [fixed - nextSpan * point, fixed + nextSpan * (1 - point)]
	}
	return result
}

export function panFormulaWindow(current, delta = {}) {
	const normalized = formulaWindow({ window: current })
	const result = { ...normalized }
	for (const axis of ['x', 'y']) {
		const offset = Number.isFinite(delta[axis]) ? delta[axis] * (normalized[axis][1] - normalized[axis][0]) : 0
		const center = (normalized[axis][0] + normalized[axis][1]) / 2
		const shift = Math.min(1e6 - center, Math.max(-1e6 - center, offset))
		result[axis] = normalized[axis].map(value => value + shift)
	}
	return result
}

// 二维卡片允许放大/平移，但画布本身不是无限的：最多 5 倍默认跨度，
// 视野中心最多离开默认中心 1.5 倍默认跨度。等比例图形两条轴同倍缩放。
export const GRAPH_WINDOW_MAX_FACTOR = 5
export const GRAPH_WINDOW_PAN_FACTOR = 1.5

export function limitFormulaWindow(current, base) {
	const normalized = formulaWindow({ window: current })
	const reference = base && base.window ? formulaWindow(base) : formulaWindow({ window: base })
	const result = { ...normalized }
	const spanOf = window => ['x', 'y'].map(axis => window[axis][1] - window[axis][0])
	const currentSpans = spanOf(normalized)
	const baseSpans = spanOf(reference)
	if (!currentSpans.every(Number.isFinite) || !baseSpans.every(Number.isFinite) || baseSpans.some(span => span <= 0)) return normalized
	const equalAspect = Math.abs(currentSpans[0] / currentSpans[1] - baseSpans[0] / baseSpans[1]) < 1e-9
	let sharedScale = 1
	for (const index of [0, 1]) {
		const maxSpan = baseSpans[index] * GRAPH_WINDOW_MAX_FACTOR
		if (currentSpans[index] > maxSpan) sharedScale = Math.min(sharedScale, maxSpan / currentSpans[index])
	}
	for (const [index, axis] of ['x', 'y'].entries()) {
		const scale = equalAspect ? sharedScale : Math.min(1, baseSpans[index] * GRAPH_WINDOW_MAX_FACTOR / currentSpans[index])
		const span = currentSpans[index] * scale
		const center = (normalized[axis][0] + normalized[axis][1]) / 2
		const baseCenter = (reference[axis][0] + reference[axis][1]) / 2
		const maxOffset = baseSpans[index] * GRAPH_WINDOW_PAN_FACTOR
		const nextCenter = Math.min(baseCenter + maxOffset, Math.max(baseCenter - maxOffset, center))
		result[axis] = [nextCenter - span / 2, nextCenter + span / 2]
	}
	result.t = normalized.t
	return result
}

/** Sample each curve separately; invalid values stay null and never join across a pole. */
export function sampleFormula(template, params = {}, options = {}) {
	const window = formulaWindow(template, options.window, options.viewport)
	const samples = Math.floor(Math.min(480, Math.max(64, Number(options.samples) || Number(template.samplesHint) || 240)))
	const curves = [{ fx: template.fx, fy: template.fy, label: template.name }, ...(template.compare || [])]
	if (options.derivative && (!template.mode || template.mode === 'cartesian')) {
		curves.push({ fx: template.fx, derivative: true, dashed: true, label: '数值导数 f′（差分）' })
	}
	return curves.map(curve => {
		const fx = expression(curve.fx)
		const fy = template.mode === 'parametric' ? expression(curve.fy || template.fy) : null
		const domain = template.mode === 'cartesian' || !template.mode ? window.x : window.t
		const points = []
		for (let index = 0; index <= samples; index += 1) {
			const input = domain[0] + (domain[1] - domain[0]) * index / samples
			const scope = { ...params, x: input, t: input, theta: input }
			let x = input
			let y = curve.derivative ? numericalFormulaDerivative(fx, input, params, Math.max(1, Math.abs(input), window.x[1] - window.x[0]) * 1e-5) : fx.evaluate(scope)
			if (template.mode === 'parametric') { x = y; y = fy.evaluate(scope) }
			if (template.mode === 'polar') { x = y * Math.cos(input); y *= Math.sin(input) }
			// The integer power card explicitly excludes 0^0 as well as negative powers at zero.
			if (template.id === 'power' && Number(params.n) <= 0 && Math.abs(input) < 1e-12) y = NaN
			points.push(Number.isFinite(x) && Number.isFinite(y) ? { x, y, input } : null)
		}
		return { ...curve, points, window }
	})
}

/** Liang–Barsky clips each segment to the plotting rectangle. */
export function clipFormulaSegment(first, second, window) {
	let lower = 0
	let upper = 1
	const dx = second.x - first.x
	const dy = second.y - first.y
	if (![first.x, first.y, second.x, second.y, dx, dy].every(Number.isFinite)) return null
	const p = [-dx, dx, -dy, dy]
	const q = [first.x - window.x[0], window.x[1] - first.x, first.y - window.y[0], window.y[1] - first.y]
	for (let side = 0; side < 4; side += 1) {
		if (p[side] === 0) { if (q[side] < 0) return null; continue }
		const ratio = q[side] / p[side]
		if (p[side] < 0) lower = Math.max(lower, ratio)
		else upper = Math.min(upper, ratio)
		if (lower > upper) return null
	}
	return [{ x: first.x + lower * dx, y: first.y + lower * dy }, { x: first.x + upper * dx, y: first.y + upper * dy }]
}

function tickValues([min, max]) {
	const raw = (max - min) / 5
	const magnitude = 10 ** Math.floor(Math.log10(raw))
	const step = [1, 2, 5, 10].map(value => value * magnitude).find(value => value >= raw)
	const values = []
	for (let value = Math.ceil(min / step) * step; value <= max + step * 1e-6 && values.length < 14; value += step) {
		values.push(Math.abs(value) < step * 1e-8 ? 0 : Number(value.toPrecision(6)))
	}
	return values
}

export function buildFormulaGraph(template, params = {}, options = {}) {
	if (template.mode === 'surface3d') return buildSurfaceGraph(template, params, options)
	if (template.complexPlane) return buildComplexGraph(template, params, options)
	const curves = sampleFormula(template, params, options)
	const window = curves[0].window
	const { width, height } = graphViewport(options)
	const left = 52, right = 20, top = 20, bottom = 38
	const plotWidth = width - left - right
	const plotHeight = height - top - bottom
	const mapX = value => left + (value - window.x[0]) / (window.x[1] - window.x[0]) * plotWidth
	const mapY = value => top + (window.y[1] - value) / (window.y[1] - window.y[0]) * plotHeight
	const text = options.dark ? '#b4b0c0' : '#73737e'
	const grid = options.dark ? '#393340' : '#e2e2e5'
	const axis = options.dark ? '#776a86' : '#aaaab4'
	const accent = /^#[\da-fA-F]{3,8}$/.test(options.accent || '') ? options.accent : options.dark ? '#a7c0ff' : '#4a72ca'
	let gridSvg = ''
	for (const value of tickValues(window.x)) {
		const x = mapX(value)
		gridSvg += `<line x1="${x}" x2="${x}" y1="${top}" y2="${height - bottom}" stroke="${value === 0 ? axis : grid}"/><text x="${x}" y="${height - 15}" text-anchor="middle" fill="${text}" font-size="11">${value}</text>`
	}
	for (const value of tickValues(window.y)) {
		const y = mapY(value)
		gridSvg += `<line x1="${left}" x2="${width - right}" y1="${y}" y2="${y}" stroke="${value === 0 ? axis : grid}"/><text x="${left - 9}" y="${y + 4}" text-anchor="end" fill="${text}" font-size="11">${value}</text>`
	}
	const paths = curves.map(curve => {
		let path = ''
		let last = ''
		for (let index = 1; index < curve.points.length; index += 1) {
			const first = curve.points[index - 1], second = curve.points[index]
			if (!first || !second) { last = ''; continue }
			// A pole between two samples may be finite at both endpoints. Do not bridge
			// an off-screen jump across both y bounds (e.g. tan or 1/(x-h)).
			if ((!template.mode || template.mode === 'cartesian') &&
				Math.min(first.y, second.y) < window.y[0] && Math.max(first.y, second.y) > window.y[1]) {
				last = ''; continue
			}
			const segment = clipFormulaSegment(first, second, window)
			if (!segment) { last = ''; continue }
			const a = `${round(mapX(segment[0].x))},${round(mapY(segment[0].y))}`
			const b = `${round(mapX(segment[1].x))},${round(mapY(segment[1].y))}`
			path += `${last === a ? '' : ` M ${a}`} L ${b}`
			last = b
		}
		return { ...curve, path: path.trim() }
	})
	const curveSvg = paths.map((curve, index) => `<path d="${curve.path}" fill="none" stroke="${curve.derivative ? options.dark ? '#8dd8b3' : '#21845b' : index === 0 ? accent : options.dark ? '#ce9edc' : '#b669a5'}" stroke-width="${index === 0 ? '2.3' : '1.7'}"${curve.dashed ? ' stroke-dasharray="6 4"' : ''} stroke-linecap="round" stroke-linejoin="round"/>`).join('')
	const shading = buildFormulaShading(template, params, curves, window, { ...options, mapX, mapY, accent })
	let focus = null, focusSvg = ''
	if (template.complexPlane && template.focus) {
		const point = { x: expression(template.focus.fx).evaluate(params), y: expression(template.focus.fy).evaluate(params) }
		if ([point.x, point.y].every(Number.isFinite)) {
			focus = point
			if (point.x >= window.x[0] && point.x <= window.x[1] && point.y >= window.y[0] && point.y <= window.y[1]) focusSvg = `<circle class="complex-focus" cx="${round(mapX(point.x))}" cy="${round(mapY(point.y))}" r="4.5" fill="${accent}"/>`
		}
	}
	const svg = `<svg font-family="Sohne, sans-serif" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${xml(template.name)}曲线"><g font-family="Sohne, sans-serif">${gridSvg}</g>${shading.svg}${curveSvg}${focusSvg}<text x="${width - right}" y="${height - 1}" text-anchor="end" fill="${text}" font-size="10">${template.complexPlane ? 'Re(w)' : template.id === 'shm' ? 't (s)' : template.mode === 'cartesian' || !template.mode ? 'x' : 'x(t)'}</text>${template.complexPlane ? `<text x="4" y="12" fill="${text}" font-size="10">Im(w)</text>` : ''}</svg>`
	return { svg, dataUri: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, paths, window, focus, shading, viewport: { width, height } }
}

function graphViewport(options = {}) {
	return { width: 560, height: Math.round(Math.max(180, Math.min(1600, Number(options.viewport?.height) || 300))) }
}

// A fixed isometric camera keeps the projection deterministic and dependency-free.
// Screen x grows right, screen y grows down; larger depth is closer to the viewer.
const SURFACE_LIMIT = 1e6
// True isometric defaults (45° azimuth, 35.264° elevation) reproduce the original
// projection up to a uniform scale, so existing cards look unchanged.
export const SURFACE_DEFAULT_VIEW = Object.freeze({ azimuth: Math.PI / 4, elevation: Math.atan(1 / Math.SQRT2) })
export const SURFACE_MAX_ELEVATION = 1.35

function surfaceCamera(options = {}) {
	const azimuth = Number.isFinite(Number(options.view?.azimuth)) ? Number(options.view.azimuth) : SURFACE_DEFAULT_VIEW.azimuth
	const elevation = Number.isFinite(Number(options.view?.elevation)) ? Math.min(SURFACE_MAX_ELEVATION, Math.max(-SURFACE_MAX_ELEVATION, Number(options.view.elevation))) : SURFACE_DEFAULT_VIEW.elevation
	return {
		azimuth, elevation,
		cosAz: Math.cos(azimuth), sinAz: Math.sin(azimuth),
		cosEl: Math.cos(elevation), sinEl: Math.sin(elevation)
	}
}

function surfacePoint(x, y, z) {
	return [x, y, z].every(value => Number.isFinite(value) && Math.abs(value) <= SURFACE_LIMIT) ? { x, y, z } : null
}

function surfaceAxisScale(options = {}) {
	const read = key => Number.isFinite(Number(options.axisScale?.[key])) ? Math.min(4, Math.max(0.25, Number(options.axisScale[key]))) : 1
	return { x: read('x'), y: read('y'), z: read('z') }
}

function surfaceProject(point, camera) {
	return {
		x: point.x * camera.sinAz - point.y * camera.cosAz,
		y: point.x * camera.cosAz * camera.sinEl + point.y * camera.sinAz * camera.sinEl - point.z * camera.cosEl,
		depth: point.x * camera.cosAz * camera.cosEl + point.y * camera.sinAz * camera.cosEl + point.z * camera.sinEl
	}
}

function surfaceNormal(points) {
	const [first, second, , fourth] = points
	const ux = second.x - first.x, uy = second.y - first.y, uz = second.z - first.z
	const vx = fourth.x - first.x, vy = fourth.y - first.y, vz = fourth.z - first.z
	return { x: uy * vz - uz * vy, y: uz * vx - ux * vz, z: ux * vy - uy * vx }
}

function meshBounds(mesh) {
	return Object.fromEntries(['x', 'y', 'z'].map(axis => {
		const values = mesh.vertices.map(point => point[axis])
		return [axis, [Math.min(...values), Math.max(...values)]]
	}))
}

/**
 * Sample a 3D mesh. Height fields use z = f(x, y); parametric surfaces use
 * (x, y, z)(u, v). Invalid vertices stay null so quads never bridge a hole.
 */
export function sampleSurface(template, params = {}, options = {}) {
	const limit = options.extended ? SURFACE_LIMIT : Number.isFinite(Number(template.zLimit)) ? Math.abs(Number(template.zLimit)) : 12
	const entries = Array.isArray(template.surfaces) && template.surfaces.length ? template.surfaces : [template]
	const height = template.surface === 'height'
	const vertices = []
	const quads = []
	for (const entry of entries) {
		let columns, rows, sample
		if (height) {
			const box = options.box || template.sampleWindow || template.window || { x: [-3, 3], y: [-3, 3] }
			columns = rows = Math.floor(Math.min(options.extended ? 64 : 36, Math.max(6, Number(options.samples?.n || template.samples?.n) || 22)))
			const fz = expression(template.fz)
			sample = (column, row) => {
				const coordinate = (axis, fraction) => {
					const position = options.extended ? (1 + Math.sinh((fraction * 2 - 1) * 2.5) / Math.sinh(2.5)) / 2 : fraction
					return box[axis][0] + (box[axis][1] - box[axis][0]) * position
				}
				const x = coordinate('x', column / columns), y = coordinate('y', row / rows)
				const z = fz.evaluate({ ...params, x, y })
				return Number.isFinite(z) && Math.abs(z) <= limit ? surfacePoint(x, y, z) : null
			}
		} else {
			const original = entry.domain || template.domain || { u: [0, 2 * Math.PI], v: [0, Math.PI] }
			const domain = options.domain ? options.domain(original) : original
			columns = Math.floor(Math.min(options.extended ? 80 : 48, Math.max(8, Number(options.samples?.u || template.samples?.u) || 36)))
			rows = Math.floor(Math.min(options.extended ? 96 : 32, Math.max(6, Number(options.samples?.v || template.samples?.v) || 18)))
			const fx = expression(entry.fx)
			const fy = expression(entry.fy || entry.fx)
			const fz = expression(entry.fz)
			sample = (column, row) => {
				const u = domain.u[0] + (domain.u[1] - domain.u[0]) * column / columns
				const v = domain.v[0] + (domain.v[1] - domain.v[0]) * row / rows
				const scope = { ...params, u, v }
				return surfacePoint(fx.evaluate(scope), fy.evaluate(scope), fz.evaluate(scope))
			}
		}
		const points = []
		for (let column = 0; column <= columns; column += 1) {
			const line = []
			for (let row = 0; row <= rows; row += 1) {
				const point = sample(column, row)
				line.push(point)
				if (point) vertices.push(point)
			}
			points.push(line)
		}
		for (let column = 0; column < columns; column += 1) {
			for (let row = 0; row < rows; row += 1) {
				const first = points[column][row], second = points[column + 1][row]
				const third = points[column + 1][row + 1], fourth = points[column][row + 1]
				if (first && second && third && fourth) quads.push({ points: [first, second, third, fourth], entry })
			}
		}
	}
	return { vertices, quads, height, entries }
}

// Fit the reference patch once. Extending the sampled domain must never refit the
// entire surface back into a small box, otherwise zooming out exposes its edges.
function surfaceFrame(template, reference, options = {}) {
	const { width, height } = graphViewport(options)
	const view = formulaWindow(template, options.window, { width, height }), base = formulaWindow(template, {}, { width, height })
	const camera = surfaceCamera(options), axisScale = surfaceAxisScale(options)
	const scaledPoint = p => ({ x: p.x * axisScale.x, y: p.y * axisScale.y, z: p.z * axisScale.z })
	const projected = reference.vertices.map(p => surfaceProject(scaledPoint(p), camera))
	const minX = Math.min(...projected.map(p => p.x)), maxX = Math.max(...projected.map(p => p.x))
	const minY = Math.min(...projected.map(p => p.y)), maxY = Math.max(...projected.map(p => p.y))
	const zoom = (base.x[1] - base.x[0]) / Math.max(1e-9, view.x[1] - view.x[0])
	const scale = Math.min(508 / Math.max(1e-6, maxX - minX), (height - 40) / Math.max(1e-6, maxY - minY)) * 0.92 * zoom
	const shiftX = -(view.x[0] + view.x[1] - base.x[0] - base.x[1]) / 2 / (view.x[1] - view.x[0]) * 488
	const shiftY = (view.y[0] + view.y[1] - base.y[0] - base.y[1]) / 2 / (view.y[1] - view.y[0]) * (height - 58)
	const originX = 280 + shiftX, originY = height / 2 + 4 + shiftY
	const referenceX = (minX + maxX) / 2, referenceY = (minY + maxY) / 2
	const map = p => { const q = surfaceProject(scaledPoint(p), camera); return { x: originX + (q.x - referenceX) * scale, y: originY + (q.y - referenceY) * scale, depth: q.depth } }
	// Orthographic inverse on any coordinate plane. An edge-on plane has zero
	// screen area, so no filled polygon is emitted at that exact orientation.
	const planeCorners = (axis, offset, margin = 40) => {
		const other = ['x', 'y', 'z'].filter(key => key !== axis)
		const basis = Object.fromEntries(['x', 'y', 'z'].map(key => [key, surfaceProject(scaledPoint({ x: 0, y: 0, z: 0, [key]: 1 }), camera)]))
		const a = basis[other[0]], b = basis[other[1]], fixed = basis[axis], determinant = a.x * b.y - b.x * a.y
		if (Math.abs(determinant) < 1e-5) return []
		return [[-margin, -margin], [width + margin, -margin], [width + margin, height + margin], [-margin, height + margin]].map(([sx, sy]) => {
			const x = (sx - originX) / scale + referenceX - fixed.x * offset, y = (sy - originY) / scale + referenceY - fixed.y * offset
			return { [axis]: offset, [other[0]]: (x * b.y - b.x * y) / determinant, [other[1]]: (a.x * y - x * a.y) / determinant }
		})
	}
	return { view, camera, axisScale, scaledPoint, scale, shiftX, shiftY, map, planeCorners, width, height }
}

/** View-dependent 3D sampling; the default mathematical sampler stays stable. */
export function createSurfaceScene(template, params = {}, options = {}) {
	const reference = options.surfaceMesh || sampleSurface(template, params)
	if (!reference.vertices.length) return { reference, mesh: reference, frame: null, extended: false }
	const frame = surfaceFrame(template, reference, options)
	if (template.surface !== 'height' && !template.extend) return { reference, mesh: reference, frame, extended: false }
	const { scale, map, planeCorners } = frame
	const origin = map({ x: 0, y: 0, z: 0 })
	const radius = Math.max(1, (Math.hypot(frame.width, frame.height) + Math.hypot(origin.x - 280, origin.y - frame.height / 2)) / scale)
	let mesh
	if (template.surface === 'height') {
		// Inverting the domain plane accounts for panning and near-horizontal views.
		// Keep a symmetric margin too: a saddle can project from either side of z=0.
		const corners = planeCorners('z', 0, 160), box = {}
		for (const axis of ['x', 'y']) {
			const values = corners.map(p => p[axis]), extent = Math.min(1e4, radius * 0.85)
			box[axis] = [Math.max(-1e4, Math.min(-extent, ...values)), Math.min(1e4, Math.max(extent, ...values))]
		}
		mesh = sampleSurface(template, params, { extended: true, box, samples: { n: 64 } })
	} else {
		const referenceRadius = Math.max(1, ...reference.vertices.map(p => Math.hypot(p.x, p.y, p.z)))
		const factor = Math.max(1, radius * 1.8 / referenceRadius)
		const domain = original => Object.fromEntries(['u', 'v'].map(key => {
			const pair = original[key], kind = template.extend[key]
			if (!kind) return [key, pair]
			const magnitude = Math.max(Math.abs(pair[0]), Math.abs(pair[1]))
			const end = kind === 'hyperbolic' ? Math.min(13, Math.acosh(Math.cosh(magnitude) * factor)) : kind === 'cubic' ? magnitude * Math.cbrt(factor) : magnitude * factor
			if (kind === 'symmetric') return [key, [-end, end]]
			return [key, [pair[0] >= 0 ? pair[0] : -end, pair[1] <= 0 ? pair[1] : end]]
		}))
		mesh = sampleSurface(template, params, { extended: true, domain, samples: { u: 64, v: 96 } })
	}
	return { reference, mesh, frame, extended: true }
}

/** Project the mesh, cull back faces and draw depth-sorted translucent wireframes. */
export function buildSurfaceGraph(template, params = {}, options = {}) {
	const { width, height } = graphViewport(options)
	const text = options.dark ? '#b4b0c0' : '#73737e'
	const gridColor = options.dark ? '#393340' : '#e2e2e5'
	const axis = options.dark ? '#776a86' : '#aaaab4'
	const accent = /^#[\da-fA-F]{3,8}$/.test(options.accent || '') ? options.accent : options.dark ? '#a7c0ff' : '#4a72ca'
	const scene = options.surfaceScene || createSurfaceScene(template, params, options)
	const sampled = scene.mesh
	const view = formulaWindow(template, options.window), axisScale = surfaceAxisScale(options)
	const label = xml(template.name)
	if (!sampled.vertices.length) {
		const svg = `<svg font-family="Sohne, sans-serif" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${label}立体曲面"><text x="${width / 2}" y="${height / 2}" text-anchor="middle" fill="${text}" font-size="12">当前参数下没有可见曲面</text></svg>`
		return { svg, dataUri: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, paths: [], window: view, mode: 'surface3d', quads: 0, sampledQuads: 0, offset: { x: 0, y: 0 }, axes: {}, axisScale }
	}
	const { camera, scaledPoint, map, shiftX, shiftY, planeCorners } = scene.frame
	const extents = sampled.vertices.reduce((maximum, point) => ({
		x: Math.max(maximum.x, Math.abs(point.x)),
		y: Math.max(maximum.y, Math.abs(point.y)),
		z: Math.max(maximum.z, Math.abs(point.z))
	}), { x: 1, y: 1, z: 1 })
	const axisLengths = { x: Math.max(1, extents.x) * 1.08, y: Math.max(1, extents.y) * 1.08, z: Math.max(1, extents.z) * 1.08 }
	const axisScreens = {
		x: { a: map({ x: -axisLengths.x, y: 0, z: 0 }), b: map({ x: axisLengths.x, y: 0, z: 0 }) },
		y: { a: map({ x: 0, y: -axisLengths.y, z: 0 }), b: map({ x: 0, y: axisLengths.y, z: 0 }) },
		z: { a: map({ x: 0, y: 0, z: -axisLengths.z }), b: map({ x: 0, y: 0, z: axisLengths.z }) }
	}
	const mapLine = (from, to) => {
		const first = map(from), second = map(to)
		return `<line x1="${round(first.x)}" y1="${round(first.y)}" x2="${round(second.x)}" y2="${round(second.y)}"/>`
	}
	// A 3D reference grid that keeps covering the viewport as the camera pans or
	// zooms, instead of ending at the sampled box. Height fields keep the z = 0
	// domain plane; parametric surfaces get a faint floor at their lowest point.
	let ground = ''
	if (template.showGrid !== false) {
		const gridZ = sampled.height
			? Number.isFinite(Number(template.baseZ)) ? Number(template.baseZ) : 0
			: sampled.vertices.reduce((minimum, point) => Math.min(minimum, point.z), Infinity)
		const corners = planeCorners('z', gridZ, 80)
		const xs = corners.map(p => p.x), ys = corners.map(p => p.y)
		const centerX = xs.length ? (Math.min(...xs) + Math.max(...xs)) / 2 : 0
		const centerY = ys.length ? (Math.min(...ys) + Math.max(...ys)) / 2 : 0
		const spanX = xs.length ? Math.max(...xs) - Math.min(...xs) : extents.x * 8
		const spanY = ys.length ? Math.max(...ys) - Math.min(...ys) : extents.y * 8
		const niceStep = span => {
			const raw = Math.max(1e-6, span / 5)
			const magnitude = 10 ** Math.floor(Math.log10(raw))
			return [1, 2, 5, 10].map(value => value * magnitude).find(value => value >= raw) || raw
		}
		const stepX = niceStep(spanX), stepY = niceStep(spanY)
		const range = Math.max(spanX, spanY) * 6 + Math.max(extents.x, extents.y) * 2 + 4
		const startX = Math.ceil((centerX - range) / stepX) * stepX
		const startY = Math.ceil((centerY - range) / stepY) * stepY
		const endX = centerX + range, endY = centerY + range
		let lines = 0
		for (let x = startX; x <= endX && lines < 80; x += stepX, lines += 1) ground += mapLine({ x, y: startY, z: gridZ }, { x, y: endY, z: gridZ })
		lines = 0
		for (let y = startY; y <= endY && lines < 80; y += stepY, lines += 1) ground += mapLine({ x: startX, y, z: gridZ }, { x: endX, y, z: gridZ })
	}
	const axisSvg = ['x', 'y', 'z'].map(name => {
		const selected = options.selectedAxis === name
		const { a, b } = axisScreens[name]
		return `<line x1="${round(a.x)}" y1="${round(a.y)}" x2="${round(b.x)}" y2="${round(b.y)}" stroke="${selected ? accent : axis}" stroke-width="${selected ? 2.2 : 1}" stroke-opacity="${selected ? 0.95 : 0.55}" fill="none"/>`
	}).join('')
	const axisLabels = ['x', 'y', 'z'].map(name => {
		const segment = axisScreens[name]
		const clipped = clipFormulaSegment(segment.a, segment.b, { x: [14, width - 14], y: [16, height - 16] })
		if (!clipped) return ''
		const projectedPoint = clipped[1]
		const selected = options.selectedAxis === name
		return `<text x="${round(projectedPoint.x)}" y="${round(projectedPoint.y)}" fill="${selected ? accent : text}" font-size="11" font-weight="${selected ? 700 : 400}" text-anchor="middle">${name}</text>`
	}).join('')
	const visible = []
	for (const quad of sampled.quads) {
		// A height field is a single open sheet: faces tilted away are still visible
		// from above, so culling them would cut the far slope off the plot.
		if (!sampled.height && template.cull !== false && quad.entry.cull !== false) {
			const normal = surfaceNormal(quad.points.map(scaledPoint))
			if (!(Math.hypot(normal.x, normal.y, normal.z) > 1e-9)) continue
			const facing = (normal.x * camera.cosAz * camera.cosEl + normal.y * camera.sinAz * camera.cosEl + normal.z * camera.sinEl) * (quad.entry.flipNormal === true ? -1 : 1)
			if (facing <= 0) continue
		}
		const screens = quad.points.map(map)
		visible.push({ screens, depth: (screens[0].depth + screens[1].depth + screens[2].depth + screens[3].depth) / 4 })
	}
	const sampledDepth = sampled.quads.reduce((sum, quad) => sum + quad.points.reduce((inner, point) => inner + surfaceProject(scaledPoint(point), camera).depth, 0) / 4, 0) / Math.max(1, sampled.quads.length)
	const visibleDepth = visible.reduce((sum, quad) => sum + quad.depth, 0) / Math.max(1, visible.length)
	visible.sort((first, second) => first.depth - second.depth)
	const buckets = Array.from({ length: 6 }, () => [])
	if (visible.length) {
		const minimum = visible[0].depth, maximum = visible[visible.length - 1].depth
		for (const quad of visible) {
			if (quad.screens.every(p => p.x < -4) || quad.screens.every(p => p.x > width + 4) || quad.screens.every(p => p.y < -4) || quad.screens.every(p => p.y > height + 4)) continue
			const amount = maximum > minimum ? (quad.depth - minimum) / (maximum - minimum) : 1
			buckets[Math.min(5, Math.floor(amount * 6))].push(`<polygon points="${quad.screens.map(point => `${round(point.x)},${round(point.y)}`).join(' ')}"/>`)
		}
	}
	const surfaceSvg = buckets.map((polygons, index) => {
		if (!polygons.length) return ''
		const amount = (index + 0.5) / 6
		return `<g fill="${accent}" fill-opacity="${round(0.015 + 0.05 * amount)}" stroke="${accent}" stroke-opacity="${round(0.16 + 0.62 * amount)}" stroke-width="${round(0.7 + 0.5 * amount)}" stroke-linejoin="round">${polygons.join('')}</g>`
	}).join('')
	const validPoint = point => point && ['x', 'y', 'z'].every(key => Number.isFinite(point[key]))
	const sectionSvg = Array.isArray(options.sectionSegments) ? options.sectionSegments.filter(pair => Array.isArray(pair) && pair.length === 2 && pair.every(validPoint)).slice(0, 10000).map(pair => mapLine(...pair)).join('') : ''
	let planeSvg = '', sectionFill = ''
	const plane = options.sectionPlane
	if (plane && ['x', 'y', 'z'].includes(plane.axis) && Number.isFinite(plane.offset)) {
		const corners = planeCorners(plane.axis, plane.offset)
		planeSvg = corners.length ? `<polygon class="surface-cut-plane" points="${corners.map(point => { const p = map(point); return `${round(p.x)},${round(p.y)}` }).join(' ')}" fill="${lightFormulaColor(accent, 0.6)}" fill-opacity="${options.dark ? '.07' : '.05'}"/>` : ''
		if (corners.length) {
			const other = ['x', 'y', 'z'].filter(key => key !== plane.axis)
			const bounds = other.map(key => [Math.min(...corners.map(p => p[key])), Math.max(...corners.map(p => p[key]))])
			let lines = ''
			other.forEach((key, index) => {
				const [min, max] = bounds[index], across = other[1 - index], range = bounds[1 - index]
				const raw = (max - min) / 12, magnitude = 10 ** Math.floor(Math.log10(Math.max(1e-9, raw)))
				const step = [1, 2, 5, 10].map(n => n * magnitude).find(n => n >= raw)
				let count = 0
				for (let value = Math.ceil(min / step) * step; value <= max && count < 40; value += step, count++) {
					lines += mapLine({ [plane.axis]: plane.offset, [key]: value, [across]: range[0] }, { [plane.axis]: plane.offset, [key]: value, [across]: range[1] })
				}
			})
			planeSvg += `<g class="surface-cut-grid" stroke="${accent}" stroke-opacity=".12" stroke-width=".6">${lines}</g>`
		}
	}
	const closed = (Array.isArray(options.sectionContours) ? options.sectionContours : []).filter(contour => contour.closed && Array.isArray(contour.points) && contour.points.length > 3 && contour.points.every(validPoint))
	if (closed.length) {
		const path = closed.map(contour => contour.points.map((point, index) => { const p = map(point); return `${index ? 'L' : 'M'} ${round(p.x)} ${round(p.y)}` }).join(' ') + ' Z').join(' ')
		sectionFill = `<path class="surface-section-fill" d="${path}" fill="${lightFormulaColor(accent)}" fill-opacity=".22" fill-rule="evenodd"/>`
	}
	const svg = `<svg font-family="Sohne, sans-serif" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${label}立体曲面"><g font-family="Sohne, sans-serif">${ground ? `<g stroke="${gridColor}" stroke-width="${sampled.height ? '0.55' : '0.5'}" stroke-opacity="${sampled.height ? '0.45' : '0.3'}">${ground}</g>` : ''}${planeSvg}${surfaceSvg}${sectionFill}${axisSvg}${axisLabels}${sectionSvg ? `<g class="surface-section" fill="none" stroke="${accent}" stroke-width="3" stroke-linecap="round">${sectionSvg}</g>` : ''}</g></svg>`
	return { svg, dataUri: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, paths: [], window: view, mode: 'surface3d', extended: scene.extended, sampleBounds: meshBounds(sampled), quads: visible.length, sampledQuads: sampled.quads.length, depth: { visible: visibleDepth, sampled: sampledDepth }, offset: { x: shiftX, y: shiftY }, axes: axisScreens, axisScale, viewport: { width, height } }
}

/** A scan axis lifts the complex-plane trajectory into three dimensions. */
export function buildComplexGraph(template, params = {}, options = {}) {
	const { width, height } = graphViewport(options)
	const analysis = options.analysis || complexAnalysis(template, params)
	const amplitude = Math.max(0.1, ...analysis.locus.map(p => Math.hypot(p.x, p.y)))
	const inputScale = amplitude * 1.8 / Math.max(1, template.window.t[1] - template.window.t[0])
	const world = p => ({ x: p.input * inputScale, y: p.x, z: p.y })
	const reference = { vertices: analysis.locus.map(world) }
	const frame = surfaceFrame(template, reference, options), { map, planeCorners } = frame
	const accent = /^#[\da-fA-F]{3,8}$/.test(options.accent || '') ? options.accent : options.dark ? '#a7c0ff' : '#4a72ca'
	const text = options.dark ? '#b4b0c0' : '#73737e'
	const path = analysis.locus.map((p, i) => { const q = map(world(p)); return `${i ? 'L' : 'M'} ${round(q.x)} ${round(q.y)}` }).join(' ')
	const marker = map(world(analysis.focus)), origin = map({ x: 0, y: 0, z: 0 })
	const axes = {}, names = { x: analysis.scanKey === 'omega' ? 'ω' : 'θ', y: 'Re(w)', z: 'Im(w)' }
	let axisSvg = ''
	for (const key of ['x', 'y', 'z']) {
		const length = key === 'x' ? Math.max(Math.abs(template.window.t[0]), Math.abs(template.window.t[1])) * inputScale * 1.2 : amplitude * 1.15
		const a = map({ x: 0, y: 0, z: 0, [key]: -length }), b = map({ x: 0, y: 0, z: 0, [key]: length })
		axes[key] = { a, b }
		const selected = options.selectedAxis === key
		const end = clipFormulaSegment(a, b, { x: [40, width - 45], y: [20, height - 20] })?.[1]
		axisSvg += `<line x1="${round(a.x)}" y1="${round(a.y)}" x2="${round(b.x)}" y2="${round(b.y)}" stroke="${selected ? accent : text}" stroke-opacity=".55" stroke-width="${selected ? 2 : 1}"/>${end ? `<text x="${round(end.x)}" y="${round(end.y - 6)}" fill="${text}" font-size="12">${names[key]}</text>` : ''}`
	}
	const plane = planeCorners('x', analysis.focus.input * inputScale)
	const planeSvg = plane.length ? `<polygon class="complex-scan-plane" points="${plane.map(p => { const q = map(p); return `${round(q.x)},${round(q.y)}` }).join(' ')}" fill="${lightFormulaColor(accent)}" fill-opacity=".10"/>` : ''
	const projected = map({ x: 0, y: analysis.focus.x, z: analysis.focus.y })
	const svg = `<svg font-family="Sohne, sans-serif" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${xml(template.name)}三维复数轨迹"><g font-family="Sohne, sans-serif">${planeSvg}${axisSvg}<path d="${path}" fill="none" stroke="${accent}" stroke-width="2.3"/><line x1="${round(marker.x)}" y1="${round(marker.y)}" x2="${round(projected.x)}" y2="${round(projected.y)}" stroke="${accent}" stroke-dasharray="4 4" stroke-opacity=".5"/><circle class="complex-focus" cx="${round(marker.x)}" cy="${round(marker.y)}" r="4.5" fill="${accent}" stroke="${text}" stroke-width="1.5"/><circle cx="${round(origin.x)}" cy="${round(origin.y)}" r="2" fill="${text}"/></g></svg>`
	return { svg, dataUri: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, paths: [{ path, points: analysis.locus, label: template.name }], window: frame.view, mode: 'complex3d', focus: analysis.focus, axes, axisScale: frame.axisScale, scanKey: analysis.scanKey, viewport: { width, height } }
}

function signalGraph(series, options = {}) {
	const all = series.flatMap(s => s.points).filter(p => Number.isFinite(p.x) && Number.isFinite(p.y))
	const xs = all.map(p => p.x), ys = all.map(p => p.y)
	const xMin = Math.min(...xs), xMax = Math.max(...xs), yMin = Math.min(0, ...ys), yMax = Math.max(0.1, ...ys)
	const span = Math.max(0.1, yMax - yMin), lower = yMin - span * 0.1, upper = yMax + span * 0.15
	const x = value => 50 + (value - xMin) / Math.max(1e-9, xMax - xMin) * 490
	const y = value => 262 - (value - lower) / (upper - lower) * 242
	const color = /^#[\da-fA-F]{3,8}$/.test(options.accent || '') ? options.accent : '#4a72ca'
	const text = options.dark ? '#b4b0c0' : '#73737e'
	let content = ''
	for (const tick of tickValues([xMin, xMax])) content += `<text x="${round(x(tick))}" y="284" text-anchor="middle">${tick}</text>`
	for (const tick of tickValues([lower, upper])) content += `<line x1="50" y1="${round(y(tick))}" x2="540" y2="${round(y(tick))}" stroke="${text}" stroke-opacity=".15"/><text x="42" y="${round(y(tick) + 4)}" text-anchor="end">${tick}</text>`
	content += `<line x1="50" y1="${round(y(0))}" x2="540" y2="${round(y(0))}" stroke="${text}" stroke-opacity=".4"/>`
	series.forEach((s, i) => {
		const stroke = i ? options.dark ? '#c9b0df' : '#9672b1' : color
		if (options.discrete) {
			content += s.points.map(p => `<line x1="${round(x(p.x))}" y1="${round(y(0))}" x2="${round(x(p.x))}" y2="${round(y(p.y))}" stroke="${stroke}"/><circle cx="${round(x(p.x))}" cy="${round(y(p.y))}" r="2.8" fill="${stroke}"/>`).join('')
		} else {
			const path = s.points.map((p, index) => `${index ? 'L' : 'M'} ${round(x(p.x))} ${round(y(p.y))}`).join(' ')
			if (options.fill && s.points.length) content += `<path d="${path} L ${round(x(s.points.at(-1).x))} ${round(y(0))} L ${round(x(s.points[0].x))} ${round(y(0))} Z" fill="${lightFormulaColor(stroke)}" fill-opacity=".15"/>`
			content += `<path d="${path}" fill="none" stroke="${stroke}" stroke-width="2.3"${i ? ' stroke-dasharray="5 4"' : ''}/>`
		}
	})
	if (options.focus) content += `<circle class="signal-focus" cx="${round(x(options.focus.x))}" cy="${round(y(options.focus.y))}" r="4" fill="${color}"/>`
	const svg = `<svg font-family="Sohne, sans-serif" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 560 300"><g font-family="Sohne, sans-serif" font-size="12" fill="${text}">${content}<text x="535" y="298" text-anchor="end">${xml(options.label || 't')}</text></g></svg>`
	return { svg, dataUri: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` }
}

export function buildComplexViews(template, params = {}, options = {}) {
	const analysis = complexAnalysis(template, params)
	const timeSeries = [{ points: analysis.time.map(p => ({ x: p.x, y: p.real })) }]
	if (analysis.time.some(p => Math.abs(p.imaginary) > 1e-12)) timeSeries.push({ points: analysis.time.map(p => ({ x: p.x, y: p.imaginary })) })
	const time = signalGraph(timeSeries, { ...options, label: analysis.timeLabel, discrete: analysis.discrete })
	const frequency = signalGraph([{ points: analysis.frequency.map(p => ({ x: p.x, y: p.magnitude })) }], { ...options, label: analysis.frequencyLabel, discrete: analysis.numericalSpectrum, fill: true, focus: analysis.numericalSpectrum ? null : { x: analysis.focus.input, y: Math.hypot(analysis.focus.x, analysis.focus.y) } })
	return { analysis, time, frequency }
}

/** Pick the nearest visible sample in rendered-pixel coordinates. */
export function nearestFormulaPoint(graph, position, viewport, maxDistance = 28) {
	if (!graph || !viewport?.width || !viewport?.height || !Number.isFinite(position?.x) || !Number.isFinite(position?.y)) return null
	const window = graph.window
	const size = graph.viewport || { width: 560, height: 300 }
	let nearest = null
	let best = maxDistance * maxDistance
	for (const curve of graph.paths) {
		for (const point of curve.points) {
			if (!point || point.x < window.x[0] || point.x > window.x[1] || point.y < window.y[0] || point.y > window.y[1]) continue
			const x = (52 + (point.x - window.x[0]) / (window.x[1] - window.x[0]) * (size.width - 72)) / size.width * viewport.width
			const y = (20 + (window.y[1] - point.y) / (window.y[1] - window.y[0]) * (size.height - 58)) / size.height * viewport.height
			const distance = (position.x - x) ** 2 + (position.y - y) ** 2
			if (distance < best) {
				best = distance
				nearest = { ...point, label: curve.label || '', left: x / viewport.width * 100, top: y / viewport.height * 100 }
			}
		}
	}
	return nearest
}
