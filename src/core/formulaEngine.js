/** Small expression parser for formula cards. No source text is executed as JavaScript. */
const CONSTANTS = Object.freeze({ pi: Math.PI, e: Math.E })
const FUNCTIONS = Object.freeze({
	sin: [Math.sin, 1], cos: [Math.cos, 1], tan: [Math.tan, 1],
	asin: [Math.asin, 1], acos: [Math.acos, 1], atan: [Math.atan, 1],
	sinh: [Math.sinh, 1], cosh: [Math.cosh, 1], tanh: [Math.tanh, 1],
	exp: [Math.exp, 1], ln: [Math.log, 1], log: [Math.log10, 1],
	sqrt: [Math.sqrt, 1], cbrt: [Math.cbrt, 1], abs: [Math.abs, 1],
	sign: [Math.sign, 1], floor: [Math.floor, 1], ceil: [Math.ceil, 1],
	round: [Math.round, 1], pow: [Math.pow, 2], atan2: [Math.atan2, 2],
	sinc: [value => Math.abs(value) < 1e-8 ? 1 : Math.sin(value) / value, 1],
	min: [Math.min, -1], max: [Math.max, -1]
})
const hasOwn = (value, key) => Object.prototype.hasOwnProperty.call(value, key)
const BLOCKED_NAMES = new Set(['constructor', 'prototype', '__proto__', 'this', 'window', 'globalthis', 'process', ...Object.getOwnPropertyNames(Object.prototype).map(name => name.toLowerCase())])

export class FormulaSyntaxError extends Error {
	constructor(message, position = 0) {
		super(`${message}（第 ${position + 1} 位）`)
		this.name = 'FormulaSyntaxError'
		this.position = position
	}
}

function tokenize(input) {
	if (typeof input !== 'string') throw new FormulaSyntaxError('表达式必须是文本')
	const source = input.replace(/π/g, 'pi').replace(/θ/g, 'theta').replace(/[×·]/g, '*').replace(/[−–]/g, '-')
	if (!source.trim()) throw new FormulaSyntaxError('请输入表达式')
	if (source.length > 500) throw new FormulaSyntaxError('表达式不能超过 500 字符')
	const tokens = []
	let offset = 0
	while (offset < source.length) {
		const rest = source.slice(offset)
		const space = rest.match(/^\s+/)
		if (space) { offset += space[0].length; continue }
		const number = rest.match(/^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/)
		const identifier = rest.match(/^[A-Za-z_][A-Za-z0-9_]*/)
		if (number) {
			const value = Number(number[0])
			if (!Number.isFinite(value)) throw new FormulaSyntaxError('数字超出范围', offset)
			tokens.push({ type: 'number', value, position: offset })
			offset += number[0].length
		} else if (identifier) {
			const name = identifier[0]
			if (BLOCKED_NAMES.has(name.toLowerCase())) throw new FormulaSyntaxError('不支持这个变量名', offset)
			tokens.push({ type: 'identifier', value: name, position: offset })
			offset += name.length
		} else if ('+-*/^(),'.includes(source[offset])) {
			tokens.push({ type: source[offset], position: offset })
			offset += 1
		} else {
			throw new FormulaSyntaxError(`不支持字符 ${source[offset]}`, offset)
		}
		if (tokens.length > 300) throw new FormulaSyntaxError('表达式过于复杂', offset)
	}

	tokens.push({ type: 'end', position: source.length })
	return tokens
}

