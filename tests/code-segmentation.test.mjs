import test from 'node:test'
import assert from 'node:assert/strict'
import { segmentSource, segmentToMarkdown, langFromName, isSupportedName, MAX_SOURCE_LENGTH } from '../src/lib/code-segmentation/index.js'
import { renderMarkdown } from '../src/core/markdown.js'

function lossless(source, name) {
	const result = segmentSource(source, name), normalized = source.replace(/\r\n?/g, '\n')
	assert.equal(result.segments.map(segment => segment.code).join('\n'), normalized)
	let next = 1
	for (const segment of result.segments) {
		assert.equal(segment.start, next); assert.ok(segment.end >= segment.start)
		assert.equal(segment.lines, segment.end - segment.start + 1); next = segment.end + 1
	}
	return result
}

test('segplus C function/type splitting preserves all lines including blank gaps and comments', () => {
	const code = '#include <stdio.h>\n\n// 坐标\ntypedef struct { int x; int y; } Point;\n\n// 主函数\nint main() {\n puts("a } { string"); /* } */\n return 0;\n}\n\n// 尾部\n\n'
	const result = lossless(code, 'sample.c')
	assert.equal(result.language, 'c'); assert.ok(result.segments.length >= 2)
	assert.ok(result.segments.some(segment => segment.code.includes('int main()')))
})

test('Python decorators, docstrings and nested definitions stay with their parent blocks', () => {
	const result = lossless('import os\r\n\r\n# 第一段\r\n@cache\r\ndef first():\r\n    """说明"""\r\n    def nested():\r\n        pass\r\n    return nested\r\n\r\nclass Second:\r\n    pass\r\n', 'source.py')
	assert.equal(result.language, 'python')
	const first = result.segments.find(segment => segment.code.includes('def first'))
	assert.ok(first.code.includes('@cache')); assert.ok(first.code.includes('def nested'))
	assert.equal(result.segments.filter(segment => segment.code.includes('class Second')).length, 1)
})

test('SQL statements and plain-text paragraphs use their original functional strategies', () => {
	assert.equal(lossless('SELECT 1;\nSELECT 2;\n', 'query.sql').segments.length, 2)
	assert.equal(lossless('\n# 标题\n文字\n\n第二段\n\n', 'readme.md').segments.length, 2)
	assert.deepEqual(segmentSource(' \n ', 'a.py').segments, [])
})

test('path names and prototype-shaped extensions are handled as data', () => {
	assert.equal(langFromName('C:\\folder\\MAIN.PY'), 'python')
	for (const name of ['constructor', '__proto__', 'a.constructor', 'a.__proto__']) {
		assert.equal(langFromName(name), 'plain'); assert.equal(isSupportedName(name), false)
	}
	assert.equal(isSupportedName('Dockerfile'), true)
})

test('source limits fail clearly instead of truncating source or silently dropping segments', () => {
	assert.throws(() => segmentSource('x'.repeat(MAX_SOURCE_LENGTH + 1)), /512K/)
	assert.throws(() => segmentSource('a\n'.repeat(20001)), /20000/)
	assert.throws(() => segmentSource(Array(301).fill('text').join('\n\n')), /300/)
})

test('saving segments uses a long enough code fence to keep code and HTML inert', () => {
	const segment = { start: 1, end: 4, code: '```\n<script>alert(1)</script>\n:::zhixu-card first\n```' }
	const markdown = segmentToMarkdown(segment, 'x.js', 'js')
	assert.ok(markdown.includes('````js'))
	const rendered = renderMarkdown(markdown)
	assert.ok(!rendered.html.includes('<script>')); assert.ok(rendered.html.includes('&lt;script&gt;'))
	assert.ok(rendered.plainText.includes(':::zhixu-card first'))
})
