/**
 * 知序 · 安全轻量 Markdown 渲染
 *
 * 目标：把笔记正文渲染成可展示的 HTML / uni-app rich-text nodes，
 * 同时保证用户输入永远当作文本处理，不执行原始 HTML、事件属性或危险协议。
 *
 * 安全边界（重要）：
 * 1. 所有输入文本先转义再拼接，任何 <script> / <img onerror> 等原始 HTML 都只显示为文字。
 * 2. 链接与图片只放行 http: / https: 以及站内相对路径；javascript: / data: / vbscript:
 *    file: / 协议相对 //host 一律拒绝。拒绝前会先解码常见 HTML 实体并去掉空白/控制字符，
 *    防止 `java&#x61;script:`、`java\tscript:` 这类绕过。
 * 3. 标签、属性和 style 由白名单生成；仅额外接受精确的 color:#rrggbb span，便于编辑器保留文字颜色。
 * 4. 不使用动态执行、网络依赖或 DOM API；输入长度、扫描步数、递归深度都有上限。
 *
 * 输出：
 *   renderMarkdown(text) -> { html, nodes, plainText, truncated }
 *   renderMarkdownHtml(text) -> string
 *   renderMarkdownNodes(text) -> rich-text nodes array
 */

import { renderLatex } from './renderLatex.js'
import { normalizeTextColor } from './textColor.js'

export const MAX_MARKDOWN_LENGTH = 100000
export const MAX_BLOCK_DEPTH = 8
export const MAX_INLINE_DEPTH = 10
export const ALLOWED_LINK_PROTOCOLS = Object.freeze(['http:', 'https:'])
export const ALLOWED_IMAGE_PROTOCOLS = Object.freeze(['http:', 'https:'])
export const SAFE_LINK_REL = 'noopener noreferrer nofollow'

const PUNCTUATION = '\\`*_{}[]()#+-.!|~><$='
const MAX_URL_LENGTH = 2048
const MAX_TITLE_LENGTH = 200
const PRE_STYLE = 'box-sizing:border-box;margin:12px 0;padding:12px 14px;background:var(--blue-wash,rgba(107,87,255,.08));border:1px solid var(--line,rgba(25,25,28,.08));border-radius:8px;overflow-x:auto;max-width:100%;-webkit-overflow-scrolling:touch;'
const CODE_STYLE = 'display:block;white-space:pre;font-family:var(--font-code,Consolas,monospace);font-size:.9em;line-height:1.6;color:var(--ink,#19191c);tab-size:4;'
const IMG_STYLE = 'max-width:100%;height:auto;border-radius:8px;'

const HTML_ESCAPES = {
	'&': '&amp;',
	'<': '&lt;',
	'>': '&gt;',
	'"': '&quot;',
	"'": '&#39;'
}

const NAMED_ENTITIES = {
	amp: '&', colon: ':', tab: '\t', newline: '\n', sol: '/', bsol: '\\',
	lpar: '(', rpar: ')', period: '.', comma: ',', lowbar: '_', hyphen: '-', equals: '=',
	quest: '?', num: '#', percnt: '%', semi: ';', excl: '!', ast: '*', plus: '+', dollar: '$',
	apos: "'", quot: '"', lt: '<', gt: '>'
}

export function escapeHtml(value) {
	return String(value ?? '').replace(/[&<>"']/g, ch => HTML_ESCAPES[ch])
}

/** 只用于协议判断：把常见 HTML 实体解码成真实字符。 */
function decodeCharacterReferences(value) {
	return value.replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z][a-z0-9]+));/gi, (whole, hex, dec, name) => {
		if (hex) {
			const code = parseInt(hex, 16)
			return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole
		}
		if (dec) {
			const code = parseInt(dec, 10)
			return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole
		}
		const mapped = NAMED_ENTITIES[String(name).toLowerCase()]
		return mapped === undefined ? whole : mapped
	})
}

/**
 * 协议白名单。返回安全 URL；不安全返回空字符串。
 * 允许：http(s) 绝对地址、以 / ./ ../ # ? 开头的站内相对地址、普通相对路径。
 * 拒绝：javascript:/data:/vbscript:/file: 等任意其他协议、协议相对 //host、
 *       控制字符、空白、引号、尖括号、反引号、反斜杠。
 */
