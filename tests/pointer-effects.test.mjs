import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { createPointerRenderer, createPointerScene, drawPointerScene, normalizePointerMode } from '../src/core/pointerEffectRenderer.js'
import { sampleWaterField, waterFront, waterLifetime, waterSources, waterStrength, REFLECTION_LIFETIME, WATER_LIFETIME, WATER_TRAVEL_TIME } from '../src/core/waterField.js'
import { createSurfaceTension } from '../src/core/surfaceTension.js'

class Target {
	listeners = new Map()
	addEventListener(name, callback) { if (!this.listeners.has(name)) this.listeners.set(name, new Set()); this.listeners.get(name).add(callback) }
	removeEventListener(name, callback) { this.listeners.get(name)?.delete(callback) }
	emit(name, event = {}) { for (const callback of [...(this.listeners.get(name) || [])]) callback(event) }
	get count() { return [...this.listeners.values()].reduce((count, set) => count + set.size, 0) }
}
function context2d() {
	const ctx = { radii: [], arcs: [], fills: [], lines: 0, strokes: 0, clears: 0, imageUploads: 0, globalAlpha: 1 }
	for (const key of ['save', 'restore', 'clearRect', 'setTransform', 'beginPath', 'moveTo', 'closePath', 'stroke', 'translate', 'rotate', 'scale', 'ellipse', 'drawImage', 'putImageData']) ctx[key] = () => {}
	ctx.createRadialGradient = () => ({ addColorStop() {} })
	ctx.arc = (x, y, radius) => { ctx.radii.push(radius); ctx.arcs.push({ x, y, radius }) }
	ctx.fill = () => ctx.fills.push(ctx.globalAlpha)
	ctx.lineTo = () => ctx.lines++
	ctx.stroke = () => ctx.strokes++
	ctx.clearRect = () => ctx.clears++
	ctx.putImageData = () => ctx.imageUploads++
	ctx.createImageData = (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) })
	return ctx
}
function environment() {
	const win = new Target(), doc = new Target(), media = new Map(), frames = new Map(), attached = [], created = []
	let time = 0, sequence = 0
	const classes = new Set()
	const surface = { isConnected: true, classList: { contains: name => name === 'theme-dark' } }
	Object.assign(win, {
		innerWidth: 300, innerHeight: 200, devicePixelRatio: 3, performance: { now: () => time },
		getSelection: () => ({ isCollapsed: !doc.selected }),
		getComputedStyle: () => ({ getPropertyValue: () => '#8473ff' }),
		requestAnimationFrame: fn => { frames.set(++sequence, fn); return sequence },
		cancelAnimationFrame: id => frames.delete(id),
		matchMedia: query => {
			if (!media.has(query)) media.set(query, Object.assign(new Target(), { matches: !query.includes('reduced-motion') }))
			return media.get(query)
		}
	})
	Object.assign(doc, {
		hidden: false, selected: false, hasFocus: () => true,
		documentElement: { classList: { toggle: (name, value) => value ? classes.add(name) : classes.delete(name), remove: name => classes.delete(name) } },
		querySelector: () => surface,
		querySelectorAll: () => attached.filter(element => element.attrs['data-zhixu-pointer-effects']),
		getElementById: () => null,
		createElement: name => {
			assert.equal(name, 'canvas', 'effects must never add a page distortion layer')
			created.push(name)
			const ctx = context2d()
			return { attrs: {}, style: {}, ctx, getContext: () => ctx, setAttribute(key, value) { this.attrs[key] = value }, remove() { const at = attached.indexOf(this); if (at >= 0) attached.splice(at, 1) } }
		},
		body: { appendChild: element => attached.push(element) }
	})
	const target = { closest: selector => selector === '.page' ? surface : null }
	const blocked = { closest: selector => selector === '.page' ? surface : {} }
	const event = (x = 30, y = 40, extra = {}) => ({ clientX: x, clientY: y, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, buttons: 0, detail: 1, target, ...extra })
	const click = (x = 30, y = 40, extra = {}) => { doc.emit('pointerdown', event(x, y, extra)); doc.emit('pointerup', event(x, y, extra)); doc.emit('click', event(x, y, extra)) }
	const step = milliseconds => {
		time += milliseconds
		const callbacks = [...frames.values()]
		frames.clear()
		callbacks.forEach(fn => fn(time))
	}
	const states = []
	const renderer = createPointerRenderer({ win, doc, onState: state => states.push(state) })
	return { win, doc, media, frames, attached, created, event, target, blocked, click, step, states, renderer, classes }
}

