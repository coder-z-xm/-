import test from 'node:test'
import assert from 'node:assert/strict'
import { createFormulaCard } from '../src/core/formulaCards.js'
import { cardMarker, splitNoteDocument, insertCardReference, removeCardReference, mergeImportedDocument } from '../src/core/noteDocument.js'
import { noteToMarkdown, extractFormulaCardsFromMarkdown, buildPrintHtml } from '../src/core/export.js'
import { encodeNotePayload, decodeNotePayload } from '../src/core/qrshare.js'

const first = createFormulaCard('quad', { a: 2 }, { id: 'first' })
const second = createFormulaCard('shm', { phase: 1.57 }, { id: 'second' })
const body = `之前\n\n${cardMarker(first.id)}\n\n之后`

test('cards appear between the surrounding paragraphs and legacy cards stay visible', () => {
	const blocks = splitNoteDocument(body, [second, first])
	assert.deepEqual(blocks.map(block => block.kind), ['markdown', 'card', 'markdown', 'card'])
	assert.equal(blocks[1].card.id, 'first'); assert.equal(blocks[1].inline, true)
	assert.equal(blocks[3].card.id, 'second'); assert.equal(blocks[3].inline, false)
	assert.deepEqual(blocks[1].card.params, first.params)
})

test('code examples, unknown references and duplicates are not executed', () => {
	const content = ['````md', '```', cardMarker('first'), '```', '````', '~~~', cardMarker('second'), '~~~', '    ' + cardMarker('first'), cardMarker('missing'), cardMarker('first'), cardMarker('first')].join('\n')
	const blocks = splitNoteDocument(content, [first, second])
	assert.equal(blocks.filter(block => block.kind === 'card' && block.inline).length, 1)
	assert.equal(blocks.filter(block => block.kind === 'card').length, 2)
	assert.ok(blocks.filter(block => block.kind === 'markdown').map(block => block.content).join('').includes(cardMarker('missing')))
})

test('insert, reposition and remove preserve surrounding text and literal examples', () => {
	const inserted = insertCardReference('前文后文', first, 2)
	assert.equal(inserted.content, body.replace('之前', '前文').replace('之后', '后文'))
	const moved = insertCardReference(inserted.content, first, inserted.content.length)
	assert.ok(moved.content.indexOf('后文') < moved.content.indexOf(cardMarker('first')))
	assert.equal((moved.content.match(/:::zhixu-card first/g) || []).length, 1)
	const example = '```md\n' + cardMarker('first') + '\n```\n'
	assert.equal(removeCardReference(example + body, 'first'), example + '之前\n\n\n之后')
	assert.throws(() => insertCardReference('```js\ncode\n```', first, 8), /代码块外/)
	assert.throws(() => insertCardReference('```js\ncode', first), /代码块外/)
})

test('Markdown export/import and snapshot sharing preserve inline position and parameters', () => {
	const note = { title: '原位卡片', content: body, cards: [first, second] }
	const exported = noteToMarkdown(note)
	assert.ok(exported.indexOf('之前') < exported.indexOf('```zhixu-card'))
	assert.ok(exported.indexOf('```zhixu-card') < exported.indexOf('之后'))
	const imported = extractFormulaCardsFromMarkdown(exported)
	assert.deepEqual(imported.cards, [first, second])
	const blocks = splitNoteDocument(imported.content, imported.cards)
	assert.ok(blocks[0].content.includes('之前')); assert.equal(blocks[1].card.id, 'first')
	assert.ok(blocks[2].content.includes('之后'))
	const snapshot = decodeNotePayload(encodeNotePayload(note))
	assert.equal(snapshot.content, body); assert.deepEqual(snapshot.cards, note.cards)
})

test('import leaves nested, invalid and excess card blocks intact without losing duplicate IDs', () => {
	const json = '```zhixu-card\n' + JSON.stringify(first) + '\n```'
	const example = '````md\n' + json + '\n````'
	assert.deepEqual(extractFormulaCardsFromMarkdown(example), { content: example, cards: [] })
	const duplicates = extractFormulaCardsFromMarkdown(json + '\n\n' + json)
	assert.equal(duplicates.cards.length, 2); assert.notEqual(duplicates.cards[0].id, duplicates.cards[1].id)
	assert.equal(splitNoteDocument(duplicates.content, duplicates.cards).filter(block => block.kind === 'card' && block.inline).length, 2)
	const invalid = '```zhixu-card\n{"type":"constructor"}\n```'
	assert.equal(extractFormulaCardsFromMarkdown(invalid).content, invalid)
	const excess = extractFormulaCardsFromMarkdown(Array(21).fill(json).join('\n\n'))
	assert.equal(excess.cards.length, 20); assert.ok(excess.content.includes('```zhixu-card'))
})

test('merging repeated imports remaps references and refuses capacity overflow', () => {
	const merged = mergeImportedDocument({ content: body, cards: [first] }, { content: body, cards: [first] })
	assert.equal(merged.cards.length, 2); assert.notEqual(merged.cards[0].id, merged.cards[1].id)
	assert.ok(merged.content.includes(cardMarker(merged.cards[1].id)))
	assert.equal(splitNoteDocument(merged.content, merged.cards).filter(block => block.kind === 'card' && block.inline).length, 2)
	assert.throws(() => mergeImportedDocument({ cards: Array.from({ length: 20 }, (_, i) => ({ ...first, id: 'c' + i })) }, { cards: [second] }), /20/)
})

test('print/PDF uses the same order and safely renders hostile text around cards', () => {
	const html = buildPrintHtml([{ title: '测试', content: body + '\n<script>alert(1)</script>', cards: [first, second] }])
	assert.ok(html.indexOf('之前') < html.indexOf('formula-block\"><h2>'))
	assert.ok(html.indexOf('formula-block\"><h2>') < html.indexOf('之后'))
	assert.ok(html.indexOf('之后') < html.lastIndexOf('formula-block\"><h2>'))
	assert.ok(!html.includes('<script>alert(1)</script>'))
	assert.ok(!html.includes(cardMarker('first')))
})

test('generated summaries cannot swallow the first inline reference during export', () => {
	const note = { title: '摘要兼容', content: body, summary: body.slice(0, 18) + '…', cards: [first] }
	const imported = extractFormulaCardsFromMarkdown(noteToMarkdown(note))
	assert.ok(imported.content.includes('之前')); assert.ok(imported.content.includes('之后'))
	assert.equal(splitNoteDocument(imported.content, imported.cards).filter(block => block.kind === 'card' && block.inline).length, 1)
})