export function sanitizeUrl(raw, options = {}) {
	if (typeof raw !== 'string') return ''

	const protocols = options.image === true ? ALLOWED_IMAGE_PROTOCOLS : ALLOWED_LINK_PROTOCOLS
	const trimmed = raw.trim()
	if (!trimmed || trimmed.length > MAX_URL_LENGTH) return ''
	if (/[\u0000-\u001f\u007f\s<>"'`\\]/.test(trimmed)) return ''

	const decoded = decodeCharacterReferences(trimmed)
	// 解码后再去掉控制字符/空白，防止 `java\tscript:`、`java&Tab;script:` 绕过。
	const collapsed = decoded.replace(/[\u0000-\u001f\u007f\s]/g, '')
	if (!collapsed) return ''

	const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(collapsed)
	if (scheme) {
		const normalized = scheme[1].toLowerCase() + ':'
		return protocols.includes(normalized) ? trimmed : ''
	}

	// 无协议：拒绝协议相对地址，其余按站内/相对路径处理。
	if (collapsed.startsWith('//')) return ''
	return trimmed
}

export function isAllowedUrl(raw, options = {}) {
	return sanitizeUrl(raw, options) !== ''
}

function normalizeInput(markdown) {
	return String(markdown ?? '')
		.replace(/\r\n?/g, '\n')
		.replace(/\u0000/g, '')
}

function spend(budget, amount = 1) {
	budget.remaining -= amount
	return budget.remaining > 0
}

function indentWidth(text) {
	let width = 0
	for (const ch of text) {
		if (ch === ' ') width += 1
		else if (ch === '\t') width += 4
		else break
	}
	return width
}

function leadingWhitespace(text) {
	return /^[ \t]*/.exec(text)[0]
}

function matchListLine(line) {
	const match = /^([ \t]*)([-+*]|\d{1,9}[.)])(?:[ \t]+(.*)|[ \t]*)$/.exec(line)
	if (!match) {
		const task = /^([ \t]*)(\[(?: |x|X)?\])(?:[ \t]+(.*)|[ \t]*)$/.exec(line)
		return task ? { indent: indentWidth(task[1]), marker: '-', ordered: false, text: task[2] + ' ' + (task[3] || '') } : null
	}
	return {
		indent: indentWidth(match[1]),
		marker: match[2],
		ordered: /^\d/.test(match[2]),
		text: match[3] || ''
	}
}

function isThematicBreak(line) {
	return /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/.test(line)
}

function isFenceStart(line) {
	return /^ {0,3}(`{3,}|~{3,})/.test(line)
}

function isHeading(line) {
	return /^ {0,3}#{1,6}(?:\s|$)/.test(line)
}

function isQuote(line) {
	return /^ {0,3}>/.test(line)
}

function isBlockStart(line) {
	return !line.trim() || isFenceStart(line) || isHeading(line) || isThematicBreak(line) || isQuote(line) || /^ {0,3}\$\$/.test(line) || Boolean(matchListLine(line))
}

function tableCells(line) {
	const cells = []; let cell = '', ticks = 0, divided = false
	for (let i = 0; i < line.length; i++) {
		const ch = line[i]
		if (ch === '\\' && i + 1 < line.length) { cell += ch + line[++i]; continue }
		if (ch === '`') { let run = 1; while (line[i + run] === '`') run++; ticks = ticks === run ? 0 : ticks || run; cell += '`'.repeat(run); i += run - 1; continue }
		if (ch === '|' && !ticks) { cells.push(cell.trim()); cell = ''; divided = true } else cell += ch
	}
	cells.push(cell.trim())
	if (line.trimStart().startsWith('|')) cells.shift()
	if (line.trimEnd().endsWith('|')) cells.pop()
	return divided ? cells : []
}
function tableHeader(lines, i) {
	if (i + 1 >= lines.length) return null
	const cells = tableCells(lines[i]), separators = tableCells(lines[i + 1])
	return cells.length && cells.length <= 50 && cells.length === separators.length && separators.every(cell => /^:?-{3,}:?$/.test(cell)) ? { cells, align: separators.map(cell => cell.startsWith(':') && cell.endsWith(':') ? 'center' : cell.endsWith(':') ? 'right' : 'left') } : null
}

function parseBlocks(lines, depth = 0, budget = null) {
	if (!budget) budget = { remaining: Math.min(1000000, Math.max(50000, lines.join('\n').length * 10)) }
	if (depth > MAX_BLOCK_DEPTH) {
		const text = lines.join('\n').trim()
		return text ? [{ type: 'paragraph', inline: [{ type: 'text', value: text }] }] : []
	}

	const blocks = []
	let i = 0

	while (i < lines.length) {
		const line = lines[i]
		if (budget.remaining <= 0) { blocks.push({ type: 'paragraph', inline: [{ type: 'text', value: lines.slice(i).join('\n') }] }); break }

		if (!line.trim()) {
			i++
			continue
		}

		// 围栏代码块：保留内部所有空格和换行。
		const fence = /^ {0,3}(`{3,}|~{3,})[ \t]*([^\s`]*)?/.exec(line)
		if (fence) {
			const marker = fence[1][0]
			const length = fence[1].length
			const rawLang = (fence[2] || '').trim()
			const lang = /^[a-z0-9_+#.-]{1,24}$/i.test(rawLang) ? rawLang.toLowerCase() : ''
			const codeLines = []
			i++
			while (i < lines.length) {
				const close = new RegExp('^ {0,3}' + (marker === '`' ? '`' : '~') + '{' + length + ',}[ \t]*$')
				if (close.test(lines[i])) {
					i++
					break
				}
				codeLines.push(lines[i])
				i++
			}
			blocks.push({ type: 'code', lang, text: codeLines.join('\n') })
			continue
		}

		// 分隔线
		const math = /^ {0,3}\$\$(.*)$/.exec(line)
		if (math) {
			const inline = math[1].match(/^(.+?)\$\$[ \t]*$/)
			let end = i + 1
			if (!inline) while (end < lines.length && !/^ {0,3}\$\$[ \t]*$/.test(lines[end]) && spend(budget, Math.max(1, lines[end].length))) end++
			if (inline || end < lines.length && /^ {0,3}\$\$[ \t]*$/.test(lines[end])) {
				blocks.push({ type: 'math', value: inline ? inline[1].trim() : [math[1], ...lines.slice(i + 1, end)].join('\n').trim() })
				i = inline ? i + 1 : end + 1; continue
			}
		}

		const table = tableHeader(lines, i)
		if (table) {
			const rows = []; i += 2
			while (i < lines.length && lines[i].trim() && tableCells(lines[i]).length) {
				const cells = tableCells(lines[i++]); rows.push(table.cells.map((_, n) => parseInline(cells[n] || '', 0, budget)))
			}
			blocks.push({ type: 'table', header: table.cells.map(cell => parseInline(cell, 0, budget)), align: table.align, rows }); continue
		}

		// 分隔线
		if (isThematicBreak(line)) {
			blocks.push({ type: 'hr' })
			i++
			continue
		}

		// 标题
		const heading = /^ {0,3}(#{1,6})(?:\s+(.*?))?[ \t]*$/.exec(line)
		if (heading) {
			let content = heading[2] || ''
			content = content.replace(/\s+#+\s*$/, '').trim()
			blocks.push({ type: 'heading', level: heading[1].length, inline: parseInline(content, 0, budget) })
			i++
			continue
		}

		// 引用：连续的 > 行合并后递归解析内部块。
		if (isQuote(line)) {
			const quoteLines = []
			while (i < lines.length && isQuote(lines[i])) {
				quoteLines.push(lines[i].replace(/^ {0,3}>[ \t]?/, ''))
				i++
			}
			blocks.push({ type: 'quote', blocks: parseBlocks(quoteLines, depth + 1, budget) })
			continue
		}

		// 列表
		const listStart = matchListLine(line)
		if (listStart) {
			const result = parseList(lines, i, listStart.indent, depth, budget)
			blocks.push(result.block)
			i = result.next
			continue
		}

		// 段落：连续非空行，行内换行会渲染成 <br>。
		const paragraphLines = []
		while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i]) && !tableHeader(lines, i)) {
			paragraphLines.push(lines[i].replace(/^ {0,3}/, ''))
			i++
		}
		if (paragraphLines.length) {
			blocks.push({ type: 'paragraph', inline: parseInline(paragraphLines.join('\n'), 0, budget) })
		} else {
			// 防御性兜底：理论上不会走到这里，避免死循环。
			blocks.push({ type: 'paragraph', inline: [{ type: 'text', value: line }] })
			i++
		}
	}

	return blocks
}

