// Geometry and spring constants from the user's 左右滑动卡片 reference.
// Frames run only while moving; cached pages can suspend the controller.
export function circularDistance(index, center, count) {
	if (!count) return 0
	let d = ((index - center) % count + count) % count
	if (d > count / 2) d -= count
	return d
}
export function coverflowFocus(distance) { return Math.pow(1 - Math.min(1, Math.abs(distance)), 1.7) }
export function coverflowGeometry(distance, width) {
	const a = Math.abs(distance), e = Math.max(0, a - 1), sign = Math.sign(distance)
	return { x: sign * width * (a <= 1 ? .955 * a : .955 + .597 * e), z: width * (a <= 1 ? -1.2 * a : -1.2 - .13 * e), rotation: -sign * (a <= 1 ? 60 * a : 60 + 6 * e) }
}
export function createCoverflow(host, { initial = 0, onChange = () => {}, selector = '.feature-card' } = {}) {
	const win = host.ownerDocument.defaultView, listeners = []
	const reduced = win.matchMedia?.('(prefers-reduced-motion: reduce)')
	let center = initial, target = initial, velocity = 0, frame = 0, lastTime = 0, drag = null, active = true, disposed = false, suppressUntil = 0
	const cards = () => Array.from(host.querySelectorAll(selector))
	const count = () => cards().length
	const indexOf = n => count() ? ((Math.round(n) % count()) + count()) % count() : 0
	const listen = (node, event, fn, options) => { node.addEventListener(event, fn, options); listeners.push(() => node.removeEventListener(event, fn, options)) }
	function render() {
		const list = cards(), width = list[0]?.offsetWidth || host.clientWidth * .6
		for (let i = 0; i < list.length; i++) {
			const el = list[i], d = circularDistance(i, center, list.length), a = Math.abs(d), g = coverflowGeometry(d, width)
			const edge = Math.min(2.65, list.length / 2), fadeFrom = Math.max(.5, edge - .65)
			const focus = coverflowFocus(d)
			el.style.setProperty('--flow-focus', (focus * 100).toFixed(3) + '%')
			el.style.setProperty('--flow-energy', String(focus))
			el.style.transform = `translate3d(${g.x}px,0,${g.z}px) rotateY(${g.rotation}deg)`
			el.style.opacity = String(a <= fadeFrom ? 1 : Math.max(0, 1 - (a - fadeFrom) / Math.max(.01, edge - fadeFrom)))
			el.style.visibility = a > 2.65 ? 'hidden' : 'visible'
			el.style.zIndex = String(100 - Math.round(a * 20))
			el.style.pointerEvents = a > 2.65 ? 'none' : 'auto'
			el.classList.toggle('flow-current', a < .5)
		}
	}
	function cancelFrame() { if (frame) win.cancelAnimationFrame(frame); frame = 0 }
	function tick(now) {
		frame = 0
		if (!active || disposed) return
		const dt = Math.min(48, lastTime ? now - lastTime : 16) / 2000; lastTime = now
		for (let i = 0; i < 2; i++) { velocity += (-170 * (center - target) - 26 * velocity) * dt; center += velocity * dt }
		if (Math.abs(center - target) < .0006 && Math.abs(velocity) < .0006) { center = target; velocity = 0; render(); return }
		render(); frame = win.requestAnimationFrame(tick)
	}
	function animate() {
		if (!active || disposed) return
		if (reduced?.matches) { cancelFrame(); center = target; velocity = 0; render(); return }
		if (!frame) { lastTime = 0; frame = win.requestAnimationFrame(tick) }
	}
	function select(index) {
		if (!count()) return
		target += circularDistance(indexOf(index), target, count()); velocity *= .35
		onChange(indexOf(target)); animate()
	}
	function step(direction) { target = Math.round(target) + direction; velocity *= .35; onChange(indexOf(target)); animate() }
	function down(event) {
		if (!active || event.isPrimary === false || event.button > 0 || event.target.closest?.('button,a,.note-actions,.feature-heart')) return
		cancelFrame(); target = center; velocity = 0
		drag = { id: event.pointerId, x: event.clientX, y: event.clientY, lastX: event.clientX, at: win.performance.now(), center, moved: false }
	}
	function move(event) {
		if (!drag || drag.id !== event.pointerId) return
		const dx = event.clientX - drag.x, dy = event.clientY - drag.y
		if (!drag.moved && Math.abs(dy) > Math.abs(dx) * 1.3 && Math.abs(dy) > 8) { drag = null; return }
		if (!drag.moved && Math.abs(dx) < 6) return
		drag.moved = true
		try { host.setPointerCapture(event.pointerId) } catch { /* Window listeners still finish the drag. */ }
		const width = cards()[0]?.offsetWidth || host.clientWidth * .6, slot = Math.max(1, width * .86), now = win.performance.now()
		velocity = velocity * .55 - (event.clientX - drag.lastX) / slot / Math.max(1, now - drag.at) * 450
		drag.lastX = event.clientX; drag.at = now; center = drag.center - dx / slot
		render(); event.preventDefault?.()
	}
	function up(event) {
		if (!drag || drag.id !== event.pointerId) return
		const data = drag; drag = null
		try { if (host.hasPointerCapture?.(event.pointerId)) host.releasePointerCapture(event.pointerId) } catch { /* No capture. */ }
		if (!data.moved) { target = Math.round(center); animate(); return }
		suppressUntil = win.performance.now() + 400
		if (win.performance.now() - data.at > 90) velocity *= .15
		const projected = center + Math.max(-2, Math.min(2, velocity)) * .18
		target = Math.max(Math.round(data.center) - 2, Math.min(Math.round(data.center) + 2, Math.round(projected)))
		onChange(indexOf(target)); animate()
	}
	function click(event) {
		if (win.performance.now() < suppressUntil) { event.preventDefault(); event.stopPropagation(); return }
		const card = event.target.closest?.(selector), index = cards().indexOf(card)
		if (index >= 0 && Math.abs(circularDistance(index, center, count())) > .4) { event.preventDefault(); event.stopPropagation(); select(index) }
	}
	let wheelTotal = 0, wheelAt = 0
	function wheel(event) {
		const horizontal = Math.abs(event.deltaX) > Math.abs(event.deltaY) || event.shiftKey
		if (!horizontal || !active) return
		event.preventDefault()
		const now = win.performance.now()
		if (now - wheelAt > 180) wheelTotal = 0
		wheelTotal += (event.deltaX || event.deltaY) * (event.deltaMode === 1 ? 16 : 1)
		if (now - wheelAt < 420) return
		if (Math.abs(wheelTotal) >= 36) { step(Math.sign(wheelTotal)); wheelTotal = 0; wheelAt = now }
	}
	listen(host, 'pointerdown', down); listen(win, 'pointermove', move, { passive: false }); listen(win, 'pointerup', up); listen(win, 'pointercancel', up)
	listen(host, 'click', click, true); listen(host, 'wheel', wheel, { passive: false })
	listen(host, 'keydown', event => { if (event.target.closest?.('button,a')) return; if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); step(event.key === 'ArrowLeft' ? -1 : 1) } })
	const resize = win.ResizeObserver ? new win.ResizeObserver(render) : null; resize?.observe(host)
	render()
	return { select, step, refresh: render, setActive(value) { active = Boolean(value); if (!active) { drag = null; cancelFrame(); center = target; velocity = 0 } else render() }, destroy() { disposed = true; cancelFrame(); resize?.disconnect(); listeners.splice(0).forEach(fn => fn()) } }
}
