/** Trackpad horizontal wheels and Shift+wheel; vertical scrolling stays native. */
export function createHorizontalPager(turn, { threshold = 60, lockMs = 700, resetMs = 260, now = Date.now } = {}) {
	let accumulated = 0, last = -Infinity, lockedUntil = -Infinity
	return event => {
		let dx = Number(event.deltaX) || 0, dy = Number(event.deltaY) || 0
		if (event.shiftKey && !dx) { dx = dy; dy = 0 }
		if (Math.abs(dx) <= Math.abs(dy) * 1.4 || !dx) { accumulated = 0; return }
		event.preventDefault?.()
		const time = now(), scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 600 : 1
		if (time < lockedUntil) return
		if (time - last > resetMs || Math.sign(dx) !== Math.sign(accumulated)) accumulated = 0
		last = time
		accumulated += dx * scale
		if (Math.abs(accumulated) < threshold) return
		turn(accumulated > 0 ? 1 : -1)
		accumulated = 0; lockedUntil = time + lockMs
	}
}
