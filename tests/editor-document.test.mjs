import test from 'node:test'
import assert from 'node:assert/strict'
import { editorDocumentBlocks, notePreviewText, cardMarker } from '../src/core/noteDocument.js'
import { createFormulaCard } from '../src/core/formulaCards.js'
import { insertCharacter, symbolTables } from '../src/core/symbols.js'
const card = createFormulaCard('quad', {}, { id: 'formula_1' })

test('visual editor hides real references and preserves exact text ranges including whitespace', () => {
	const content = '前文\n\n' + cardMarker(card.id) + '\n\n后文😀'
	const blocks = editorDocumentBlocks(content, [card])
	assert.deepEqual(blocks.map(block => block.kind), ['text', 'card', 'text'])
	assert.equal(blocks[0].text, '前文\n\n'); assert.equal(blocks[2].text, '\n后文😀')
	assert.equal(content.slice(blocks[2].start, blocks[2].end), blocks[2].text)
	const edited = content.slice(0, blocks[2].start) + '改写' + content.slice(blocks[2].end)
	assert.equal(editorDocumentBlocks(edited, [card])[1].card.id, card.id)
	assert.equal(editorDocumentBlocks(edited, [card])[2].key, blocks[2].key)
})
test('adjacent formulas retain empty text slots, code examples stay literal, old unplaced cards remain visible', () => {
	const second = createFormulaCard('shm', {}, { id: 'formula_2' })
	const blocks = editorDocumentBlocks(cardMarker(card.id) + '\n' + cardMarker(second.id), [card, second])
	assert.deepEqual(blocks.map(block => block.kind), ['text', 'card', 'text', 'card', 'text'])
	const example = '```md\n' + cardMarker(card.id) + '\n```'
	const legacy = editorDocumentBlocks(example, [card])
	assert.equal(legacy[0].text, example); assert.equal(legacy[1].inline, false)
})
test('summaries use a readable formula name instead of exposing internal IDs', () => {
	const result = notePreviewText({ content: cardMarker(card.id), cards: [card] })
	assert.match(result, /公式/); assert.doesNotMatch(result, /zhixu-card|formula_1/)
})
test('formatted Markdown summaries show readable text rather than raw shortcut markers', () => {
	const result = notePreviewText({ content: '## 标题\n\n**加粗** 与 ==高亮== ~下划线~ ~~删除~~' })
	assert.equal(result, '标题 加粗 与 高亮 下划线 删除')
})
test('symbol insertion uses the caret, preserves formula references, and never splits emoji', () => {
	const source = '中文😀\n' + cardMarker(card.id)
	const result = insertCharacter(source, 'α', 3)
	assert.equal(result.content, '中文α😀\n' + cardMarker(card.id))
	assert.equal(result.cursor, 3)
	assert.equal(insertCharacter('ab', '∫', null).content, 'ab∫')
	assert.equal(insertCharacter('ab', 'Ω', -3).content, 'Ωab')
	assert.equal(insertCharacter('ab', 'π', 99).content, 'abπ')
})
test('character tables include common math, physics, Greek upper/lower and Unicode labels', () => {
	const symbols = symbolTables.flatMap(table => table.symbols)
	for (const ch of ['∫', '∂', 'ℏ', 'Ω', 'α', 'ω', 'Α', 'Ψ', '∈', '⇒']) assert.ok(symbols.some(item => item.value === ch && item.name && /^U\+/.test(item.code)))
	for (const table of symbolTables) assert.equal(new Set(table.symbols.map(item => item.value)).size, table.symbols.length)
})
