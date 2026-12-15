// Same-origin bridge. Note text stays out of URLs, storage and external requests.
const introducedDocuments = new WeakSet()
export function noteCardWindow(notes, selectedId = '', limit = 64) {
	const window = notes.slice(0, limit), selected = notes.find(note => note.id === selectedId)
	if (selected && !window.some(note => note.id === selectedId)) window.splice(Math.max(0, limit - 1), 1, selected)
	return window
}

export function createNoteCardFrame(host, { notes = [], theme = {}, stats = {}, getStats, active = true, onReady = () => {}, onSelect = () => {}, onLocate = () => {}, onError = () => {} } = {}) {
	const doc = host.ownerDocument, win = doc.defaultView, base = new URL('./static/note-card-stack/index.html', doc.baseURI)
	base.searchParams.set('v', 'intro-two-seconds-6')
	let frame = null, channel = '', revision = 0, visible = !win.IntersectionObserver, disposed = false, selection = '', ready = false, failed = false
	let data = notes.slice(0, 64), colors = theme, counts = stats, enabled = Boolean(active), playing = false, initialIntro = false, expanded = false
	const isActive = () => enabled && visible && !doc.hidden
	function send(command, payload = {}) { frame?.contentWindow?.postMessage({ type: 'zhixu-note-stack', channel, command, ...payload }, base.origin === 'null' ? '*' : base.origin) }
	function initialize() { send('init', { notes: data, theme: colors, stats: counts, active: isActive(), intro: initialIntro, expanded }) }
	function dropFrame() { ready = false; playing = false; onReady(false); if (frame) { send('dispose'); frame.remove(); frame = null } }
	function create() {
		if (disposed || failed || frame || !visible || !data.length) return
		initialIntro = !introducedDocuments.has(doc) && isActive()
		introducedDocuments.add(doc)
		channel = 'notes-' + (++revision) + '-' + Math.random().toString(36).slice(2)
		const url = new URL(base); url.searchParams.set('channel', channel)
		frame = doc.createElement('iframe'); frame.title = '最近笔记卡片，可拖动、取出、翻面和收回'
		frame.setAttribute('sandbox', 'allow-scripts allow-same-origin'); frame.setAttribute('loading', 'lazy')
		frame.setAttribute('referrerpolicy', 'no-referrer'); frame.className = 'note-card-frame'
		frame.addEventListener('load', initialize); frame.src = url.href; host.appendChild(frame)
	}
	function receive(event) {
		const value = event.data
		if (disposed || !frame || event.source !== frame.contentWindow || event.origin !== base.origin || value?.type !== 'zhixu-note-stack' || value.channel !== channel) return
		if (value.action === 'listening') initialize()
		else if (value.action === 'ready') {
			ready = true; onReady(true); send('active', { value: isActive() })
			if (!isActive()) send('settle')
			if (selection) send('select', { id: selection })
		}
		else if (value.action === 'select' && data.some(note => note.id === value.id)) { selection = value.id; onSelect(selection) }
		else if (value.action === 'locate' && value.id === selection && data.some(note => note.id === value.id)) onLocate(value.id)
		else if (value.action === 'return') { selection = ''; onSelect('') }
		else if (value.action === 'error') { failed = true; onError(); dropFrame() }
	}
	function syncActive() {
		const value = isActive()
		if (value && !playing) {
			counts = getStats?.() || counts; send('stats', { stats: counts })
		}
		if (!value) { initialIntro = false; send('settle') }
		playing = value
		send('active', { value })
	}
	win.addEventListener('message', receive); doc.addEventListener('visibilitychange', syncActive)
	const restorePage = event => { if (event.persisted && !disposed) { dropFrame(); create(); syncActive() } }
	win.addEventListener('pageshow', restorePage)
	const observer = win.IntersectionObserver ? new win.IntersectionObserver(entries => {
		visible = entries.some(entry => entry.isIntersecting && (entry.intersectionRatio === undefined || entry.intersectionRatio >= .08)); if (visible) create(); syncActive()
	}, { rootMargin: '0px', threshold: [0, .08] }) : null
	observer?.observe(host); create(); if (!observer) syncActive()
	return {
		select(id) { if (!data.some(note => note.id === id)) return; selection = id; create(); if (ready) send('select', { id }) },
		putBack() { selection = ''; send('put-back'); onSelect('') },
		retry() { failed = false; dropFrame(); create() },
		setNotes(next) { failed = false; data = next.slice(0, 64); if (!data.some(note => note.id === selection)) { selection = ''; onSelect('') } dropFrame(); create() },
		setTheme(next) { colors = next; send('theme', { theme: colors }) },
		setExpanded(value) { expanded=Boolean(value);send('expanded',{value:expanded}) },
		setStats(next) { counts = next; send('stats', { stats: counts }) },
		setActive(value) { enabled = Boolean(value); syncActive() },
		destroy() { disposed = true; observer?.disconnect(); win.removeEventListener('message', receive); win.removeEventListener('pageshow', restorePage); doc.removeEventListener('visibilitychange', syncActive); dropFrame() }
	}
}
