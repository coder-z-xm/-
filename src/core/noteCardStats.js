// Opening copy counts notes, not edit events. Missing dates never invent activity.
export function noteCardStats(notes = [], now = Date.now()) {
	const start = now - 7 * 86400000
	const today = new Date(now); today.setHours(0, 0, 0, 0)
	const yesterday = new Date(today); yesterday.setDate(yesterday.getDate() - 1)
	return {
		total: notes.length,
		yesterday: notes.filter(note => Number(note.createdAt) >= yesterday.getTime() && Number(note.createdAt) < today.getTime()).length,
		weekly: notes.filter(note => {
			const created = Number(note.createdAt)
			return Number.isFinite(created) && created > 0 && created >= start && created <= now
		}).length
	}
}
