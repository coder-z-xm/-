import { escapeHtml, MAX_MARKDOWN_LENGTH, renderMarkdownHtml, renderMarkdownInline, sanitizeUrl } from './markdown.js'

import { normalizeTextColor } from './textColor.js'

const tag = node => String(node?.tagName || '').toLowerCase()
const children = node => Array.from(node.childNodes || [])
const escapeText = text => String(text).replace(/\u00a0/g, ' ').replace(/([\\`*_~\[\]$=<])/g, '\\$1').replace(/(^|\n)([ \t]*)([#>+-]|\d+[.)])/g, '$1$2\\$3')
const fence = (text, minimum = 1) => '`'.repeat(Math.max(minimum, ...Array.from(String(text).matchAll(/`+/g), match => match[0].length + 1)))

function inline(node) {
	if (node.nodeType === 3) return escapeText(node.textContent || '')
	if (node.nodeType !== 1 && node.nodeType !== 11) return ''
	const name = tag(node), text = () => children(node).map(inline).join('')
	if (node.hasAttribute?.('data-md-latex')) {
		const value = node.getAttribute('data-md-latex')
		return node.getAttribute('data-md-display') === 'true' ? '\n\n$$\n' + value + '\n$$\n\n' : '$' + value + '$'
	}
	if (node.hasAttribute?.('data-md-checked')) return ''
	if (name === 'br') return '\n'
	if (name === 'span' || name === 'font') {
		const color = normalizeTextColor(node.style?.color || node.getAttribute('color'))
		if (color) return '<span style="color:' + color + '">' + text() + '</span>'
	}
	if (['strong', 'b', 'em', 'i', 'mark', 'u', 'del', 's', 'strike'].includes(name)) {
		const marker = ({ strong: '**', b: '**', em: '*', i: '*', mark: '==', u: '~', del: '~~', s: '~~', strike: '~~' })[name]
		const value = text(); return value ? marker + value + marker : ''
	}
	if (name === 'code') { const value = node.textContent || '', marker = fence(value); return marker + (value.startsWith('`') ? ' ' : '') + value + (value.endsWith('`') ? ' ' : '') + marker }
	if (name === 'a') { const url = sanitizeUrl(node.getAttribute('href')); return url ? '[' + text() + '](' + url + ')' : text() }
	if (name === 'img') { const url = sanitizeUrl(node.getAttribute('src'), { image: true }); return url ? '![' + escapeText(node.getAttribute('alt') || '') + '](' + url + ')' : '' }
	if (['script', 'style', 'iframe', 'object'].includes(name)) return ''
	if (name === 'p' || name === 'div') return text() + '\n'
	return text()
}

function listMarkdown(node, depth = 0) {
	const start = Math.max(1, Number(node.getAttribute('start')) || 1)
	return children(node).filter(child => tag(child) === 'li').map((item, i) => {
		const own = children(item).filter(child => !['ul', 'ol'].includes(tag(child))).map(inline).join('').trim()
		const task = item.querySelector?.(':scope > .md-task-box')
		const prefix = task ? `[${task.getAttribute('data-md-checked') === 'true' ? 'x' : ' '}] ` : ''
		const line = '  '.repeat(depth) + (tag(node) === 'ol' ? start + i + '. ' : '- ') + prefix + own
		const nested = children(item).filter(child => ['ul', 'ol'].includes(tag(child))).map(child => listMarkdown(child, depth + 1))
		return [line, ...nested].join('\n')
	}).join('\n')
}

function tableMarkdown(node) {
	const protectPipes = text => {
		let ticks = 0, result = ''
		for (let i = 0; i < text.length; i++) {
			if (text[i] === '`') { let run = 1; while (text[i + run] === '`') run++; ticks = ticks === run ? 0 : ticks || run; result += '`'.repeat(run); i += run - 1 }
			else result += text[i] === '|' && !ticks ? '\\|' : text[i]
		}
		return result
	}
	const rows = Array.from(node.querySelectorAll('tr')).map(row => children(row).filter(cell => ['td', 'th'].includes(tag(cell))).map(cell => protectPipes(inline(cell).replace(/\n/g, ' '))))
	if (!rows.length) return ''
	const align = Array.from(node.querySelector('tr').children).map(cell => cell.style.textAlign === 'center' ? ':---:' : cell.style.textAlign === 'right' ? '---:' : '---')
	return [rows[0], align, ...rows.slice(1)].map(row => '| ' + row.join(' | ') + ' |').join('\n')
}

function block(node) {
	const name = tag(node)
	if (name === 'pre') { const value = (node.textContent || '').replace(/\n$/, ''), marker = fence(value, 3); return marker + (node.getAttribute('data-md-language') || node.querySelector('code')?.className.match(/language-([\w+#.-]+)/)?.[1] || '') + '\n' + value + '\n' + marker }
	if (/^h[1-6]$/.test(name)) return '#'.repeat(Number(name[1])) + ' ' + inline(node).replace(/\n+$/, '')
	if (name === 'blockquote') return children(node).map(block).join('\n\n').split('\n').map(line => '> ' + line).join('\n')
	if (name === 'ul' || name === 'ol') return listMarkdown(node)
	if (name === 'table') return tableMarkdown(node)
	if (node.classList?.contains('md-table-wrap')) return node.querySelector('table') ? tableMarkdown(node.querySelector('table')) : ''
	if (name === 'hr') return '---'
	return inline(node).replace(/^\n+|\n+$/g, '')
}

export function markdownFromDom(root) { return children(root).map(block).join('\n\n').replace(/^\n+|\n+$/g, '') }

/** Serialize a cloned caret marker, so offsets include hidden Markdown delimiters. */
export function markdownSnapshot(root, selection) {
	const clone = root.cloneNode(true), token = 'ZXCURSOR' + Date.now().toString(36) + 'END'
	if (selection?.rangeCount && root.contains(selection.focusNode)) {
		const path = []; let node = selection.focusNode
		while (node !== root) { path.unshift(children(node.parentNode).indexOf(node)); node = node.parentNode }
		let target = clone; for (const index of path) target = target.childNodes[index]
		if (target.nodeType === 3) target.insertData(selection.focusOffset, token)
		else target.insertBefore(root.ownerDocument.createTextNode(token), target.childNodes[selection.focusOffset] || null)
	}
	const source = markdownFromDom(clone), at = source.indexOf(token)
	return { content: source.replace(token, ''), cursor: at < 0 ? source.length : at }
}

export function bindMarkdownEditing(root, callbacks = {}) {
	const doc = root.ownerDocument, win = doc.defaultView, handlers = []
	// Preserve the space after a shortcut, so subsequent typing stays outside its inline mark.
	root.style.whiteSpace = 'pre-wrap'
	let emitted = null, composing = false, leading = '', trailing = '', stable = '', disabled = false, overlong = false
	let savedRange = null
	function rememberSelection() {
		const selection = win.getSelection()
		if (selection?.rangeCount && root.contains(selection.anchorNode) && root.contains(selection.focusNode)) savedRange = selection.getRangeAt(0).cloneRange()
	}
	function format(command, value) {
		if (disabled || overlong || composing) return false
		root.focus()
		const selection = win.getSelection()
		if (savedRange && root.contains(savedRange.startContainer) && root.contains(savedRange.endContainer)) { selection.removeAllRanges(); selection.addRange(savedRange) }
		else if (!root.contains(selection?.anchorNode)) caret(root)
		const commands = { bold: 'bold', italic: 'italic', underline: 'underline', strikeThrough: 'strikeThrough', unordered: 'insertUnorderedList', ordered: 'insertOrderedList', indent: 'indent', outdent: 'outdent' }
		if (commands[command]) { doc.execCommand('styleWithCSS', false, false); doc.execCommand(commands[command], false, null) }
		else if (command === 'heading' || command === 'quote') doc.execCommand('formatBlock', false, command === 'quote' ? 'blockquote' : /^(p|h[1-3])$/.test(value) ? value : 'p')
		else if (command === 'color' || command === 'highlight' || command === 'code') {
			if (command === 'color' && !normalizeTextColor(value)) return false
			if (!selection.rangeCount) return false
			const range = selection.getRangeAt(0), wrapper = doc.createElement(command === 'color' ? 'span' : command === 'highlight' ? 'mark' : 'code')
			if (command === 'color') wrapper.style.color = normalizeTextColor(value)
			wrapper.append(range.collapsed ? doc.createTextNode('文字') : range.extractContents()); range.insertNode(wrapper)
			range.selectNodeContents(wrapper); selection.removeAllRanges(); selection.addRange(range)
		} else if (command === 'table' || command === 'rule') doc.execCommand('insertHTML', false, command === 'rule' ? '<hr><p><br></p>' : renderMarkdownHtml('| 列一 | 列二 |\n| --- | --- |\n| 内容 | 内容 |') + '<p><br></p>')
		else return false
		publish(); rememberSelection(); return true
	}
	const listen = (type, fn) => { root.addEventListener(type, fn); handlers.push([type, fn]) }
	const decorate = () => {
		root.querySelectorAll('[data-md-latex], .md-task-box').forEach(node => node.setAttribute('contenteditable', 'false'))
		root.querySelectorAll('p:empty, h1:empty, h2:empty, h3:empty, h4:empty, h5:empty, h6:empty, li:empty, code:empty').forEach(node => node.append(doc.createElement('br')))
	}
	function caret(node, offset = null) {
		if (offset === null) { while (node.lastChild) node = node.lastChild; if (node.nodeType === 3) offset = node.data.length }
		const range = doc.createRange(); range.selectNodeContents(node)
		if (offset !== null) range.setStart(node, offset)
		range.collapse(offset !== null)
		const selection = win.getSelection(); selection.removeAllRanges(); selection.addRange(range)
	}
	function state() {
		const result = markdownSnapshot(root, win.getSelection())
		return { content: leading + result.content + trailing, cursor: leading.length + result.cursor }
	}
	function publish() {
		if (composing || root.contentEditable === 'false') return
		const result = state(); emitted = result.content
		if (result.content.length > MAX_MARKDOWN_LENGTH) { emitted = null; setValue(stable); callbacks.onError?.('正文过长，请分成多篇笔记或使用 Markdown 源码编辑。'); return }
		stable = result.content
		callbacks.onChange?.(result.content); callbacks.onCursor?.(result.cursor)
	}
	function setValue(value) {
		if (value === emitted) return
		emitted = value
		stable = value; overlong = value.length > MAX_MARKDOWN_LENGTH
		root.contentEditable = String(!disabled && !overlong)
		if (overlong) { root.textContent = value; callbacks.onError?.('正文过长，已完整显示原文，请切换 Markdown 源码编辑。'); return }
		const focused = doc.activeElement === root
		leading = /^\n*/.exec(value)[0]; trailing = value.trim() ? /\n*$/.exec(value)[0] : ''
		root.innerHTML = renderMarkdownHtml(value) || '<p><br></p>'
		decorate()
		if (focused) caret(root)
	}
	function autoformat() {
		const selection = win.getSelection(), node = selection?.focusNode
		if (node?.nodeType !== 3 || !root.contains(node)) return
		const parent = node.parentElement
		if (parent.closest('pre, code, a, [data-md-latex]')) return
		const at = selection.focusOffset, before = node.data.slice(0, at), after = node.data.slice(at)
		if (!/[ \u00a0]$/.test(before)) return
		const paragraph = parent.closest('p,div')
		if (paragraph && paragraph !== root && paragraph.parentElement === root && paragraph.textContent.replace(/\u00a0/g, ' ').match(/^(#{1,6}|>|[-+*]|\d+[.)]|\[(?: |x|X)?\]|```[\w+#.-]*) $/)) {
			const marker = paragraph.textContent.trim(), value = after
			let replacement
			if (marker.startsWith('```')) { replacement = doc.createElement('pre'); replacement.setAttribute('data-md-language', marker.slice(3)); replacement.append(doc.createElement('code')); replacement.firstChild.textContent = value }
			else if (/^#+$/.test(marker)) { replacement = doc.createElement('h' + marker.length); replacement.textContent = value }
			else if (marker === '>') { replacement = doc.createElement('blockquote'); replacement.innerHTML = '<p><br></p>' }
			else {
				replacement = doc.createElement(/^\d/.test(marker) ? 'ol' : 'ul')
				if (/^\d/.test(marker)) replacement.setAttribute('start', String(parseInt(marker)))
				const item = doc.createElement('li'); item.textContent = value
				if (marker.startsWith('[')) { item.className = 'md-task-item'; const box = doc.createElement('span'); box.className = 'md-task-box'; box.dataset.mdChecked = String(/x/i.test(marker)); box.textContent = /x/i.test(marker) ? '☑' : '☐'; item.prepend(box, doc.createTextNode(' ')) }
				replacement.append(item)
			}
			paragraph.replaceWith(replacement); decorate()
			if (marker.startsWith('[')) caret(replacement.firstChild.lastChild, 1)
			else caret(replacement.querySelector('code,li,p') || replacement, 0)
			return
		}
		if (!/[*_~=`$][ \u00a0]$/.test(before)) return
		const html = renderMarkdownInline(before.replace(/\u00a0/g, ' '))
		if (html === escapeHtml(before)) return
		const template = doc.createElement('template'); template.innerHTML = html
		const marker = doc.createTextNode(''), suffix = doc.createTextNode(after)
		template.content.append(marker, suffix); node.replaceWith(template.content); decorate(); caret(marker, 0)
	}
	listen('mouseup', rememberSelection); listen('touchend', rememberSelection); listen('keyup', rememberSelection)
	listen('input', event => { if (root.contentEditable !== 'false' && !composing && !event.isComposing) { autoformat(); publish() } })
	listen('compositionstart', () => { composing = true })
	listen('compositionend', () => { composing = false; publish() })
	listen('blur', () => { rememberSelection(); publish(); callbacks.onBlur?.() })
	listen('keyup', () => { if (!composing) callbacks.onCursor?.(state().cursor) })
	listen('click', event => {
		const box = event.target.closest('.md-task-box')
		if (box && root.contentEditable !== 'false') { const checked = box.dataset.mdChecked !== 'true'; box.dataset.mdChecked = String(checked); box.setAttribute('aria-checked', String(checked)); box.textContent = checked ? '☑' : '☐'; publish() }
		if (event.target.closest('a')) event.preventDefault()
		callbacks.onCursor?.(state().cursor)
	})
	listen('keydown', event => {
		if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') { event.preventDefault(); callbacks[event.shiftKey ? 'onRedo' : 'onUndo']?.(); return }
		const selection = win.getSelection(), container = selection?.anchorNode?.parentElement, pre = container?.closest('pre')
		if (pre && event.key === 'Tab') { event.preventDefault(); doc.execCommand('insertText', false, '  '); return }
		if (pre && event.key === 'Enter') {
			event.preventDefault()
			if ((pre.textContent || '').endsWith('\n') && selection.focusOffset === selection.focusNode?.textContent?.length) { pre.textContent = pre.textContent.replace(/\n$/, ''); const p = doc.createElement('p'); p.innerHTML = '<br>'; pre.after(p); caret(p, 0); publish() }
			else doc.execCommand('insertText', false, '\n')
		}
	})
	listen('paste', event => {
		event.preventDefault(); const text = event.clipboardData?.getData('text/plain') || ''
		if (root.contentEditable === 'false') return
		if (!text) return
		if (stable.length + text.length > MAX_MARKDOWN_LENGTH) { callbacks.onError?.('粘贴内容过长，请分成多篇笔记或使用 Markdown 源码编辑。'); return }
		if (!win.getSelection().isCollapsed) win.getSelection().deleteFromDocument()
		if (win.getSelection()?.anchorNode?.parentElement?.closest('pre,code')) { doc.execCommand('insertText', false, text); return }
		const snapshot = state(), token = 'ZXPASTE' + Date.now().toString(36) + 'END'
		const source = snapshot.content.slice(0, snapshot.cursor) + text + token + snapshot.content.slice(snapshot.cursor)
		root.innerHTML = renderMarkdownHtml(source); decorate()
		const walker = doc.createTreeWalker(root, 4); let node
		while ((node = walker.nextNode())) { const at = node.data.indexOf(token); if (at >= 0) { node.deleteData(at, token.length); caret(node, at); break } }
		publish()
	})
	return { setValue, format, setDisabled(value) { disabled = value; root.contentEditable = String(!disabled && !overlong) }, destroy() { for (const [type, fn] of handlers) root.removeEventListener(type, fn) } }
}
