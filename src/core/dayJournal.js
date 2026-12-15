import { MOODS } from './moodCatalog.js'
export { MOODS }
const keyFor = scope => 'zhixu:day-journal:v1:' + encodeURIComponent(scope || 'local')
export function readDayJournal(scope, store) {
	try {
		const raw = store.getStorageSync(keyFor(scope))
		if (!raw) return { ok: true, entries: {} }
		const data = typeof raw === 'string' ? JSON.parse(raw) : raw
		if (data?.version !== 1 || !data.entries || typeof data.entries !== 'object' || Array.isArray(data.entries)) throw Error('Invalid journal')
		return { ok: true, entries: data.entries }
	} catch { return { ok: false, entries: {} } }
}
export function saveDayJournal(scope, date, value, store) {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false }
	const current = readDayJournal(scope, store)
	if (!current.ok) return { ok: false }
	const entry = { mood: MOODS.some(mood => mood.id === value.mood) ? value.mood : '', diary: String(value.diary || '').slice(0, 500) }
	try {
		const entries = { ...current.entries, [date]: entry }
		if (!entry.mood && !entry.diary) delete entries[date]
		store.setStorageSync(keyFor(scope), JSON.stringify({ version: 1, entries }))
		return { ok: true, entry }
	} catch { return { ok: false } }
}
