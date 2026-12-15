// Product defaults for spaced review; the curve is illustrative, not a memory test.
export const MEMORY_CURVE_INTERVALS = [20 * 60000, 3600000, 9 * 3600000, 86400000, 2 * 86400000, 6 * 86400000, 31 * 86400000]
export const REVIEW_INTERVALS = [86400000, 2 * 86400000, 6 * 86400000, 31 * 86400000]
export const REVIEW_LABELS = ['1 天', '2 天', '6 天', '31 天']
export const reviewStorageKey = scope => 'zhixu:review:v1:' + encodeURIComponent(scope)
const validTime = value => Number.isSafeInteger(value) && value > 0
const validEntry = entry => entry && typeof entry.enabled === 'boolean' && validTime(entry.joinedAt) && validTime(entry.nextAt) && validTime(entry.lastReviewedAt) && Number.isSafeInteger(entry.stage) && entry.stage >= 0 && entry.stage <= 100000 && Array.isArray(entry.history) && entry.history.length <= 64 && entry.history.every(validTime) && (entry.notifiedAt === 0 || validTime(entry.notifiedAt)) && (entry.noticeReadFor === undefined || entry.noticeReadFor === 0 || validTime(entry.noticeReadFor))
// Existing minute/hour plans stay readable, but cannot alert before day one.
export const reviewReminderAt = entry => Math.max(entry.nextAt, entry.joinedAt + REVIEW_INTERVALS[0])

export function readReviewBook(scope, store) {
	try {
		if (!scope || !store) throw Error('Storage unavailable')
		const raw = store.getStorageSync(reviewStorageKey(scope)) || ''
		if (!raw) return { ok: true, entries: {}, raw: '' }
		if (typeof raw !== 'string') throw Error('Invalid review data')
		const data = JSON.parse(raw)
		if (data.version !== 1 || !data.entries || typeof data.entries !== 'object' || Array.isArray(data.entries) || !Object.values(data.entries).every(validEntry)) throw Error('Invalid review data')
		return { ok: true, entries: data.entries, raw }
	} catch { return { ok: false, entries: {}, raw: '' } }
}

export function changeReviewEntry(scope, id, change, store) {
	const book = readReviewBook(scope, store)
	if (!book.ok || typeof id !== 'string' || !id || id.length > 256 || ['__proto__', 'constructor', 'prototype'].includes(id)) return { ok: false }
	try {
		const previous = Object.hasOwn(book.entries, id) ? book.entries[id] : null
		const entry = change(previous ? { ...previous, history: [...previous.history] } : null)
		if (!validEntry(entry)) return { ok: false }
		const entries = { ...book.entries, [id]: entry }, key = reviewStorageKey(scope)
		const raw = JSON.stringify({ version: 1, entries })
		// Detect a changed snapshot before writing; never replace unreadable data.
		if ((store.getStorageSync(key) || '') !== book.raw) return { ok: false }
		store.setStorageSync(key, raw)
		if (store.getStorageSync(key) !== raw) return { ok: false }
		return { ok: true, entry, entries }
	} catch { return { ok: false } }
}

export function setReviewEnabled(scope, id, enabled, store, now = Date.now()) {
	if (!validTime(now) || typeof enabled !== 'boolean') return { ok: false }
	return changeReviewEntry(scope, id, old => {
		if (!old) return { enabled, joinedAt: now, lastReviewedAt: now, nextAt: now + REVIEW_INTERVALS[0], stage: 0, history: [], notifiedAt: 0, noticeReadFor: 0 }
		if (old.enabled === enabled) return old
		return { ...old, enabled, nextAt: enabled ? now + REVIEW_INTERVALS[Math.min(old.stage, REVIEW_INTERVALS.length - 1)] : old.nextAt, notifiedAt: 0, noticeReadFor: 0 }
	}, store)
}

export function completeReview(scope, id, store, now = Date.now()) {
	if (!validTime(now)) return { ok: false }
	return changeReviewEntry(scope, id, old => {
		if (!old?.enabled || now < old.lastReviewedAt) return null
		const stage = old.stage + 1
		return { ...old, stage, lastReviewedAt: now, nextAt: now + REVIEW_INTERVALS[Math.min(stage, REVIEW_INTERVALS.length - 1)], notifiedAt: 0, noticeReadFor: 0, history: [...old.history, now].slice(-64) }
	}, store)
}

export function markReviewRead(scope, id, nextAt, store, now = Date.now()) {
	if (!validTime(now) || !validTime(nextAt)) return { ok: false }
	return changeReviewEntry(scope, id, old => {
		if (!old?.enabled || reviewReminderAt(old) !== nextAt || nextAt > now) return null
		return { ...old, noticeReadFor: nextAt }
	}, store)
}

export function reviewQueue(notes, entries, ownerId, now = Date.now()) {
	return notes.filter(note => note.ownerId === ownerId && Object.hasOwn(entries, note.id) && entries[note.id].enabled)
		.map(note => { const entry = entries[note.id], nextAt = reviewReminderAt(entry); return { note, ...entry, nextAt, due: nextAt <= now } })
		.sort((a, b) => a.nextAt - b.nextAt || a.note.id.localeCompare(b.note.id))
}
