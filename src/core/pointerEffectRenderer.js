import { createWaterInterference, WATER_LIFETIME, waterFront, waterLifetime, waterSources, waterStrength } from './waterField.js'
import { createSurfaceTension } from './surfaceTension.js'

// 透明装饰层：不接管系统鼠标，不阻止输入，不发送轨迹数据。
export const POINTER_MODES = ['none', 'ripple', 'trail']
export const WAVE_LIFETIME = WATER_LIFETIME
export const TRAIL_LIFETIME = 1100
const BLOCKED = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="slider"], [data-pointer-effects="off"], .uni-input, .uni-textarea'
const clamp = (value, low, high) => Math.max(low, Math.min(high, value))
export const normalizePointerMode = value => POINTER_MODES.includes(value) ? value : 'none'

export function createPointerScene(random = Math.random) {
	let lastPoint = null
	const scene = {
		stars: [], waves: [], contact: null,
		clearTrail() { scene.stars = []; lastPoint = null },
		clear() { scene.clearTrail(); scene.waves = []; scene.contact = null },
		touch(x, y, time) {
			if (!scene.contact || Math.hypot(x - scene.contact.x, y - scene.contact.y) > 160) {
				scene.contact = { x, y, tx: x, ty: y, vx: 0, vy: 0, strength: 0.65, lastInput: time, frameTime: time }
			} else {
				scene.contact.tx = x; scene.contact.ty = y; scene.contact.lastInput = time
			}
		},
		star(x, y, time, burst = false) {
			const angle = random() * Math.PI * 2
			const speed = burst ? 25 + random() * 55 : 5 + random() * 15
			scene.stars.push({ x, y, time, life: 600 + random() * 500, size: 1.4 + random() * 3.6,
				phase: random() * Math.PI * 2, angle, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 10, tint: random() })
			if (scene.stars.length > 120) scene.stars.shift()
		},
		move(x, y, time) {
			const last = lastPoint && time - lastPoint.time < 120 ? lastPoint : { x, y }
			const distance = Math.hypot(x - last.x, y - last.y)
			if (lastPoint && distance < 3 && time - lastPoint.time < 35) return
			const count = Math.max(1, Math.min(12, Math.ceil(distance / 12)))
			for (let i = 1; i <= count; i++) scene.star(last.x + (x - last.x) * i / count + (random() - 0.5) * 16, last.y + (y - last.y) * i / count + (random() - 0.5) * 16, time)
			lastPoint = { x, y, time }
		},
		click(x, y, time, mode, width = 1440, height = 900) {
			if (mode === 'ripple') {
				// 扩散到可见页面最远的角落；折射色散由独立的局部镜片负责。
				scene.waves.push({ x, y, time, width, height, range: Math.hypot(Math.max(x, width - x), Math.max(y, height - y)) })
				if (scene.waves.length > 6) scene.waves.shift()
			} else if (mode === 'trail') {
				for (let i = 0; i < 18; i++) scene.star(x, y, time, true)
			}
		},
		prune(time) {
			scene.stars = scene.stars.filter(star => time - star.time < star.life)
			scene.waves = scene.waves.filter(point => time - point.time < waterLifetime(point))
			const contact = scene.contact
			if (contact) {
				const dt = clamp((time - contact.frameTime) / 1000, 0, 0.05)
				// 阻尼弹簧：让局部波缘稍有滞后与回弹，不移动网页内容。
				const steps = Math.max(1, Math.ceil(dt / 0.008)), step = dt / steps
				for (let i = 0; i < steps; i++) {
					contact.vx += ((contact.tx - contact.x) * 190 - contact.vx * 23) * step
					contact.vy += ((contact.ty - contact.y) * 190 - contact.vy * 23) * step
					contact.x += contact.vx * step; contact.y += contact.vy * step
				}
				const idle = time - contact.lastInput
				const target = clamp(1 - (idle - 350) / 450, 0, 1)
				contact.strength += (target - contact.strength) * Math.min(1, dt * 16)
				contact.frameTime = time
				if (idle > 1100) scene.contact = null
			}
			return !!(scene.stars.length || scene.waves.length || scene.contact)
		}
	}
	return scene
}

