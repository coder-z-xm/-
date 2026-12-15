// Same 7px ruler and twelve-bar lens as the local 时间轴 reference.
export function timelineLens(offset = 0) {
	const step = 7, tallest = 22, heights = [22, 18, 15, 12, 10, 8], inks = [100, 52, 30, 15, 5, 0]
	const phase = ((offset % step) + step) % step
	return { x: -phase, bars: Array.from({ length: 12 }, (_, index) => {
		const distance = Math.min(Math.abs((index - 5) * step - phase) / step, 5), from = Math.floor(distance), to = Math.min(from + 1, 5)
		const interpolate = values => values[from] + (values[to] - values[from]) * (distance - from)
		return { scale: interpolate(heights) / tallest, ink: interpolate(inks) }
	}) }
}
export function timelineDateLabel(key) {
	const date = new Date(key + 'T12:00:00')
	if (Number.isNaN(date.getTime())) return key
	return ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][date.getDay()] + ' ' + date.getDate() + ' ' + ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][date.getMonth()]
}
export function timelineIconStyle(index, columns = 3) {
	return { '--apart-x': `${38 + index % columns * 88}px`, '--apart-y': `${38 + Math.floor(index / columns) * 82}px`, '--pile-x': `${38 + index % 3 * 11}px`, '--pile-y': `${55 + Math.floor(index / 3) % 3 * 5}px`, '--lean': `${(index * 11 % 25) - 12}deg` }
}

export function bindTimelineResize(host, change, initial = 294, options = {}) {
	let height = initial, pinch = null
	const update = next => { height = Math.max(294, Math.min(1000, Math.round(next))); change(height) }
	const distance = touches => Math.hypot(touches[0].clientX-touches[1].clientX,touches[0].clientY-touches[1].clientY)
	const wheel = event => { if (!event.ctrlKey || options.wheel==='shift'&&!event.shiftKey) return; event.preventDefault(); update(height-event.deltaY*.8) }
	const span=touches=>({x:Math.abs(touches[1].clientX-touches[0].clientX),y:Math.abs(touches[1].clientY-touches[0].clientY)})
	const start = event => { if (event.touches?.length===2) pinch={distance:distance(event.touches),height,...span(event.touches)} }
	const move = event => { if (!pinch||event.touches?.length!==2) return;const next=span(event.touches);if(options.verticalOnly&&Math.abs(next.x-pinch.x)>Math.abs(next.y-pinch.y))return; event.preventDefault(); update(pinch.height+(distance(event.touches)-pinch.distance)*1.5) }
	const end = () => { pinch=null }
	const entries=[['wheel',wheel],['touchstart',start],['touchmove',move],['touchend',end],['touchcancel',end]]
	for(const [type,handler] of entries)host.addEventListener(type,handler,{passive:false})
	return () => { for(const [type,handler] of entries)host.removeEventListener(type,handler) }
}

export function bindTimelineZoom(host, change, initial = 1) {
	let scale=initial,pinch=null
	const update=(next,clientX)=>{scale=Math.max(.65,Math.min(2.5,next));change(scale,clientX)}
	const span=touches=>({x:Math.abs(touches[1].clientX-touches[0].clientX),y:Math.abs(touches[1].clientY-touches[0].clientY),center:(touches[1].clientX+touches[0].clientX)/2})
	const wheel=event=>{if(!event.ctrlKey||event.shiftKey)return;event.preventDefault();update(scale*Math.exp(-(event.deltaY||event.deltaX||0)*.002),event.clientX)}
	const start=event=>{if(event.touches?.length===2)pinch={...span(event.touches),scale}}
	const move=event=>{if(!pinch||event.touches?.length!==2)return;const next=span(event.touches);if(Math.abs(next.x-pinch.x)<=Math.abs(next.y-pinch.y))return;event.preventDefault();update(pinch.scale*next.x/Math.max(20,pinch.x),next.center)}
	const end=()=>{pinch=null},events=[['wheel',wheel],['touchstart',start],['touchmove',move],['touchend',end],['touchcancel',end]]
	for(const [name,fn]of events)host.addEventListener(name,fn,{passive:false})
	return()=>{for(const [name,fn]of events)host.removeEventListener(name,fn)}
}

