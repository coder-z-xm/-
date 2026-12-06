import test from 'node:test'
import assert from 'node:assert/strict'
import { searchNotes, searchTextParts, searchNotePreview } from '../src/core/search.js'

const joined = parts => parts.map(part => part.text).join('')
const marked = parts => parts.filter(part => part.match).map(part => part.text)

test('search keeps AND across fields and title ranking, without mutating the input', () => {
	const notes = [
		{ id: 'body', title: '别的标题', content: '学习 复盘', updatedAt: 2 },
		{ id: 'title', title: '学习', tags: ['复盘'], updatedAt: 1 },
		{ id: 'missing', title: '学习', content: '日记' }
	]
	const original = structuredClone(notes)
	assert.deepEqual(searchNotes(notes, ' 学习 复盘 ').map(note => note.id), ['title', 'body'])
	assert.deepEqual(notes, original)
})

test('overlapping literal keywords merge without HTML or regular expression interpretation', () => {
	const text = '<script>x</script> a+b .x. abcabc'
	const parts = searchTextParts(text, '<script> a+b .x. abc bcab')
	assert.equal(joined(parts), text)
	assert.deepEqual(marked(parts), ['<script>', 'a+b', '.x.', 'abcabc'])
	assert.equal(searchTextParts('<img onerror=x>', 'not found')[0].text, '<img onerror=x>')
})

test('case-insensitive offsets preserve original spelling, emoji and length-changing Unicode folds', () => {
	const text = 'İstanbul 😀 ABC 学习 ΟΣ'
	const parts = searchTextParts(text, 'abc 学习 i ς 😀')
	assert.equal(joined(parts), text)
	assert.deepEqual(marked(parts), ['İ', '😀', 'ABC', '学习', 'Σ'])
	assert.equal(joined(searchTextParts('İİ I', 'i')), 'İİ I')
})

test('body-only hits show a bounded excerpt around the match instead of an unrelated summary', () => {
	const note = { summary: '一般介绍', content: '前言'.repeat(200) + '目标关键词' + '结尾'.repeat(200) }
	const before = structuredClone(note)
	const preview = searchNotePreview(note, '目标关键词', 80)
	assert.equal(preview.source, 'content')
	assert.ok(preview.text.includes('目标关键词'))
	assert.ok(Array.from(preview.text).length <= 82)
	assert.equal(preview.text[0], '…')
	assert.ok(marked(preview.parts).includes('目标关键词'))
	assert.deepEqual(note, before)
})

test('summary hits remain the preview, and author/category-only hits do not invent body matches', () => {
	assert.equal(searchNotePreview({ summary: '总结重点', content: '正文重点' }, '重点').source, 'summary')
	const result = searchNotePreview({ summary: '没有关联', content: '别的内容', author: '目标' }, '目标')
	assert.equal(result.source, 'summary')
	assert.deepEqual(marked(result.parts), [])
	assert.deepEqual(searchTextParts('', 'x'), [{ text: '', match: false }])
})

test('clipping never splits surrogate pairs and empty searches do not add match fragments', () => {
	const result = searchNotePreview({ summary: '😀'.repeat(100) }, '', 25)
	assert.equal(Array.from(result.text).length, 26)
	assert.ok(!result.text.includes('\ufffd'))
	assert.deepEqual(marked(result.parts), [])
})