function parseList(lines, startIndex, baseIndent, depth, budget) {
	const first = matchListLine(lines[startIndex])
	const ordered = first.ordered
	const start = ordered ? Math.min(999999, Math.max(1, parseInt(first.marker, 10) || 1)) : 1
	const items = []
	let i = startIndex
	let current = null

	while (i < lines.length) {
		const line = lines[i]

		if (!line.trim()) {
			// 空行后如果仍是同层列表，视为松散列表继续；否则结束。
			let lookahead = i + 1
			while (lookahead < lines.length && !lines[lookahead].trim()) lookahead++
			const next = lookahead < lines.length ? matchListLine(lines[lookahead]) : null
			if (next && next.indent >= baseIndent) {
				i = lookahead
				continue
			}
			break
		}

		const match = matchListLine(line)

		if (match && match.indent < baseIndent) break

		if (match && match.indent === baseIndent) {
			// 同层但列表类型变化，交给外层开启新列表。
			if (match.ordered !== ordered) break
			current = { lines: [match.text], children: [] }
			items.push(current)
			i++
			continue
		}

		if (match && match.indent > baseIndent) {
			if (!current) {
				i++
				continue
			}
			// 收集整个嵌套列表（含其缩进更大的续行）后递归解析。
			const childBase = match.indent
			const childLines = []
			while (i < lines.length) {
				const child = lines[i]
				if (child.trim()) {
					const childMatch = matchListLine(child)
					const width = indentWidth(leadingWhitespace(child))
					if (width < childBase) break
					if (childMatch && childMatch.indent === baseIndent) break
				}
				childLines.push(child)
				i++
			}
			current.children.push(...parseBlocks(childLines, depth + 1, budget))
			continue
		}

		// 非列表行：缩进更深则作为当前项续行，否则列表结束。
		const width = indentWidth(leadingWhitespace(line))
		if (current && width > baseIndent) {
			current.lines.push(line.trim())
			i++
			continue
		}
		break
	}

	return {
		block: {
			type: 'list',
			ordered,
			start,
			items: items.map(item => {
				const text = item.lines.join('\n'), task = /^\[( |x|X)?\](?:[ \t]+|$)/.exec(text)
				return { inline: parseInline(task ? text.slice(task[0].length) : text, 0, budget), children: item.children, task: task ? /x/i.test(task[1] || '') : null }
			})
		},
		next: i
	}
}

