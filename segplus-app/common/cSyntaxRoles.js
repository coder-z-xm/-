// Lightweight C-family roles for the reader; source text is never rewritten.
export function colorCRoles(tokens, colors, inherited = {}) {
	const types = new Set(inherited.types || []), arrays = new Set(inherited.arrays || [])
	let line = 0, offset = 0
	const code = []
	for (const token of tokens) {
		if (token.text.trim() && token.color !== colors.comment) code.push({ token, line, offset })
		line += (token.text.match(/\n/g) || []).length; offset += token.text.length
	}
	const text = i => code[i]?.token.text || ''
	const identifier = i => /^[A-Za-z_$][\w$]*$/.test(text(i))
	const pairs = new Map(), stack = [], closing = { ')': '(', ']': '[', '}': '{' }
	for (let i = 0; i < code.length; i++) {
		if (['(', '[', '{'].includes(text(i))) stack.push(i)
		else if (closing[text(i)] && text(stack.at(-1)) === closing[text(i)]) { const start = stack.pop(); pairs.set(start, i); pairs.set(i, start) }
	}
	for (let i = 0; i < code.length; i++) {
		if (['struct', 'union', 'enum', 'class'].includes(text(i)) && identifier(i + 1)) types.add(text(i + 1))
		if (text(i) !== 'typedef') continue
		let candidates = [], start = i + 1
		for (let j = start; j < code.length; j++) {
			if (text(j) === '{' && pairs.has(j)) { j = pairs.get(j); start = j + 1; candidates = []; continue }
			if (text(j) === '(' && text(j + 1) === '*' && identifier(j + 2)) types.add(text(j + 2))
			if (text(j) === '(' && pairs.has(j)) { j = pairs.get(j); continue }
			if (text(j) === ',' || text(j) === ';') {
				const alias = candidates.at(-1); if (alias !== undefined) types.add(text(alias))
				candidates = []; if (text(j) === ';') break
			} else if (identifier(j) && ![colors.keyword, colors.control, colors.type, colors.builtin].includes(code[j].token.color)) candidates.push(j)
		}
	}
	// Imported header types also occur in declarations inside standalone segments.
	for (let i = 0; i < code.length; i++) {
		if (!identifier(i) || !(/^[A-Z][A-Za-z0-9_]*[a-z][A-Za-z0-9_]*$/.test(text(i)) || /_t$/.test(text(i)))) continue
		let next = i + 1; while (['*', '&', 'const'].includes(text(next))) next++
		if (identifier(next) && ![colors.keyword, colors.control].includes(code[next].token.color)) types.add(text(i))
	}
	const isType = i => types.has(text(i)) || code[i]?.token.color === colors.type
	for (let i = 0; i < code.length; i++) {
		if (identifier(i) && text(i + 1) === '[' && isType(i - 1)) arrays.add(text(i))
	}
	const parameterRanges = []
	for (let i = 0; i < code.length; i++) {
		if (!identifier(i) || code[i].token.color !== colors.func || text(i + 1) !== '(') continue
		let previous = i - 1; while (['*', '&'].includes(text(previous))) previous--
		if (!isType(previous) && !['void', 'auto'].includes(text(previous))) continue
		const close = pairs.get(i + 1); if (close === undefined || !['{', ';'].includes(text(close + 1))) continue
		const names = new Set(); let candidate = ''
		for (let j = i + 2; j <= close; j++) {
			if (text(j) === '[' && pairs.has(j)) { j = pairs.get(j); continue }
			if (text(j) === ',' || j === close) { if (candidate) names.add(candidate); candidate = '' }
			else if (identifier(j) && !isType(j) && ![colors.keyword, colors.control, colors.builtin].includes(code[j].token.color)) candidate = text(j)
		}
		const end = text(close + 1) === '{' ? pairs.get(close + 1) ?? close : close
		parameterRanges.push({ start: i + 2, end, names })
	}
	for (let i = 0; i < code.length; i++) {
		const token = code[i].token
		if (token.color === colors.type) token.color = colors.keyword // int / void stay blue, as in the reference.
		if (!identifier(i)) continue
		if (types.has(text(i))) token.color = colors.type
		else if (!['.', '->'].includes(text(i - 1)) && (arrays.has(text(i)) || parameterRanges.some(range => i >= range.start && i <= range.end && range.names.has(text(i))))) token.color = colors.parameter
	}
	for (let i = 0; i < code.length; i++) {
		if (!/^#\s*(define|ifdef|ifndef|undef)$/.test(text(i))) continue
		const name = i + 1; if (!identifier(name)) continue
		code[name].token.color = colors.meta
		if (text(i).replace(/\s/g, '') !== '#define' || text(name + 1) !== '(' || code[name + 1].offset !== code[name].offset + text(name).length) continue
		const close = pairs.get(name + 1); if (close === undefined) continue
		const names = new Set(code.slice(name + 2, close).filter(item => /^[A-Za-z_]\w*$/.test(item.token.text)).map(item => item.token.text))
		for (let j = name + 2; j < code.length && code[j].line === code[i].line; j++) if (names.has(text(j))) code[j].token.color = colors.parameter
	}
	return { types, arrays }
}

export function colorBracketPairs(tokens, colors) {
	const stack = [], cycle = [colors.bracketgold, colors.bracketpurple, colors.bracketblue], closing = { ')': '(', ']': '[', '}': '{' }
	for (const token of tokens) {
		if (![colors.plain, colors.operator].includes(token.color)) continue
		if (['(', '[', '{'].includes(token.text)) { const color = cycle[stack.length % cycle.length]; stack.push({ text: token.text, color }); token.color = color }
		else if (closing[token.text] && stack.at(-1)?.text === closing[token.text]) token.color = stack.pop().color
	}
}
