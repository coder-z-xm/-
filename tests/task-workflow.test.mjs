import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeTextColor, formatMarkdownSelection } from '../src/core/textColor.js'
import { renderMarkdown, renderMarkdownHtml } from '../src/core/markdown.js'
import { markdownFromDom } from '../src/core/markdownEditing.js'
import { noteToMarkdown, buildPrintHtml } from '../src/core/export.js'
import { noteTimelineGroups } from '../src/core/noteTimeline.js'
import { circularDistance, coverflowGeometry, coverflowFocus, createCoverflow } from '../src/core/coverflow.js'
import { bindScrollFeatureWindow } from '../src/core/scrollFeatureWindow.js'
import { setWorkspaceScope, saveTodosToStorage, readTodosFromStorage, createTodo } from '../prdone-app/common/todoStore.js'

test('text color survives native editing, rendering, rich-text nodes, MD and print without accepting arbitrary HTML', () => {
	assert.equal(normalizeTextColor('rgb(8, 124, 250)'), '#087cfa')
	assert.equal(normalizeTextColor('red;position:fixed'), '')
	const result = formatMarkdownSelection('first 彩色 last', 6, 8, 'color', '#087CFA')
	const parsed = renderMarkdown(result.content)
	assert.match(parsed.html, /<span style="color:#087cfa">彩色<\/span>/)
	assert.equal(parsed.plainText, 'first 彩色 last')
	assert.match(JSON.stringify(parsed.nodes), /color:#087cfa/)
	const nested = renderMarkdown('<span style="color:#087cfa">前 <span style="color:#009653">绿</span> 后</span>')
	assert.equal(nested.plainText, '前 绿 后'); assert.match(nested.html, /color:#009653/)
	assert.equal(renderMarkdown('<span style="color:#087cfa">`</span>` 后</span>').plainText, '</span> 后')
	const note = { title: '颜色', content: result.content }
	assert.match(noteToMarkdown(note), /style="color:#087cfa"/)
	assert.match(buildPrintHtml([note]), /style="color:#087cfa"/)
	assert.match(buildPrintHtml([note]), /print-color-adjust: exact/)
	for (const raw of ['<span style="color:red" onclick="x">x</span>', '<span style="color:#123456;background:url(x)">x</span>', '<span style="color:#123456" onmouseover="x">x</span>']) assert.doesNotMatch(renderMarkdownHtml(raw), /<span style=/)
})
test('DOM serializer preserves only safe color from rich editing', () => {
	const text = { nodeType: 3, textContent: '正文' }
	const span = { nodeType: 1, tagName: 'SPAN', style: { color: 'rgb(8, 124, 250)' }, childNodes: [text], hasAttribute: () => false }
	assert.equal(markdownFromDom({ childNodes: [span] }), '<span style="color:#087cfa">正文</span>')
})
test('phone format actions modify the selected range and preserve surrounding content', () => {
	assert.deepEqual(formatMarkdownSelection('abc def ghi', 4, 7, 'bold'), { content: 'abc **def** ghi', cursor: 11 })
	assert.equal(formatMarkdownSelection('正文', 0, 2, 'heading', 'h2').content, '## 正文')
	assert.match(formatMarkdownSelection('', 0, 0, 'table').content, /\| --- \| --- \|/)
})
test('PRdone isolates account workspaces and preserves the legacy local workspace', () => {
	const data = new Map()
	globalThis.uni = { getStorageSync: key => data.get(key) || '', setStorageSync: (key, value) => data.set(key, value) }
	const todo = createTodo('本机原有工作', { id: 'local' }).todo
	setWorkspaceScope(''); saveTodosToStorage([todo])
	setWorkspaceScope('userA'); assert.equal(readTodosFromStorage().stored, false)
	saveTodosToStorage([{ ...todo, text: '账号甲' }])
	setWorkspaceScope('userB'); assert.equal(readTodosFromStorage().stored, false)
	setWorkspaceScope('userA'); assert.equal(readTodosFromStorage().todos[0].text, '账号甲')
	setWorkspaceScope(''); assert.equal(readTodosFromStorage().todos[0].text, '本机原有工作')
	delete globalThis.uni
})
test('retrospect groups real latest note dates, newest first, ignoring invalid timestamps', () => {
	const a = new Date(2026, 11, 15, 12).getTime(), b = new Date(2026, 11, 14, 12).getTime()
	const result = noteTimelineGroups([{ id: 'a', updatedAt: a }, { id: 'b', updatedAt: b }, { id: 'c', updatedAt: a + 1 }, { id: 'broken', updatedAt: 'bad' }])
	assert.equal(result.length, 2); assert.equal(result[0].key, '2026-12-15'); assert.deepEqual(result[0].notes.map(note => note.id), ['c', 'a'])
})
test('manual feature selection uses the same scroll anchor as automatic selection and cleans up on dispose', () => {
	const events = new Map(), frames = new Map()
	let latest, running = true, serial = 0
	const win = { innerWidth: 1440, innerHeight: 1080, scrollY: 0, matchMedia: () => ({ matches: false }), addEventListener: (name, fn) => events.set(name, fn), removeEventListener: name => events.delete(name), requestAnimationFrame: fn => { frames.set(++serial, fn); return serial }, cancelAnimationFrame: id => frames.delete(id), scrollTo({ top }) { this.scrollY = top } }
	const stops = [900, 1120, 1340].map(top => ({ getBoundingClientRect: () => ({ top: top - win.scrollY }) }))
	const root = { ownerDocument: { defaultView: win }, querySelectorAll: () => stops }
	const controller = bindScrollFeatureWindow(root, index => { latest = index }, { active: () => running })
	controller.select(2); assert.equal(latest, 2); assert.equal(win.scrollY, 1040)
	events.get('scroll')(); for (const fn of frames.values()) fn(); frames.clear(); assert.equal(latest, 2)
	running = false; win.scrollY = 0; controller.refresh(); for (const fn of frames.values()) fn(); frames.clear(); assert.equal(latest, 2)
	controller.destroy(); assert.equal(events.size, 0); assert.equal(frames.size, 0)
})
test('coverflow uses symmetric circular geometry and stops all scheduled work when hidden or disposed', () => {
	assert.equal(coverflowFocus(0), 1); assert.equal(coverflowFocus(1), 0); assert.ok(coverflowFocus(.5) > 0 && coverflowFocus(.5) < 1)
	assert.equal(circularDistance(0, 4, 5), 1)
	assert.equal(circularDistance(4, 0, 5), -1)
	const left = coverflowGeometry(-1, 600), right = coverflowGeometry(1, 600)
	assert.equal(left.x, -right.x); assert.equal(left.rotation, -right.rotation); assert.equal(left.z, right.z)
	let frameId = 0
	const frames = new Map(), handlers = new Map()
	const eventTarget = () => ({ addEventListener(type, fn) { if (!handlers.has(this)) handlers.set(this, new Map()); handlers.get(this).set(type, fn) }, removeEventListener(type) { handlers.get(this)?.delete(type) } })
	const win = Object.assign(eventTarget(), { matchMedia: () => ({ matches: false }), performance: { now: () => 1000 }, requestAnimationFrame: fn => { frames.set(++frameId, fn); return frameId }, cancelAnimationFrame: id => frames.delete(id) })
	const cards = [0,1,2,3,4].map(() => ({ offsetWidth: 600, style: { setProperty(name, value) { this[name] = value } }, classList: { toggle() {} } }))
	const host = Object.assign(eventTarget(), { ownerDocument: { defaultView: win }, clientWidth: 1000, querySelectorAll: () => cards })
	let selected
	const carousel = createCoverflow(host, { onChange: index => { selected = index } })
	assert.equal(frames.size, 0)
	carousel.step(-1); assert.equal(selected, 4); assert.equal(frames.size, 1)
	carousel.setActive(false); assert.equal(frames.size, 0)
	carousel.setActive(true); assert.equal(frames.size, 0)
	carousel.select(2); assert.equal(frames.size, 1)
	carousel.destroy(); assert.equal(frames.size, 0)
	for (const map of handlers.values()) assert.equal(map.size, 0)
})
