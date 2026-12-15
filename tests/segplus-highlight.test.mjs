import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { highlightLines, createHighlightContext } from '../segplus-app/common/highlight.js'

test('highlighting preserves source text across code, markup and Markdown', () => {
	const samples = {
		js: '// 中文\nconst n = 42;\nfunction hello() { return "😀"; }',
		python: '# note\ndef hello(x):\n    return "value" + str(x + 12)\n',
		go: 'package main\nfunc main() { println("你好", 12) }\n',
		cpp: '#include <stdio.h>\nint main() { return 2; }\n',
		json: '{"key": 12, "value": "text"}',
		html: '<main id="test"><!-- note -->中文</main>',
		markdown: '# 标题\n\n**strong** and `inline`\n'
	}
	for (const [lang, source] of Object.entries(samples)) {
		const lines = highlightLines(source, lang)
		assert.equal(lines.map(line => line.map(token => token.text).join('')).join('\n'), source, lang)
		assert.ok(lines.flat().every(token => /^var\(--sp-syntax-[a-z]+\)$/.test(token.color)), lang)
	}
})

test('keywords, control flow, functions, strings, numbers and comments retain distinct colors', () => {
	const tokens = highlightLines('// note\nconst x = 42;\nfunction hello() { return "text"; }', 'js').flat()
	const color = text => tokens.find(token => token.text === text)?.color
	assert.equal(color('const'), 'var(--sp-syntax-keyword)')
	assert.equal(color('return'), 'var(--sp-syntax-control)')
	assert.equal(color('hello'), 'var(--sp-syntax-function)')
	assert.equal(color('42'), 'var(--sp-syntax-number)')
	assert.equal(color('x'), 'var(--sp-syntax-variable)')
	assert.equal(color('='), 'var(--sp-syntax-operator)')
	assert.equal(color('"text"'), 'var(--sp-syntax-string)')
	assert.ok(new Set(tokens.map(token => token.color)).size >= 7)
})

test('JSON keys use the high-contrast property palette separately from HTML attributes', () => {
	const json = highlightLines('{"name":"value"}', 'json').flat()
	assert.equal(json.find(token => token.text === '"name"').color, 'var(--sp-syntax-jsonkey)')
	const html = highlightLines('<main id="value">text</main>', 'html').flat()
	assert.equal(html.find(token => token.text === 'id').color, 'var(--sp-syntax-attr)')
})

test('C primitive types and control flow share the reference blue while calls, strings and numbers differ', () => {
	const tokens = highlightLines('const int count = 2; if (count > 0) printf("%d", count);', 'c').flat()
	const css = fs.readFileSync(new URL('../segplus-app/common/syntax-theme.css', import.meta.url), 'utf8')
	for (const block of css.matchAll(/\.segplus-page(?:\.theme-dark)?\s*\{([^}]+)\}/g)) {
		const colors = Object.fromEntries([...block[1].matchAll(/(--sp-syntax-[a-z]+):\s*(#[a-f\d]{6})/gi)].map(match => [match[1], match[2]]))
		const actual = ['const', 'int', '2', 'if', 'printf', '"%d"'].map(text => colors[tokens.find(token => token.text === text).color.slice(4, -1)])
		assert.equal(actual[0],actual[1]);assert.equal(actual[1],actual[3])
		assert.equal(new Set(actual).size, 4)
	}
	assert.equal(tokens.find(token => token.text === 'count').color, 'var(--sp-syntax-variable)')
})

test('the C reference roles retain named types, scoped parameters, array symbols and nested brackets',()=>{
	const source='typedef int SearchKeyType;\nstatic int art_visited[20];\nstatic int matrix_arc_exists(SearchKeyType key, int n) { int i; return key + art_visited[0] + i; }\nint other(int i) { return i; }'
	const lines=highlightLines(source,'c'),tokens=lines.flat(),role=(text)=>tokens.filter(t=>t.text===text).map(t=>t.color)
	assert.ok(role('SearchKeyType').every(color=>color==='var(--sp-syntax-type)'))
	assert.ok(role('key').every(color=>color==='var(--sp-syntax-parameter)'))
	assert.ok(role('art_visited').every(color=>color==='var(--sp-syntax-parameter)'))
	assert.equal(tokens.find(t=>t.text==='matrix_arc_exists').color,'var(--sp-syntax-function)')
	assert.ok(role('i').includes('var(--sp-syntax-variable)'));assert.ok(role('i').includes('var(--sp-syntax-parameter)'))
	assert.ok(tokens.some(t=>t.color==='var(--sp-syntax-bracketgold)'));assert.ok(tokens.some(t=>t.color==='var(--sp-syntax-bracketpurple)'))
	const context=createHighlightContext(source,'c'),segment=highlightLines('int read(void) { return art_visited[0]; }','c',context).flat()
	assert.equal(segment.find(t=>t.text==='art_visited').color,'var(--sp-syntax-parameter)')
	assert.equal(highlightLines('int read(void) { return art_visited[0]; }','c').flat().find(t=>t.text==='art_visited').color,'var(--sp-syntax-variable)')
	const macro=highlightLines('#define LQ(a, b) ((a) <= (b))','c').flat()
	assert.ok(macro.filter(t=>['a','b'].includes(t.text)).every(t=>t.color==='var(--sp-syntax-parameter)'))
	assert.equal(macro.map(t=>t.text).join(''),'#define LQ(a, b) ((a) <= (b))')
})

test('syntax colors have readable contrast on black/white and do not depend on skin variables', () => {
	const css = fs.readFileSync(new URL('../segplus-app/common/syntax-theme.css', import.meta.url), 'utf8')
	assert.doesNotMatch(css, /var\(--(?:blue|ink|muted)|palette-/)
	const blocks = [...css.matchAll(/\.segplus-page(?:\.theme-dark)?\s*\{([^}]+)\}/g)]
	const luminance = hex => {
		const channels = hex.match(/[a-f\d]{2}/gi).map(value => parseInt(value, 16) / 255).map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4)
		return channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722
	}
	assert.equal(blocks.length, 2)
	for (let index = 0; index < blocks.length; index++) {
		const foregrounds = [...blocks[index][1].matchAll(/--sp-syntax-[a-z]+:\s*#([a-f\d]{6})/gi)]
		assert.ok(foregrounds.length >= 12)
		for (const [, color] of foregrounds) {
			const light = luminance(color), contrast = index === 0 ? 1.05 / (light + .05) : (light + .05) / .05
			assert.ok(contrast >= 4.5, `${color} contrast ${contrast}`)
		}
	}
})
