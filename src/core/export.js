/**
 * 笔记导出：Markdown 文件下载 + 浏览器打印 / 另存 PDF。
 *
 * 只在 H5（以及支持 Blob / window 的环境）真正导出；
 * App / 小程序端返回 unsupported，由页面提示复制或后续接原生分享。
 */

import { buildFormulaCardView, formulaCardText, getFormulaTemplate, normalizeFormulaCard, normalizeFormulaCards } from './formulaCards.js'
import { renderMarkdownHtml } from './markdown.js'
import { cardMarker, documentLines, splitNoteDocument } from './noteDocument.js'

const ILLEGAL_FILENAME = /[\\/:*?"<>|]/g

function printFontFaces() {
	if (typeof document === 'undefined') return ''
	const faces = []
	for (const sheet of Array.from(document.styleSheets || [])) {
		try {
			for (const rule of Array.from(sheet.cssRules || [])) {
				if (rule.type !== 5 || !/Sohne/.test(rule.style?.fontFamily || '')) continue
				faces.push(rule.cssText.replace(/url\(["']?([^"')]+)["']?\)/g, (_, url) => `url("${new URL(url, sheet.href || document.baseURI).href}")`))
			}
		} catch { /* Cross-origin stylesheets are not needed for local fonts. */ }
	}
	return faces.join('\n').replace(/<\/style/gi, '<\\/style')
}

function pad(value) {
	return value < 10 ? '0' + value : String(value)
}

export function formatExportTime(timestamp) {
	const time = Number(timestamp)
	if (!time) return ''

	const date = new Date(time)
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
		date.getHours()
	)}:${pad(date.getMinutes())}`
}

export function safeFileName(title, fallback = '知序笔记') {
	const name = String(title || '')
		.replace(ILLEGAL_FILENAME, '-')
		.trim()
		.replace(/[.\s]+$/g, '')

	return (name || fallback).slice(0, 60)
}

/** 正文开头如果就是摘要，导出时去掉重复段 */
export function noteBody(note) {
	const content = String(note?.content || '')
	const summary = String(note?.summary || '')

	if (summary && content.startsWith(summary)) {
		return content.slice(summary.length).trim()
	}

	if (summary.endsWith('…')) {
		const prefix = summary.slice(0, -1)
		if (content.startsWith(prefix)) return content.slice(prefix.length).trim()
	}

	return content === summary ? '' : content
}

export function noteToMarkdown(note) {
	if (!note) return ''

	const lines = [`# ${note.title || '无标题'}`, '']
	const meta = []

	if (note.category) meta.push(`分类：${note.category}`)
	if (note.author) meta.push(`作者：${note.author}`)
	if (note.updatedAt) meta.push(`更新：${formatExportTime(note.updatedAt)}`)
	if (Array.isArray(note.tags) && note.tags.length) {
		meta.push(`标签：${note.tags.map(tag => `#${tag}`).join(' ')}`)
	}

	if (meta.length) {
		lines.push(`> ${meta.join(' · ')}`, '')
	}

	if (note.summary && !note.content) {
		lines.push(`**${note.summary}**`, '')
	}

	// Summaries can end halfway through a card reference. Export the original
	// body intact rather than removing a summary prefix from the document.
	const body = String(note.content || '')
	if (body) {
		lines.push('---', '', splitNoteDocument(body, note.cards, { appendUnplaced: false }).map(block => block.kind === 'markdown' ? block.content : serializeCard(block.card)).join('\n\n'), '')
	}
	const cards = splitNoteDocument(body, note.cards).filter(block => block.kind === 'card' && !block.inline).map(block => block.card)
	if (cards.length) {
		lines.push('## 可执行知识卡片', '')
		for (const card of cards) {
			lines.push(`### ${getFormulaTemplate(card).name}`, '', formulaCardText(card), '', `参数：${JSON.stringify(card.params)}`, '', '```zhixu-card', JSON.stringify(card), '```', '')
		}
	}

	if (Array.isArray(note.attachments) && note.attachments.length) {
		lines.push('## 附件', '')
		note.attachments.forEach(file => {
			const kind = file.kind === 'pdf' ? 'PDF' : file.kind === 'image' ? '图片' : '文件'
			lines.push(`- ${file.name || '未命名'}（${kind}，仅保存在本机，未随 Markdown 导出）`)
		})
		lines.push('')
	}

	return lines.join('\n').trim() + '\n'
}

