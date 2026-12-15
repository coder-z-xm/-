export function fitCategoryTabs(labels, widths, available, active, moreWidth = 116) {
	const width = label => Math.max(32, Number(widths[label]) || 80)
	const total = list => list.reduce((sum, label) => sum + width(label) + 8, 8)
	if (total(labels) <= available) return { visible: [...labels], hidden: [] }
	const chosen = new Set(labels.slice(0, 1))
	if (active && labels.includes(active)) chosen.add(active)
	const space = Math.max(0, available - moreWidth - 8)
	if (total([...chosen]) > space && chosen.size > 1) chosen.delete(labels[0])
	for (const label of labels) {
		if (chosen.has(label)) continue
		if (total([...chosen, label]) <= space) chosen.add(label)
		else break
	}
	return { visible: labels.filter(label => chosen.has(label)), hidden: labels.filter(label => !chosen.has(label)) }
}