function isWordChar(ch) {
	return Boolean(ch) && /[a-z0-9_]/i.test(ch)
}

function findClosingBackticks(text, start, run, budget) {
	const needle = '`'.repeat(run)
	let index = text.indexOf(needle, start)
	while (index !== -1) {
		if (!spend(budget, Math.max(1, index - start + 1))) return -1
		if (text[index - 1] !== '`' && text[index + run] !== '`') return index
		index = text.indexOf(needle, index + 1)
	}
	return -1
}

function findDelimiter(text, start, delimiter, budget) {
	let index = text.indexOf(delimiter, start)
	while (index !== -1) {
		if (!spend(budget, Math.max(1, index - start + 1))) return -1
		if (text[index - 1] !== '\\') return index
		index = text.indexOf(delimiter, index + delimiter.length)
	}
	return -1
}

function parseBracketTarget(text, start, budget) {
	// start 指向 '['，查找配对的 ']'。
	let depth = 0
	let labelEnd = -1
	for (let i = start; i < text.length; i++) {
		if (!spend(budget)) return null
		const ch = text[i]


		if (ch === '\\') {
			i++
			continue
		}
		if (ch === '[') depth++
		else if (ch === ']') {
			depth--
			if (depth === 0) {
				labelEnd = i
				break
			}
		}
	}
	if (labelEnd === -1 || text[labelEnd + 1] !== '(') return null

	const label = text.slice(start + 1, labelEnd)
	let j = labelEnd + 2
	let url = ''
	let title = ''

	while (j < text.length && /[ \t\n]/.test(text[j])) j++

	if (text[j] === '<') {
		const close = text.indexOf('>', j + 1)
		if (close === -1) return null
		if (!spend(budget, close - j + 1)) return null
		url = text.slice(j + 1, close)
		j = close + 1
	} else {
		let parens = 0
		const begin = j
		while (j < text.length) {
			if (!spend(budget)) return null
			const ch = text[j]
			if (ch === '\\') {
				j += 2
				continue
			}
			if (ch === '(') parens++
			else if (ch === ')') {
				if (parens === 0) break
				parens--
			} else if (parens === 0 && /[ \t\n]/.test(ch)) {
				break
			}
			j++
		}
		url = text.slice(begin, j)
	}

	while (j < text.length && /[ \t\n]/.test(text[j])) j++

	if (text[j] === '"' || text[j] === "'" || text[j] === '(') {
		const opener = text[j]
		const closer = opener === '(' ? ')' : opener
		let k = j + 1
		while (k < text.length && text[k] !== closer) {
			if (text[k] === '\\') k++
			if (!spend(budget)) return null
			k++
		}
		if (k >= text.length) return null
		title = text.slice(j + 1, k).slice(0, MAX_TITLE_LENGTH).trim()
		j = k + 1
		while (j < text.length && /[ \t\n]/.test(text[j])) j++
	}

	if (text[j] !== ')') return null
	return { label, url: url.trim(), title, end: j + 1 }
}

