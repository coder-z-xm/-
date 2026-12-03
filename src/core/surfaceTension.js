// 只在鼠标尖端的小圆形范围内折射背景；扩散水波不改变页面几何。
export function createSurfaceTension({ win, doc }) {
	const supported = !!win.CSS?.supports?.('backdrop-filter', 'url("#zhixu-tension-filter")')
	let svg = null, lens = null, displacement = null, redOffset = null, blueOffset = null
	const size = 84
	const make = (name, attrs = {}) => {
		const node = doc.createElementNS('http://www.w3.org/2000/svg', name)
		Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, value))
		return node
	}
	function ensure() {
		if (!supported || !doc.body) return false
		if (lens) return true
		const map = doc.createElement('canvas')
		map.width = map.height = 64
		const context = map.getContext('2d')
		if (!context) return false
		const image = context.createImageData(64, 64)
		for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
			const nx = (x - 31.5) / 31.5, ny = (y - 31.5) / 31.5
			const radius = Math.hypot(nx, ny)
			const bend = radius < 1 ? Math.sin(radius * Math.PI) * (0.8 - radius) * 2 : 0
			const at = (y * 64 + x) * 4
			image.data[at] = 128 + nx / (radius || 1) * bend * 110
			image.data[at + 1] = 128 + ny / (radius || 1) * bend * 110
			image.data[at + 2] = 128
			image.data[at + 3] = 255
		}
		context.putImageData(image, 0, 0)
		svg = make('svg', { width: 0, height: 0, 'aria-hidden': 'true', 'data-zhixu-tension-defs': 'true' })
		svg.style.cssText = 'position:fixed;width:0;height:0;pointer-events:none;'
		const defs = make('defs')
		const filter = make('filter', { id: 'zhixu-tension-filter', filterUnits: 'userSpaceOnUse', primitiveUnits: 'userSpaceOnUse', x: 0, y: 0, width: size, height: size, 'color-interpolation-filters': 'sRGB' })
		filter.appendChild(make('feImage', { href: map.toDataURL(), x: 0, y: 0, width: size, height: size, preserveAspectRatio: 'none', result: 'meniscus' }))
		displacement = make('feDisplacementMap', { in: 'SourceGraphic', in2: 'meniscus', scale: 0, xChannelSelector: 'R', yChannelSelector: 'G', result: 'refracted' })
		filter.appendChild(displacement)
		// 亚像素 RGB 分离表现折射色散，不绘制泡泡轮廓或彩色圆环。
		redOffset = make('feOffset', { in: 'refracted', dx: 0.5, dy: 0, result: 'redShift' })
		blueOffset = make('feOffset', { in: 'refracted', dx: -0.5, dy: 0, result: 'blueShift' })
		filter.appendChild(redOffset); filter.appendChild(blueOffset)
		filter.appendChild(make('feColorMatrix', { in: 'redShift', values: '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0', result: 'red' }))
		filter.appendChild(make('feColorMatrix', { in: 'refracted', values: '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0', result: 'green' }))
		filter.appendChild(make('feColorMatrix', { in: 'blueShift', values: '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0', result: 'blue' }))
		filter.appendChild(make('feBlend', { in: 'red', in2: 'green', mode: 'screen', result: 'redGreen' }))
		filter.appendChild(make('feBlend', { in: 'redGreen', in2: 'blue', mode: 'screen' }))
		defs.appendChild(filter); svg.appendChild(defs)
		lens = doc.createElement('div')
		lens.setAttribute('aria-hidden', 'true')
		lens.setAttribute('data-zhixu-surface-tension', 'true')
		lens.style.cssText = `position:fixed;width:${size}px;height:${size}px;left:0;top:0;pointer-events:none;z-index:9997;border-radius:50%;background:rgba(255,255,255,0.001);backdrop-filter:url("#zhixu-tension-filter");-webkit-backdrop-filter:url("#zhixu-tension-filter");mask-image:radial-gradient(circle,black 30%,transparent 70%);-webkit-mask-image:radial-gradient(circle,black 30%,transparent 70%);visibility:hidden;`
		doc.body.appendChild(svg); doc.body.appendChild(lens)
		return true
	}
	function clear() { if (lens) lens.style.visibility = 'hidden' }
	return {
		draw(contact) {
			if (!contact) { clear(); return }
			try {
				if (!ensure()) return
				const lagX = Math.max(-8, Math.min(8, contact.x - contact.tx)) * 0.35
				const lagY = Math.max(-8, Math.min(8, contact.y - contact.ty)) * 0.35
				lens.style.left = contact.tx + lagX - size / 2 + 'px'
				lens.style.top = contact.ty + lagY + 3 - size / 2 + 'px'
				lens.style.opacity = String(contact.strength)
				lens.style.visibility = 'visible'
				displacement.setAttribute('scale', (6 + Math.min(2, Math.hypot(contact.vx, contact.vy) / 250)) * contact.strength)
				const fringe = (0.35 + Math.min(0.6, Math.hypot(contact.vx, contact.vy) / 1000)) * contact.strength
				redOffset.setAttribute('dx', fringe)
				blueOffset.setAttribute('dx', -fringe)
			} catch { clear() }
		},
		clear,
		destroy() { svg?.remove(); lens?.remove(); svg = lens = displacement = redOffset = blueOffset = null }
	}
}
