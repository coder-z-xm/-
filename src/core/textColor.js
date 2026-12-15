// Deliberately small whitelist, shared by the editor, renderer and export.
export function normalizeTextColor(value) {
	const text = String(value || '').trim().toLowerCase()
	if (/^#[0-9a-f]{6}$/.test(text)) return text
	if (/^#[0-9a-f]{3}$/.test(text)) return '#' + [...text.slice(1)].map(ch => ch + ch).join('')
	const rgb = /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/.exec(text)
	return rgb && rgb.slice(1).every(n => Number(n) <= 255) ? '#' + rgb.slice(1).map(n => Number(n).toString(16).padStart(2, '0')).join('') : ''
}

// Native textarea / Markdown source fallback. Never changes note font size.
export function formatMarkdownSelection(source, start, end, command, value = '') {
	const text = String(source || '')
	start = Math.max(0, Math.min(text.length, Number(start) || 0))
	end = Math.max(start, Math.min(text.length, Number(end) || start))
	const selected = text.slice(start, end) || '文字'
	const pairs = { bold: ['**', '**'], italic: ['*', '*'], underline: ['~', '~'], strikeThrough: ['~~', '~~'], highlight: ['==', '=='], code: ['`', '`'], quote: ['> ', ''], unordered: ['- ', ''], ordered: ['1. ', ''] }
	let result
	if (pairs[command]) result = pairs[command][0] + selected + pairs[command][1]
	else if (command === 'heading') result = (value === 'p' ? '' : '#'.repeat(Math.min(3, Number(String(value).slice(1)) || 1)) + ' ') + selected
	else if (command === 'color' && normalizeTextColor(value)) result = '<span style="color:' + normalizeTextColor(value) + '">' + selected + '</span>'
	else if (command === 'table') result = '\n\n| 列一 | 列二 |\n| --- | --- |\n| 内容 | 内容 |\n\n'
	else if (command === 'rule') result = '\n\n---\n\n'
	else if (command === 'indent') result = text.slice(start, end).split('\n').map(line => '  ' + line).join('\n')
	else if (command === 'outdent') result = text.slice(start, end).replace(/^ {1,2}/gm, '')
	else return { content: text, cursor: end }
	return { content: text.slice(0, start) + result + text.slice(end), cursor: start + result.length }
}