function colorSpanEnd(text, start, budget) {
	let level = 1
	for (let i = start; i < text.length; i++) {
		if (!spend(budget)) return -1
		if (text[i] === '\\') { i++; continue }
		if (text[i] === '`') {
			let run = 1; while (text[i + run] === '`') run++
			const close = findClosingBackticks(text, i + run, run, budget)
			if (close >= 0) { i = close + run - 1; continue }
		}
		const open = text[i] === '<' && /^<span style="color:#[0-9a-fA-F]{6}">/.exec(text.slice(i))
		if (open) { level++; i += open[0].length - 1; continue }
		if (text.startsWith('</span>', i)) { if (--level === 0) return i; i += 6 }
	}
	return -1
}
function parseInline(text, depth = 0, budget = null) {
	if (!budget) budget = { remaining: Math.min(1000000, Math.max(50000, text.length * 10)) }
	if (!text) return []
	if (depth > MAX_INLINE_DEPTH) return [{ type: 'text', value: text }]

	const nodes = []
	let buffer = ''
	let i = 0

	const flush = () => {
		if (buffer) {
			nodes.push({ type: 'text', value: buffer })
			buffer = ''
		}
	}

	while (i < text.length) {
		if (!spend(budget)) {
			buffer += text.slice(i)
			break
		}

		const ch = text[i]

		// Only this exact inline color syntax is accepted; all other HTML stays text.
		if (ch === '<') {
			const color = /^<span style="color:(#[0-9a-fA-F]{6})">/.exec(text.slice(i))
			if (color) {
				const close = colorSpanEnd(text, i + color[0].length, budget)
				if (close >= 0) {
					flush(); nodes.push({ type: 'color', color: normalizeTextColor(color[1]), children: parseInline(text.slice(i + color[0].length, close), depth + 1, budget) })
					i = close + 7; continue
				}
			}
		}
		if (ch === '\n') {
			buffer = buffer.replace(/[ \t]+$/, '')
			flush()
			nodes.push({ type: 'br' })
			i++
			continue
		}

		if (ch === '\\' && i + 1 < text.length && PUNCTUATION.includes(text[i + 1])) {
			buffer += text[i + 1]
			i += 2
			continue
		}

		if (ch === '`') {
			let run = 0
			while (text[i + run] === '`') run++
			const close = findClosingBackticks(text, i + run, run, budget)
			if (close !== -1) {
				flush()
				let code = text.slice(i + run, close)
				if (code.length > 1 && code.startsWith(' ') && code.endsWith(' ')) code = code.slice(1, -1)
				nodes.push({ type: 'code', value: code })
				i = close + run
				continue
			}
			buffer += text.slice(i, i + run)
			i += run
			continue
		}

		if (ch === '!' && text[i + 1] === '[') {
			const target = parseBracketTarget(text, i + 1, budget)
			if (target) {
				flush()
				const source = sanitizeUrl(target.url, { image: true })
				if (source) {
					nodes.push({ type: 'image', src: source, alt: stripInline(parseInline(target.label, depth + 1, budget)), title: target.title })
				} else {
					nodes.push({ type: 'text', value: '［图片：' + stripInline(parseInline(target.label, depth + 1, budget)) + '］' })
				}
				i = target.end
				continue
			}
		}

		if (ch === '$' && text[i + 1] !== ' ' && text[i + 1] !== '\n') {
			const delimiter = text[i + 1] === '$' ? '$$' : '$'
			const close = findDelimiter(text, i + delimiter.length, delimiter, budget)
			const value = close < 0 ? '' : text.slice(i + delimiter.length, close)
			if (value.trim() && !value.includes('\n') && !/\s$/.test(value) && !/\d/.test(text[close + delimiter.length] || '')) {
				flush(); nodes.push({ type: 'math', value, display: delimiter === '$$' }); i = close + delimiter.length; continue
			}
		}

		if (ch === '~' || ch === '=' && text[i + 1] === '=') {
			const delimiter = ch === '~' && text[i + 1] !== '~' ? '~' : ch + ch
			const close = findDelimiter(text, i + delimiter.length, delimiter, budget)
			if (close > i + delimiter.length && text.slice(i + delimiter.length, close).trim()) {
				flush(); nodes.push({ type: delimiter === '==' ? 'mark' : delimiter === '~~' ? 'del' : 'u', children: parseInline(text.slice(i + delimiter.length, close), depth + 1, budget) })
				i = close + delimiter.length; continue
			}
		}

		if (ch === '[') {
			const target = parseBracketTarget(text, i, budget)
			if (target) {
				flush()
				const children = parseInline(target.label, depth + 1, budget)
				const href = sanitizeUrl(target.url)
				if (href) {
					nodes.push({ type: 'link', href, title: target.title, children })
				} else {
					nodes.push({ type: 'text', value: '[' })
					nodes.push(...children)
					nodes.push({ type: 'text', value: ']' })
				}
				i = target.end
				continue
			}
		}

		if (ch === '<') {
			const auto = /^<((?:https?):\/[^\s<>]+)>/i.exec(text.slice(i))
			if (auto) {
				const href = sanitizeUrl(auto[1])
				if (href) {
					flush()
					nodes.push({ type: 'link', href, title: '', children: [{ type: 'text', value: auto[1] }] })
					i += auto[0].length
					continue
				}
			}
		}

		if ((ch === '*' || ch === '_') && text[i + 1] === ch && text[i + 2] === ch) {
			const triple = ch + ch + ch
			const close = findDelimiter(text, i + 3, triple, budget)
			if (close !== -1 && close > i + 3 && text.slice(i + 3, close).trim()) {
				flush()
				nodes.push({
					type: 'strong',
					children: [{ type: 'em', children: parseInline(text.slice(i + 3, close), depth + 1, budget) }]
				})
				i = close + 3
				continue
			}
		}

		if ((ch === '*' || ch === '_') && text[i + 1] === ch) {
			const delimiter = ch + ch
			const close = findDelimiter(text, i + 2, delimiter, budget)
			if (close !== -1 && close > i + 2) {
				if (!(ch === '_' && isWordChar(text[i - 1]) && isWordChar(text[i + 2]))) {
					flush()
					nodes.push({ type: 'strong', children: parseInline(text.slice(i + 2, close), depth + 1, budget) })
					i = close + 2
					continue
				}
			}
		}

		if (ch === '*' || ch === '_') {
			const close = findDelimiter(text, i + 1, ch, budget)
			if (close !== -1 && close > i + 1) {
				if (!(ch === '_' && isWordChar(text[i - 1]) && isWordChar(text[i + 1]))) {
					flush()
					nodes.push({ type: 'em', children: parseInline(text.slice(i + 1, close), depth + 1, budget) })
					i = close + 1
					continue
				}
			}
		}

		buffer += ch
		i++
	}

	flush()
	return nodes
}