test('none is the default and needs no canvas, input listeners or animation', () => {
	const e = environment(); e.renderer.setMode('none')
	assert.equal(e.attached.length, 0)
	assert.equal(e.doc.listeners.get('pointermove')?.size || 0, 0)
	assert.equal(e.frames.size, 0)
	assert.equal(normalizePointerMode({}), 'none')
})

test('two independent clicks retain both wave sources during overlapping propagation', () => {
	const e = environment(); e.renderer.setMode('ripple'); e.click(40, 70); e.step(600); e.click(170, 80)
	assert.equal(e.renderer.scene.waves.length, 2)
	assert.equal(e.renderer.scene.stars.length, 0)
	e.step(800)
	assert.equal(e.renderer.scene.waves.length, 2)
	const wave = e.renderer.scene.waves[0]
	assert.ok(waterFront(wave, 1000) > 0 && waterFront(wave, 1000) < wave.range)
	assert.equal(waterFront(wave, WATER_TRAVEL_TIME), wave.range)
	e.step(WATER_LIFETIME)
	assert.equal(e.renderer.scene.waves.length, 0)
	assert.equal(e.frames.size, 0)
})

test('switches hard-separate ripple, star trail and none; one overlay survives repeated switches', () => {
	const e = environment(); e.renderer.setMode('ripple'); e.click(); e.step(100)
	e.renderer.setMode('trail')
	assert.equal(e.renderer.scene.waves.length, 0)
	assert.equal(e.frames.size, 0)
	e.doc.emit('pointermove', e.event(90, 100)); e.step(80)
	assert.ok(e.renderer.scene.stars.length > 0)
	assert.equal(e.renderer.scene.waves.length, 0)
	e.renderer.setMode('ripple')
	assert.equal(e.renderer.scene.stars.length, 0)
	e.click(); e.renderer.setMode('none')
	assert.equal(e.frames.size, 0)
	assert.equal(e.attached.length, 1)
	assert.equal(e.attached[0].style.display, 'none')
	assert.equal(e.renderer.scene.waves.length + e.renderer.scene.stars.length, 0)
})

test('draw guards exclude a different effect even if foreign state is accidentally present', () => {
	const e = environment(); e.renderer.setMode('trail')
	e.renderer.scene.waves.push({ x: 5, y: 5, range: 1000, time: 0 })
	e.doc.emit('pointermove', e.event(90, 100)); e.step(180)
	assert.ok(e.attached[0].ctx.radii.every(radius => radius < 1))
	e.renderer.setMode('ripple'); e.click(); e.renderer.scene.star(5, 5, 0); e.step(100)
	assert.equal(e.attached[0].ctx.lines, 7, 'only the earlier single star path was drawn')
})

test('dragging, cancellation, text selection, inputs and touch never create click waves', () => {
	for (const scenario of ['drag', 'cancel', 'selection', 'input', 'touch', 'keyboard']) {
		const e = environment(); e.renderer.setMode('ripple')
		if (scenario === 'selection') e.doc.selected = true
		if (scenario === 'input') e.click(30, 40, { target: e.blocked })
		else if (scenario === 'touch') e.click(30, 40, { pointerType: 'touch' })
		else if (scenario === 'keyboard') e.click(30, 40, { detail: 0 })
		else {
			e.doc.emit('pointerdown', e.event())
			if (scenario === 'drag') e.doc.emit('pointermove', e.event(80, 90, { buttons: 1 }))
			if (scenario === 'cancel') e.doc.emit('pointercancel', e.event())
			e.doc.emit('pointerup', e.event()); e.doc.emit('click', e.event())
		}
		assert.equal(e.renderer.scene.waves.length, 0, scenario)
	}
})

test('completed normal button clicks are not prevented; own toggle is suppressed', () => {
	const e = environment(); e.renderer.setMode('ripple')
	let prevented = false, activated = false
	e.doc.addEventListener('click', () => { activated = true })
	e.click(30, 40, { preventDefault() { prevented = true } })
	assert.equal(activated, true); assert.equal(prevented, false)
	assert.equal(e.renderer.scene.waves.length, 1)
	e.click(30, 40, { target: e.blocked })
	assert.equal(e.renderer.scene.waves.length, 0)
})

test('route changes, blur and reduced motion clear animations without accumulating old waves', () => {
	const e = environment(); e.renderer.setMode('ripple')
	for (const [target, event] of [[e.win, 'hashchange'], [e.win, 'popstate'], [e.win, 'blur']]) {
		e.click(); target.emit(event)
		assert.equal(e.renderer.scene.waves.length, 0)
		assert.equal(e.frames.size, 0)
		if (event === 'blur') { assert.ok(e.classes.has('zhixu-motion-paused')); e.win.emit('focus') }
	}
	const reduced = e.win.matchMedia('(prefers-reduced-motion: reduce)')
	reduced.matches = true; reduced.emit('change'); e.click()
	assert.equal(e.renderer.scene.waves.length, 0)
	assert.equal(e.states.at(-1).active, false)
	assert.match(e.states.at(-1).reason, /减少动态/)
})