function circle(ctx, x, y, radius) {
	ctx.beginPath()
	ctx.arc(x, y, Math.max(0.1, radius), 0, Math.PI * 2)
}

export function drawPointerScene(ctx, scene, time, color, dark) {
	ctx.save()
	ctx.lineCap = 'round'
	ctx.lineJoin = 'round'
	for (const wave of waterSources(scene.waves, time)) {
		const elapsed = time - wave.time
		if (!wave.reflected && elapsed < 140) {
			ctx.globalAlpha = (1 - elapsed / 140) * 0.4
			ctx.fillStyle = color
			circle(ctx, wave.x, wave.y, 2 + elapsed / 45)
			ctx.fill()
		}
		for (let i = 0; i < 2; i++) {
			const delayedTime = time - i * 85
			const strength = waterStrength(wave, delayedTime, 1.6) * (1 - i * 0.13)
			if (!strength) continue
			const radius = Math.max(3, waterFront(wave, delayedTime))
			ctx.lineWidth = i === 0 ? 1.8 : 1
			ctx.strokeStyle = color
			ctx.globalAlpha = strength * (dark ? 0.42 : 0.46)
			circle(ctx, wave.x, wave.y, radius)
			ctx.stroke()
			ctx.lineWidth = 0.7
			ctx.strokeStyle = dark ? '#ffffff' : '#14121e'
			ctx.globalAlpha = strength * (dark ? 0.16 : 0.10)
			circle(ctx, wave.x, wave.y, radius - 1.7)
			ctx.stroke()
		}
	}
	for (const star of scene.stars) {
		const elapsed = time - star.time
		const age = clamp(elapsed / star.life, 0, 1)
		const envelope = Math.pow(Math.sin(age * Math.PI), 0.6)
		const twinkle = 0.22 + 0.78 * Math.pow(0.5 + 0.5 * Math.sin(star.phase + elapsed * 0.021), 3)
		const size = star.size * (0.65 + twinkle * 0.65)
		const x = star.x + star.vx * elapsed / 1000, y = star.y + star.vy * elapsed / 1000
		ctx.save()
		ctx.translate(x, y)
		ctx.rotate(star.angle + elapsed * 0.0004)
		ctx.globalAlpha = envelope * twinkle
		ctx.fillStyle = star.tint > 0.6 ? (dark ? '#fff1b8' : '#b87514') : color
		ctx.shadowColor = ctx.fillStyle
		ctx.shadowBlur = dark ? 7 : 3
		ctx.beginPath()
		for (let i = 0; i < 8; i++) {
			const angle = i * Math.PI / 4
			const radius = i % 2 ? size * 0.2 : size
			if (i === 0) ctx.moveTo(Math.cos(angle) * radius, Math.sin(angle) * radius)
			else ctx.lineTo(Math.cos(angle) * radius, Math.sin(angle) * radius)
		}
		ctx.closePath()
		ctx.fill()
		ctx.shadowBlur = 0
		ctx.fillStyle = dark ? '#ffffff' : color
		circle(ctx, 0, 0, 0.65)
		ctx.fill()
		ctx.restore()
	}
	ctx.restore()
}

