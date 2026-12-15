// A truthful view of the notes' latest modification dates, not invented revisions.
export function noteTimelineGroups(notes) {
	const groups = new Map()
	for (const note of notes || []) {
		const time = Number(note.updatedAt || note.createdAt), date = new Date(time)
		if (!Number.isFinite(time) || !time || Number.isNaN(date.getTime())) continue
		const key = [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')
		if (!groups.has(key)) groups.set(key, { key, day: String(date.getDate()).padStart(2, '0'), month: `${date.getFullYear()} / ${String(date.getMonth() + 1).padStart(2, '0')}`, notes: [] })
		groups.get(key).notes.push(note)
	}
	return [...groups.values()].sort((a, b) => b.key.localeCompare(a.key)).map(group => ({ ...group, notes: group.notes.sort((a, b) => Number(b.updatedAt) - Number(a.updatedAt)) }))
}
