import katex from '../vendor/katex/katex.mjs'

const cache = new Map()
export function renderLatex(source, displayMode = false) {
	const latex = String(source || '').slice(0, 12000), key = `${displayMode}:${latex}`
	if (!cache.has(key)) {
		if (cache.size >= 300) cache.delete(cache.keys().next().value)
		cache.set(key, katex.renderToString(latex, { displayMode, output: 'htmlAndMathml', throwOnError: false, strict: 'ignore', trust: false, maxExpand: 1000, maxSize: 8 }))
	}
	return cache.get(key)
}
