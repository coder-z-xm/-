const number = value => Number(value.toFixed(2))
export function lightFormulaColor(color, amount = 0.5) {
	const hex = /^#[0-9a-f]{3}$/i.test(color) ? color.slice(1).split('').map(ch => ch + ch).join('') : /^#[0-9a-f]{6}$/i.test(color) ? color.slice(1) : '4a72ca'
	return '#' + [0, 2, 4].map(index => Math.round(parseInt(hex.slice(index, index + 2), 16) * (1 - amount) + 255 * amount).toString(16).padStart(2, '0')).join('')
}
export function formulaAreaAllowed(template) {
	return (!template.mode || template.mode === 'cartesian') && (template.category === '微积分直观' || template.category === '概率与统计')
}

// Shading shares the graph's world coordinates and clipping rectangle. Null
// samples and off-screen pole jumps always break a region instead of bridging it.
export function buildFormulaShading(template, params, curves, view, { mapX, mapY, accent, dark, fillArea = true, areaUpper = 1 }) {
	if (!fillArea || !formulaAreaAllowed(template)) return { svg: '', kind: '', rectangles: [] }
	const point = (x, y) => `${number(mapX(x))} ${number(mapY(y))}`
	const clip = `<defs><clipPath id="formula-area"><rect x="52" y="20" width="488" height="${Math.abs(mapY(view.y[0]) - mapY(view.y[1]))}"/></clipPath></defs>`
	const fillColor = lightFormulaColor(accent, dark ? 0.45 : 0.15)
	let body = '', kind = 'area', rectangles = []
	if (template.id === 'calc_riemann') {
		kind = 'riemann'
		const n = Math.max(1, Math.min(100, Math.round(params.n || 1)))
		for (let index = 0; index < n; index++) {
			const x0 = index / n, x1 = (index + 1) / n, y = x0 * x0
			rectangles.push({ x0, x1, y, area: y / n })
			body += `<path class="riemann-rectangle" d="M ${point(x0, 0)} L ${point(x0, y)} L ${point(x1, y)} L ${point(x1, 0)} Z" fill="${fillColor}" fill-opacity="${dark ? '.23' : '.13'}" stroke="${accent}" stroke-opacity=".4" stroke-width=".7"/>`
		}
	} else {
		let points = curves[0]?.points || []
		if (template.id === 'calc_variable_integral') {
			kind = 'integral'
			const from = Math.max(view.x[0], Math.min(params.h, areaUpper)), to = Math.min(view.x[1], Math.max(params.h, areaUpper))
			points = to > from ? Array.from({ length: 161 }, (_, i) => { const x = from + (to - from) * i / 160; return { x, y: x * x } }) : []
		}
		let region = [], sign = 0
		const flush = () => {
			if (region.length > 1) body += `<path class="calculus-area ${sign < 0 ? 'is-negative' : 'is-positive'}" d="M ${point(region[0].x, 0)} ${region.map(p => `L ${point(p.x, p.y)}`).join(' ')} L ${point(region.at(-1).x, 0)} Z" fill="${sign < 0 ? dark ? '#cfb7ea' : '#9c73b3' : fillColor}" fill-opacity="${dark ? '.18' : '.11'}"/>`
			region = []
		}
		for (const p of points) {
			if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) { flush(); continue }
			const previous = region.at(-1), nextSign = p.y < 0 ? -1 : 1
			if (previous && Math.min(previous.y, p.y) < view.y[0] && Math.max(previous.y, p.y) > view.y[1]) { flush(); sign = nextSign; region.push(p); continue }
			if (previous && nextSign !== sign) {
				const zero = { x: previous.x + (p.x - previous.x) * -previous.y / (p.y - previous.y), y: 0 }
				region.push(zero); flush(); region.push(zero)
			}
			sign = nextSign; region.push(p)
		}
		flush()
	}
	return { svg: `${clip}<g class="formula-shading" clip-path="url(#formula-area)">${body}</g>`, kind, rectangles }
}
