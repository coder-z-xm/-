import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
	MAX_MARKDOWN_LENGTH,
	SAFE_LINK_REL,
	escapeHtml,
	sanitizeUrl,
	isAllowedUrl,
	renderMarkdown,
	renderMarkdownHtml,
	renderMarkdownNodes
} from '../src/core/markdown.js'

const html = markdown => renderMarkdown(markdown).html
// 只把「真正位于标签属性位置」的 on* 赋值视为注入；alt 里的 &quot; onerror=&quot; 是转义后的文本。
const noEventHandlerInTag = value => assert.doesNotMatch(value, /<[a-z][^>]*\son[a-z]+\s*=\s*(?:["']|[a-z0-9])/i)

test('headings, paragraphs, line breaks and Chinese/mixed text render', () => {
	const result = renderMarkdown('# 一级标题 Heading\n\n段落一 **粗体** 与 *斜体*，行内 `a < b`。\n第二行换行')
	assert.match(result.html, /<h1 class="md-heading md-h1">一级标题 Heading<\/h1>/)
	assert.match(result.html, /<p class="md-p">段落一 <strong>粗体<\/strong> 与 <em>斜体<\/em>，行内 <code class="md-inline-code">a &lt; b<\/code>。<br>第二行换行<\/p>/)
	assert.equal(result.plainText, '一级标题 Heading\n段落一 粗体 与 斜体，行内 a < b。\n第二行换行')
	for (let level = 1; level <= 6; level++) {
		assert.match(html('#'.repeat(level) + ' 标题'), new RegExp('^<h' + level + ' class="md-heading md-h' + level + '">'))
	}
	assert.match(html('### 标题 ###'), /<h3 class="md-heading md-h3">标题<\/h3>/)
})

test('bold, italic, nested, triple and escaped markers', () => {
	const result = html('**粗体** __强__ *斜* _体_ ***both*** **a *b* c**')
	assert.match(result, /<strong>粗体<\/strong>/)
	assert.match(result, /<strong>强<\/strong>/)
	assert.match(result, /<em>斜<\/em>/)
	assert.match(result, /<em>体<\/em>/)
	assert.match(result, /<strong><em>both<\/em><\/strong>/)
	assert.match(result, /<strong>a <em>b<\/em> c<\/strong>/)
	assert.doesNotMatch(html('snake_case_name and file_name_here'), /<em>/)
	assert.doesNotMatch(html('\\*不是斜体\\*'), /<em>/)
})

test('inline code and fenced code preserve spaces and escape HTML', () => {
	const inline = html('使用 `` a ` b `` 与 `<script>alert(1)</script>`')
	assert.match(inline, /<code class="md-inline-code">a ` b<\/code>/)
	assert.match(inline, /<code class="md-inline-code">&lt;script&gt;alert\(1\)&lt;\/script&gt;<\/code>/)
	assert.doesNotMatch(inline, /<script>/)

	const fence = html('```js\n  const x = 1 < 2\n\tif (x) {}\n```')
	assert.match(fence, /<pre class="md-pre" style="[^"]*overflow-x:auto[^"]*">/)
	assert.match(fence, /<code class="md-code language-js" style="[^"]*white-space:pre[^"]*">/)
	assert.match(fence, /  const x = 1 &lt; 2/)
	assert.match(fence, /\tif \(x\) \{\}/)
	assert.doesNotMatch(fence, /<script/)

	const longLine = 'x'.repeat(5000)
	const longFence = html('```\n' + longLine + '\n```')
	assert.ok(longFence.includes(longLine))
	assert.match(longFence, /overflow-x:auto/)
	assert.match(longFence, /white-space:pre/)

	const tilde = html('~~~python\nprint(1)\n~~~')
	assert.match(tilde, /language-python/)
})

test('unordered, ordered and nested lists render safely', () => {
	const nested = html('- 一\n  - 二\n  - 三\n- 四')
	assert.equal((nested.match(/<ul class="md-list">/g) || []).length, 2)
	assert.match(nested, /<li class="md-li">一<ul class="md-list">/)
	assert.match(nested, /<li class="md-li">四<\/li>/)

	const ordered = html('3. 三\n4. 四')
	assert.match(ordered, /<ol class="md-list" start="3">/)
	assert.match(ordered, /<li class="md-li">三<\/li>/)

	const loose = html('- a\n\n- b')
	assert.equal((loose.match(/<li class="md-li">/g) || []).length, 2)
	assert.match(html('- <script>alert(1)</script>'), /&lt;script&gt;/)
})

test('blockquotes, horizontal rules and soft/hard line breaks', () => {
	const quote = html('> **引用**\n> 第二行')
	assert.match(quote, /<blockquote class="md-quote"><p class="md-p"><strong>引用<\/strong><br>第二行<\/p><\/blockquote>/)
	assert.match(html('a\n\n---\n\nb'), /<p class="md-p">a<\/p><hr class="md-hr"><p class="md-p">b<\/p>/)
	assert.match(html('第一行\n第二行'), /第一行<br>第二行/)
})

test('safe links expose target blank and rel noopener', () => {
	const result = html('[知序](https://example.com/path?q=1&x=2 "标题")')
	assert.match(result, /<a class="md-link" href="https:\/\/example\.com\/path\?q=1&amp;x=2" target="_blank" rel="noopener noreferrer nofollow" title="标题">知序<\/a>/)
	assert.equal(html('<https://example.com/a>'), '<p class="md-p"><a class="md-link" href="https://example.com/a" target="_blank" rel="noopener noreferrer nofollow">https://example.com/a</a></p>')
	assert.match(html('[x](http://example.com/a)'), /href="http:\/\/example\.com\/a"/)
	assert.match(html('[x](https://ok.test/a_(b))'), /href="https:\/\/ok\.test\/a_\(b\)"/)
	assert.equal(SAFE_LINK_REL, 'noopener noreferrer nofollow')
})

test('safe images use lazy loading and never receive data/javascript urls', () => {
	const result = html('![图](https://example.com/a.png "图片标题")')
	assert.match(result, /<img class="md-image" src="https:\/\/example\.com\/a\.png" alt="图" loading="lazy" decoding="async" referrerpolicy="no-referrer" style="[^"]*max-width:100%[^"]*" title="图片标题">/)
	assert.match(html('![图](/static/a.png)'), /src="\/static\/a\.png"/)
	assert.match(html('![图](./a.png)'), /src="\.\/a\.png"/)
	assert.doesNotMatch(html('![x](data:image/png;base64,AAAA)'), /<img/)
	assert.doesNotMatch(html('![x](javascript:alert(1))'), /<img/)
	assert.match(html('![x](javascript:alert(1))'), /［图片：x］/)
})

test('raw HTML is escaped and event handlers never become attributes', () => {
	const payloads = [
		'<script>alert(1)</script>',
		'<img src=x onerror=alert(1)>',
		'<svg onload=alert(1)>',
		'<iframe src="javascript:alert(1)"></iframe>',
		'<a href="javascript:alert(1)">x</a>',
		'<body onload=alert(1)>',
		'"><img src=x onerror=alert(1)>'
	]
	for (const payload of payloads) {
		const output = html(payload)
		assert.doesNotMatch(output, /<script|<svg|<iframe|<body|<img src=x/i)
		assert.match(output, /&lt;/)
		noEventHandlerInTag(output)
	}
	assert.equal(html('<b>粗</b>'), '<p class="md-p">&lt;b&gt;粗&lt;/b&gt;</p>')
	assert.equal(escapeHtml('<a href="x">&\''), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;')
})

test('dangerous URL protocols are rejected for links and images', () => {
	const unsafeUrls = [
		'javascript:alert(1)',
		'JaVaScRiPt:alert(1)',
		'java\tscript:alert(1)',
		'java\nscript:alert(1)',
		'java&#x61;script:alert(1)',
		'jav&#x09;ascript:alert(1)',
		'java&Tab;script:alert(1)',
		'data:text/html,<script>alert(1)</script>',
		'data:image/png;base64,AAAA',
		'vbscript:msgbox(1)',
		'file:///etc/passwd',
		'ftp://example.com/a',
		'mailto:test@example.com',
		'//evil.example/a',
		'https://example.com/a b',
		'https://example.com/<script>',
		'https://example.com/"onmouseover="alert(1)',
		'https://example.com/\`onclick=alert(1)',
		'https://example.com/\\onclick=alert(1)',
		String.fromCharCode(0x6a) + String.fromCharCode(0) + 'avascript:alert(1)',
		'java' + String.fromCharCode(0x2028) + 'script:alert(1)'
	]
	for (const url of unsafeUrls) {
		assert.equal(sanitizeUrl(url), '', 'link URL should be rejected: ' + JSON.stringify(url))
		assert.equal(sanitizeUrl(url, { image: true }), '', 'image URL should be rejected: ' + JSON.stringify(url))
		for (const markdown of ['[x](' + url + ')', '![x](' + url + ')']) {
			const output = html(markdown)
			assert.doesNotMatch(output, /<(?:a|img)[^>]*(?:href|src)="[^"]*(?:javascript|data|vbscript|file):/i)
			assert.doesNotMatch(output, /(?:href|src)="(?:javascript|data|vbscript|file):/i)
			noEventHandlerInTag(output)
		}
	}
})

test('https/http and relative URLs are allowed; empty or oversized are not', () => {
	for (const url of [
		'https://example.com/a',
		'http://example.com/a?x=1&y=2',
		'/notes/1',
		'./a.png',
		'../a.png',
		'#section',
		'?q=1',
		'images/a.png'
	]) {
		assert.equal(sanitizeUrl(url), url)
		assert.equal(isAllowedUrl(url), true)
	}
	for (const url of ['', '   ', 'https://example.com/' + 'a'.repeat(3000), 123, null, undefined]) {
		assert.equal(sanitizeUrl(url), '')
		assert.equal(isAllowedUrl(url), false)
	}
	// 协议是 https，查询参数里出现 javascript: 只是普通文本，不应误杀
	assert.equal(sanitizeUrl('https://example.com/?q=javascript:alert(1)'), 'https://example.com/?q=javascript:alert(1)')
})

test('link text, titles and image alt are escaped against attribute breakout', () => {
	const title = html('[x](https://example.com "a<script>alert(1)</script>")')
	assert.match(title, /title="a&lt;script&gt;alert\(1\)&lt;\/script&gt;"/)
	assert.doesNotMatch(title, /<script>/)

	const alt = html('![a" onerror="alert(1)](https://example.com/a.png)')
	assert.match(alt, /alt="a&quot; onerror=&quot;alert\(1\)"/)
	noEventHandlerInTag(alt)

	const label = html('[<img src=x onerror=alert(1)>](https://example.com)')
	assert.match(label, /&lt;img src=x onerror=alert\(1\)&gt;/)
	noEventHandlerInTag(label)
})

test('code fence info strings cannot inject attributes', () => {
	const result = html('```js" onmouseover="alert(1)\n1\n```')
	assert.match(result, /class="md-code"/)
	assert.doesNotMatch(result, /onmouseover/)
	noEventHandlerInTag(result)
})

function findNode(nodes, name) {
	for (const node of nodes || []) {
		if (!node) continue
		if (node.name === name) return node
		if (node.children) {
			const found = findNode(node.children, name)
			if (found) return found
		}
	}
	return null
}

test('rich-text nodes are structured, texts are not HTML and links stay sanitized', () => {
	const result = renderMarkdown('# 标题\n\n[链接](https://example.com) 和 ![图](https://example.com/a.png)\n\n<script>alert(1)</script>')
	assert.equal(result.nodes[0].name, 'h1')
	assert.deepEqual(result.nodes[0].children[0], { type: 'text', text: '标题' })

	const link = findNode(result.nodes, 'a')
	assert.equal(link.attrs.href, 'https://example.com')
	assert.equal(link.attrs.target, '_blank')
	assert.equal(link.attrs.rel, SAFE_LINK_REL)

	const image = findNode(result.nodes, 'img')
	assert.equal(image.attrs.src, 'https://example.com/a.png')
	assert.equal(image.attrs.loading, 'lazy')
	assert.equal(image.attrs.decoding, 'async')
	assert.equal(image.attrs.referrerpolicy, 'no-referrer')

	assert.equal(findNode(result.nodes, 'script'), null)
	assert.equal(findNode(renderMarkdownNodes('[x](javascript:alert(1))'), 'a'), null)
	assert.deepEqual(renderMarkdownNodes('# a'), renderMarkdown('# a').nodes)
	assert.equal(renderMarkdownHtml('# a'), renderMarkdown('# a').html)
})

test('plainText removes markdown markers but keeps readable content', () => {
	const result = renderMarkdown('# 标题\n\n**粗体** 与 [链接](https://example.com)\n\n- 项目\n\n```js\nconst x = 1\n```')
	assert.equal(result.plainText, '标题\n粗体 与 链接\n项目\nconst x = 1')
	assert.doesNotMatch(result.plainText, /\*\*|```|\[链接\]/)
})

test('empty input, null input and CRLF are handled', () => {
	assert.deepEqual(renderMarkdown(''), { html: '', nodes: [], plainText: '', truncated: false })
	assert.deepEqual(renderMarkdown(null), { html: '', nodes: [], plainText: '', truncated: false })
	assert.deepEqual(renderMarkdown(undefined), { html: '', nodes: [], plainText: '', truncated: false })
	const crlf = renderMarkdown('# A\r\n\r\nB')
	assert.match(crlf.html, /<h1 class="md-heading md-h1">A<\/h1><p class="md-p">B<\/p>/)
})

test('oversized input is truncated and pathological nesting still terminates', () => {
	const long = renderMarkdown('x'.repeat(MAX_MARKDOWN_LENGTH + 17))
	assert.equal(long.truncated, true)
	assert.equal(long.plainText.length, MAX_MARKDOWN_LENGTH)
	assert.ok(long.html.length > 0)

	const brackets = renderMarkdown('['.repeat(20000) + 'x' + ']'.repeat(20000))
	assert.ok(brackets.html.includes('x'))

	const quotes = renderMarkdown('>'.repeat(50) + ' deep')
	assert.ok(quotes.html.includes('deep'))
	assert.match(quotes.html, /<blockquote class="md-quote">/)

	const nestedList = Array.from({ length: 30 }, (_, index) => '  '.repeat(index) + '- item' + index).join('\n')
	const list = renderMarkdown(nestedList)
	assert.ok(list.html.includes('item0'))
	assert.ok(list.html.includes('item29'))
})

test('module has no eval, network dependency or DOM requirement', () => {
	const source = fs.readFileSync(new URL('../src/core/markdown.js', import.meta.url), 'utf8')
	assert.doesNotMatch(source, /\beval\s*\(/)
	assert.doesNotMatch(source, /new\s+Function/)
	assert.doesNotMatch(source, /\bfetch\s*\(/)
	assert.doesNotMatch(source, /XMLHttpRequest/)
	assert.doesNotMatch(source, /from\s+['"]https?:/)
})

test('note-markdown component wires content through the safe renderer and responsive CSS', () => {
	const source = fs.readFileSync(new URL('../components/note-markdown/note-markdown.vue', import.meta.url), 'utf8')
	assert.match(source, /defineProps/)
	assert.match(source, /content:\s*\{\s*type:\s*String/)
	assert.match(source, /renderMarkdown\(props\.content/)
	assert.match(source, /v-html="rendered\.html"/)
	assert.match(source, /<rich-text/)
	assert.match(source, /#ifdef H5/)
	assert.match(source, /#ifndef H5/)
	assert.match(source, /:deep\(/)
	assert.match(source, /max-width:\s*100%/)
	assert.match(source, /overflow-x:\s*auto/)
	assert.match(source, /white-space:\s*pre/)
	assert.match(source, /var\(--ink/)
	assert.match(source, /var\(--blue/)
	assert.doesNotMatch(source, /\beval\s*\(|new\s+Function/)
})
