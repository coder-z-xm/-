/**
 * PRdone · 待办数据模型与本地持久化
 *
 * 纯函数为主，不依赖 DOM，方便单元测试，也方便页面只做渲染。
 * 存储键与知序现有约定保持一致：kebab-case + `:v1`，用 uni.setStorageSync 存 JSON 字符串。
 */

import { normalizeTodoColor } from './todoDetails.js'
export const TODO_STORAGE_KEY = 'prdone:todos:v1'
export const MERMAID_STORAGE_KEY = 'prdone:mermaid:v1'
export const PRD_STORAGE_KEY = 'prdone:prd:v1'

// Each signed-in identity owns its workspace; legacy keys remain local only.
let workspaceScope = ''
export function setWorkspaceScope(uid) { workspaceScope = String(uid || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80) }
function scopedKey(key) { return workspaceScope ? key + ':' + workspaceScope : key }

export const MAX_TODOS = 200
export const MAX_TODO_TEXT = 160

export const PRIORITIES = [
	{ id: 'P0', name: '紧急', rank: 0, hint: '阻塞项或必须最先完成' },
	{ id: 'P1', name: '重要', rank: 1, hint: '核心功能，优先安排' },
	{ id: 'P2', name: '普通', rank: 2, hint: '可排在核心功能之后' },
	{ id: 'P3', name: '较低', rank: 3, hint: '有空余时再安排' },
	{ id: 'P4', name: '稍后', rank: 4, hint: '暂缓处理或长期计划' }
]

export const DEFAULT_PRIORITY = 'P2'

let idCounter = 0

export function priorityInfo(id) {
	return PRIORITIES.find(item => item.id === id) || PRIORITIES.find(item => item.id === DEFAULT_PRIORITY)
}

export function priorityRank(id) {
	return priorityInfo(id).rank
}

/** 点击优先级徽标时循环切换：P0 紧急 → P1 重要 → P2 普通 → P0 */
export function nextPriority(id) {
	const index = PRIORITIES.findIndex(item => item.id === id)
	return PRIORITIES[(index + 1) % PRIORITIES.length].id
}

export function createTodoId(now = Date.now()) {
	idCounter = (idCounter + 1) % 46656
	const stamp = Math.max(0, Number(now) || Date.now()).toString(36)
	const salt = Math.random().toString(36).slice(2, 6)
	return 't_' + stamp + '_' + idCounter.toString(36) + salt
}

/** 合并空白并校验长度；返回 { ok, text, error }。 */
export function normalizeTodoText(value) {
	const text = String(value == null ? '' : value).replace(/\s+/g, ' ').trim()
	if (!text) return { ok: false, text: '', error: '请输入待办内容' }
	if (Array.from(text).length > MAX_TODO_TEXT) {
		return { ok: false, text: '', error: `单条待办不能超过 ${MAX_TODO_TEXT} 个字符` }
	}
	return { ok: true, text, error: '' }
}

function normalizePriority(value) {
	return PRIORITIES.some(item => item.id === value) ? value : DEFAULT_PRIORITY
}

function normalizeTimestamp(value, fallback) {
	const number = Number(value)
	return Number.isFinite(number) && number > 0 ? number : fallback
}

/** 清洗从存储读回的数据；坏条目直接丢弃，不让整张清单失效。 */
export function normalizeTodos(input) {
	const source = Array.isArray(input) ? input : []
	const now = Date.now()
	const seen = new Set()
	const list = []

	for (const raw of source) {
		if (!raw || typeof raw !== 'object') continue
		const normalized = normalizeTodoText(raw.text)
		if (!normalized.ok) continue

		let id = raw.id != null && String(raw.id).trim() ? String(raw.id).trim() : createTodoId(now)
		while (seen.has(id)) id = createTodoId(now)
		seen.add(id)

		const done = Boolean(raw.done)
		const createdAt = normalizeTimestamp(raw.createdAt, now)
		list.push({
			id,
			text: normalized.text,
			done,
			priority: normalizePriority(raw.priority),
			createdAt,
			startAt: normalizeTimestamp(raw.startAt, 0),
			color: normalizeTodoColor(raw.color),
			completedAt: Object.prototype.hasOwnProperty.call(raw, 'completedAt') ? normalizeTimestamp(raw.completedAt, 0) : done ? createdAt : 0
		})
		if (list.length >= MAX_TODOS) break
	}

	return list
}

export function createTodo(text, options = {}) {
	const normalized = normalizeTodoText(text)
	if (!normalized.ok) return { ok: false, todo: null, error: normalized.error }

	const now = normalizeTimestamp(options.now, Date.now())
	const done = Boolean(options.done)
	return {
		ok: true,
		error: '',
		todo: {
			id: options.id ? String(options.id) : createTodoId(now),
			text: normalized.text,
			done,
			priority: normalizePriority(options.priority),
			createdAt: now,
			startAt: normalizeTimestamp(options.startAt, 0),
			color: normalizeTodoColor(options.color),
			completedAt: Object.prototype.hasOwnProperty.call(options, 'completedAt') ? normalizeTimestamp(options.completedAt, 0) : done ? now : 0
		}
	}
}

export function addTodo(todos, text, options = {}) {
	const list = Array.isArray(todos) ? todos : []
	if (list.length >= MAX_TODOS) {
		return { todos: list, todo: null, error: `最多保存 ${MAX_TODOS} 条待办` }
	}
	const created = createTodo(text, options)
	if (!created.ok) return { todos: list, todo: null, error: created.error }

	return { todos: [created.todo, ...list], todo: created.todo, error: '' }
}

