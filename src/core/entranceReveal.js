/** Scroll entry/re-entry only; CSS uses `translate` so card transforms stay intact. */
export const ENTRANCE_SELECTORS = [
	'.hero-copy > .title-english',
	'.hero-title',
	'.hero-copy > .hero-desc',
	'.hero-actions',
	'.hero-side',
	'.knowledge-book',
	'.section-head',
	'.feature-index-section .lab-card',
	'.featured-section .feature-stage',
	'.recent-section .note',
	'.history-section .history-window'
]

export function createEntranceReveal(root, options = {}) {
	const view = root?.ownerDocument?.defaultView || (typeof window !== 'undefined' ? window : null)
	if (!root?.querySelectorAll || typeof view?.IntersectionObserver !== 'function') return () => {}
	const selectors = options.selectors || ENTRANCE_SELECTORS
	const selector = (Array.isArray(selectors) ? selectors : [selectors]).join(',')
	if (!selector) return () => {}
	const offset = Number.isFinite(options.offset) ? Math.abs(options.offset) : 24
	const staggerMs = Number.isFinite(options.staggerMs) ? Math.max(0, options.staggerMs) : 110
	const maxDelayMs = Number.isFinite(options.maxDelayMs) ? Math.max(0, options.maxDelayMs) : 440
	const records = new Map()
	const preference = view.matchMedia?.('(prefers-reduced-motion: reduce)')
	let observer, mutations, disposed = false, generation = 0
	let scrollListening = false, lastScroll = 0, scrollDirection = 0
	const scrollPosition = () => Number(view.scrollY ?? view.pageYOffset ?? root.ownerDocument?.scrollingElement?.scrollTop ?? 0) || 0
	function trackScroll() {
		const next = scrollPosition()
		if (next !== lastScroll) scrollDirection = next > lastScroll ? 1 : -1
		lastScroll = next
	}

	function restore(target, record) {
		target.classList.toggle('home-reveal', record.hadReveal)
		target.classList.toggle('home-revealed', record.hadRevealed)
		for (const [name, value, priority] of record.styles) {
			if (value) target.style.setProperty(name, value, priority)
			else target.style.removeProperty(name)
		}
	}

	function stop() {
		generation++
		if (scrollListening) view.removeEventListener?.('scroll', trackScroll)
		scrollListening = false
		observer?.disconnect()
		mutations?.disconnect()
		observer = mutations = undefined
		for (const [target, record] of records) restore(target, record)
		records.clear()
	}

	function side(rect, bounds, previous = 1) {
		const top = bounds?.top ?? 0
		const bottom = bounds?.bottom ?? view.innerHeight ?? root.ownerDocument?.documentElement?.clientHeight ?? 0
		if (rect?.bottom <= top) return -1
		if (rect?.top >= bottom) return 1
		return previous
	}

	function collect() {
		if (!observer || disposed) return
		for (const [target, record] of records) {
			if (root.contains(target)) continue
			observer.unobserve(target)
			restore(target, record)
			records.delete(target)
		}
		// Read geometry before changing any styles, avoiding a layout flush per row.
		const additions = Array.from(root.querySelectorAll(selector))
			.filter(target => !records.has(target))
			.map(target => ({ target, direction: side(target.getBoundingClientRect?.()) }))
		for (const { target, direction } of additions) {
			const record = {
				visible: false,
				direction,
				hadReveal: target.classList.contains('home-reveal'),
				hadRevealed: target.classList.contains('home-revealed'),
				styles: ['--reveal-offset', '--reveal-delay'].map(name => [name, target.style.getPropertyValue(name), target.style.getPropertyPriority(name)])
			}
			records.set(target, record)
			target.style.setProperty('--reveal-offset', `${direction * offset}px`)
			target.style.setProperty('--reveal-delay', '0ms')
			target.classList.remove('home-revealed')
			target.classList.add('home-reveal')
			observer.observe(target)
		}
	}

	function start() {
		if (disposed || preference?.matches) return
		const currentGeneration = ++generation
		lastScroll = scrollPosition()
		scrollDirection = 0
		try {
			observer = new view.IntersectionObserver(entries => {
				if (!observer || disposed || currentGeneration !== generation) return
				trackScroll()
				let order = 0
				for (const entry of entries) {
					const target = entry.target, record = records.get(target)
					if (!record) continue
					if (!entry.isIntersecting) {
						record.visible = false
						record.direction = side(entry.boundingClientRect, entry.rootBounds, record.direction)
						target.style.setProperty('--reveal-offset', `${record.direction * offset}px`)
						target.style.setProperty('--reveal-delay', '0ms')
						target.classList.remove('home-revealed')
					} else if (!record.visible) {
						record.visible = true
						if (scrollDirection) record.direction = scrollDirection
						target.style.setProperty('--reveal-offset', `${record.direction * offset}px`)
						target.style.setProperty('--reveal-delay', `${Math.min(order++ * staggerMs, maxDelayMs)}ms`)
						target.classList.add('home-revealed')
					}
				}
			}, { threshold: 0, rootMargin: options.rootMargin || '0px 0px -24px 0px' })
			if (view.addEventListener) {
				view.addEventListener('scroll', trackScroll, { passive: true })
				scrollListening = true
			}
			collect()
			if (typeof view.MutationObserver === 'function') {
				mutations = new view.MutationObserver(() => {
					if (disposed || currentGeneration !== generation) return
					try { collect() } catch { stop() }
				})
				mutations.observe(root, { childList: true, subtree: true })
			}
		} catch {
			// Unsupported observers or invalid DOM must leave all content readable.
			stop()
		}
	}

	function updatePreference() { stop(); start() }
	if (preference?.addEventListener) preference.addEventListener('change', updatePreference)
	else preference?.addListener?.(updatePreference)
	start()
	return () => {
		if (disposed) return
		disposed = true
		if (preference?.removeEventListener) preference.removeEventListener('change', updatePreference)
		else preference?.removeListener?.(updatePreference)
		stop()
	}
}
