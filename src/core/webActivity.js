/**
 * 网页端活动流水：点赞、收藏、关注、分享、浏览、下载和编辑等按天记录。
 *
 * 与 activity.js 的「笔记活跃」互补：那边只记每天有哪些笔记被使用，
 * 这里记录用户当天点过什么，供热力图日历展开查看。
 * 只写本机、按身份隔离；同一身份同一天同一类操作同一目标只留一条。
 */
import { activityDayKey, activityIdentityKey } from './activity.js'
import { user } from './userStore.js'

const PREFIX = 'zhixu:web-activity:v1:'
const RETENTION_DAYS = 400
const MAX_EVENTS = 8000
const MAX_DAY_EVENTS = 200
const KINDS = new Set(['like', 'unlike', 'favorite', 'unfavorite', 'follow', 'unfollow', 'share', 'view', 'download', 'edit'])
const memory = new Map()
const listeners = new Set()

function storage() {
	try { return typeof localStorage === 'undefined' ? null : localStorage } catch { return null }
}

function emptyLog() { return { days: {}, persistent: true } }

function validDay(day) {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false
	return activityDayKey(`${day}T12:00:00`) === day
}

function cleanLog(raw) {
	const result = emptyLog()
	if (!raw || typeof raw !== 'object') return result
	for (const [day, events] of Object.entries(raw.days || {})) {
		if (!validDay(day) || !Array.isArray(events)) continue
		const seen = new Set()
		result.days[day] = events.filter(event => {
			if (!event || !KINDS.has(event.kind) || typeof event.id !== 'string' || !event.id) return false
			const targetId = String(event.targetId || '').slice(0, 128)
			const key = `${event.kind}:${targetId}`
			if (targetId && seen.has(key)) return false
			if (targetId) seen.add(key)
			return Number.isFinite(Number(event.at))
		}).map(event => ({
			id: String(event.id).slice(0, 80),
			kind: event.kind,
			targetId: String(event.targetId || '').slice(0, 128),
			title: String(event.title || '').slice(0, 120),
			at: Number(event.at)
		})).slice(-MAX_DAY_EVENTS)
	}
	result.persistent = raw.persistent !== false
	return result
}

function readLog(scope) {
	if (!scope) return emptyLog()
	const key = PREFIX + encodeURIComponent(scope)
	const cached = memory.get(key) || emptyLog()
	const backend = storage()
	let persisted = emptyLog()
	try {
		const raw = backend?.getItem(key)
		if (raw) persisted = cleanLog(JSON.parse(raw))
	} catch { cached.persistent = false }
	for (const [day, events] of Object.entries(cached.days)) {
		const merged = new Map((persisted.days[day] || []).map(event => [event.id, event]))
		events.forEach(event => merged.set(event.id, event))
		persisted.days[day] = [...merged.values()].slice(-MAX_DAY_EVENTS)
	}
	persisted.persistent = Boolean(backend && cached.persistent)
	memory.set(key, persisted)
	return persisted
}

function persistLog(scope, log, now) {
	const threshold = new Date(now)
	threshold.setDate(threshold.getDate() - RETENTION_DAYS)
	const oldest = activityDayKey(threshold)
	const today = activityDayKey(now)
	let remaining = MAX_EVENTS
	for (const day of Object.keys(log.days).sort().reverse()) {
		if (day < oldest || day > today || remaining <= 0) delete log.days[day]
		else {
			log.days[day] = log.days[day].slice(-remaining)
			remaining -= log.days[day].length
		}
	}
	const key = PREFIX + encodeURIComponent(scope)
	memory.set(key, log)
	try {
		const backend = storage()
		if (!backend) throw new Error('Storage unavailable')
		backend.setItem(key, JSON.stringify({ days: log.days, persistent: true }))
		log.persistent = true
	} catch { log.persistent = false }
}

function notify(scope) {
	listeners.forEach(listener => {
		try { listener(scope) } catch { /* 订阅方不能影响记录写入 */ }
	})
}

export function recordWebActivity(kind, { targetId = '', title = '', at = Date.now(), identity = user } = {}) {
	if (!KINDS.has(kind)) return { ok: false, reason: 'kind' }
	const scope = activityIdentityKey(identity)
	const timestamp = Number(at)
	const day = activityDayKey(Number.isFinite(timestamp) ? timestamp : Date.now())
	if (!scope || !day) return { ok: false, reason: 'identity' }

	const log = readLog(scope)
	const events = log.days[day] || []
	const target = String(targetId || '').slice(0, 128)
	if (target && events.some(event => event.kind === kind && event.targetId === target)) {
		return { ok: true, added: false, persistent: log.persistent }
	}

	events.push({
		id: typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
			? crypto.randomUUID()
			: `evt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
		kind,
		targetId: target,
		title: String(title || '').slice(0, 120),
		at: Number.isFinite(timestamp) ? timestamp : Date.now()
	})
	log.days[day] = events.slice(-MAX_DAY_EVENTS)
	persistLog(scope, log, Number.isFinite(timestamp) ? timestamp : Date.now())
	notify(scope)
	return { ok: true, added: true, persistent: log.persistent }
}

export function getWebActivityForDay(day, identity = user) {
	if (!validDay(day)) return []
	const log = readLog(activityIdentityKey(identity))
	return (log.days[day] || []).slice().sort((a, b) => Number(a.at) - Number(b.at))
}

export function subscribeWebActivity(listener) {
	listeners.add(listener)
	return () => listeners.delete(listener)
}
