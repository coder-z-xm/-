import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { highlightLines } from '../segplus-app/common/highlight.js'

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
