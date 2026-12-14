import { normalizeFormulaCard, normalizeFormulaCards, getFormulaTemplate } from './formulaCards.js'
import { renderMarkdown } from './markdown.js'

export const cardMarker = id => `:::zhixu-card ${id}`

// Only standalone blocks outside fenced/indented code are executable references.
export function documentLines(content) {
	let fence = null, offset = 0
	return String(content || '').split(/(?<=\n)/).map(text => {
		const line = text.replace(/\r?\n$/, '')
		const delimiter = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/)
		const code = Boolean(fence)
		if (delimiter) {
			if (!fence && !(delimiter[1][0] === '`' && delimiter[2].includes('`'))) fence = delimiter[1]
			else if (fence && delimiter[1][0] === fence[0] && delimiter[1].length >= fence.length && !delimiter[2].trim()) fence = null
		}
		const match = !code && !delimiter && line.match(/^ {0,3}:::zhixu-card ([A-Za-z0-9_-]{1,80})[ \t]*$/)
		const result = { text, start: offset, end: offset + text.length, fencedBefore: code, code: code || Boolean(delimiter), cardId: match ? match[1] : '' }
		offset += text.length
		return result
	})
}

export function splitNoteDocument(content, inputCards, { appendUnplaced = true } = {}) {
	const cards = normalizeFormulaCards(inputCards), byId = new Map(cards.map(card => [card.id, card]))
	const used = new Set(), blocks = []
	let markdown = ''
	const flush = () => { if (markdown.trim()) blocks.push({ kind: 'markdown', content: markdown }); markdown = '' }
	for (const line of documentLines(content)) {
		if (line.cardId && byId.has(line.cardId) && !used.has(line.cardId)) {
			flush(); used.add(line.cardId)
			blocks.push({ kind: 'card', card: byId.get(line.cardId), inline: true })
		} else markdown += line.text
	}
	flush()
	if (appendUnplaced) for (const card of cards) if (!used.has(card.id)) blocks.push({ kind: 'card', card, inline: false })
	return blocks
}

export function removeCardReference(content, id) {
	return documentLines(content).filter(line => line.cardId !== id).map(line => line.text).join('')
}

/** Exact editable ranges; formula references stay in storage, outside text inputs. */
export function editorDocumentBlocks(content, inputCards) {
	const source = String(content || ''), cards = normalizeFormulaCards(inputCards)
	const byId = new Map(cards.map(card => [card.id, card])), used = new Set(), blocks = []
	let start = 0, key = 'start'
	for (const line of documentLines(source)) {
		if (!byId.has(line.cardId) || used.has(line.cardId)) continue
		blocks.push({ kind: 'text', key, start, end: line.start, text: source.slice(start, line.start) })
		blocks.push({ kind: 'card', key: line.cardId, card: byId.get(line.cardId), inline: true })
		used.add(line.cardId); start = line.end; key = 'after-' + line.cardId
	}
	blocks.push({ kind: 'text', key, start, end: source.length, text: source.slice(start) })
	for (const card of cards) if (!used.has(card.id)) blocks.push({ kind: 'card', key: card.id, card, inline: false })
	return blocks
}

export function notePreviewText(note, limit = 150) {
	const cards = normalizeFormulaCards(note?.cards), byId = new Map(cards.map(card => [card.id, card]))
	const text = documentLines(note?.content || note?.summary || '').map(line => {
		if (!byId.has(line.cardId)) return line.text
		return ` 公式：${getFormulaTemplate(byId.get(line.cardId)).name} `
	}).join('').replace(/\s+/g, ' ').trim()
	return renderMarkdown(text.slice(0, Math.max(512, limit * 6))).plainText.replace(/\s+/g, ' ').trim().slice(0, limit)
}

export function insertCardReference(content, card, cursor) {
	const normalized = normalizeFormulaCard(card)
	if (!normalized) return { content: String(content || ''), cursor: 0 }
	const raw = String(content || '')
	const originalCursor = Number.isFinite(cursor) ? Math.max(0, Math.min(raw.length, Math.floor(cursor))) : raw.length
	let removedBefore = 0
	const source = documentLines(raw).filter(line => {
		if (line.cardId !== normalized.id) return true
		removedBefore += Math.max(0, Math.min(originalCursor, line.end) - line.start)
		return false
	}).map(line => line.text).join('')
	let position = originalCursor - removedBefore
	const lineAtCursor = documentLines(source + (position === source.length ? 'x' : '')).find(line => position >= line.start && position < line.end)
	if (lineAtCursor?.code || lineAtCursor && /^ {4}|^\t/.test(lineAtCursor.text)) throw new Error('请把光标移到代码块外，再插入卡片')
	// Never split a surrogate pair when a platform reports a UTF-16 cursor.
	if (position && /[\uD800-\uDBFF]/.test(source[position - 1]) && /[\uDC00-\uDFFF]/.test(source[position] || '')) position--
	const before = source.slice(0, position), after = source.slice(position)
	const insertion = `${before.endsWith('\n\n') || !before ? '' : before.endsWith('\n') ? '\n' : '\n\n'}${cardMarker(normalized.id)}\n\n`
	return { content: before + insertion + after, cursor: before.length + insertion.length }
}

/** Remap imported IDs to keep repeated imports and their positions independent. */
export function mergeImportedDocument(current, imported) {
	const existing = normalizeFormulaCards(current.cards), incoming = normalizeFormulaCards(imported.cards)
	if (existing.length + incoming.length > 20) throw new Error('每篇笔记最多 20 张卡片，请分开导入')
	const ids = new Set(existing.map(card => card.id)), remap = new Map()
	const cards = incoming.map(card => {
		let id = card.id
		while (ids.has(id)) id = `card_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
		ids.add(id); remap.set(card.id, id)
		return { ...card, id }
	})
	const body = documentLines(imported.content).map(line => remap.has(line.cardId) ? cardMarker(remap.get(line.cardId)) + (line.text.endsWith('\n') ? '\n' : '') : line.text).join('')
	return { content: [String(current.content || '').trimEnd(), body].filter(Boolean).join('\n\n'), cards: [...existing, ...cards] }
}
