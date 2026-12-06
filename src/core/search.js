/**
 * 笔记搜索（纯前端，不依赖云端）。
 *
 * - 多个关键词用空格分隔，必须全部命中（AND）；
 * - 标题权重最高，其次是标签、分类、摘要、作者，正文最低；
 * - 同分按 updatedAt 倒序；
 * - 不区分大小写；中文按字面匹配，不做分词。
 */

const PENDING_FOCUS_KEY = 'zhixu:pending-search:v1'

const FIELD_WEIGHTS = {
	title: 6,
	tags: 5,
	category: 4,
	summary: 3,
	author: 2,
	content: 1
}

export function normalizeKeyword(input) {
	return String(input || '').trim().toLowerCase()
}

export function splitKeywords(input) {
	const value = normalizeKeyword(input)
	return value ? value.split(/\s+/).filter(Boolean) : []
}

function fieldText(note, field) {
	if (field === 'tags') {
		return Array.isArray(note?.tags) ? note.tags.join(' ').toLowerCase() : ''
	}

	return String(note?.[field] || '').toLowerCase()
}

function scoreNote(note, terms) {
	let score = 0

	for (const term of terms) {
		let termScore = 0

		for (const [field, weight] of Object.entries(FIELD_WEIGHTS)) {
			const text = fieldText(note, field)
			if (!text || !text.includes(term)) continue

			// 完整命中字段再给一点额外分，避免「读书」只因为正文里出现就排到标题前面
			termScore += weight + (text === term ? 2 : 0)
		}

		if (termScore === 0) return 0
		score += termScore
	}

	return score
}

/** 返回命中的笔记副本数组，不修改入参 */
export function searchNotes(list, keyword) {
	const source = Array.isArray(list) ? list : []
	const terms = splitKeywords(keyword)

	if (!terms.length) return source.slice()

	return source
		.map(note => ({ note, score: scoreNote(note, terms) }))
		.filter(item => item.score > 0)
		.sort((a, b) => {
			if (b.score !== a.score) return b.score - a.score
			return (Number(b.note.updatedAt) || 0) - (Number(a.note.updatedAt) || 0)
		})
		.map(item => item.note)
}

/** Match offsets refer to the original text, including case folds that change UTF-16 length. */
function matchRanges(value, keyword) {
	const text = String(value ?? '')
	const terms = new Set(splitKeywords(keyword))
	if (!text || !terms.size) return { text, ranges: [] }
	const folded = text.toLowerCase()
	const offsets = []
	let offset = 0
	if (folded.length !== text.length) {
		for (const char of text) {
			for (let i = 0; i < char.toLowerCase().length; i++) offsets.push([offset, offset + char.length])
			offset += char.length
		}
	}
	const ranges = []
	for (const term of terms) {
		let cursor = 0
		while (cursor <= folded.length - term.length) {
			const start = folded.indexOf(term, cursor)
			if (start < 0) break
			ranges.push(offsets.length ? [offsets[start][0], offsets[start + term.length - 1][1]] : [start, start + term.length])
			cursor = start + 1
		}
	}
	ranges.sort((a, b) => a[0] - b[0] || b[1] - a[1])
	const merged = []
	for (const range of ranges) {
		const last = merged[merged.length - 1]
		if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1])
		else merged.push(range.slice())
	}
	return { text, ranges: merged }
}

/** Plain text fragments only: never generate HTML from a search query or note. */
export function searchTextParts(value, keyword) {
	const { text, ranges } = matchRanges(value, keyword)
	const parts = []
	let cursor = 0
	for (const [start, end] of ranges) {
		if (start > cursor) parts.push({ text: text.slice(cursor, start), match: false })
		parts.push({ text: text.slice(start, end), match: true })
		cursor = end
	}
	if (cursor < text.length || !parts.length) parts.push({ text: text.slice(cursor), match: false })
	return parts
}

/** Show a bounded excerpt around an actual body hit when the summary doesn't contain it. */
export function searchNotePreview(note, keyword, limit = 160) {
	const summary = String(note?.summary || '').replace(/\s+/g, ' ').trim()
	const content = String(note?.content || '').replace(/\s+/g, ' ').trim()
	const summaryMatch = matchRanges(summary, keyword)
	const bodyMatch = matchRanges(content, keyword)
	const useBody = Boolean(splitKeywords(keyword).length && !summaryMatch.ranges.length && bodyMatch.ranges.length)
	const chosen = useBody ? bodyMatch : summaryMatch
	const chars = Array.from(chosen.text)
	const size = Math.max(24, Math.min(500, Math.floor(Number(limit) || 160)))
	const hit = chosen.ranges[0]?.[0] || 0
	const hitIndex = Array.from(chosen.text.slice(0, hit)).length
	const start = Math.min(Math.max(0, hitIndex - Math.floor(size / 3)), Math.max(0, chars.length - size))
	const text = (start ? '…' : '') + chars.slice(start, start + size).join('') + (start + size < chars.length ? '…' : '')
	return { text, source: useBody ? 'content' : 'summary', parts: searchTextParts(text, keyword) }
}

/**
 * 首页点搜索框 → 切到笔记页并聚焦输入框。
 * tabBar 页面不能带 query，用 localStorage 传一次性标记。
 */
export function requestSearchFocus() {
	try {
		if (typeof localStorage !== 'undefined') {
			localStorage.setItem(PENDING_FOCUS_KEY, '1')
		}
	} catch (error) {
		// 隐私模式写不了，忽略；只是不会自动聚焦
	}
}

export function consumeSearchFocus() {
	try {
		if (typeof localStorage === 'undefined') return false
		if (!localStorage.getItem(PENDING_FOCUS_KEY)) return false

		localStorage.removeItem(PENDING_FOCUS_KEY)
		return true
	} catch (error) {
		return false
	}
}
