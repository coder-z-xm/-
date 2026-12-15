// Aurora and advected pointer flow adapted from the user's 雾窗复刻/index.html.
// Only the decorative drawing is reused; search/navigation keep their own input.
const clamp = (value, low, high) => Math.min(high, Math.max(low, value))
const mix = (a, b, amount) => a + (b - a) * amount
const mixRGB = (a, b, amount) => a.map((value, index) => mix(value, b[index], amount))
const smoothstep = (low, high, value) => {
	const t = clamp((value - low) / (high - low), 0, 1)
	return t * t * (3 - 2 * t)
}

function rgb(value, fallback) {
	const hex = String(value).trim().match(/^#([\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i)?.[1]
	if (hex) {
		const full = hex.length === 3 ? [...hex].map(char => char + char).join('') : hex
		return [0, 2, 4].map(index => parseInt(full.slice(index, index + 2), 16))
	}
	if (/^rgba?\(/.test(value)) return value.match(/[\d.]+/g).slice(0, 3).map(Number)
	return fallback
}

export function createFogWindowEffect(host, layer) {
	const doc = host?.ownerDocument, win = doc?.defaultView
	if (!layer || !win?.requestAnimationFrame) return () => {}
	const canvas = doc.createElement('canvas')
	let context
	try { context = canvas.getContext('2d') } catch { return () => {} }
	if (!context) return () => {}

	const aurora = doc.createElement('canvas'), flowCanvas = doc.createElement('canvas')
	const aw = 128, ah = 80, n = 96
	aurora.width = aw; aurora.height = ah
	flowCanvas.width = flowCanvas.height = n
	const auroraContext = aurora.getContext('2d'), flowContext = flowCanvas.getContext('2d')
	if (!auroraContext || !flowContext) return () => {}
	const auroraImage = auroraContext.createImageData(aw, ah), flowImage = flowContext.createImageData(n, n)
	const vx = new Float32Array(n * n), vy = new Float32Array(n * n), density = new Float32Array(n * n)
	const nextX = new Float32Array(n * n), nextY = new Float32Array(n * n), nextDensity = new Float32Array(n * n)
	const pointer = { x: .5, y: .5, lastX: .5, lastY: .5, clientX: null, clientY: null, inside: false }
	let velocityX = 0, velocityY = 0, flowLife = 0, headEnergy = 0, aspect = 1
	let width = 1, height = 1, frame = 0, lastDraw = null, elapsed = 0, lastAurora = 0, lastPalette = -Infinity
	let visible = !win.IntersectionObserver, disposed = false
	let palette = { accent: [128, 128, 128], a: [128, 128, 128], b: [128, 128, 128], c: [128, 128, 128] }
	const preference = win.matchMedia?.('(prefers-reduced-motion: reduce)')
	const subscriptions = []
	function listen(target, type, callback, options) {
		target.addEventListener(type, callback, options)
		subscriptions.push(() => target.removeEventListener(type, callback, options))
	}
	function readPalette() {
		const style = win.getComputedStyle(host)
		const accent = rgb(style.getPropertyValue('--blue'), palette.accent)
		palette = {
			accent,
			a: rgb(style.getPropertyValue('--hero-bands-a'), accent),
			b: rgb(style.getPropertyValue('--hero-bands-b'), accent),
			c: rgb(style.getPropertyValue('--hero-bands-c'), accent)
		}
	}
	function drawAurora(time, energy = 1) {
		const data = auroraImage.data
		const bright = mixRGB(palette.accent, [255, 255, 255], .35)
		let p = 0
		for (let y = 0; y < ah; y++) {
			const v = (y + .5) / ah
			for (let x = 0; x < aw; x++) {
				const u = (x + .5) / aw
				let weight = 0, red = 0, green = 0, blue = 0
				for (let i = 0; i < 2; i++) {
					const center = .5 + .085 * Math.sin(time * .11 + i * 2.3) + .04 * Math.sin(time * .27 + i * .9 + 1.2)
					const du = (u - center) / (.27 - i * .06), envelope = Math.exp(-du * du)
					if (envelope < .004) continue
					const wave = Math.sin(u * 21 + time * .5 + i * 2.1 + 1.3 + Math.sin(u * 8.3 + time * .23 + i) * 2.4 + Math.sin(v * 5 - time * .32 + i) * 1.1)
					const shimmer = .72 + .28 * Math.sin(v * 13 - time * .65 + u * 4 + i * 1.7)
					const intensity = envelope * Math.pow(.5 + .5 * wave, 3.2) * Math.exp(-v * (4.2 + i * 1.2)) * shimmer * (i === 0 ? 1 : .6)
					if (intensity <= .0001) continue
					const k = smoothstep(.05, .85, v + .25 * Math.sin(u * 11 + time * .2 + i))
					const color = mixRGB(mixRGB(palette.accent, bright, smoothstep(0, .55, k)), palette.c, smoothstep(.45, 1, k))
					weight += intensity
					red += color[0] * intensity; green += color[1] * intensity; blue += color[2] * intensity
				}
				if (weight > .001) {
					data[p] = red / weight; data[p + 1] = green / weight; data[p + 2] = blue / weight
					data[p + 3] = clamp(weight * .8 * energy, 0, .5) * 255
				} else data[p] = data[p + 1] = data[p + 2] = data[p + 3] = 0
				p += 4
			}
		}
		auroraContext.putImageData(auroraImage, 0, 0)
	}
	function sample(field, x, y) {
		x = clamp(x, 0, n - 1); y = clamp(y, 0, n - 1)
		const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(x0 + 1, n - 1), y1 = Math.min(y0 + 1, n - 1)
		const fx = x - x0, fy = y - y0
		return (field[y0 * n + x0] * (1 - fx) + field[y0 * n + x1] * fx) * (1 - fy)
			+ (field[y1 * n + x0] * (1 - fx) + field[y1 * n + x1] * fx) * fy
	}
	function stepFlow(dt) {
		const speed = Math.hypot(velocityX, velocityY), radius = .035 + .035 * Math.min(speed * 3, 1)
		const injecting = pointer.inside && speed > .0005
		if (flowLife <= 0 && !injecting) return
		const decay = 1 - dt, advection = 27 * 50 * dt
		for (let y = 0; y < n; y++) {
			for (let x = 0; x < n; x++) {
				const i = y * n + x, sx = x - vx[i] * advection, sy = y - vy[i] * advection
				nextX[i] = sample(vx, sx, sy) * decay
				nextY[i] = sample(vy, sx, sy) * decay
				nextDensity[i] = sample(density, sx, sy) * decay
			}
		}
		if (injecting) {
			const reach = radius * 2, boost = .7 * dt, power = clamp(speed * 10, .3, 1)
			const xMin = Math.max(0, Math.floor((pointer.x - reach / aspect) * n)), xMax = Math.min(n - 1, Math.ceil((pointer.x + reach / aspect) * n))
			const yMin = Math.max(0, Math.floor((pointer.y - reach) * n)), yMax = Math.min(n - 1, Math.ceil((pointer.y + reach) * n))
			for (let y = yMin; y <= yMax; y++) {
				for (let x = xMin; x <= xMax; x++) {
					const distance = Math.hypot(((x + .5) / n - pointer.x) * aspect, (y + .5) / n - pointer.y)
					if (distance >= reach) continue
					const influence = Math.exp(-distance * distance / (radius * radius)), i = y * n + x
					nextX[i] = clamp(nextX[i] + velocityX * influence * boost, -1, 1)
					nextY[i] = clamp(nextY[i] + velocityY * influence * boost, -1, 1)
					nextDensity[i] = clamp(nextDensity[i] + boost * influence * power, 0, 1)
				}
			}
			flowLife = 5
		}
		vx.set(nextX); vy.set(nextY); density.set(nextDensity)
		flowLife = Math.max(0, flowLife - dt)
		if (!flowLife) { vx.fill(0); vy.fill(0); density.fill(0) }
	}
	function drawFlow() {
		const data = flowImage.data, dark = mixRGB(palette.accent, [0, 0, 0], .3)
		let p = 0
		for (let y = 0; y < n; y++) {
			for (let x = 0; x < n; x++) {
				const average = field => (sample(field, x, y) + sample(field, x - 1, y) + sample(field, x + 1, y) + sample(field, x, y - 1) + sample(field, x, y + 1)) * .2
				const amount = average(density)
				if (amount < .0008) { data[p + 3] = 0; p += 4; continue }
				const ex = average(vx), ey = average(vy), force = Math.hypot(ex, ey)
				const nx = force > .0001 ? ex / force : 0, ny = force > .0001 ? ey / force : 0
				const right = smoothstep(0, .7, Math.max(nx, 0)), left = smoothstep(0, .7, Math.max(-nx, 0))
				const down = smoothstep(0, .7, Math.max(ny, 0)), up = smoothstep(0, .7, Math.max(-ny, 0))
				const horizontal = right + left, vertical = down + up, total = horizontal + vertical + .001
				const blend = smoothstep(.01, .1, force)
				for (let channel = 0; channel < 3; channel++) {
					const direction = ((palette.b[channel] * left + palette.a[channel] * right) * horizontal + (palette.accent[channel] * up + palette.c[channel] * down) * vertical) / total
					data[p + channel] = mix(dark[channel], direction, blend)
				}
				data[p + 3] = smoothstep(0, .1, amount) * .95 * 255
				p += 4
			}
		}
		flowContext.putImageData(flowImage, 0, 0)
	}
	function composite() {
		context.clearRect(0, 0, width, height)
		context.imageSmoothingEnabled = true
		context.imageSmoothingQuality = 'high'
		context.globalAlpha = 1
		context.drawImage(aurora, 0, 0, width, height)
		if (flowLife > 0) { context.globalAlpha = .95; context.drawImage(flowCanvas, 0, 0, width, height) }
		// The advected low-resolution trail can drift behind the pointer. Draw its
		// fresh head at the exact displayed canvas coordinate, before it advects.
		if (pointer.inside && headEnergy > .001) {
			const x = pointer.x * width, y = pointer.y * height, radius = Math.min(width, height) * .07
			const color = palette.accent.map(Math.round).join(',')
			const glow = context.createRadialGradient(x, y, 0, x, y, radius)
			glow.addColorStop(0, `rgba(${color},${headEnergy * .24})`)
			glow.addColorStop(.4, `rgba(${color},${headEnergy * .12})`)
			glow.addColorStop(1, `rgba(${color},0)`)
			context.globalAlpha = 1
			context.fillStyle = glow
			context.fillRect(x - radius, y - radius, radius * 2, radius * 2)
		}
		layer.classList.add('is-ready')
	}
	function surfaceRect() {
		const rect = canvas.getBoundingClientRect?.()
		if (rect?.width > 0 && rect?.height > 0) return rect
		return host.getBoundingClientRect()
	}
	function resize() {
		const rect = surfaceRect()
		aspect = rect.width / Math.max(1, rect.height)
		const scale = Math.min(win.devicePixelRatio || 1, 2, 1600 / Math.max(1, rect.width), 1600 / Math.max(1, rect.height))
		const nextWidth = Math.max(1, Math.round(rect.width * scale)), nextHeight = Math.max(1, Math.round(rect.height * scale))
		if (width !== nextWidth || height !== nextHeight) {
			width = canvas.width = nextWidth
			height = canvas.height = nextHeight
			rebasePointer()
		}
		composite()
	}
	function canAnimate() {
		return !disposed && visible && !doc.hidden && !preference?.matches && !doc.documentElement.classList.contains('zhixu-motion-paused')
	}
	function tick(now) {
		frame = 0
		if (!canAnimate()) return
		const dt = lastDraw === null ? 1 / 60 : clamp((now - lastDraw) / 1000, .001, .05)
		lastDraw = now; elapsed += dt
		if (now - lastPalette > 200) { readPalette(); lastPalette = now }
		// Input follows every display frame; only the ambient aurora is throttled.
		// Time-based damping avoids extra lag at 30/60/120 Hz.
		const damping = Math.exp(-dt / .065)
		if (pointer.inside) {
			const rawX = (pointer.x - pointer.lastX) / dt, rawY = (pointer.y - pointer.lastY) / dt
			velocityX = velocityX * damping + rawX * (1 - damping)
			velocityY = velocityY * damping + rawY * (1 - damping)
			headEnergy = Math.max(.42, headEnergy * Math.exp(-dt / .15), Math.min(1, Math.hypot(rawX * aspect, rawY) * 3))
			pointer.lastX = pointer.x; pointer.lastY = pointer.y
		} else { velocityX *= damping; velocityY *= damping; headEnergy = 0 }
		const steps = Math.ceil(dt * 60)
		for (let i = 0; i < steps; i++) stepFlow(dt / steps)
		if (elapsed - lastAurora >= 1 / 30) {
			drawAurora(elapsed)
			lastAurora = elapsed
		}
		if (flowLife > 0) drawFlow()
		composite()
		frame = win.requestAnimationFrame(tick)
	}
	function sync() {
		if (disposed) return
		lastPalette = -Infinity
		readPalette()
		if (!canAnimate()) {
			if (frame) win.cancelAnimationFrame(frame)
			frame = 0; lastDraw = null
			velocityX = velocityY = 0
		}
		if (preference?.matches) {
			headEnergy = 0
			flowLife = 0; vx.fill(0); vy.fill(0); density.fill(0)
			drawAurora(10, .75); composite()
		} else if (canAnimate() && !frame) {
			lastDraw = null
			rebasePointer()
			frame = win.requestAnimationFrame(tick)
		}
	}
	function move(event) {
		if (disposed || preference?.matches || event.isPrimary === false || !Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return
		const rect = surfaceRect()
		if (!rect.width || !rect.height) return
		const x = (event.clientX - rect.left) / rect.width, y = (event.clientY - rect.top) / rect.height
		if (x < 0 || x > 1 || y < 0 || y > 1) { leave(); return }
		aspect = rect.width / rect.height
		if (!pointer.inside) { pointer.lastX = x; pointer.lastY = y; velocityX = velocityY = headEnergy = 0 }
		pointer.clientX = event.clientX; pointer.clientY = event.clientY
		pointer.x = x; pointer.y = y; pointer.inside = true
		headEnergy = Math.max(headEnergy, .42)
		if (canAnimate() && !frame) { lastDraw = null; frame = win.requestAnimationFrame(tick) }
	}
	function leave() { pointer.inside = false; pointer.clientX = pointer.clientY = null; headEnergy = 0 }
	function rebasePointer() {
		if (!pointer.inside) return
		const rect = surfaceRect()
		const x = (pointer.clientX - rect.left) / rect.width, y = (pointer.clientY - rect.top) / rect.height
		if (!rect.width || !rect.height || x < 0 || x > 1 || y < 0 || y > 1) { leave(); return }
		pointer.x = pointer.lastX = x; pointer.y = pointer.lastY = y
		velocityX = velocityY = headEnergy = 0
	}
	canvas.setAttribute('aria-hidden', 'true')
	layer.appendChild(canvas)
	readPalette(); drawAurora(0); resize()
	listen(host, 'pointerenter', move, { passive: true })
	listen(host, 'pointermove', move, { passive: true })
	listen(host, 'pointerleave', leave, { passive: true })
	listen(host, 'pointercancel', leave, { passive: true })
	// Native touch scrolling otherwise cancels pointermove after the first frame.
	// One finger draws inside the glass; controls and multi-touch keep their defaults.
	function touchMove(event) {
		if (!canAnimate() || event.touches?.length !== 1 || event.target?.closest?.('button,a,input,textarea,[role="button"]')) return
		if (event.cancelable) event.preventDefault()
		move(event.touches[0])
	}
	listen(host, 'touchstart', event => { if (event.touches?.length === 1) move(event.touches[0]); else leave() }, { passive: true })
	listen(host, 'touchmove', touchMove, { passive: false })
	listen(host, 'touchend', leave, { passive: true })
	listen(host, 'touchcancel', leave, { passive: true })
	listen(doc, 'scroll', rebasePointer, { passive: true, capture: true })
	listen(doc, 'visibilitychange', sync)
	listen(win, 'focus', sync)
	if (preference?.addEventListener) listen(preference, 'change', sync)
	else if (preference?.addListener) { preference.addListener(sync); subscriptions.push(() => preference.removeListener(sync)) }
	const resizeObserver = win.ResizeObserver ? new win.ResizeObserver(resize) : null
	resizeObserver?.observe(host)
	resizeObserver?.observe(layer)
	if (!resizeObserver) listen(win, 'resize', resize)
	const intersection = win.IntersectionObserver ? new win.IntersectionObserver(entries => {
		visible = entries.some(entry => entry.isIntersecting)
		sync()
	}, { threshold: 0 }) : null
	intersection?.observe(host)
	const mutations = win.MutationObserver ? new win.MutationObserver(sync) : null
	mutations?.observe(doc.documentElement, { attributes: true, attributeFilter: ['class'] })
	const page = host.closest('.page')
	if (page) mutations?.observe(page, { attributes: true, attributeFilter: ['class'] })
	sync()
	return () => {
		if (disposed) return
		disposed = true
		if (frame) win.cancelAnimationFrame(frame)
		intersection?.disconnect(); resizeObserver?.disconnect(); mutations?.disconnect()
		subscriptions.splice(0).forEach(remove => remove())
		canvas.remove()
		layer.classList.remove('is-ready')
	}
}