export function bindTimelineNavigation(host, scroll) {
	const wheel = event => {
		if (event.ctrlKey || event.metaKey) return
		const horizontal = Math.abs(event.deltaX || 0) > Math.abs(event.deltaY || 0) || event.shiftKey
		if (!horizontal || !(event.deltaX || event.deltaY)) return
		event.preventDefault()
		const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? host.clientWidth || 500 : 1
		scroll((event.deltaX || event.deltaY) * unit)
	}
	host.addEventListener('wheel', wheel, { passive: false, capture: true })
	return () => host.removeEventListener('wheel', wheel, true)
}

// One gesture dispatcher prevents the three wheel handlers from competing.
export function bindTimelineGestures(host, { zoom, resize, pan, getZoom, getHeight, settle, isActive = () => true }) {
	let axis = '', lastWheel = 0, touch = null, endTimer
	const limits = { zoom: [.65, 2.5], height: [294, 1000] }
	const clamp = (value, [min, max]) => Math.max(min, Math.min(max, value))
	const editing = event => Boolean(event.target?.closest?.('input,textarea,[contenteditable="true"],[role="dialog"]'))
	const finish = () => { clearTimeout(endTimer); endTimer = setTimeout(() => { axis = ''; settle?.() }, 240) }
	const wheel = event => {
		if (!isActive() || editing(event)) return
		let x = Number(event.deltaX) || 0, y = Number(event.deltaY) || 0
		if (!x && !y) return
		const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? host.clientWidth || 500 : 1
		x *= unit; y *= unit
		const now = Date.now()
		if (event.ctrlKey || event.metaKey) {
			axis=''
			event.preventDefault()
			if (event.shiftKey) resize(clamp(getHeight() - (y || x) * 1.4, limits.height))
			else zoom(clamp(getZoom() * Math.exp(-(y || x) * .004), limits.zoom), event.clientX)
			lastWheel = now; finish(); return
		}
		if (event.shiftKey) axis='x'
		else if (!axis || now - lastWheel > 180 || Math.abs(x)>Math.abs(y)*2 && Math.abs(x)>8) axis = Math.abs(x) > .7 * Math.abs(y) ? 'x' : 'y'
		lastWheel = now
		event.preventDefault()
		if (axis === 'x') pan((x || y) * 1.6)
		else resize(clamp(getHeight() - y * 1.5, limits.height))
		finish()
	}
	const span = touches => ({ x: Math.abs(touches[1].clientX - touches[0].clientX), y: Math.abs(touches[1].clientY - touches[0].clientY), center: (touches[1].clientX + touches[0].clientX) / 2 })
	const start = event => {
		if (isActive() && !editing(event) && event.touches?.length === 2) touch = { ...span(event.touches), zoom: getZoom(), height: getHeight(), axis: '' }
	}
	const move = event => {
		if (!isActive() || !touch || event.touches?.length !== 2) return
		const next = span(event.touches), dx = next.x - touch.x, dy = next.y - touch.y
		if (!touch.axis && Math.max(Math.abs(dx), Math.abs(dy)) > 3) touch.axis = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y'
		if (!touch.axis) return
		event.preventDefault()
		if (touch.axis === 'x') zoom(clamp(touch.zoom * (1 + dx / Math.max(60, touch.x)), limits.zoom), next.center)
		else resize(clamp(touch.height + dy * 1.8, limits.height))
	}
	const end = () => { touch = null; finish() }
	const listeners = [['wheel', wheel], ['touchstart', start], ['touchmove', move], ['touchend', end], ['touchcancel', end]]
	for (const [name, listener] of listeners) host.addEventListener(name, listener, { passive: false, capture: true })
	return () => { clearTimeout(endTimer); for (const [name, listener] of listeners) host.removeEventListener(name, listener, true) }
}