function stripInline(nodes) {
	let text = ''
	for (const node of nodes) {
		if (!node) continue
		if (node.type === 'text' || node.type === 'code' || node.type === 'math') text += node.value
		else if (node.type === 'br') text += '\n'
		else if (node.type === 'image') text += node.alt || ''
		else if (node.children) text += stripInline(node.children)
	}
	return text
}

function inlineToHtml(nodes) {
	let html = ''
	for (const node of nodes) {
		switch (node.type) {
			case 'color': html += '<span style="color:' + normalizeTextColor(node.color) + '">' + inlineToHtml(node.children) + '</span>'; break
			case 'math':
				html += mathHtml(node.value, node.display); break
			case 'mark': case 'del': case 'u':
				html += `<${node.type} class="md-${node.type}">` + inlineToHtml(node.children) + `</${node.type}>`; break
			case 'text':
				html += escapeHtml(node.value)
				break
			case 'strong':
				html += '<strong>' + inlineToHtml(node.children) + '</strong>'
				break
			case 'em':
				html += '<em>' + inlineToHtml(node.children) + '</em>'
				break
			case 'code':
				html += '<code class="md-inline-code">' + escapeHtml(node.value) + '</code>'
				break
			case 'br':
				html += '<br>'
				break
			case 'link': {
				const href = sanitizeUrl(node.href)
				if (!href) {
					html += inlineToHtml(node.children)
					break
				}
				const title = node.title ? ' title="' + escapeHtml(node.title) + '"' : ''
				html += '<a class="md-link" href="' + escapeHtml(href) + '" target="_blank" rel="' + SAFE_LINK_REL + '"' + title + '>' + inlineToHtml(node.children) + '</a>'
				break
			}
			case 'image': {
				const src = sanitizeUrl(node.src, { image: true })
				if (!src) break
				const title = node.title ? ' title="' + escapeHtml(node.title) + '"' : ''
				html += '<img class="md-image" src="' + escapeHtml(src) + '" alt="' + escapeHtml(node.alt || '') + '" loading="lazy" decoding="async" referrerpolicy="no-referrer" style="' + IMG_STYLE + '"' + title + '>'
				break
			}
		}
	}
	return html
}

