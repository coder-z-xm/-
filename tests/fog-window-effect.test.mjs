import test from 'node:test'
import assert from 'node:assert/strict'
import { createFogWindowEffect } from '../src/core/fogWindowEffect.js'

function eventTarget() {
	const listeners = new Map()
	return {
		listeners,
		addEventListener(type, callback) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(callback) },
		removeEventListener(type, callback) { listeners.get(type)?.delete(callback); if (!listeners.get(type)?.size) listeners.delete(type) },
		emit(type, event = {}) { for (const callback of listeners.get(type) || []) callback(event) }
	}
}
function classes() {
	const names = new Set()
	return { add: name => names.add(name), remove: name => names.delete(name), contains: name => names.has(name) }
}
function browser({ reduced = false, canvasSupported = true } = {}) {
	const frames = new Map(), observers = {}, canvases = []
	let nextFrame = 0
	const preference = Object.assign(eventTarget(), { matches: reduced })
	const style = new Map(['--blue', '--hero-bands-a', '--hero-bands-b', '--hero-bands-c'].map(name => [name, '#ff0000']))
	function observer(name) {
		return class {
			constructor(callback) { this.callback = callback; this.targets = []; this.disconnected = false; observers[name] = this }
			observe(target) { this.targets.push(target) }
			disconnect() { this.disconnected = true }
		}
	}
	const win = Object.assign(eventTarget(), {
		devicePixelRatio: 2,
		requestAnimationFrame(callback) { frames.set(++nextFrame, callback); return nextFrame },
		cancelAnimationFrame(id) { frames.delete(id) },
		matchMedia: () => preference,
		getComputedStyle: () => ({ getPropertyValue: name => style.get(name) || '' }),
		IntersectionObserver: observer('intersection'), ResizeObserver: observer('resize'), MutationObserver: observer('mutations')
	})
	const doc = Object.assign(eventTarget(), {
		hidden: false, defaultView: win, documentElement: { classList: classes() },
		createElement() {
			const context = {
				draws: 0, heads: [], pixels: null,
				createImageData: (width, height) => ({ data: new Uint8ClampedArray(width * height * 4) }),
				putImageData(image) { this.pixels = image.data.slice() },
				clearRect() {}, drawImage() { this.draws++ },
				createRadialGradient(x, y) { this.head = { x, y }; this.heads.push(this.head); return { addColorStop() {} } },
				fillRect() {}
			}
			const canvas = { context, removed: false, getContext: () => canvasSupported ? context : null, setAttribute() {}, remove() { this.removed = true } }
			canvases.push(canvas)
			return canvas
		}
	})
	const rect = { left: 0, top: 0, width: 800, height: 400 }
	const page = {}, host = Object.assign(eventTarget(), { ownerDocument: doc, closest: () => page, getBoundingClientRect: () => rect })
	const layer = { classList: classes(), children: [], appendChild(canvas) { this.children.push(canvas) } }
	return {
		win, doc, host, layer, frames, observers, canvases, preference, style, rect,
		pump(now) { const callbacks = [...frames.values()]; frames.clear(); for (const callback of callbacks) callback(now) },
		show(visible) { observers.intersection.callback([{ isIntersecting: visible }]) }
	}
}

test('fog pauses offscreen, while hidden and during global motion pause, then resumes one loop', () => {
	const b = browser(), dispose = createFogWindowEffect(b.host, b.layer)
	assert.equal(b.frames.size, 0)
	b.show(true); assert.equal(b.frames.size, 1)
	b.pump(0); b.show(false); assert.equal(b.frames.size, 0)
	b.show(true); assert.equal(b.frames.size, 1)
	b.doc.hidden = true; b.doc.emit('visibilitychange'); assert.equal(b.frames.size, 0)
	b.doc.hidden = false; b.doc.emit('visibilitychange'); assert.equal(b.frames.size, 1)
	b.doc.documentElement.classList.add('zhixu-motion-paused'); b.observers.mutations.callback(); assert.equal(b.frames.size, 0)
	b.doc.documentElement.classList.remove('zhixu-motion-paused'); b.observers.mutations.callback(); assert.equal(b.frames.size, 1)
	dispose(); assert.equal(b.frames.size, 0)
	for (const observer of Object.values(b.observers)) assert.equal(observer.disconnected, true)
	for (const target of [b.win, b.doc, b.host, b.preference]) assert.equal(target.listeners.size, 0)
	assert.equal(b.canvases[0].removed, true)
	dispose()
})

