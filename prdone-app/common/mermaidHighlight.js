/**
 * Mermaid 语法高亮（纯 JS，不依赖 DOM）。
 *
 * 输出按行组织的 token 数组，页面里用嵌套 <text> 着色渲染编辑器底层，
 * 上层透明 textarea 负责输入；token 拼接后必须与原文本逐字符一致。
 */

export const DIAGRAM_KEYWORDS = [
	'flowchart',
	'graph',
	'sequenceDiagram',
	'classDiagram',
	'stateDiagram-v2',
	'stateDiagram',
	'erDiagram',
	'gantt',
	'pie',
	'journey',
	'gitGraph',
	'mindmap',
	'timeline',
	'quadrantChart',
	'requirementDiagram',
	'block-beta',
	'architecture-beta',
	'C4Context'
]

export const STATEMENT_KEYWORDS = [
	'subgraph',
	'end',
	'direction',
	'classDef',
	'class',
	'style',
	'linkStyle',
	'click',
	'call',
	'href',
	'participant',
	'actor',
	'Note',
	'note',
	'over',
	'loop',
	'alt',
	'else',
	'opt',
	'par',
	'and',
	'rect',
	'activate',
	'deactivate',
	'autonumber',
	'section',
	'title',
	'dateFormat',
	'axisFormat',
	'excludes',
	'tickInterval',
	'state',
	'as',
	'todayMarker',
	'accTitle',
	'accDescr',
	'TB',
	'TD',
	'BT',
	'RL',
	'LR'
]

const KEYWORDS = new Set([...DIAGRAM_KEYWORDS, ...STATEMENT_KEYWORDS])

// 注意顺序：长符号排在短符号之前，避免 `-->` 被拆成 `--` 和 `>`。
const ARROW_RE = /^(?:<-->|<--|-->|---|-.->|==>|-->>|->>|--x|--o|\.\.>|~~~|===|--|-\.|->|==|\.\.)/
const SHAPE_RE = /^(?:\[\[|\[\(|\(\[|\(\(|\{\{|\[\\|\[\/|\[|\(|\{|\]|\)|\}|>|<)/
const WORD_RE = /^[A-Za-z_][\w]*(?:-(?![->=.])[\w]+)*/
const NUMBER_RE = /^\d+(?:\.\d+)?/
const PUNCT_RE = /^[:\-.,;=+|&*!\/\\~^]+/

function tokenizeLine(line, isFirstContentLine) {
	const tokens = []
	const push = (type, text) => {
		if (text) tokens.push({ type, text })
	}

	if (!line) {
		push('plain', '')
		return { tokens, directiveOpen: false }
	}

	const leadingMatch = line.match(/^\s*/)
	const leading = leadingMatch ? leadingMatch[0] : ''
	const trimmed = line.slice(leading.length)

	// 多行指令块 %%{ ... }%%：在页面层记住状态即可，这里先按行识别。
	if (trimmed.startsWith('%%{')) {
		push('plain', leading)
		push('directive', trimmed)
		return { tokens, directiveOpen: !trimmed.includes('}%%', 3) }
	}
	if (trimmed.startsWith('%%')) {
		push('plain', leading)
		push('comment', trimmed)
		return { tokens, directiveOpen: false }
	}

	let index = 0
	while (index < line.length) {
		const rest = line.slice(index)

		if (rest.startsWith('%%')) {
			push('comment', rest)
			break
		}

		const whitespace = rest.match(/^\s+/)
		if (whitespace) {
			push('plain', whitespace[0])
			index += whitespace[0].length
			continue
		}

		// 双引号字符串节点标签
		if (rest[0] === '"') {
			let end = 1
			while (end < rest.length && rest[end] !== '"') end += 1
			if (end < rest.length) end += 1
			push('string', rest.slice(0, end))
			index += end
			continue
		}

		// 连线标签 |文字|
		if (rest[0] === '|') {
			const close = rest.indexOf('|', 1)
			if (close > 0 && close <= 160) {
				push('label', rest.slice(0, close + 1))
				index += close + 1
				continue
			}
		}

		const arrow = rest.match(ARROW_RE)
		if (arrow) {
			push('arrow', arrow[0])
			index += arrow[0].length
			continue
		}

		const word = rest.match(WORD_RE)
		if (word) {
			const value = word[0]
			if (KEYWORDS.has(value)) {
				const isDiagram = isFirstContentLine && DIAGRAM_KEYWORDS.includes(value)
				push(isDiagram ? 'diagram' : 'keyword', value)
			} else if (isFirstContentLine && (value === 'graph' || value === 'flowchart')) {
				push('diagram', value)
			} else {
				push('plain', value)
			}
			index += value.length
			continue
		}

		const number = rest.match(NUMBER_RE)
		if (number) {
			push('number', number[0])
			index += number[0].length
			continue
		}

		const shape = rest.match(SHAPE_RE)
		if (shape) {
			push('shape', shape[0])
			index += shape[0].length
			continue
		}

		const punct = rest.match(PUNCT_RE)
		if (punct) {
			push('punctuation', punct[0])
			index += punct[0].length
			continue
		}

		// 中文、emoji 等其他字符逐字保留
		const codePoint = rest.codePointAt(0)
		const chunk = String.fromCodePoint(codePoint)
		push('plain', chunk)
		index += chunk.length
	}

	return { tokens, directiveOpen: false }
}

/**
 * 把整段 Mermaid 源码拆成行与 token。
 * 返回 [{ lineNumber, tokens: [{ type, text }] }]。
 */
export function highlightMermaid(code) {
	const text = String(code == null ? '' : code).replace(/\r\n?/g, '\n')
	const rawLines = text.split('\n')
	const lines = []
	let seenContent = false
	let inDirective = false

	rawLines.forEach((line, index) => {
		if (inDirective) {
			const leadingMatch = line.match(/^\s*/)
			const leading = leadingMatch ? leadingMatch[0] : ''
			const trimmed = line.slice(leading.length)
			const closes = trimmed.includes('}%%')
			const tokens = []
			if (leading) tokens.push({ type: 'plain', text: leading })
			if (trimmed) tokens.push({ type: 'directive', text: trimmed })
			if (!tokens.length) tokens.push({ type: 'plain', text: '' })
			lines.push({ lineNumber: index + 1, tokens })
			inDirective = !closes
			return
		}

		const isFirstContentLine = !seenContent && Boolean(line.trim()) && !line.trim().startsWith('%%')
		const result = tokenizeLine(line, isFirstContentLine)
		if (line.trim() && !line.trim().startsWith('%%')) seenContent = true
		if (result.directiveOpen) inDirective = true
		lines.push({ lineNumber: index + 1, tokens: result.tokens })
	})

	return lines
}

/** token 类型对应的 CSS class 名。 */
export function tokenClass(type) {
	return 'pd-tok pd-tok-' + (type || 'plain')
}