export function toggleTodo(todos, id, now = Date.now()) {
	const list = Array.isArray(todos) ? todos : []
	let changed = false

	const next = list.map(item => {
		if (item.id !== id) return item
		changed = true
		const done = !item.done
		return {
			...item,
			done,
			completedAt: done ? normalizeTimestamp(now, Date.now()) : 0
		}
	})

	return { todos: changed ? next : list, changed }
}

export function updateTodoText(todos, id, text) {
	const list = Array.isArray(todos) ? todos : []
	const normalized = normalizeTodoText(text)
	if (!normalized.ok) return { todos: list, changed: false, error: normalized.error }

	let changed = false
	const next = list.map(item => {
		if (item.id !== id) return item
		if (item.text === normalized.text) return item
		changed = true
		return { ...item, text: normalized.text }
	})

	return { todos: changed ? next : list, changed, error: '' }
}

export function cycleTodoPriority(todos, id) {
	const list = Array.isArray(todos) ? todos : []
	return list.map(item => (item.id === id ? { ...item, priority: nextPriority(item.priority) } : item))
}

export function updateTodoDetails(todos, id, patch) {
	const list = Array.isArray(todos) ? todos : [], text = normalizeTodoText(patch.text)
	if (!text.ok) return { todos: list, changed: false, error: text.error }
	const startAt = normalizeTimestamp(patch.startAt, 0), completedAt = normalizeTimestamp(patch.completedAt, 0)
	if (startAt && completedAt && completedAt < startAt) return { todos: list, changed: false, error: '完成时间不能早于开始时间' }
	if (patch.color && !normalizeTodoColor(patch.color)) return { todos: list, changed: false, error: '请输入有效的十六进制颜色，例如 #2b71c9' }
	let changed = false
	const next = list.map(item => {
		if (item.id !== id) return item
		changed = true
		return { ...item, text: text.text, priority: normalizePriority(patch.priority), startAt, completedAt, color: normalizeTodoColor(patch.color) }
	})
	return { todos: changed ? next : list, changed, error: '' }
}

export function removeTodo(todos, id) {
	const list = Array.isArray(todos) ? todos : []
	const next = list.filter(item => item.id !== id)
	return { todos: next, changed: next.length !== list.length }
}

export function clearDone(todos) {
	const list = Array.isArray(todos) ? todos : []
	const next = list.filter(item => !item.done)
	return { todos: next, removed: list.length - next.length }
}

export function summarizeTodos(todos) {
	const list = Array.isArray(todos) ? todos : []
	const total = list.length
	const done = list.filter(item => item.done).length
	const active = total - done
	return {
		total,
		done,
		active,
		percent: total ? Math.round((done / total) * 100) : 0
	}
}

/** 首次打开时的演示清单：同时覆盖已完成 / 进行中的不同优先级。 */
export function createSampleTodos(now = Date.now()) {
	const items = [
		{ text: '调研待办清单与 PRD 的字段结构', priority: 'P1', done: true, doneAt: now - 86400000 * 3 },
		{ text: '实现待办清单与本地持久化', priority: 'P0', done: true, doneAt: now - 86400000 * 2 },
		{ text: '接入 Mermaid 语法高亮与实时预览', priority: 'P0', done: false },
		{ text: '把待办转换为包含实现顺序的 PRD', priority: 'P0', done: false },
		{ text: '补充导出 PNG、复制与下载功能', priority: 'P1', done: false },
		{ text: '编写使用说明与交付文档', priority: 'P2', done: false }
	]

	return items.map((item, index) => ({
		id: createTodoId(now - index),
		text: item.text,
		done: item.done,
		priority: item.priority,
		createdAt: now - (items.length - index) * 3600000,
		completedAt: item.done ? item.doneAt : 0
	}))
}

/* ---------------- 存储辅助 ---------------- */

function storage() {
	if (typeof uni !== 'undefined' && uni && typeof uni.getStorageSync === 'function') return uni
	if (typeof localStorage !== 'undefined') {
		return {
			getStorageSync: key => localStorage.getItem(key) || '',
			setStorageSync: (key, value) => localStorage.setItem(key, value)
		}
	}
	return null
}

export function readStorageJson(key, fallback) {
	const store = storage()
	if (!store) return fallback
	try {
		const raw = store.getStorageSync(scopedKey(key))
		if (raw === '' || raw == null) return fallback
		if (typeof raw === 'string') return JSON.parse(raw)
		return raw
	} catch (error) {
		return fallback
	}
}

export function writeStorageJson(key, value) {
	const store = storage()
	if (!store) return false
	try {
		store.setStorageSync(scopedKey(key), JSON.stringify(value))
		return true
	} catch (error) {
		return false
	}
}

/** 区分「从未存过」（返回 null）与「用户清空过」（存储里是 []）。 */
export function readTodosFromStorage() {
	const store = storage()
	if (!store) return { stored: false, todos: [] }
	try {
		const raw = store.getStorageSync(scopedKey(TODO_STORAGE_KEY))
		if (raw === '' || raw == null) return { stored: false, todos: [] }
		const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw
		return { stored: true, todos: normalizeTodos(parsed) }
	} catch (error) {
		return { stored: false, todos: [] }
	}
}

export function saveTodosToStorage(todos) {
	return writeStorageJson(TODO_STORAGE_KEY, normalizeTodos(todos))
}
