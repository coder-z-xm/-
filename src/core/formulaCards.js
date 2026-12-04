import { compileExpression, inferExpressionParameters } from './formulaEngine.js'
import { buildFormulaGraph } from './formulaGraph.js'
import { findRegisteredFormula, formulaRegistry } from './formulaRegistry/index.js'

export const MAX_FORMULA_CARDS = 20
const aliases = { quadratic: 'quad', exponential: 'exp' }
const hasOwn = (value, key) => Object.prototype.hasOwnProperty.call(value, key)
const PROTOTYPE_KEYS = new Set(['__proto__', 'constructor', 'prototype', ...Object.getOwnPropertyNames(Object.prototype)])
const templateType = value => typeof value === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(value) && !PROTOTYPE_KEYS.has(value)
	? hasOwn(aliases, value) ? aliases[value] : value : null
const numberText = value => Number(Number(value).toFixed(3)).toString()
const SHM = {
	id: 'shm', name: '简谐振动', category: '原有仿真', kicker: 'SHM · 01',
	expression: 'x(t) = A cos(2πft + φ)', mode: 'cartesian',
	fx: 'amplitude*cos(2*pi*frequency*x+phase)',
	params: [
		{ key: 'amplitude', label: '振幅 A', unit: 'm', min: 0.5, max: 4, step: 0.1, initial: 2 },
		{ key: 'frequency', label: '频率 f', unit: 'Hz', min: 0.2, max: 2, step: 0.1, initial: 1 },
		{ key: 'phase', label: '初相位 φ', unit: 'rad', min: -6.28, max: 6.28, step: 0.01, initial: 0 }
	],
	window: { x: [0, 2], y: [-4, 4] },
	note: '拖动滑块或改公式，曲线、周期与角频率同步更新。相位改变位置，不改变周期。',
	meta: p => [`周期 T = ${(1 / p.frequency).toFixed(2)} s`, `角频率 ω = ${(2 * Math.PI * p.frequency).toFixed(2)} rad/s`, p.waveType === 'sin' ? '正弦波' : '余弦波']
}

export function getFormulaTemplate(typeOrCard) {
	const card = typeof typeOrCard === 'object' && typeOrCard ? typeOrCard : { type: typeOrCard }
	const type = templateType(card.type)
	if (!type) return null
	if (type === 'shm') return { ...SHM, fx: SHM.fx.replace('cos(', card.params?.waveType === 'sin' ? 'sin(' : 'cos(') }
	if (type === 'custom') {
		if (card.expression !== undefined && typeof card.expression !== 'string') return null
		const source = card.expression === undefined ? 'a*x^2+b*x+c' : card.expression
		if (source.length > 300) return null
		try {
			const params = inferExpressionParameters(source)
			if (params.length > 6) return null
			return {
				id: 'custom', name: '自由绘图', category: '自由绘图', kicker: 'CUSTOM', expression: `y = ${source}`,
				mode: 'cartesian', fx: source, params, window: { x: [-6, 6], y: [-10, 10] },
				note: '输入表达式后，a、b 等自由变量自动生成滑块。支持 2x、括号乘法与常用函数。',
				meta: () => ['变量 x 为横坐标', '图形采用数值采样，不进行符号求解']
			}
		} catch { return null }
	}
	return findRegisteredFormula(type)
}

export function formulaTemplates() {
	return [SHM, ...formulaRegistry]
}

export function formulaParameters(template) {
	if (Array.isArray(template?.params)) return template.params
	const variables = new Map()
	for (const source of [template?.fx, template?.fy].filter(Boolean)) {
		for (const param of inferExpressionParameters(source)) variables.set(param.key, param)
	}
	return [...variables.values()]
}

export function normalizeFormulaParameter(value, definition) {
	const parsed = (typeof value === 'number' || typeof value === 'string' && value.length <= 40 && value.trim()) ? Number(value) : NaN
	const min = Number(definition.min), max = Number(definition.max), step = Number(definition.step) || 0.1
	const next = Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : Number(definition.initial) || 0
	return Number(Math.min(max, Math.max(min, min + Math.round((next - min) / step) * step)).toFixed(8))
}

function newCardId() {
	return `card_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`
}

/** JSON-safe note block. Only whitelisted type, version, id, parameters and custom expression survive. */
export function normalizeFormulaCard(input) {
	if (!input || typeof input !== 'object' || Array.isArray(input)) return null
	if (input.version !== undefined && input.version !== 1) return null
	const type = templateType(input.type)
	if (!type) return null
	if (input.id !== undefined && (typeof input.id !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(input.id) || PROTOTYPE_KEYS.has(input.id))) return null
	if (input.params !== undefined && (!input.params || typeof input.params !== 'object' || Array.isArray(input.params))) return null
	if (input.params && (Object.keys(input.params).length > 12 || Object.keys(input.params).some(key => PROTOTYPE_KEYS.has(key)))) return null
	const template = getFormulaTemplate({ ...input, type })
	if (!template) return null
	const params = {}
	for (const definition of formulaParameters(template)) {
		params[definition.key] = normalizeFormulaParameter(input.params && hasOwn(input.params, definition.key) ? input.params[definition.key] : undefined, definition)
	}
	if (type === 'shm') params.waveType = input.params?.waveType === 'sin' ? 'sin' : 'cos'
	const card = {
		id: input.id || newCardId(),
		type, version: 1, params
	}
	if (type === 'custom') card.expression = template.fx
	return card
}

export function createFormulaCard(type = 'quad', params = {}, options = {}) {
	return normalizeFormulaCard({ ...options, id: options.id || newCardId(), type, version: 1, params })
}

