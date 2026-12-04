function copy(value) {
	if (Array.isArray(value)) return value.map(copy)
	if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, copy(item)]))
	return value
}

export function createEditHistory(initial, { limit = 60, groupMs = 500 } = {}) {
	let entries = [copy(initial)], cursor = 0, lastAt = 0
	return {
		get canUndo() { return cursor > 0 },
		get canRedo() { return cursor < entries.length - 1 },
		push(snapshot, at = Date.now()) {
			if (JSON.stringify(entries[cursor]) === JSON.stringify(snapshot)) return
			const coalesce = cursor === entries.length - 1 && cursor > 0 && at - lastAt < groupMs
			entries = entries.slice(0, cursor + 1)
			if (coalesce) entries[cursor] = copy(snapshot)
			else { entries.push(copy(snapshot)); cursor += 1 }
			if (entries.length > limit) { entries.shift(); cursor -= 1 }
			lastAt = at
		},
		undo() { if (cursor > 0) cursor -= 1; lastAt = 0; return copy(entries[cursor]) },
		redo() { if (cursor < entries.length - 1) cursor += 1; lastAt = 0; return copy(entries[cursor]) }
	}
}
