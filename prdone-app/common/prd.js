/**
 * PRdone · 待办 → PRD（产品需求文档）
 *
 * 把待办清单整理成 PRD：
 * - 按优先级（P0 → P1 → P2）排序；
 * - 同优先级按「需求设计 → 开发实现 → 测试验证 → 文档发布」排出实现顺序；
 * - 输出需求表格、编号实现顺序、验收清单与 Mermaid 实施路线图。
 */

import { PRIORITIES, priorityInfo, priorityRank, summarizeTodos } from './todoStore.js'
import { todoTime, formatTodoDate, normalizeTodoColor, todoColorInk } from './todoDetails.js'

export const DEFAULT_PRD_TITLE = 'PRdone 产品需求文档'
export const MAX_ROUTE_NODES = 16

export const PRD_OPTIONS = {
	includeMermaid: true,
	pendingOnly: false,
	sortBy: 'priority'
}

export const PRIORITY_RULE_TEXT = '先按优先级（P0 紧急 → P1 重要 → P2 普通 → P3 较低 → P4 稍后），同优先级按「需求设计 → 开发实现 → 测试验证 → 文档发布」排列'

export const STAGES = [
	{
		id: 'discover',
		label: '需求设计',
		rank: 0,
		pattern: /需求|调研|分析|设计|规划|方案|原型|架构|定义|梳理|评审|讨论|确定/
	},
	{
		id: 'build',
		label: '开发实现',
		rank: 1,
		pattern: null
	},
	{
		id: 'verify',
		label: '测试验证',
		rank: 2,
		pattern: /测试|验证|联调|调试|回归|修复|优化|检查|验收|压测|排查/
	},
	{
		id: 'ship',
		label: '文档发布',
		rank: 3,
		pattern: /文档|说明|部署|发布|上线|交付|总结|复盘|记录|归档|PPT|报告/
	}
]

/** 根据任务文字判断处于哪个实现阶段；匹配不到时归入「开发实现」。 */
export function classifyStage(text) {
	const value = String(text || '')
	for (const stage of STAGES) {
		if (stage.pattern && stage.pattern.test(value)) return stage
	}
	return STAGES[1]
}

/**
 * 排出实现顺序：优先级优先，其次阶段，最后保持用户原有清单顺序。
 * 返回新数组，不修改输入。
 */
export function orderTodos(todos, options = {}) {
	const source = Array.isArray(todos) ? todos : []
	const entries = source
		.map((item, index) => ({ item, index }))
		.filter(entry => (options.pendingOnly ? !entry.item.done : true))

	entries.sort((a, b) => {
		if (options.sortBy === 'time') { const at = todoTime(a.item), bt = todoTime(b.item); if (at !== bt) return at < bt ? -1 : 1 }
		const byPriority = priorityRank(a.item.priority) - priorityRank(b.item.priority)
		if (byPriority !== 0) return byPriority
		const byStage = classifyStage(a.item.text).rank - classifyStage(b.item.text).rank
		if (byStage !== 0) return byStage
		return a.index - b.index
	})

	return entries.map(entry => entry.item)
}