// 注入环境便于验证生命周期；浏览器中始终只有一个 Canvas 和一个动画调度器。
export function createPointerRenderer({ win, doc, onState = () => {} }) {
	const ownerKey = Symbol.for('zhixu.pointer-effects.runtime')
	win[ownerKey]?.destroy()
	// 热更新或页面运行时重建后，清掉只属于本功能的旧绘制层。
	doc.querySelectorAll('[data-zhixu-pointer-effects], [data-zhixu-water-surface], [data-zhixu-water-defs], [data-zhixu-surface-tension], [data-zhixu-tension-defs]').forEach(element => element.remove())
	doc.getElementById('zhixu-water-filter')?.closest('svg')?.remove()
	const scene = createPointerScene()
	const water = createWaterInterference({ doc })
	const tension = createSurfaceTension({ win, doc })
	const reduced = win.matchMedia('(prefers-reduced-motion: reduce)')
	const fine = win.matchMedia('(hover: hover) and (pointer: fine)')
	let mode = 'none', active = false, destroyed = false, failed = false
	let focused = doc.hasFocus ? doc.hasFocus() : true
	let appPaused = false, frame = 0, canvas = null, ctx = null, candidate = null, surface = null
	let width = 0, height = 0
	const subscriptions = [], inputs = []
	const now = () => win.performance.now()
	const listen = (list, target, type, handler, options) => {
		target.addEventListener(type, handler, options)
		list.push(() => target.removeEventListener(type, handler, options))
	}
	const unlisten = list => { list.splice(0).forEach(remove => remove()) }
	const blocked = target => !!target?.closest?.(BLOCKED)
	const selecting = () => { const selection = win.getSelection?.(); return selection && !selection.isCollapsed }
	const mouse = event => event.pointerType === 'mouse' && event.isPrimary !== false
	const valid = event => Number.isFinite(event.clientX) && Number.isFinite(event.clientY)
	function clear() {
		if (frame) win.cancelAnimationFrame(frame)
		frame = 0
		candidate = null
		scene.clear()
		water.clear()
		tension.clear()
		ctx?.clearRect(0, 0, width, height)
	}
	function resize() {
		clear()
		if (!canvas) return
		width = Math.max(1, win.innerWidth)
		height = Math.max(1, win.innerHeight)
		const ratio = Math.min(win.devicePixelRatio || 1, 2, Math.sqrt(6000000 / (width * height)))
		canvas.width = Math.round(width * ratio)
		canvas.height = Math.round(height * ratio)
		ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
	}
	function ensureCanvas() {
		if (canvas) return true
		try {
			const element = doc.createElement('canvas')
			const context = element.getContext('2d')
			if (!context || !doc.body) return false
			element.setAttribute('aria-hidden', 'true')
			element.setAttribute('data-zhixu-pointer-effects', 'true')
			element.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:9998;display:none;'
			doc.body.appendChild(element)
			canvas = element
			ctx = context
			resize()
			return true
		} catch { return false }
	}
	function tick(time) {
		frame = 0
		if (!active || !scene.prune(time)) { ctx?.clearRect(0, 0, width, height); water.clear(); tension.clear(); return }
		try {
			if (!surface?.isConnected) surface = doc.querySelector('.page') || doc.documentElement
			const color = win.getComputedStyle(surface).getPropertyValue('--blue').trim() || '#8473ff'
			const dark = surface.classList?.contains('theme-dark') || false
			ctx.clearRect(0, 0, width, height)
			if (mode === 'ripple') {
				tension.draw(scene.contact)
				water.draw(ctx, scene.waves, time, width, height, dark)
				drawPointerScene(ctx, { waves: scene.waves, stars: [], contact: scene.contact }, time, color, dark)
			} else if (mode === 'trail') {
				water.clear()
				tension.clear()
				drawPointerScene(ctx, { waves: [], stars: scene.stars }, time, color, dark)
			}
			frame = win.requestAnimationFrame(tick)
		} catch {
			failed = true
			sync()
		}
	}
	function schedule() { if (active && !frame) frame = win.requestAnimationFrame(tick) }
	function onDown(event) {
		if (!mouse(event) || event.button !== 0 || !valid(event)) return
		scene.clearTrail()
		scene.contact = null
		candidate = {
			id: event.pointerId, x: event.clientX, y: event.clientY,
			blocked: blocked(event.target), moved: false, released: false, time: now()
		}
		if (candidate.blocked || selecting()) clear()
	}
	function onMove(event) {
		if (!mouse(event) || !valid(event)) return
		if (candidate?.released && now() - candidate.releasedAt > 400) candidate = null
		if (candidate?.id === event.pointerId && Math.hypot(event.clientX - candidate.x, event.clientY - candidate.y) >= 6) candidate.moved = true
		if (event.buttons || candidate || blocked(event.target) || selecting()) {
			scene.clearTrail()
			scene.contact = null
			return
		}
		surface = event.target?.closest?.('.page') || surface
		if (mode === 'trail') scene.move(event.clientX, event.clientY, now())
		else if (mode === 'ripple') scene.touch(event.clientX, event.clientY, now())
		schedule()
	}
	function onUp(event) {
		if (!mouse(event) || !candidate || candidate.id !== event.pointerId) return
		if (!valid(event) || Math.hypot(event.clientX - candidate.x, event.clientY - candidate.y) >= 6) candidate.moved = true
		candidate.released = true
		candidate.releasedAt = now()
	}
	function onCancel(event) { if (candidate?.id === event.pointerId) candidate = null }
	function onScroll() {
		// 波场固定在视口，滚动不再清空；只撤销尚未完成的点击候选。
		candidate = null
		if (mode === 'ripple' && scene.contact) {
			scene.touch(scene.contact.tx, scene.contact.ty, now())
			schedule()
		}
	}
	function onClick(event) {
		const click = candidate
		candidate = null
		if (!click || !click.released || click.moved || click.blocked || event.detail === 0 ||
			(event.pointerType && event.pointerType !== 'mouse') ||
			(event.pointerId !== undefined && event.pointerId !== click.id) ||
			!valid(event) || now() - click.releasedAt > 400 || blocked(event.target) || selecting()) return
		surface = event.target?.closest?.('.page') || surface
		scene.click(event.clientX, event.clientY, now(), mode, width, height)
		schedule()
	}
	function bindInputs() {
		if (inputs.length) return
		listen(inputs, doc, 'pointerdown', onDown, true)
		listen(inputs, doc, 'pointermove', onMove, true)
		listen(inputs, doc, 'pointerup', onUp, true)
		listen(inputs, doc, 'pointercancel', onCancel, true)
		listen(inputs, doc, 'click', onClick, true)
		listen(inputs, doc, 'scroll', onScroll, true)
		listen(inputs, doc, 'selectionchange', () => { if (selecting()) clear() })
		listen(inputs, doc, 'focusin', event => { if (blocked(event.target)) clear() })
		listen(inputs, doc, 'keydown', event => { if (event.key === 'Escape') clear() }, true)
	}
	function sync() {
		if (destroyed) return
		doc.documentElement.classList.toggle('zhixu-motion-paused', !!(doc.hidden || !focused || appPaused))
		const reason = failed ? '当前环境无法绘制鼠标特效' : reduced.matches ? '系统已开启减少动态效果，特效暂停' :
			!fine.matches ? '触屏设备不启用鼠标特效' : doc.hidden || !focused || appPaused ? '页面不在前台，特效暂停' : ''
		active = mode !== 'none' && !reason
		if (active && !ensureCanvas()) { failed = true; active = false }
		if (active) bindInputs()
		else { unlisten(inputs); clear() }
		if (canvas) canvas.style.display = active ? 'block' : 'none'
		onState({ active, reason: failed ? '当前环境无法绘制鼠标特效' : reason })
	}
	for (const media of [reduced, fine]) {
		if (media.addEventListener) listen(subscriptions, media, 'change', sync)
		else { media.addListener(sync); subscriptions.push(() => media.removeListener(sync)) }
	}
	listen(subscriptions, win, 'blur', () => { focused = false; sync() })
	listen(subscriptions, win, 'focus', () => { focused = true; sync() })
	listen(subscriptions, doc, 'visibilitychange', sync)
	listen(subscriptions, win, 'resize', resize)
	listen(subscriptions, win, 'hashchange', clear)
	listen(subscriptions, win, 'popstate', clear)
	const runtime = {
		setMode(value) { clear(); water.destroy(); tension.destroy(); mode = normalizePointerMode(value); sync() },
		pause() { appPaused = true; sync() },
		resume() { appPaused = false; focused = doc.hasFocus ? doc.hasFocus() : true; sync() },
		destroy() {
			if (destroyed) return
			destroyed = true
			active = false
			unlisten(inputs)
			unlisten(subscriptions)
			clear()
			water.destroy()
			tension.destroy()
			doc.documentElement.classList.remove('zhixu-motion-paused')
			canvas?.remove()
			canvas = null
			ctx = null
			surface = null
			if (win[ownerKey] === runtime) delete win[ownerKey]
		},
		// 测试使用同一场景状态；应用层不存储或上传这些临时数据。
		get scene() { return scene }
	}
	win[ownerKey] = runtime
	return runtime
}
