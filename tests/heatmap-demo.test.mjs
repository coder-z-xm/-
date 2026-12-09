import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import path from 'node:path'
import { createRequire } from 'node:module'
import { findToolchain } from '../scripts/toolchain.mjs'
import { buildHeatmapDemoDays } from '../src/core/heatmapDemo.js'
import { buildKnowledgeGraph, knowledgePositions, selectOwnNotes } from '../src/core/knowledge.js'

const now = new Date(2026, 11, 9, 12).getTime()
function harness({ notes = [], counts = {}, activeIds = {}, events = {} } = {}) {
	const require = createRequire(path.join(findToolchain(), 'package.json')), vue = require('vue')
	const source = fs.readFileSync(new URL('../pages/heatmap/heatmap.vue', import.meta.url), 'utf8')
	const script = source.match(/<script setup>([\s\S]*?)<\/script>/)[1].replace(/import[\s\S]*?from\s+['"][^'"]+['"]/g, '')
	class FixedDate extends Date {
		constructor(...args) { super(...(args.length ? args : [now])) }
		static now() { return now }
	}
	const navigations = []
	return vm.runInNewContext(script + '\n;({testDays,calendar,calendarCounts,dayDetail,dayOpen,dayClosing,dayDate,openDay,closeDay,openDayNote,navigations});', {
		...vue, notes: vue.reactive(notes), user: { id: 'alice', loggedIn: true, cloud: true },
		buildKnowledgeGraph, knowledgePositions, selectOwnNotes,
		buildHeatmapDemoDays: () => buildHeatmapDemoDays(now), Date: FixedDate,
		getActivitySnapshot: () => ({ counts, persistent: true }), getActivityNoteIdsForDay: date => activeIds[date] || [],
		getWebActivityForDay: date => events[date] || [], subscribeActivity: () => () => {}, subscribeWebActivity: () => () => {},
		onMounted() {}, onBeforeUnmount() {}, onHide() {}, onShow() {},
		clearTimeout() {}, setTimeout() {}, navigations,
		uni: { navigateTo: value => navigations.push(value.url) }
	})
}

test('30 days of demo counts have matching, dated activities covering every activity group', () => {
	const days = buildHeatmapDemoDays(now)
	assert.equal(days.length, 30)
	assert.equal(days[0].key, '2026-12-09'); assert.equal(days.at(-1).key, '2026-11-10')
	assert.deepEqual(buildHeatmapDemoDays(now), days)
	assert.deepEqual(buildHeatmapDemoDays(NaN), [])
	const items = days.flatMap(day => {
		assert.equal(day.items.length, day.count)
		assert.ok(day.items.every(item => item.isDemo && !item.noteId && item.key.includes(day.key)))
		return day.items
	})
	assert.equal(new Set(items.map(item => item.key)).size, items.length)
	assert.deepEqual(new Set(items.map(item => item.kind)), new Set(['created', 'updated', 'view', 'favorite', 'like', 'share', 'download', 'follow']))
})

test('clicking each colored demo cell opens matching grouped activities without fake note navigation', () => {
	const h = harness()
	for (const demo of h.testDays.value.filter(day => day.count > 0)) {
		const cell = h.calendar.value.weeks.flat().find(day => day.date === demo.key)
		h.openDay(cell)
		assert.equal(h.dayOpen.value, true)
		assert.equal(h.dayDetail.value.isDemo, true)
		assert.equal(h.dayDetail.value.total, cell.count)
		for (const item of h.dayDetail.value.groups.flatMap(group => group.items)) h.openDayNote(item)
	}
	assert.deepEqual(h.navigations, [])
	const blank = h.calendar.value.weeks.flat().find(day => day.count === 0 && day.inRange)
	h.openDay(blank); assert.equal(h.dayDetail.value.total, 0)
})

test('real edits and web activities remain clickable and suppress demo content for that date', () => {
	const note = { id: 'note_1', ownerId: 'alice', title: '真实笔记', category: '数学', tags: [], updatedAt: now }
	const h = harness({ notes: [note], counts: { '2026-12-09': 1 }, activeIds: { '2026-12-09': ['note_1'] },
		events: { '2026-12-09': [{ id: 'view_1', kind: 'view', targetId: 'note_1', title: '真实笔记', at: now }] } })
	const cell = h.calendar.value.weeks.flat().find(day => day.date === '2026-12-09')
	assert.equal(cell.count, 1)
	h.openDay(cell)
	const detail = h.dayDetail.value
	assert.equal(detail.isDemo, false); assert.equal(detail.total, 2)
	assert.deepEqual(Array.from(detail.groups, group => group.key), ['updated', 'view'])
	h.openDayNote(detail.groups[0].items[0])
	assert.equal(h.navigations[0], '/pages/detail/detail?id=note_1')
})

test('retained activity counts for a removed note are never filled with demo activities', () => {
	const h = harness({ counts: { '2026-12-09': 1 }, activeIds: { '2026-12-09': ['removed_note'] } })
	h.openDay(h.calendar.value.weeks.flat().find(day => day.date === '2026-12-09'))
	assert.equal(h.dayDetail.value.isDemo, false)
	assert.equal(h.dayDetail.value.total, 1)
	const item = h.dayDetail.value.groups[0].items[0]
	assert.match(item.title, /历史笔记/)
	assert.equal(item.noteId, '')
	h.openDayNote(item); assert.deepEqual(h.navigations, [])
})

async function renderDayDialog(api) {
	const require = createRequire(path.join(findToolchain(), 'package.json')), vue = require('vue')
	const source = fs.readFileSync(new URL('../pages/heatmap/heatmap.vue', import.meta.url), 'utf8')
	const start = source.indexOf('<view v-if="dayOpen"')
	const template = source.slice(start, source.indexOf('<!-- 通用浮层', start)).trim()
	const { code } = require('@vue/compiler-dom').compile(template, { mode: 'function', prefixIdentifiers: true, isCustomElement: tag => ['view', 'text'].includes(tag) })
	const render = new Function('Vue', code)(vue)
	const app = vue.createSSRApp({ setup: () => api, render }), warnings = []
	app.config.warnHandler = message => warnings.push(message)
	const html = await require('vue/server-renderer').renderToString(app)
	assert.deepEqual(warnings, [])
	return html
}

test('actual dialog template renders five real records, demo groups, and a visible empty state', async () => {
	const notes = Array.from({ length: 5 }, (_, i) => ({ id: 'note_' + i, ownerId: 'alice', title: '当天笔记 ' + i, createdAt: now, tags: [] }))
	const real = harness({ notes, counts: { '2026-12-09': 5 } })
	real.openDay(real.calendar.value.weeks.flat().find(day => day.date === '2026-12-09'))
	const realHtml = await renderDayDialog(real)
	assert.equal((realHtml.match(/class="day-item-title"/g) || []).length, 5)
	assert.match(realHtml, /5 项活动/)
	for (const note of notes) assert.ok(realHtml.includes(note.title))
	assert.doesNotMatch(realHtml, /uni-scroll-view|<scroll-view/)
	const demo = harness()
	demo.openDay(demo.calendar.value.weeks.flat().find(day => day.date === '2026-12-09'))
	const demoHtml = await renderDayDialog(demo)
	assert.match(demoHtml, /day-demo-notice/); assert.match(demoHtml, /创建「矩阵与线性变换」笔记/)
	demo.openDay(demo.calendar.value.weeks.flat().find(day => day.inRange && day.count === 0))
	assert.match(await renderDayDialog(demo), /当天暂无活动/)
})