export function normalizeFormulaCards(input) {
	if (!Array.isArray(input)) return []
	const ids = new Set()
	const cards = []
	for (const raw of input.slice(0, MAX_FORMULA_CARDS)) {
		const card = normalizeFormulaCard(raw)
		if (!card || ids.has(card.id)) continue
		ids.add(card.id)
		cards.push(card)
		if (cards.length >= MAX_FORMULA_CARDS) break
	}
	return cards
}

export function encodeFormulaCard(card) {
	const normalized = normalizeFormulaCard(card)
	return normalized ? encodeURIComponent(JSON.stringify(normalized)) : ''
}

export function decodeFormulaCard(value) {
	if (typeof value !== 'string' || value.length > 6000) return null
	try {
		// uni-app may already have decoded a route parameter once.
		return normalizeFormulaCard(JSON.parse(value.trim().startsWith('{') ? value : decodeURIComponent(value)))
	} catch { return null }
}

export function formulaCardText(card) {
	const normalized = normalizeFormulaCard(card)
	if (!normalized) return ''
	const p = normalized.params
	if (normalized.type === 'shm') return `x(t) = ${numberText(p.amplitude)} ${p.waveType}(${numberText(2 * Math.PI * p.frequency)}t ${p.phase < 0 ? '−' : '+'} ${numberText(Math.abs(p.phase))})`
	if (normalized.type === 'quad') return `y = ${numberText(p.a)}x² ${p.b < 0 ? '−' : '+'} ${numberText(Math.abs(p.b))}x ${p.c < 0 ? '−' : '+'} ${numberText(Math.abs(p.c))}`
	if (normalized.type === 'exp') return `y = ${numberText(p.a)}ˣ`
	if (normalized.type === 'power') return `y = x^${p.n}`
	return getFormulaTemplate(normalized).expression || getFormulaTemplate(normalized).name
}

/** Parse the original SHM input without broadening it into arbitrary JavaScript. */
export function parseShmFormula(input) {
	const cleaned = String(input || '').toLowerCase().replace(/\s+/g, '').replace(/×/g, '*')
	const match = cleaned.match(/^([+-]?(?:\d+\.?\d*|\.\d+))\*?(cos|sin)\(([+-]?(?:\d+\.?\d*|\.\d+))\*?t([+-](?:\d+\.?\d*|\.\d+))?\)$/)
	if (!match) return { ok: false, message: '请输入 A*cos(B*t+φ) 或 A*sin(B*t+φ)' }
	const amplitude = Number(match[1]), frequency = Number(match[3]) / (2 * Math.PI), phase = Number(match[4] || 0)
	// The displayed angular frequency is rounded to two decimals; accept its
	// half-unit rounding error at the slider endpoints and normalize back inside.
	const angularTolerance = 0.005 / (2 * Math.PI) + 1e-10
	if (![amplitude, frequency, phase].every(Number.isFinite) || amplitude < 0.5 || amplitude > 4 || frequency < 0.2 - angularTolerance || frequency > 2 + angularTolerance || Math.abs(phase) > 6.28) {
		return { ok: false, message: '振幅 0.5–4，频率 0.2–2，相位 ±6.28' }
	}
	return { ok: true, params: { amplitude, frequency, phase, waveType: match[2] } }
}

export function buildFormulaCardView(card, options = {}) {
	const normalized = normalizeFormulaCard(card)
	if (!normalized) return null
	const template = getFormulaTemplate(normalized)
	return {
		card: normalized, template, formula: formulaCardText(normalized),
		parameters: formulaParameters(template),
		meta: typeof template.meta === 'function' ? template.meta(normalized.params) : template.meta || [],
		graph: buildFormulaGraph(template, normalized.params, options)
	}
}

/** Validate a custom input before changing an existing card, so invalid input never destroys it. */
export function validateCustomFormula(source) {
	try {
		if (typeof source !== 'string' || source.length > 300) return { ok: false, message: '表达式必须是 300 字符以内的文本' }
		const expression = source.replace(/^\s*y\s*=\s*/i, '')
		compileExpression(expression)
		if (inferExpressionParameters(expression).length > 6) return { ok: false, message: '自由变量最多 6 个' }
		return { ok: true, expression }
	} catch (error) { return { ok: false, message: error.message } }
}

export function buildFormulaCardLink(card, baseUrl) {
	const payload = encodeFormulaCard(card)
	const base = baseUrl === undefined && typeof window !== 'undefined' ? window.location.href.split('#')[0] : String(baseUrl || '')
	return payload && /^https?:\/\//i.test(base) ? `${base.split('#')[0]}#/pages/lab/lab?card=${payload}` : ''
}

/** A formula favorite is a library preference and is kept separate for each identity. */
export function formulaFavoritesKey(identity = {}) {
	const scope = identity.cloud && identity.id ? `cloud:${identity.id}` : identity.id ? `local:${identity.id}` : 'guest'
	return `zhixu:formula-favorites:v1:${encodeURIComponent(scope)}`
}

/** One-way travel takes five seconds; the next five seconds return to the start. */
export function formulaAnimationValue(parameter, initial, elapsedMs) {
	const span = parameter.max - parameter.min
	if (!(span > 0)) return parameter.min
	const origin = (normalizeFormulaParameter(initial, parameter) - parameter.min) / span
	const elapsed = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0
	const phase = (origin + elapsed / 5000) % 2
	return normalizeFormulaParameter(parameter.min + (phase <= 1 ? phase : 2 - phase) * span, parameter)
}