/** Recognized card blocks are restored on import; malformed blocks remain ordinary Markdown. */
export function extractFormulaCardsFromMarkdown(markdown) {
	const cards = []
	const lines = documentLines(markdown), output = [], ids = new Set()
	for (let index = 0; index < lines.length; index++) {
		const line = lines[index]
		const opening = line.text.trimEnd().match(/^ {0,3}(`{3,}|~{3,})zhixu-card[ \t]*$/)
		if (!opening || line.fencedBefore || cards.length >= 20) { output.push(line.text); continue }
		let end = index + 1
		while (end < lines.length && !new RegExp('^ {0,3}' + opening[1][0] + '{' + opening[1].length + ',}[ \\t]*$').test(lines[end].text.trimEnd())) end++
		if (end === lines.length) { output.push(line.text); continue }
		try {
			let card = normalizeFormulaCard(JSON.parse(lines.slice(index + 1, end).map(item => item.text).join('')))
			if (!card) { output.push(line.text); continue }
			if (ids.has(card.id)) card = normalizeFormulaCard({ ...card, id: undefined })
			ids.add(card.id)
			cards.push(card)
			output.push(cardMarker(card.id) + '\n')
			index = end
		} catch { output.push(line.text) }
	}
	return { content: output.join('').trim(), cards: normalizeFormulaCards(cards) }
}

function serializeCard(card) { return '```zhixu-card\n' + JSON.stringify(card) + '\n```\n' }

function documentToPrintHtml(note) {
	return splitNoteDocument(note.content || note.summary, note.cards).map(block => {
		if (block.kind === 'markdown') return renderMarkdownHtml(block.content)
		const card = block.card
		const view = buildFormulaCardView(card, { dark: false })
		return `<section class="formula-block"><h2>${escapeHtml(view.template.name)}</h2><p>${escapeHtml(view.formula)}</p>${view.graph.svg}<p class="meta">参数：${escapeHtml(JSON.stringify(card.params))}</p></section>`
	}).join('')
}

export function notesToMarkdown(list, title = '知序笔记导出') {
	const source = Array.isArray(list) ? list : []
	const parts = [
		`# ${title}`,
		'',
		`> 导出时间：${formatExportTime(Date.now())} · 共 ${source.length} 条`,
		''
	]

	source.forEach((note, index) => {
		parts.push(`---`, '', noteToMarkdown(note).trim(), '')
		if (index < source.length - 1) parts.push('')
	})

	return parts.join('\n').trim() + '\n'
}

function escapeHtml(value) {
	return String(value || '').replace(/[&<>"']/g, char => {
		if (char === '&') return '&amp;'
		if (char === '<') return '&lt;'
		if (char === '>') return '&gt;'
		if (char === '"') return '&quot;'
		return '&#39;'
	})
}

export function buildPrintHtml(list, docTitle = '知序笔记') {
	const source = Array.isArray(list) ? list : []

	const articles = source
		.map(
			(note, index) => `
	<section class="note${index > 0 ? ' page-break' : ''}">
		<h1>${escapeHtml(note.title || '无标题')}</h1>
		<p class="meta">${escapeHtml(note.category || '未分类')}${
				note.author ? ` · ${escapeHtml(note.author)}` : ''
			}${note.updatedAt ? ` · ${escapeHtml(formatExportTime(note.updatedAt))}` : ''}</p>
		<div class="body">${documentToPrintHtml(note)}</div>
		${
			Array.isArray(note.attachments) && note.attachments.length
				? `<p class="attachments">附件：${note.attachments
						.map(file => escapeHtml(file.name || '未命名'))
						.join('、')}（仅保存在本机）</p>`
				: ''
		}
	</section>`
		)
		.join('\n')

	return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(docTitle)}</title>
<style>
	${printFontFaces()}
	:root { --font-code: "Sohne", Consolas, monospace; }
	body { margin: 0; padding: 48px 56px; color: #1a1a1a; background: #fff; font-family: "Sohne", "JetBrains Sans", "Inter", "PingFang SC", "Segoe UI", "Microsoft YaHei", sans-serif; line-height: 1.85; }
	h1,h2,h3 { font-family: inherit; }
	.md-math-block { display: block; margin: 16px 0; text-align: center; }
	.katex-html { display: none; }
	.katex-mathml { position: static; width: auto; height: auto; overflow: visible; }
	.md-table { border-collapse: collapse; width: 100%; }
	.md-table td,.md-table th { padding: 8px; border: 1px solid #bbb; }
	.md-task-item { list-style: none; }
	.note { max-width: 720px; margin: 0 auto; }
	.note.page-break { page-break-before: always; margin-top: 56px; }
	h1 { margin: 0 0 10px; font-size: 28px; line-height: 1.35; }
	.meta { margin: 0 0 18px; color: #777; font-size: 12px; font-family: inherit; }
	.summary { margin: 0 0 22px; padding-left: 14px; border-left: 3px solid #6b57ff; color: #444; font-size: 15px; }
	.body { margin: 0; font-size: 15px; overflow-wrap: anywhere; }
	.body pre { white-space: pre; overflow: auto; }
	.body img { max-width: 100%; }
	.formula-block { margin-top: 24px; padding: 16px; border: 1px solid #ddd; break-inside: avoid; }
	.formula-block h2 { font-size: 18px; }
	.formula-block svg { display: block; width: 100%; height: auto; }
	.attachments { margin-top: 26px; padding-top: 10px; border-top: 1px solid #e5e5e5; color: #888; font-size: 12px; }
	@media print { body { padding: 0; } .note { max-width: none; } * { print-color-adjust: exact; -webkit-print-color-adjust: exact; } }
</style>
</head>
<body>
${articles}
<script>window.addEventListener('load', function () { Promise.resolve(document.fonts && document.fonts.ready).then(function () { setTimeout(function () { window.print() }, 250) }) })</script>
</body>
</html>`
}

/** H5 下载文本文件；不支持时返回 unsupported，由页面兜底复制 */
export function downloadTextFile(filename, content, mime = 'text/markdown;charset=utf-8') {
	if (typeof document === 'undefined' || typeof Blob === 'undefined' || !document.body) {
		return { ok: false, reason: 'unsupported' }
	}

	let url = ''

	try {
		const blob = new Blob([content], { type: mime })
		url = URL.createObjectURL(blob)

		const link = document.createElement('a')
		link.href = url
		link.download = filename
		link.style.display = 'none'
		document.body.appendChild(link)
		link.click()
		link.remove()

		setTimeout(() => {
			try {
				URL.revokeObjectURL(url)
			} catch (error) {
				// 忽略
			}
		}, 2000)

		return { ok: true }
	} catch (error) {
		return { ok: false, reason: error?.message || 'download-failed' }
	}
}

/** 下载 data URL（二维码 PNG 等）；不支持时返回 unsupported */
export function downloadDataUrl(filename, dataUrl) {
	if (typeof document === 'undefined' || !document.body || !dataUrl) {
		return { ok: false, reason: 'unsupported' }
	}

	try {
		const link = document.createElement('a')
		link.href = dataUrl
		link.download = filename
		link.style.display = 'none'
		document.body.appendChild(link)
		link.click()
		link.remove()

		return { ok: true }
	} catch (error) {
		return { ok: false, reason: error?.message || 'download-failed' }
	}
}

/** H5 打开打印窗口；用户可在打印对话框里「另存为 PDF」 */
export function printNotes(list, docTitle = '知序笔记') {
	if (typeof window === 'undefined' || typeof window.open !== 'function') {
		return { ok: false, reason: 'unsupported' }
	}

	const html = buildPrintHtml(list, docTitle)
	const win = window.open('', '_blank')

	if (!win) return { ok: false, reason: 'popup-blocked' }

	try {
		win.document.open()
		win.document.write(html)
		win.document.close()
		return { ok: true }
	} catch (error) {
		return { ok: false, reason: error?.message || 'print-failed' }
	}
}

export function exportNoteMarkdown(note) {
	if (!note) return { ok: false, reason: 'missing-note' }

	return downloadTextFile(`${safeFileName(note.title)}.md`, noteToMarkdown(note))
}

export function exportAllMarkdown(list, title = '知序笔记导出') {
	const source = Array.isArray(list) ? list : []
	if (!source.length) return { ok: false, reason: 'empty' }

	return downloadTextFile(
		`${safeFileName(title)}-${formatExportTime(Date.now()).replace(/[: ]/g, '-')}.md`,
		notesToMarkdown(source, title)
	)
}