/** 转义 Mermaid 节点引号标签，避免引号 / 尖括号破坏语法。 */
export function sanitizeMermaidLabel(text, maxLength = 44) {
	let value = String(text || '').replace(/\s+/g, ' ').trim()
	const chars = Array.from(value)
	if (chars.length > maxLength) value = chars.slice(0, maxLength - 1).join('') + '…'
	return value
		.replace(/"/g, "'")
		.replace(/</g, '‹')
		.replace(/>/g, '›')
		.replace(/#/g, '＃')
		.trim()
}

/** 把排好顺序的待办渲染成 Mermaid 实施路线图。 */
export function todoToMermaid(todos, options = {}) {
	const ordered = orderTodos(todos, options)

	if (!ordered.length) {
		return 'flowchart TD\n    EMPTY["暂无需求条目，请先添加待办"]'
	}

	const limited = ordered.length > MAX_ROUTE_NODES
	const visible = limited ? ordered.slice(0, MAX_ROUTE_NODES - 1) : ordered
	const totalCount = ordered.length
	const lines = ['flowchart TD', `    subgraph PLAN["实现顺序 · ${totalCount} 项 · ${options.sortBy === 'time' ? '按时间' : '按重要程度'}"]`, '        direction TB']

	visible.forEach((item, index) => {
		const checked = item.done ? '✓ ' : ''
		const dates = [item.startAt ? '开始 ' + formatTodoDate(item.startAt) : '', item.completedAt ? '完成 ' + formatTodoDate(item.completedAt) : ''].filter(Boolean).join(' → ')
		const label = `${checked}${index + 1}. [${priorityInfo(item.priority).id}] ${sanitizeMermaidLabel(item.text)}${dates ? ' · ' + dates : ''}`
		lines.push(`        S${index + 1}["${label}"]`)
	})

	if (limited) {
		const remaining = totalCount - visible.length
		lines.push(`        S${visible.length + 1}["… 其余 ${remaining} 项见需求清单"]`)
	}

	const nodeCount = limited ? visible.length + 1 : visible.length
	for (let index = 0; index < nodeCount - 1; index += 1) {
		lines.push(`        S${index + 1} --> S${index + 2}`)
	}

	lines.push('    end')
	visible.forEach((item,index) => { const color = normalizeTodoColor(item.color); if (color) lines.push(`    style S${index+1} fill:${color},stroke:${color},color:${todoColorInk(color)}`) })
	return lines.join('\n')
}

function cleanTitle(title) {
	const value = String(title == null ? '' : title).replace(/\s+/g, ' ').trim()
	return value || DEFAULT_PRD_TITLE
}

function formatDate(now) {
	const date = new Date(Number(now) || Date.now())
	if (Number.isNaN(date.getTime())) return ''
	const pad = number => String(number).padStart(2, '0')
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function escapeTableCell(text) {
	return String(text || '').replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim()
}

function statusLabel(done) {
	return done ? '已完成' : '待实现'
}

function priorityLabel(id) {
	const info = priorityInfo(id)
	return `${info.id} ${info.name}`
}

/**
 * 生成 PRD 正文（不含一级标题）。
 * 返回字符串；页面可直接展示、复制或下载。
 */
export function buildPrdBody({ todos, mermaid, options = {}, now = Date.now() } = {}) {
	const settings = { ...PRD_OPTIONS, ...options }
	const source = Array.isArray(todos) ? todos : []
	const ordered = orderTodos(source, { pendingOnly: settings.pendingOnly, sortBy: settings.sortBy })
	const summary = summarizeTodos(ordered)
	const lines = []

	lines.push(`> 生成时间：${formatDate(now)} · 由 PRdone 根据待办清单自动整理`)
	lines.push('')

	lines.push('## 1. 概述')
	lines.push('')
	lines.push(`- 需求总数：${summary.total} 项`)
	lines.push(`- 已完成：${summary.done} 项 · 待实现：${summary.active} 项 · 完成率：${summary.percent}%`)
	lines.push(`- 排序规则：${settings.sortBy === 'time' ? '按开始时间排列；未填开始时间时使用完成时间或创建时间，同时间再按优先级排列' : PRIORITY_RULE_TEXT}`)
	lines.push('')

	lines.push('## 2. 需求清单')
	lines.push('')
	if (!ordered.length) {
		lines.push('_暂无需求条目，请先在待办清单中添加待办。_')
	} else {
		lines.push('| 序号 | 需求 / 任务 | 优先级 | 阶段 | 状态 |')
		lines.push('| --- | --- | --- | --- | --- |')
		ordered.forEach((item, index) => {
			const stage = classifyStage(item.text)
			lines.push(
				`| ${index + 1} | ${escapeTableCell(item.text)} | ${priorityLabel(item.priority)} | ${stage.label} | ${statusLabel(item.done)} |`
			)
		})
	}
	lines.push('')

	lines.push('## 3. 实现顺序')
	lines.push('')
	if (!ordered.length) {
		lines.push('_添加待办后，这里会自动排出实现顺序。_')
	} else {
		ordered.forEach((item, index) => {
			const stage = classifyStage(item.text)
			lines.push(
				`${index + 1}. **[${item.priority} · ${stage.label}]** ${escapeTableCell(item.text)} — ${statusLabel(item.done)}`
			)
		})
	}
	lines.push('')

	lines.push('## 4. 交付与验收')
	lines.push('')
	if (!ordered.length) {
		lines.push('_暂无验收条目。_')
	} else {
		ordered.forEach(item => {
			lines.push(`- [${item.done ? 'x' : ' '}] ${escapeTableCell(item.text)}`)
		})
	}

	if (settings.includeMermaid) {
		const chart = String(mermaid || '').trim() || todoToMermaid(ordered)
		lines.push('')
		lines.push('## 5. 实施路线图')
		lines.push('')
		lines.push('```mermaid')
		lines.push(chart)
		lines.push('```')
	}

	return lines.join('\n')
}

/** 生成完整 PRD Markdown（含一级标题）。 */
export function buildPrdMarkdown({ title, todos, mermaid, options = {}, now = Date.now() } = {}) {
	const heading = cleanTitle(title)
	const body = buildPrdBody({ todos, mermaid, options, now })
	return `# ${heading}\n\n${body}\n`
}

/** 为下载的 .md 文件生成一个安全的文件名。 */
export function suggestPrdFilename(title, now = Date.now()) {
	const date = formatDate(now)
	const base = cleanTitle(title)
		.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
		.replace(/\s+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 48)
	return `${base || 'PRD'}-${date}.md`
}

/** 供界面展示：当前排序规则下的优先级 + 阶段说明。 */
export function describeOrder(todos, options = {}) {
	return orderTodos(todos, options).map((item, index) => ({
		index: index + 1,
		id: item.id,
		text: item.text,
		done: item.done,
		priority: priorityInfo(item.priority).id,
		color: normalizeTodoColor(item.color),
		stage: classifyStage(item.text).label
	}))
}

export { PRIORITIES }