function blocksToHtml(blocks) {
	let html = ''
	for (const block of blocks) {
		switch (block.type) {
			case 'math': html += mathHtml(block.value, true); break
			case 'table': {
				const row = (cells, tag) => '<tr>' + cells.map((cell, i) => `<${tag} style="text-align:${block.align[i]}">` + inlineToHtml(cell) + `</${tag}>`).join('') + '</tr>'
				html += '<div class="md-table-wrap"><table class="md-table"><thead>' + row(block.header, 'th') + '</thead><tbody>' + block.rows.map(cells => row(cells, 'td')).join('') + '</tbody></table></div>'; break
			}
			case 'heading':
				html += '<h' + block.level + ' class="md-heading md-h' + block.level + '">' + inlineToHtml(block.inline) + '</h' + block.level + '>'
				break
			case 'paragraph':
				html += '<p class="md-p">' + inlineToHtml(block.inline) + '</p>'
				break
			case 'code': {
				const langClass = block.lang ? ' language-' + escapeHtml(block.lang) : ''
				html += '<pre class="md-pre" style="' + PRE_STYLE + '"><code class="md-code' + langClass + '" style="' + CODE_STYLE + '">' + escapeHtml(block.text) + '</code></pre>'
				break
			}
			case 'hr':
				html += '<hr class="md-hr">'
				break
			case 'quote':
				html += '<blockquote class="md-quote">' + blocksToHtml(block.blocks) + '</blockquote>'
				break
			case 'list': {
				const tag = block.ordered ? 'ol' : 'ul'
				const start = block.ordered && block.start !== 1 ? ' start="' + block.start + '"' : ''
				html += '<' + tag + ' class="md-list"' + start + '>'
				for (const item of block.items) {
					html += '<li class="md-li' + (item.task === null ? '' : ' md-task-item') + '">' + (item.task === null ? '' : taskHtml(item.task)) + inlineToHtml(item.inline) + blocksToHtml(item.children) + '</li>'
				}
				html += '</' + tag + '>'
				break
			}
		}
	}
	return html
}

function textNode(value) {
	return { type: 'text', text: value }
}

function taskHtml(checked) { return `<span class="md-task-box" data-md-checked="${checked}" role="checkbox" aria-checked="${checked}">${checked ? '☑' : '☐'}</span> ` }
function mathHtml(value, display) { return `<span class="md-math${display ? ' md-math-block' : ''}" data-md-latex="${escapeHtml(value)}" data-md-display="${Boolean(display)}">${renderLatex(value, Boolean(display))}</span>` }
export function renderMarkdownInline(text) { return inlineToHtml(parseInline(String(text || ''))) }

function inlineToNodes(nodes) {
	const result = []
	for (const node of nodes) {
		switch (node.type) {
			case 'color': result.push({ name: 'span', attrs: { style: 'color:' + normalizeTextColor(node.color) }, children: inlineToNodes(node.children) }); break
			case 'math': result.push({ name: 'span', attrs: { class: 'md-math' }, children: [textNode(node.value)] }); break
			case 'mark': case 'del': case 'u': result.push({ name: node.type, attrs: { class: 'md-' + node.type }, children: inlineToNodes(node.children) }); break
			case 'text':
				result.push(textNode(node.value))
				break
			case 'strong':
				result.push({ name: 'strong', children: inlineToNodes(node.children) })
				break
			case 'em':
				result.push({ name: 'em', children: inlineToNodes(node.children) })
				break
			case 'code':
				result.push({ name: 'code', attrs: { class: 'md-inline-code' }, children: [textNode(node.value)] })
				break
			case 'br':
				result.push({ name: 'br' })
				break
			case 'link': {
				const href = sanitizeUrl(node.href)
				if (!href) {
					result.push(...inlineToNodes(node.children))
					break
				}
				const attrs = { class: 'md-link', href, target: '_blank', rel: SAFE_LINK_REL }
				if (node.title) attrs.title = node.title
				result.push({ name: 'a', attrs, children: inlineToNodes(node.children) })
				break
			}
			case 'image': {
				const src = sanitizeUrl(node.src, { image: true })
				if (!src) break
				const attrs = { class: 'md-image', src, alt: node.alt || '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer', style: IMG_STYLE }
				if (node.title) attrs.title = node.title
				result.push({ name: 'img', attrs })
				break
			}
		}
	}
	return result
}

