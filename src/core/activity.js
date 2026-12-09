/** Daily author activity: one note counts once per local calendar day, in an identity-scoped log. */
import { selectOwnNotes } from './knowledge.js'

const PREFIX = 'zhixu:activity:v1:'
const RETENTION_DAYS = 400
const MAX_EVENTS = 40000
const memory = new Map()
const listeners = new Set()

export function activityDayKey(value) {
	const date = new Date(value)
	if (!Number.isFinite(date.getTime())) return ''
	return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export function activityIdentityKey(identity = {}) {
	if (identity.cloud) return identity.loggedIn && identity.id ? `cloud:${identity.id}` : ''
	return identity.loggedIn && identity.id ? `local:${identity.id}` : 'local:guest'
}

function storage() {
	try { return typeof localStorage === 'undefined' ? null : localStorage } catch { return null }
}

function emptyLog() { return { days: {}, observedSince: 0, persistent: true } }

function validDay(day) {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false
	return activityDayKey(`${day}T12:00:00`) === day
}

function cleanLog(raw) {
	const result = emptyLog()
	if (!raw || typeof raw !== 'object') return result
	result.observedSince = Number(raw.observedSince) || 0
	for (const [day, values] of Object.entries(raw.days || {})) {
		if (!validDay(day) || !Array.isArray(values)) continue
		result.days[day] = [...new Set(values.filter(id => typeof id === 'string' && id.length > 0 && id.length <= 128))]
	}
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
	for (const [day, ids] of Object.entries(cached.days)) {
		persisted.days[day] = [...new Set([...(persisted.days[day] || []), ...ids])]
	}
	persisted.observedSince = Math.min(...[cached.observedSince, persisted.observedSince].filter(value => value > 0))
	if (!Number.isFinite(persisted.observedSince)) persisted.observedSince = 0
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
			log.days[day] = log.days[day].slice(0, remaining)
			remaining -= log.days[day].length
		}
	}
	const key = PREFIX + encodeURIComponent(scope)
	memory.set(key, log)
	try {
		const backend = storage()
		if (!backend) throw new Error('Storage unavailable')
		backend.setItem(key, JSON.stringify({ observedSince: log.observedSince, days: log.days }))
		log.persistent = true
	} catch { log.persistent = false }
}

/** Call only after a successful local content save, not when downloading a cloud snapshot. */
export function recordNoteActivity(note, identity = {}, at = Date.now()) {
	const scope = activityIdentityKey(identity)
	const day = activityDayKey(at)
	if (!scope || !day || !selectOwnNotes([note], identity).length || String(note.id).length > 128) return { ok: false, reason: 'not-owned' }
	const log = readLog(scope)
	const ids = new Set(log.days[day] || [])
	const id = String(note.id)
	const added = !ids.has(id)
	if (!added && log.persistent) return { ok: true, added: false, persistent: true }
	ids.add(id)
	log.days[day] = [...ids]
	if (!log.observedSince) log.observedSince = Number(at)
	persistLog(scope, log, Number(at))
	if (added) listeners.forEach(listener => { try { listener(scope) } catch { /* A subscriber cannot fail saving. */ } })
	return { ok: true, added, persistent: log.persistent }
}

/** Log entries survive note deletion. Old notes only reconstruct creation and last-update dates. */
export function getActivitySnapshot(notes, identity = {}) {
	const log = readLog(activityIdentityKey(identity))
	const days = new Map(Object.entries(log.days).map(([day, ids]) => [day, new Set(ids)]))
	for (const note of selectOwnNotes(notes, identity)) {
		for (const timestamp of [note.createdAt, note.updatedAt]) {
			if (!Number(timestamp)) continue
			const day = activityDayKey(Number(timestamp))
			if (!day) continue
			if (!days.has(day)) days.set(day, new Set())
			days.get(day).add(String(note.id))
		}
	}
	return {
		counts: Object.fromEntries([...days].map(([day, ids]) => [day, ids.size])),
		observedSince: log.observedSince,
		persistent: log.persistent
	}
}

export function getActivityCounts(notes, identity = {}) {
	return getActivitySnapshot(notes, identity).counts
}

/** 某一天有记录的笔记 ID（活动日志 + 创建/更新时间回填），供日历详情展开。 */
export function getActivityNoteIdsForDay(day, notes, identity = {}) {
	if (!validDay(day)) return []
	const log = readLog(activityIdentityKey(identity))
	const ids = new Set(log.days[day] || [])
	for (const note of selectOwnNotes(notes, identity)) {
		for (const timestamp of [note.createdAt, note.updatedAt]) {
			if (Number(timestamp) && activityDayKey(Number(timestamp)) === day) ids.add(String(note.id))
		}
	}
	return [...ids]
}

export function subscribeActivity(listener) {
	listeners.add(listener)
	return () => listeners.delete(listener)
}
