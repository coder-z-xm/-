import test from 'node:test'
import assert from 'node:assert/strict'
import {
	MAX_TODOS,
	TODO_STORAGE_KEY,
	addTodo,
	clearDone,
	createSampleTodos,
	createTodo,
	cycleTodoPriority,
	normalizeTodoText,
	normalizeTodos,
	priorityInfo,
	readTodosFromStorage,
	removeTodo,
	saveTodosToStorage,
	summarizeTodos,
	toggleTodo,
	updateTodoText
} from '../prdone-app/common/todoStore.js'
import {
	DEFAULT_PRD_TITLE,
	MAX_ROUTE_NODES,
	buildPrdBody,
	buildPrdMarkdown,
	classifyStage,
	describeOrder,
	orderTodos,
	sanitizeMermaidLabel,
	suggestPrdFilename,
	todoToMermaid
} from '../prdone-app/common/prd.js'
import { highlightMermaid, tokenClass } from '../prdone-app/common/mermaidHighlight.js'
import { MERMAID_TEMPLATES, findTemplate } from '../prdone-app/common/mermaidTemplates.js'
import {
	buildMermaidVariables,
	cleanMermaidError,
	loadMermaid,
	readMermaidTheme
} from '../prdone-app/common/mermaidRender.js'

test('todo text normalization rejects empty and overlong input and collapses whitespace', () => {
	assert.equal(normalizeTodoText('   ').ok, false)
	assert.equal(normalizeTodoText('a'.repeat(161)).ok, false)
	const ok = normalizeTodoText('  整理   需求\n与优先级  ')
	assert.equal(ok.ok, true)
	assert.equal(ok.text, '整理 需求 与优先级')
	assert.equal(Array.from('😀'.repeat(160)).length, 160)
	assert.equal(createTodo('😀'.repeat(161)).ok, false)
})

test('todo CRUD helpers return new arrays and keep completion timestamps consistent', () => {
	let list = []
	const added = addTodo(list, '实现 PRD 排序', { priority: 'P0', now: 1000 })
	assert.equal(added.error, '')
	assert.equal(list.length, 0)
	assert.equal(added.todo.priority, 'P0')
	assert.equal(added.todo.done, false)
	assert.equal(added.todo.completedAt, 0)

	list = added.todos
	const toggled = toggleTodo(list, added.todo.id, 2000)
	assert.equal(toggled.changed, true)
	assert.equal(toggled.todos[0].done, true)
	assert.equal(toggled.todos[0].completedAt, 2000)
	assert.equal(list[0].done, false)

	const untoggled = toggleTodo(toggled.todos, added.todo.id, 3000)
	assert.equal(untoggled.todos[0].done, false)
	assert.equal(untoggled.todos[0].completedAt, 0)

	const updated = updateTodoText(untoggled.todos, added.todo.id, '新的任务')
	assert.equal(updated.changed, true)
	assert.equal(updated.todos[0].text, '新的任务')
	assert.equal(updateTodoText(updated.todos, added.todo.id, '  ').error, '请输入待办内容')

	const cycled = cycleTodoPriority(updated.todos, added.todo.id)
	assert.equal(cycled[0].priority, 'P1')
	assert.equal(cycleTodoPriority(cycled, added.todo.id)[0].priority, 'P2')
	assert.equal(cycleTodoPriority(cycleTodoPriority(cycled, added.todo.id), added.todo.id)[0].priority, 'P3')

	const removed = removeTodo(cycled, added.todo.id)
	assert.equal(removed.changed, true)
	assert.equal(removed.todos.length, 0)
	assert.equal(removeTodo(cycled, 'missing').changed, false)
})