function blocksToNodes(blocks) {
	const result = []
	for (const block of blocks) {
		switch (block.type) {
			case 'math': result.push({ name: 'div', attrs: { class: 'md-math-block' }, children: [textNode(block.value)] }); break
			case 'table': {
				const row = (cells, name) => ({ name: 'tr', children: cells.map((cell, i) => ({ name, attrs: { style: 'text-align:' + block.align[i] }, children: inlineToNodes(cell) })) })
				result.push({ name: 'table', attrs: { class: 'md-table' }, children: [{ name: 'thead', children: [row(block.header, 'th')] }, { name: 'tbody', children: block.rows.map(cells => row(cells, 'td')) }] }); break
			}
			case 'heading':
				result.push({ name: 'h' + block.level, attrs: { class: 'md-heading md-h' + block.level }, children: inlineToNodes(block.inline) })
				break
			case 'paragraph':
				result.push({ name: 'p', attrs: { class: 'md-p' }, children: inlineToNodes(block.inline) })
				break
			case 'code': {
				const codeAttrs = { class: 'md-code' + (block.lang ? ' language-' + block.lang : ''), style: CODE_STYLE }
				result.push({ name: 'pre', attrs: { class: 'md-pre', style: PRE_STYLE }, children: [{ name: 'code', attrs: codeAttrs, children: [textNode(block.text)] }] })
				break
			}
			case 'hr':
				result.push({ name: 'hr', attrs: { class: 'md-hr' } })
				break
			case 'quote':
				result.push({ name: 'blockquote', attrs: { class: 'md-quote' }, children: blocksToNodes(block.blocks) })
				break
			case 'list': {
				const tag = block.ordered ? 'ol' : 'ul'
				const attrs = { class: 'md-list' }
				if (block.ordered && block.start !== 1) attrs.start = String(block.start)
				result.push({
					name: tag,
					attrs,
					children: block.items.map(item => ({
						name: 'li',
						attrs: { class: item.task === null ? 'md-li' : 'md-li md-task-item' },
						children: [...(item.task === null ? [] : [textNode(item.task ? '☑ ' : '☐ ')]), ...inlineToNodes(item.inline), ...blocksToNodes(item.children)]
					}))
				})
				break
			}
		}
	}
	return result
}

function inlineToPlainText(nodes) {
	let text = ''
	for (const node of nodes) {
		if (node.type === 'text' || node.type === 'code' || node.type === 'math') text += node.value
		else if (node.type === 'br') text += '\n'
		else if (node.type === 'image') text += node.alt || ''
		else if (node.children) text += inlineToPlainText(node.children)
	}
	return text
}

function blocksToPlainText(blocks) {
	const parts = []
	for (const block of blocks) {
		if (block.type === 'math') parts.push(block.value)
		else if (block.type === 'table') parts.push([block.header, ...block.rows].map(row => row.map(inlineToPlainText).join('\t')).join('\n'))
		else if (block.type === 'heading' || block.type === 'paragraph') parts.push(inlineToPlainText(block.inline))
		else if (block.type === 'code') parts.push(block.text)
		else if (block.type === 'quote') parts.push(blocksToPlainText(block.blocks))
		else if (block.type === 'list') {
			for (const item of block.items) parts.push(inlineToPlainText(item.inline) + (item.children.length ? '\n' + blocksToPlainText(item.children) : ''))
		}
	}
	return parts.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

/**
 * 渲染入口。输入超长会截断并把 truncated 置 true。
 * @param {string} markdown
 * @returns {{ html: string, nodes: Array, plainText: string, truncated: boolean }}
 */
export function renderMarkdown(markdown) {
	const source = normalizeInput(markdown)
	const truncated = source.length > MAX_MARKDOWN_LENGTH
	const input = truncated ? source.slice(0, MAX_MARKDOWN_LENGTH) : source
	const budget = { remaining: Math.min(1000000, Math.max(50000, input.length * 10)) }
	const blocks = parseBlocks(input.split('\n'), 0, budget)
	return {
		html: blocksToHtml(blocks),
		nodes: blocksToNodes(blocks),
		plainText: blocksToPlainText(blocks),
		truncated
	}
}

export function renderMarkdownHtml(markdown) {
	return renderMarkdown(markdown).html
}

export function renderMarkdownNodes(markdown) {
	return renderMarkdown(markdown).nodes
}
