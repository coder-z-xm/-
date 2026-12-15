// A tab may already be mounted while still hidden. Keep the request pending
// until its curve has a visible layout, then scroll through uni-app's page API.
export async function scrollToReviewPanel({ element, current, tick, scroll, clock = globalThis }) {
	const frame = () => new Promise(resolve => clock.requestAnimationFrame ? clock.requestAnimationFrame(resolve) : clock.setTimeout(resolve, 16))
	const visible = node => node && node.isConnected !== false && node.getClientRects().length > 0 && node.getBoundingClientRect().height > 0
	await tick()
	let node
	for (let attempt = 0; attempt < 60; attempt++) {
		if (!current()) return false
		node = element()
		if (visible(node)) break
		await frame()
	}
	if (!current() || !visible(node)) return false
	const stackWindow = node.closest?.('.recent-card-view')?.querySelector('.card-stack-window')
	stackWindow?.getBoundingClientRect?.()
	if (stackWindow?.getAnimations) await Promise.all(stackWindow.getAnimations().map(animation => animation.finished.catch(() => {})))
	else if (stackWindow) await new Promise(resolve => clock.setTimeout(resolve, 320))
	await frame()
	if (!current() || !visible(node)) return false
	const scrollTop = Math.max(0, (clock.scrollY || clock.pageYOffset || 0) + node.getBoundingClientRect().top - 96)
	const reduced = clock.matchMedia?.('(prefers-reduced-motion: reduce)').matches
	return new Promise(resolve => {
		try { scroll({ scrollTop, duration: reduced ? 0 : 300, success: () => resolve(current()), fail: () => resolve(false) }) }
		catch { resolve(false) }
	})
}