test('single finger movement draws in the glass and releases cleanly; controls keep native touch input', () => {
	const b = browser(), dispose = createFogWindowEffect(b.host, b.layer)
	b.show(true); b.pump(0)
	let prevented = 0
	const target = { closest: () => null }
	b.host.emit('touchstart', { touches: [{ clientX: 100, clientY: 100 }], target })
	b.host.emit('touchmove', { touches: [{ clientX: 500, clientY: 200 }], target, cancelable: true, preventDefault() { prevented++ } })
	b.pump(40); assert.equal(prevented, 1)
	assert.ok(b.canvases[2].context.pixels?.some((value, index) => index % 4 === 3 && value > 0))
	b.host.emit('touchmove', { touches: [{ clientX: 550, clientY: 200 }], target: { closest: () => ({}) }, cancelable: true, preventDefault() { assert.fail('controls must remain native') } })
	b.host.emit('touchend'); b.pump(80)
	dispose(); assert.equal(b.frames.size, 0)
})

test('pointer movement injects a visible trail without needing a click or cancelling input', () => {
	const b = browser(), dispose = createFogWindowEffect(b.host, b.layer)
	b.show(true); b.pump(0)
	const move = (x, y) => b.host.emit('pointermove', { clientX: x, clientY: y, preventDefault() { assert.fail('decorative effect must not consume input') } })
	move(100, 100); b.pump(40)
	move(500, 200); b.pump(80)
	assert.ok(b.canvases[2].context.pixels?.some((value, index) => index % 4 === 3 && value > 0))
	b.host.emit('pointerleave')
	for (let time = 120; time < 8000; time += 100) b.pump(time)
	assert.ok(b.frames.size <= 1)
	dispose()
})

test('reduced motion renders a static surface and responds to preference changes', () => {
	const b = browser({ reduced: true }), dispose = createFogWindowEffect(b.host, b.layer)
	b.show(true)
	assert.equal(b.frames.size, 0)
	assert.ok(b.canvases[0].context.draws > 0)
	assert.equal(b.layer.classList.contains('is-ready'), true)
	b.host.emit('pointermove', { clientX: 200, clientY: 100 })
	assert.equal(b.canvases[2].context.pixels, null)
	b.preference.matches = false; b.preference.emit('change'); assert.equal(b.frames.size, 1)
	b.preference.matches = true; b.preference.emit('change'); assert.equal(b.frames.size, 0)
	dispose()
})

test('the drawn aurora follows a skin change rather than a fixed reference color', () => {
	const b = browser(), dispose = createFogWindowEffect(b.host, b.layer)
	b.show(true); b.pump(0)
	const hasChannel = channel => b.canvases[1].context.pixels.some((value, index) => index % 4 === channel && value > 0)
	assert.equal(hasChannel(0), true)
	for (const name of b.style.keys()) b.style.set(name, '#00ff00')
	b.observers.mutations.callback(); b.pump(250)
	assert.equal(hasChannel(1), true)
	const pixels = b.canvases[1].context.pixels
	assert.ok(pixels.some((value, index) => index % 4 === 1 && value > pixels[index - 1] && pixels[index + 2] > 0))
	dispose()
})

test('missing canvas support keeps the static CSS fallback with no listeners or loops', () => {
	const b = browser({ canvasSupported: false })
	const dispose = createFogWindowEffect(b.host, b.layer)
	assert.equal(b.layer.children.length, 0)
	assert.equal(b.host.listeners.size, 0)
	assert.equal(b.frames.size, 0)
	dispose()
})

test('pointer flow responds on the next display frame instead of waiting for the ambient 30fps refresh', () => {
	const b = browser(), dispose = createFogWindowEffect(b.host, b.layer)
	b.show(true); b.pump(0)
	b.host.emit('pointermove', { clientX: 100, clientY: 100 }); b.pump(16)
	b.host.emit('pointermove', { clientX: 500, clientY: 200 }); b.pump(32)
	assert.ok(b.canvases[2].context.pixels?.some((value, index) => index % 4 === 3 && value > 0))
	dispose()
})

for (const change of ['scroll', 'resize']) test(`${change} rebases a stationary pointer without injecting a false trail`, () => {
	const b = browser(), dispose = createFogWindowEffect(b.host, b.layer)
	b.show(true); b.pump(0)
	b.host.emit('pointermove', { clientX: 300, clientY: 200 }); b.pump(16)
	if (change === 'scroll') { b.rect.top = 100; b.doc.emit('scroll') }
	else { b.rect.width = 500; b.observers.resize.callback() }
	b.host.emit('pointermove', { clientX: 300, clientY: 200 }); b.pump(32)
	assert.equal(b.canvases[2].context.pixels, null)
	// A real movement still draws at the new local coordinates after the rebase.
	b.host.emit('pointermove', { clientX: 350, clientY: 220 }); b.pump(48)
	const pixels = b.canvases[2].context.pixels
	assert.ok(pixels)
	let peak = 3
	for (let index = 7; index < pixels.length; index += 4) if (pixels[index] > pixels[peak]) peak = index
	const grid = b.canvases[2].width
	const x = ((peak - 3) / 4 % grid + .5) / grid, y = (Math.floor((peak - 3) / 4 / grid) + .5) / grid
	assert.ok(Math.abs(x - (350 - b.rect.left) / b.rect.width) < .04)
	assert.ok(Math.abs(y - (220 - b.rect.top) / b.rect.height) < .04)
	dispose()
})