/** Parse with conventional precedence: -x^2 = -(x^2), and powers associate right. */
export function parseExpression(source) {
	const tokens = tokenize(source)
	let cursor = 0
	let depth = 0
	const peek = () => tokens[cursor]
	const consume = type => {
		if (peek().type !== type) throw new FormulaSyntaxError(`这里需要 ${type}`, peek().position)
		return tokens[cursor++]
	}
	const guard = fn => {
		depth += 1
		if (depth > 64) throw new FormulaSyntaxError('括号或幂运算嵌套过深', peek().position)
		try { return fn() } finally { depth -= 1 }
	}
	function atom() {
		const token = peek()
		if (token.type === 'number') { cursor += 1; return { kind: 'number', value: token.value } }
		if (token.type === '(') {
			cursor += 1
			const value = guard(add)
			consume(')')
			return value
		}
		if (token.type === 'identifier') {
			cursor += 1
			const name = token.value
			if (hasOwn(CONSTANTS, name)) return { kind: 'number', value: CONSTANTS[name] }
			if (hasOwn(FUNCTIONS, name)) {
				consume('(')
				const args = [guard(add)]
				while (peek().type === ',') {
					cursor += 1
					args.push(guard(add))
					if (args.length > 8) throw new FormulaSyntaxError('函数参数过多', peek().position)
				}
				consume(')')
				const arity = FUNCTIONS[name][1]
				if (arity > 0 && args.length !== arity) throw new FormulaSyntaxError(`${name} 需要 ${arity} 个参数`, token.position)
				return { kind: 'call', name, args }
			}
			return { kind: 'variable', name }
		}
		throw new FormulaSyntaxError('这里需要数字、变量或括号', token.position)
	}
	function power() {
		let left = atom()
		if (peek().type === '^') {
			cursor += 1
			left = { kind: 'binary', op: '^', left, right: guard(unary) }
		}
		return left
	}
	function unary() {
		if (peek().type === '+' || peek().type === '-') {
			const op = tokens[cursor++].type
			return { kind: 'unary', op, value: guard(unary) }
		}
		return power()
	}
	function multiply() {
		let left = unary()
		while (['*', '/', 'number', 'identifier', '('].includes(peek().type)) {
			const op = peek().type === '/' ? '/' : '*'
			if (peek().type === '*' || peek().type === '/') cursor += 1
			left = { kind: 'binary', op, left, right: unary() }
		}
		return left
	}
	function add() {
		let left = multiply()
		while (peek().type === '+' || peek().type === '-') {
			const op = tokens[cursor++].type
			left = { kind: 'binary', op, left, right: multiply() }
		}
		return left
	}
	const ast = guard(add)
	if (peek().type !== 'end') throw new FormulaSyntaxError('表达式没有结束', peek().position)
	return ast
}

function evaluateNode(node, scope) {
	if (node.kind === 'number') return node.value
	if (node.kind === 'variable') {
		if (!hasOwn(scope, node.name)) return NaN
		const value = scope[node.name]
		return typeof value === 'number' || typeof value === 'string' && value.length <= 40 ? Number(value) : NaN
	}
	if (node.kind === 'unary') {
		const value = evaluateNode(node.value, scope)
		return node.op === '-' ? -value : value
	}
	if (node.kind === 'call') return FUNCTIONS[node.name][0](...node.args.map(arg => evaluateNode(arg, scope)))
	const left = evaluateNode(node.left, scope)
	const right = evaluateNode(node.right, scope)
	if (node.op === '+') return left + right
	if (node.op === '-') return left - right
	if (node.op === '*') return left * right
	if (node.op === '/') return right === 0 ? NaN : left / right
	return Math.pow(left, right)
}

export function expressionVariables(astOrSource) {
	const ast = typeof astOrSource === 'string' ? parseExpression(astOrSource) : astOrSource
	const names = new Set()
	function visit(node) {
		if (node.kind === 'variable') names.add(node.name)
		if (node.kind === 'unary') visit(node.value)
		if (node.kind === 'binary') { visit(node.left); visit(node.right) }
		if (node.kind === 'call') node.args.forEach(visit)
	}
	visit(ast)
	return [...names].sort()
}

export function compileExpression(source) {
	const ast = parseExpression(source)
	return {
		ast,
		variables: expressionVariables(ast),
		evaluate(scope = {}) {
			const value = evaluateNode(ast, scope)
			return Number.isFinite(value) ? value : NaN
		}
	}
}

/** Free variables become sliders; plotting variables never become parameters. */
export function inferExpressionParameters(source) {
	return expressionVariables(source).filter(name => !['x', 't', 'theta'].includes(name)).map(key => ({
		key, label: key, min: -5, max: 5, step: 0.1, initial: 1
	}))
}
