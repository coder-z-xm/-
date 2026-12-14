import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { renderMarkdown, renderMarkdownHtml, renderMarkdownInline, renderMarkdownNodes } from '../src/core/markdown.js'
import { buildPrintHtml } from '../src/core/export.js'

test('the supplied inline rules recognize bold, italic, highlight, underline and strikethrough', () => {
	const html = renderMarkdownHtml('**粗体** __粗体__ *斜体* _斜体_ ==高亮== ~下划线~ ~~删除线~~')
	for (const tag of ['strong', 'em', 'mark', 'u', 'del']) assert.match(html, new RegExp('<' + tag + '(?: |>)'))
	assert.equal(renderMarkdown('==**重要**== ~内容~ ~~删除~~').plainText, '重要 内容 删除')
	assert.match(renderMarkdownInline('**粗体** '), /<strong>粗体<\/strong> /)
	assert.doesNotMatch(renderMarkdownInline('\\*普通文本\\* \\~普通\\~ \\==普通=='), /<em>|<u|<mark/)
})
test('plain task shortcuts and conventional checked/unchecked lists share a safe representation', () => {
	for (const source of ['[] 待办\n[x] 完成', '- [ ] 待办\n- [x] 完成']) {
		const result = renderMarkdown(source)
		assert.match(result.html, /data-md-checked="false"/); assert.match(result.html, /data-md-checked="true"/)
		assert.match(result.html, /md-task-item/); assert.equal(result.plainText, '待办\n完成')
		assert.match(JSON.stringify(result.nodes), /☐/)
	}
})
test('inline and multiline LaTeX render with KaTeX; code, escapes and currency remain literal', () => {
	for (const source of ['$a=b^2$ ', '$$a=b^2$$ ', '$$\n\\frac{1}{2}\n$$']) {
		const result = renderMarkdown(source)
		assert.match(result.html, /class="katex/); assert.match(result.html, /data-md-latex=/)
		assert.ok(result.plainText.includes(source.includes('frac') ? '\\frac{1}{2}' : 'a=b^2'))
	}
	for (const source of ['`$a=b$ ==text==`', '```\n$a=b$\n```', '\\$a=b\\$', '$5 and $10']) assert.doesNotMatch(renderMarkdownHtml(source), /class="katex/)
	assert.doesNotMatch(renderMarkdownHtml('$\\href{javascript:alert(1)}{x}$'), /href="javascript:/)
})
test('tables preserve escaped pipes and inline code, formats, formulas and alignment', () => {
	const source = '| 名称 | 公式 |\n| :--- | ---: |\n| ==高亮== | $x^2$ |\n| a\\|b | `c|d` |'
	const result = renderMarkdown(source)
	assert.match(result.html, /<table class="md-table">/); assert.match(result.html, /text-align:right/)
	assert.match(result.html, /a\|b/); assert.match(result.html, />c\|d<\/code>/)
	assert.match(result.html, /<mark/); assert.match(result.html, /class="katex/)
	assert.ok(JSON.stringify(renderMarkdownNodes(source)).includes('thead'))
})
test('the rules fixture renders headings, tables and relative images without executing examples', () => {
	const source = fs.readFileSync(new URL('./fixtures/markdown-rules.md', import.meta.url), 'utf8')
	const result = renderMarkdown(source)
	assert.equal(result.truncated, false)
	assert.match(result.html, /<table/); assert.match(result.html, /md-heading md-h2/)
	assert.ok(result.plainText.includes('Markdown编辑'))
	assert.match(result.html, /src="attachment\/1.jpg"/)
})
test('new inline/table syntax cannot inject raw HTML or event attributes', () => {
	const html = renderMarkdownHtml('==<img src=x onerror=alert(1)>== ~<script>x</script>~\n\n| x | y |\n| --- | --- |\n| [x](javascript:alert(1)) | <svg onload=x> |')
	assert.doesNotMatch(html, /<script|<svg|<img src=x|href="javascript:/)
	assert.match(html, /&lt;/)
})
test('unclosed math and formatting stay bounded and literal', () => {
	const result = renderMarkdown(Array(8000).fill('$$unclosed').join('\n'))
	assert.ok(result.html.includes('unclosed')); assert.doesNotMatch(result.html, /class="katex/)
	assert.doesNotMatch(renderMarkdownHtml('==没有结束 ~没有结束 $没有结束'), /<mark|<u |class="katex/)
})
test('printing uses native MathML, readable tables and the same local typography', () => {
	const html = buildPrintHtml([{ title: '排版', content: '$x^2$\n\n| A | B |\n| --- | --- |\n| 1 | 2 |', cards: [] }])
	assert.match(html, /<math /); assert.match(html, /katex-html \{ display: none/)
	assert.match(html, /Microsoft YaHei/); assert.doesNotMatch(html, /Zhixu Chinese/)
	assert.match(html, /document.fonts.ready/)
})
