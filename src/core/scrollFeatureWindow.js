// Sticky preview driven by the nearest text stop; no intercepted vertical wheel.
export function bindScrollFeatureWindow(root, onChange, { active = () => true } = {}) {
	const win = root.ownerDocument.defaultView
	let frame = 0, disposed = false
	function measure() {
		frame = 0
		if (disposed || !active() || win.innerWidth <= 760) return
		const stops = Array.from(root.querySelectorAll('[data-knowledge-stop]'))
		const anchor = Math.min(win.innerHeight * .4, 300)
		let best = 0, distance = Infinity
		stops.forEach((stop, i) => { const d = Math.abs(stop.getBoundingClientRect().top - anchor); if (d < distance) { best = i; distance = d } })
		onChange(best)
	}
	function schedule() { if (!frame && !disposed) frame = win.requestAnimationFrame(measure) }
	win.addEventListener('scroll', schedule, { passive: true }); win.addEventListener('resize', schedule, { passive: true })
	measure()
	return { refresh: schedule, select(index) {
		const stop = root.querySelectorAll('[data-knowledge-stop]')[index]
		if (!stop) return
		const anchor = Math.min(win.innerHeight * .4, 300)
		win.scrollTo?.({ top: Math.max(0, (win.scrollY || 0) + stop.getBoundingClientRect().top - anchor), behavior: win.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ? 'auto' : 'smooth' })
		onChange(index)
	}, destroy() { disposed = true; if (frame) win.cancelAnimationFrame(frame); win.removeEventListener('scroll', schedule); win.removeEventListener('resize', schedule) } }
}