test('todo list enforces capacity, clears completed items and reports summary', () => {
	const full = Array.from({ length: MAX_TODOS }, (_, index) => createTodo('任务 ' + index, { now: index + 1 }).todo)
	const overflow = addTodo(full, '再来一条')
	assert.equal(overflow.todo, null)
	assert.match(overflow.error, /最多/)

	const samples = createSampleTodos(1_700_000_000_000)
	const summary = summarizeTodos(samples)
	assert.deepEqual(summary, { total: 6, done: 2, active: 4, percent: 33 })
	const cleared = clearDone(samples)
	assert.equal(cleared.removed, 2)
	assert.ok(cleared.todos.every(item => !item.done))
	assert.equal(summarizeTodos([]).percent, 0)
})

test('normalizeTodos drops invalid rows, deduplicates ids and fills missing fields', () => {
	const normalized = normalizeTodos([
		null,
		{ text: '   ' },
		{ id: 'a', text: '有效任务', done: 1, priority: 'P0', createdAt: 5 },
		{ id: 'a', text: '重复 ID', priority: 'bad' },
		{ text: '没有 ID' }
	])
	assert.equal(normalized.length, 3)
	assert.notEqual(normalized[0].id, normalized[1].id)
	assert.equal(normalized[0].priority, 'P0')
	assert.equal(normalized[0].completedAt, 5)
	assert.equal(normalized[1].priority, 'P2')
	assert.equal(priorityInfo('bad').id, 'P2')
	assert.equal(normalizeTodos('not an array').length, 0)
})

test('storage helpers persist normalized todos with the PRdone storage key', () => {
	const store = new Map()
	const previousUni = globalThis.uni
	globalThis.uni = {
		getStorageSync: key => (store.has(key) ? store.get(key) : ''),
		setStorageSync: (key, value) => store.set(key, value)
	}
	try {
		assert.deepEqual(readTodosFromStorage(), { stored: false, todos: [] })
		const samples = createSampleTodos(123456)
		assert.equal(saveTodosToStorage(samples), true)
		const raw = JSON.parse(store.get(TODO_STORAGE_KEY))
		assert.equal(raw.length, samples.length)
		const loaded = readTodosFromStorage()
		assert.equal(loaded.stored, true)
		assert.deepEqual(loaded.todos.map(item => item.text), samples.map(item => item.text))

		assert.equal(saveTodosToStorage([]), true)
		assert.deepEqual(readTodosFromStorage(), { stored: true, todos: [] })
	} finally {
		if (previousUni === undefined) delete globalThis.uni
		else globalThis.uni = previousUni
	}
})

test('stage detection and priority ordering produce a deterministic implementation plan', () => {
	assert.equal(classifyStage('调研并梳理需求').label, '需求设计')
	assert.equal(classifyStage('实现待办模块').label, '开发实现')
	assert.equal(classifyStage('联调测试并修复问题').label, '测试验证')
	assert.equal(classifyStage('编写使用说明文档').label, '文档发布')

	const todos = [
		{ id: '1', text: '编写文档', priority: 'P1', done: false },
		{ id: '2', text: '常规任务', priority: 'P1', done: false },
		{ id: '3', text: '测试验收', priority: 'P1', done: false },
		{ id: '4', text: '需求分析', priority: 'P2', done: false },
		{ id: '5', text: '修复关键阻塞', priority: 'P0', done: true }
	]
	assert.deepEqual(orderTodos(todos).map(item => item.id), ['5', '2', '3', '1', '4'])
	assert.deepEqual(orderTodos(todos, { pendingOnly: true }).map(item => item.id), ['2', '3', '1', '4'])
	assert.deepEqual(todos.map(item => item.id), ['1', '2', '3', '4', '5'])
})

test('sample todos are ordered by priority and stage for the PRD', () => {
	const samples = createSampleTodos(1_700_000_000_000)
	const ordered = describeOrder(samples)
	assert.deepEqual(
		ordered.map(item => item.text),
		[
			'实现待办清单与本地持久化',
			'接入 Mermaid 语法高亮与实时预览',
			'把待办转换为包含实现顺序的 PRD',
			'调研待办清单与 PRD 的字段结构',
			'补充导出 PNG、复制与下载功能',
			'编写使用说明与交付文档'
		]
	)
	assert.equal(ordered[0].priority, 'P0')
	assert.equal(ordered[0].stage, '开发实现')
	assert.equal(ordered[3].stage, '需求设计')
	assert.equal(ordered[5].stage, '文档发布')
})