test('coarse-pointer devices remain inactive and resize limits pixel cost', () => {
	const e = environment(); const fine = e.win.matchMedia('(hover: hover) and (pointer: fine)')
	fine.matches = false; e.renderer.setMode('trail'); e.doc.emit('pointermove', e.event())
	assert.equal(e.attached.length, 0); assert.equal(e.frames.size, 0)
	fine.matches = true; fine.emit('change')
	e.win.innerWidth = 4000; e.win.innerHeight = 2400; e.win.emit('resize')
	assert.ok(e.attached[0].width * e.attached[0].height < 6100000)
})

test('hot-recreated runtimes remove the prior owner, and destroy removes all listeners and canvas', () => {
	const e = environment(); e.renderer.setMode('trail'); e.doc.emit('pointermove', e.event())
	const previousCount = e.doc.count + e.win.count
	const second = createPointerRenderer({ win: e.win, doc: e.doc })
	second.setMode('trail')
	assert.equal(e.attached.length, 1)
	assert.equal(e.doc.count + e.win.count, previousCount)
	assert.equal(e.frames.size, 0)
	second.destroy(); second.destroy()
	assert.equal(e.doc.count + e.win.count, 0)
	assert.equal(e.attached.length, 0)
	assert.equal(e.frames.size, 0)
	assert.equal([...e.media.values()].reduce((sum, media) => sum + media.count, 0), 0)
})

test('sparkles twinkle repeatedly and particles/wave sources stay bounded', () => {
	const scene = createPointerScene(() => 0.25)
	scene.star(0, 0, 0)
	const brightness = []
	for (let time = 10; time < 800; time += 25) {
		const ctx = context2d(); drawPointerScene(ctx, scene, time, '#abcdef', true); brightness.push(ctx.fills[0])
	}
	let peaks = 0
	for (let i = 1; i < brightness.length - 1; i++) if (brightness[i] > brightness[i - 1] && brightness[i] > brightness[i + 1]) peaks++
	assert.ok(peaks >= 2)
	for (let i = 0; i < 200; i++) scene.move(i * 20, i, i * 8)
	assert.ok(scene.stars.length <= 120)
	for (let i = 0; i < 10; i++) scene.click(i, i, 0, 'ripple')
	assert.equal(scene.waves.length, 6)
	assert.equal(scene.prune(WATER_LIFETIME + 2000), false)
})

test('signed wave superposition produces both enhancement and cancellation without page displacement', () => {
	const a = { x: 0, y: 0, time: 0, range: 1000 }, b = { ...a, x: -38 }
	const x = waterFront(a, 600) - 19
	const one = sampleWaterField([a], x, 0, 600).height
	const same = sampleWaterField([a, a], x, 0, 600).height
	assert.ok(Math.abs(same - one * 2) < 1e-9)
	const other = sampleWaterField([b], x, 0, 600).height
	const combined = sampleWaterField([a, b], x, 0, 600).height
	assert.ok(one * other < 0)
	assert.ok(Math.abs(combined) < Math.max(Math.abs(one), Math.abs(other)) * 0.4)
	assert.equal(sampleWaterField([a], 100, 0, WATER_LIFETIME + 1).height, 0)
})

test('scroll preserves existing water and star particles until their natural expiry', () => {
	const e = environment(); e.renderer.setMode('ripple'); e.click(); e.step(300)
	e.doc.emit('pointermove', e.event(90, 100)); e.step(30)
	assert.equal(e.renderer.scene.contact, null)
	e.doc.emit('scroll')
	assert.equal(e.renderer.scene.waves.length, 1)
	assert.equal(e.frames.size, 1)
	e.renderer.setMode('trail'); e.doc.emit('pointermove', e.event(90, 100)); e.step(30)
	const count = e.renderer.scene.stars.length
	e.doc.emit('scroll')
	assert.equal(e.renderer.scene.stars.length, count)
	assert.ok(count > 0)
})