for (const dpr of [1, 2]) for (const surfaceWidth of [600, 1800]) test(`fresh trail head aligns with the displayed canvas, not the outer card (DPR ${dpr}, width ${surfaceWidth})`, () => {
	const b = browser()
	b.win.devicePixelRatio = dpr
	b.rect.width = Math.max(800, surfaceWidth + 160)
	b.rect.height = b.rect.width / 2
	const dispose = createFogWindowEffect(b.host, b.layer)
	const canvas = b.canvases[0], rect = { left: 80, top: 60, width: surfaceWidth, height: surfaceWidth / 2 }
	canvas.getBoundingClientRect = () => rect
	b.observers.resize.callback()
	b.show(true); b.pump(0)
	b.host.emit('pointermove', { clientX: 200, clientY: 100 }); b.pump(16)
	b.host.emit('pointermove', { clientX: 450, clientY: 210 }); b.pump(32)
	const head = canvas.context.head
	assert.ok(head)
	assert.ok(Math.abs(rect.left + head.x / canvas.width * rect.width - 450) < .01)
	assert.ok(Math.abs(rect.top + head.y / canvas.height * rect.height - 210) < .01)
	// Moving the surface and its pointer together preserves the same local point.
	rect.left += 35; rect.top += 20; rect.width *= 1.25; rect.height *= 1.25
	b.observers.resize.callback()
	b.host.emit('pointermove', { clientX: 500, clientY: 260 }); b.pump(48)
	assert.ok(Math.abs(rect.left + canvas.context.head.x / canvas.width * rect.width - 500) < .01)
	assert.ok(Math.abs(rect.top + canvas.context.head.y / canvas.height * rect.height - 260) < .01)
	dispose()
})

test('pointer entry immediately shows a stable head even without a second movement', () => {
	const b = browser(), dispose = createFogWindowEffect(b.host, b.layer)
	b.show(true); b.pump(0)
	b.host.emit('pointerenter', { clientX: 300, clientY: 200 }); b.pump(16)
	const ctx = b.canvases[0].context, count = ctx.heads.length
	assert.ok(count > 0)
	b.pump(600)
	assert.ok(ctx.heads.length > count, 'idle hover stays visible')
	dispose()
})

test('skin notifications and duplicate visibility callbacks preserve the hovered point and one animation loop', () => {
	const b = browser(), dispose = createFogWindowEffect(b.host, b.layer)
	b.show(true); b.pump(0)
	b.host.emit('pointerenter', { clientX: 300, clientY: 200 }); b.pump(16)
	const ctx = b.canvases[0].context, count = ctx.heads.length
	const scheduled = [...b.frames.keys()]
	b.observers.mutations.callback(); b.show(true)
	assert.deepEqual([...b.frames.keys()], scheduled, 'harmless updates do not restart the loop')
	b.pump(32)
	assert.ok(ctx.heads.length > count)
	assert.deepEqual(ctx.head, { x: 600, y: 400 })
	dispose()
})

test('same-size resize notifications preserve the hover feedback', () => {
	const b = browser(), dispose = createFogWindowEffect(b.host, b.layer)
	b.show(true); b.pump(0)
	b.host.emit('pointerenter', { clientX: 300, clientY: 200 }); b.pump(16)
	const ctx = b.canvases[0].context, count = ctx.heads.length
	b.observers.resize.callback()
	assert.ok(ctx.heads.length > count)
	dispose()
})

test('foreground resume restores a hovered point without requiring another pointer move', () => {
	const b = browser(), dispose = createFogWindowEffect(b.host, b.layer)
	b.show(true); b.pump(0)
	b.host.emit('pointerenter', { clientX: 300, clientY: 200 }); b.pump(16)
	const ctx = b.canvases[0].context, count = ctx.heads.length
	b.doc.hidden = true; b.doc.emit('visibilitychange')
	b.doc.hidden = false; b.doc.emit('visibilitychange'); b.pump(100)
	assert.ok(ctx.heads.length > count)
	assert.deepEqual(ctx.head, { x: 600, y: 400 })
	dispose()
})

test('slow small pointer movements still inject a visible flow', () => {
	const b = browser(), dispose = createFogWindowEffect(b.host, b.layer)
	b.show(true); b.pump(0)
	b.host.emit('pointerenter', { clientX: 300, clientY: 200 }); b.pump(16)
	for (let i = 1; i <= 12; i++) {
		b.host.emit('pointermove', { clientX: 300 + i * .25, clientY: 200 }); b.pump(16 + i * 16)
	}
	assert.ok(b.canvases[2].context.pixels?.some((value, index) => index % 4 === 3 && value > 0))
	dispose()
})