test('Mermaid route labels are escaped and long lists are capped with a summary node', () => {
	assert.equal(sanitizeMermaidLabel('A "quoted" <tag> #1'), "A 'quoted' ‹tag› ＃1")
	const short = todoToMermaid([{ id: '1', text: '任务', priority: 'P0', done: true }])
	assert.match(short, /^flowchart TD\n {4}subgraph PLAN\["实现顺序 · 1 项 · 按重要程度"\]/)
	assert.match(short, /S1\["✓ 1\. \[P0\] 任务"\]/)
	assert.doesNotMatch(short, /-->/)

	const many = Array.from({ length: 30 }, (_, index) => ({
		id: String(index),
		text: '任务 ' + index,
		priority: 'P1',
		done: false
	}))
	const chart = todoToMermaid(many)
	const nodeLines = chart.split('\n').filter(line => /^\s+S\d+\[/.test(line))
	assert.equal(nodeLines.length, MAX_ROUTE_NODES)
	assert.match(chart, /其余 15 项见需求清单/)
	assert.match(todoToMermaid([]), /EMPTY\["暂无需求条目/)

	const escaped = todoToMermaid([{ id: '1', text: 'Fix "A" & <B>', priority: 'P0', done: false }])
	assert.ok(escaped.includes(`S1["1. [P0] Fix 'A' & ‹B›"]`))
	assert.doesNotMatch(escaped, /S1\["1\. \[P0\] Fix "A"/)
})

test('PRD markdown contains summary, ordered table, implementation steps, checklist and Mermaid', () => {
	const todos = createSampleTodos(1_700_000_000_000)
	const options = { includeMermaid: true, pendingOnly: false }
	const markdown = buildPrdMarkdown({
		title: '  PRdone 测试 PRD  ',
		todos,
		mermaid: todoToMermaid(todos, options),
		options,
		now: 1_700_000_000_000
	})

	assert.match(markdown, /^# PRdone 测试 PRD\n\n/)
	assert.match(markdown, /## 1\. 概述/)
	assert.match(markdown, /需求总数：6 项/)
	assert.match(markdown, /已完成：2 项 · 待实现：4 项 · 完成率：33%/)
	assert.match(markdown, /## 2\. 需求清单/)
	assert.match(markdown, /\| 1 \| 实现待办清单与本地持久化 \| P0 紧急 \| 开发实现 \| 已完成 \|/)
	assert.match(markdown, /## 3\. 实现顺序\n\n1\. \*\*\[P0 · 开发实现\]\*\* 实现待办清单与本地持久化 — 已完成/)
	assert.match(markdown, /## 4\. 交付与验收/)
	assert.match(markdown, /- \[x\] 实现待办清单与本地持久化/)
	assert.match(markdown, /## 5\. 实施路线图\n\n```mermaid\nflowchart TD/)
	assert.match(markdown, /\n```\n$/)
})

test('PRD options hide Mermaid and filter completed items when requested', () => {
	const todos = [
		{ id: '1', text: '完成 | 管道任务', priority: 'P0', done: true },
		{ id: '2', text: '待做任务', priority: 'P1', done: false }
	]
	const body = buildPrdBody({
		todos,
		mermaid: todoToMermaid(todos),
		options: { includeMermaid: false, pendingOnly: true },
		now: 1_700_000_000_000
	})
	assert.doesNotMatch(body, /实施路线图/)
	assert.doesNotMatch(body, /完成 \| 管道任务/)
	assert.match(body, /待做任务/)
	assert.match(body, /已完成：0 项 · 待实现：1 项 · 完成率：0%/)

	const tableBody = buildPrdBody({ todos, options: { includeMermaid: false }, now: 1_700_000_000_000 })
	assert.ok(tableBody.includes('完成 \\| 管道任务'))

	const noTitle = buildPrdMarkdown({ title: '   ', todos: [], options: { includeMermaid: false } })
	assert.ok(noTitle.startsWith(`# ${DEFAULT_PRD_TITLE}`))
	assert.match(noTitle, /暂无需求条目/)
})

test('suggested PRD filename removes unsafe characters and appends date', () => {
	const name = suggestPrdFilename('PRD: 知序/PRdone*?"<>|', new Date(2026, 11, 14).getTime())
	assert.equal(name, 'PRD-知序-PRdone-2026-12-14.md')
	assert.equal(suggestPrdFilename('', new Date(2026, 0, 2).getTime()), 'PRdone-产品需求文档-2026-01-02.md')
})

test('Mermaid highlighter preserves every character and tags core token types', () => {
	const source = MERMAID_TEMPLATES.map(template => template.code).join('\n%% ---\n')
	const lines = highlightMermaid(source)
	assert.equal(lines.length, source.split('\n').length)
	assert.equal(lines.map(line => line.tokens.map(token => token.text).join('')).join('\n'), source)

	for (const line of lines) {
		for (const token of line.tokens) {
			assert.equal(typeof token.text, 'string')
			assert.ok(token.text.length > 0 || line.tokens.length === 1)
			assert.match(tokenClass(token.type), /^pd-tok pd-tok-[a-z]+$/)
		}
	}

	const flowchart = highlightMermaid('flowchart TD\n    A["开始"] -->|是| B{是否完成?}\n    %% 注释\n    B --> C').map(line => line.tokens)
	assert.equal(flowchart[0][0].type, 'diagram')
	assert.equal(flowchart[0][0].text, 'flowchart')
	assert.ok(flowchart[1].some(token => token.type === 'string' && token.text === '"开始"'))
	assert.ok(flowchart[1].some(token => token.type === 'arrow' && token.text === '-->'))
	assert.ok(flowchart[1].some(token => token.type === 'label' && token.text === '|是|'))
	assert.ok(flowchart[2].some(token => token.type === 'comment' && token.text === '%% 注释'))
	assert.ok(highlightMermaid('%%{init: {"theme": "dark"}}%%\nflowchart LR\n A --> B')[0].tokens.some(token => token.type === 'directive'))
	assert.ok(highlightMermaid('sequenceDiagram\n    participant U as 用户\n    U->>P: 你好')[2].tokens.some(token => token.type === 'arrow' && token.text === '->>'))
})

test('Mermaid templates cover common diagram types and every template starts with a diagram keyword', () => {
	assert.ok(MERMAID_TEMPLATES.length >= 5)
	assert.equal(findTemplate('missing').id, MERMAID_TEMPLATES[0].id)
	const ids = new Set(MERMAID_TEMPLATES.map(template => template.id))
	assert.equal(ids.size, MERMAID_TEMPLATES.length)
	for (const template of MERMAID_TEMPLATES) {
		assert.ok(template.name)
		const first = highlightMermaid(template.code)[0].tokens[0]
		assert.equal(first.type, 'diagram', template.id + ' 应以图表类型开头')
	}
})

test('Mermaid render helpers are safe to import outside the browser', async () => {
	const fallback = readMermaidTheme()
	assert.equal(fallback.dark, false)
	assert.equal(fallback.paper, '#f7f7f5')
	const vars = buildMermaidVariables(fallback)
	assert.equal(vars.darkMode, false)
	assert.equal(vars.background, '#f7f7f5')
	assert.ok(vars.primaryColor && vars.primaryTextColor && vars.primaryBorderColor)

	const message = cleanMermaidError({ message: 'Error: Parse error on line 3:\nA --> \nExpecting arrow' })
	assert.ok(message.length <= 300)
	assert.match(message, /Parse error/)
	await assert.rejects(() => loadMermaid(), /不支持 Mermaid/)
})