test('legacy surface contact settles, while lightweight ripple does not run a hover animation', () => {
	const scene = createPointerScene()
	scene.touch(10, 20, 0); scene.touch(70, 40, 16)
	for (let time = 16; time <= 320; time += 16) scene.prune(time)
	assert.ok(scene.contact.x > 10 && scene.contact.x < 75)
	assert.ok(scene.contact.y > 20 && scene.contact.y < 45)
	scene.prune(1200)
	assert.equal(scene.contact, null)
	const e = environment(); e.renderer.setMode('ripple'); e.doc.emit('pointermove', e.event(40, 40)); e.step(30)
	assert.equal(e.renderer.scene.contact, null)
	assert.equal(e.frames.size, 0)
	e.renderer.setMode('trail')
	assert.equal(e.renderer.scene.contact, null)
})

test('surface refraction is confined to an 84px pointer lens, never a full-page filter', () => {
	const attached = [], created = []
	const node = name => {
		const value = { name, attrs: {}, style: {}, children: [], setAttribute(key, val) { this.attrs[key] = String(val) },
			appendChild(child) { this.children.push(child) }, remove() { const i = attached.indexOf(this); if (i >= 0) attached.splice(i, 1) } }
		created.push(value); return value
	}
	const doc = {
		createElementNS: (_, name) => node(name),
		createElement: name => name === 'canvas' ? { getContext: () => context2d(), toDataURL: () => 'data:image/png;base64,test' } : node(name),
		body: { appendChild: value => attached.push(value) }
	}
	const tension = createSurfaceTension({ win: { CSS: { supports: () => true } }, doc })
	const contact = { x: 233, y: 178, tx: 240, ty: 180, vx: 300, vy: 20, strength: 0.8 }
	tension.draw(contact); tension.draw(contact)
	assert.equal(attached.length, 2)
	const lens = attached.find(item => item.name === 'div')
	assert.match(lens.style.cssText, /width:84px;height:84px/)
	assert.doesNotMatch(lens.style.cssText, /inset:0|width:100%|height:100%/)
	assert.equal(lens.style.visibility, 'visible')
	assert.ok(Number(created.find(item => item.name === 'feDisplacementMap').attrs.scale) <= 8)
	const offsets = created.filter(item => item.name === 'feOffset')
	assert.ok(Number(offsets[0].attrs.dx) > 0 && Number(offsets[1].attrs.dx) < 0)
	assert.equal(created.filter(item => item.name === 'feColorMatrix').length, 3)
	const ctx = context2d()
	drawPointerScene(ctx, { waves: [], stars: [], contact }, 100, '#8473ff', true)
	assert.equal(ctx.radii.length, 0, 'surface contact has no bubble outline')
	assert.equal(ctx.fills.length, 0)
	tension.clear(); assert.equal(lens.style.visibility, 'hidden')
	tension.destroy(); assert.equal(attached.length, 0)
})

test('water spread reaches the farthest viewport corner without applying a page filter', () => {
	const scene = createPointerScene()
	scene.click(300, 250, 0, 'ripple', 1440, 900)
	const wave = scene.waves[0]
	assert.equal(wave.range, Math.hypot(1140, 650))
	assert.ok(Math.abs(waterFront(wave, 4500) - wave.range) < 1e-9)
	assert.equal(sampleWaterField([wave], wave.x + wave.range + 1, wave.y, 1000).height, 0)
})

test('a reflected arc starts at wall contact, then travels back into the viewport', () => {
	const scene = createPointerScene()
	scene.click(100, 200, 0, 'ripple', 800, 600)
	const wave = scene.waves[0]
	const hit = wave.x * WATER_TRAVEL_TIME / wave.range
	assert.equal(waterSources([wave], hit - 0.01).filter(source => source.reflected).length, 0)
	const reflected = waterSources([wave], hit + 50).find(source => source.edge === 'left')
	assert.ok(reflected)
	assert.equal(reflected.x, -100)
	assert.equal(reflected.y, 200)
	assert.ok(Math.abs(reflected.startAt - hit) < 1e-9)
	const first = reflected.x + waterFront(reflected, hit + 50)
	const later = reflected.x + waterFront(reflected, hit + 150)
	assert.ok(first > 0 && later > first, 'left-wall return travels right into the page')
	assert.ok(waterStrength(reflected, hit + 50) < waterStrength(wave, hit + 50))
})

test('all four edges reflect and simultaneous corner contacts remain continuous', () => {
	const scene = createPointerScene()
	scene.click(100, 100, 0, 'ripple', 600, 600)
	const wave = scene.waves[0]
	const firstHit = 100 * WATER_TRAVEL_TIME / wave.range
	const first = waterSources([wave], firstHit + 1).filter(source => source.reflected)
	assert.deepEqual(first.map(source => source.edge).sort(), ['left', 'top'])
	const lastHit = 500 * WATER_TRAVEL_TIME / wave.range
	const sources = waterSources([wave], lastHit + 1).filter(source => source.reflected)
	assert.deepEqual(sources.map(source => source.edge).sort(), ['bottom', 'left', 'right', 'top'])
	assert.equal(sources.find(source => source.edge === 'right').x, 1100)
	assert.equal(sources.find(source => source.edge === 'bottom').y, 1100)
	assert.ok(sources.every(source => source.gain < 1))
})

