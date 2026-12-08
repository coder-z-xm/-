const tabs = new Set(['pages/index/index', 'pages/notes/notes', 'pages/share/share', 'pages/mine/mine'])
let current = '', trail = [], attached = false, returningTo = ''
export function recordTabRoute(route) {
	const next = String(route || '').replace(/^\/?(?:#\/)?/, '').split('?')[0]
	if (!tabs.has(next) || next === current) return
	if (next === returningTo) returningTo = ''
	else if (current) trail = [...trail.slice(-29), current]
	current = next
}
export function previousTabRoute() {
	let previous = trail.pop()
	while (previous === current) previous = trail.pop()
	returningTo = previous || 'pages/index/index'
	return '/' + returningTo
}
export function observeTabNavigation(route) {
	recordTabRoute(route)
	if (attached || typeof window === 'undefined') return
	attached = true
	window.addEventListener('hashchange', () => recordTabRoute(window.location.hash.replace(/^#\//, '')))
}