test('reflected fields add to interference, fade out and leave no endless animation', () => {
	const scene = createPointerScene()
	scene.click(100, 200, 0, 'ripple', 800, 600)
	const wave = scene.waves[0]
	const time = wave.x * WATER_TRAVEL_TIME / wave.range + 200
	const incidentOnly = { x: wave.x, y: wave.y, time: wave.time, range: wave.range }
	assert.notEqual(sampleWaterField([wave], 20, 200, time).height, sampleWaterField([incidentOnly], 20, 200, time).height)
	const reflected = waterSources([wave], time).find(source => source.edge === 'left')
	assert.equal(waterStrength(reflected, reflected.startAt + REFLECTION_LIFETIME), 0)
	assert.equal(waterSources([wave], waterLifetime(wave) + 1).length, 0)
	assert.equal(scene.prune(waterLifetime(wave) + 1), false)
	const e = environment(); e.renderer.setMode('ripple'); e.click()
	e.step(waterLifetime(e.renderer.scene.waves[0]) + 1)
	assert.equal(e.frames.size, 0)
})

test('preference cycle is none/ripple/trail, persisted, restored, and initialized only once', () => {
	const source = fs.readFileSync(new URL('../src/core/pointerEffects.js', import.meta.url), 'utf8')
	const code = source.replace(/^import .*$/gm, '').replace(/export /g, '').replace(/if \(import.meta.hot\).*$/gm, '')
	let saved = '', initialized = 0
	const modes = []
	function load() {
		const context = { ref: value => ({ value }), reactive: value => value, normalizePointerMode, POINTER_MODES: ['none', 'ripple', 'trail'],
			window: {}, document: {}, createPointerRenderer: () => { initialized++; return { setMode: mode => modes.push(mode), resume() {}, pause() {}, destroy() {} } },
			uni: { getStorageSync: () => saved, setStorageSync: (key, value) => { saved = value } } }
		vm.createContext(context)
		return vm.runInContext(code + ';({initPointerEffects,cyclePointerEffect,pointerEffectMode})', context)
	}
	const api = load(); api.initPointerEffects(); api.initPointerEffects()
	assert.equal(initialized, 1)
	api.cyclePointerEffect(); assert.equal(saved, 'ripple')
	api.cyclePointerEffect(); assert.equal(saved, 'trail')
	const restored = load(); restored.initPointerEffects(); assert.equal(restored.pointerEffectMode.value, 'trail')
	api.cyclePointerEffect(); assert.equal(saved, 'none')
})

test('lightweight ripple uses one capped canvas with no sampled wave field or refraction layer', () => {
	const e = environment()
	e.win.CSS = { supports: () => true }
	e.win.innerWidth = 4000; e.win.innerHeight = 2400
	e.renderer.setMode('ripple')
	for (let i = 0; i < 6; i++) e.click(100 + i * 100, 200)
	e.step(400)
	assert.deepEqual(e.created, ['canvas'])
	const canvas = e.attached[0]
	assert.ok(canvas.width * canvas.height < 1420000)
	assert.equal(canvas.ctx.imageUploads, 0)
	assert.ok(canvas.ctx.strokes <= 36, 'two incident rings and at most one return per edge and click')
	e.renderer.destroy()
})

test('ripple caps redraws at about 30fps and stops scheduling once all waves expire', () => {
	const e = environment(); e.renderer.setMode('ripple'); e.click(); e.step(1)
	const ctx = e.attached[0].ctx, before = ctx.clears
	e.step(8); assert.equal(ctx.clears, before)
	e.step(25); assert.ok(ctx.clears > before)
	e.step(waterLifetime(e.renderer.scene.waves[0]) + 1)
	assert.equal(e.frames.size, 0)
})

test('lightweight ripple reaches full range faster and still draws reflected arcs at the viewport edges', () => {
	const e = environment()
	e.win.innerWidth = 800; e.win.innerHeight = 600
	e.renderer.setMode('ripple'); e.click(100, 200)
	const wave = e.renderer.scene.waves[0]
	assert.ok(waterFront(wave, 900) >= wave.range / 2)
	e.step(400)
	assert.ok(e.attached[0].ctx.arcs.some(arc => arc.x === -100 && arc.y === 200), 'left-edge reflection is rendered')
	e.renderer.destroy()
})
