/** Knowledge topics derived from the current author's notes. No remote AI is required. */
const DAY = 86400000
const IGNORED_LABELS = new Set(['未分类', '默认分类', '未命名', 'uncategorized'])

// Exact tags/categories always participate; this small dictionary supplements untagged text.
const TOPICS = [
	['二次函数', ['二次函数', '抛物线']], ['指数函数', ['指数函数']], ['对数函数', ['对数函数']],
	['幂函数', ['幂函数']], ['三角函数', ['三角函数', '正弦', '余弦']], ['函数', ['函数']],
	['导数', ['导数', '求导']], ['积分', ['积分']], ['微积分', ['微积分']],
	['数列', ['数列']], ['向量', ['向量']], ['概率', ['概率']], ['统计', ['统计']],
	['线性代数', ['线性代数']], ['矩阵', ['矩阵']], ['几何', ['几何']],
	['方程', ['方程']], ['不等式', ['不等式']], ['集合', ['集合']], ['逻辑', ['逻辑']],
	['数据结构', ['数据结构']], ['算法', ['算法']], ['链表', ['链表']], ['二叉树', ['二叉树']],
	['动态规划', ['动态规划']], ['数据库', ['数据库']], ['计算机网络', ['计算机网络']],
	['操作系统', ['操作系统']], ['简谐振动', ['简谐振动']], ['电路', ['电路']],
	['JavaScript', ['javascript']], ['TypeScript', ['typescript']], ['Python', ['python']],
	['Vue', ['vue']], ['SQL', ['sql']], ['HTML', ['html']], ['CSS', ['css']]
]

function labelText(value) {
	return String(value ?? '').normalize('NFKC').replace(/^#+/, '').trim().replace(/\s+/g, ' ').slice(0, 40)
}

function labelKey(value) {
	return labelText(value).toLocaleLowerCase()
}

/** Cloud accounts only own their uid's notes; local mode only owns local records. */
export function selectOwnNotes(notes, identity = {}) {
	const seen = new Set()
	return (Array.isArray(notes) ? notes : []).filter(note => {
		if (!note?.id || seen.has(String(note.id))) return false
		const owns = identity.cloud
			? Boolean(identity.loggedIn && identity.id && note.ownerId === identity.id)
			: note.ownerId === 'local'
		if (owns) seen.add(String(note.id))
		return owns
	})
}

/** One topic contributes once per note, even if title, body, category and tags all match. */
export function extractKnowledgeTopics(note) {
	const labels = new Map()
	const add = value => {
		const label = labelText(value)
		const key = labelKey(label)
		if (label && !IGNORED_LABELS.has(key) && !labels.has(key)) labels.set(key, label)
	}
	const text = `${String(note?.title || '').slice(0, 500)} ${String(note?.content || '').slice(0, 30000)}`
	const normalized = text.normalize('NFKC').toLowerCase()
	add(note?.category)
	;(Array.isArray(note?.tags) ? note.tags : []).slice(0, 30).forEach(add)
	for (const [label, aliases] of TOPICS) {
		const matches = aliases.some(alias => /^[a-z]+$/i.test(alias)
			? new RegExp(`(^|[^a-z0-9_])${alias}([^a-z0-9_]|$)`, 'i').test(normalized)
			: normalized.includes(alias))
		if (matches) add(label)
	}
	for (const match of normalized.matchAll(/(?:^|\s)#([^\s#，。；：、,.!?:;]{1,30})/gu)) add(match[1])
	return [...labels.values()]
}

function topicId(label) {
	// Hex code points are safe both in DOM data attributes and CSS attribute selectors.
	return `topic_${Array.from(labelKey(label)).map(char => char.codePointAt(0).toString(16)).join('_')}`
}

/** Stable, finite initial positions for zero, one or many dynamically extracted topics. */
export function knowledgePositions(nodes) {
	const count = nodes.length
	return Object.fromEntries(nodes.map((node, index) => {
		if (count === 1) return [node.id, { x: 50, y: 50 }]
		const angle = index * Math.PI * (3 - Math.sqrt(5))
		const radius = 32 * Math.sqrt((index + 0.5) / count)
		return [node.id, { x: 50 + Math.cos(angle) * radius * 1.13, y: 50 + Math.sin(angle) * radius }]
	}))
}

/**
 * Size follows linked-note count. Heat additionally rewards recent updates, with a 30-day decay.
 * The limit bounds O(n²) bubble collisions; totalTopics lets the page disclose omitted topics.
 */
export function buildKnowledgeGraph(notes, { now = Date.now(), limit = 48 } = {}) {
	const topics = new Map()
	const seen = new Set()
	for (const note of Array.isArray(notes) ? notes : []) {
		if (!note?.id || seen.has(String(note.id))) continue
		seen.add(String(note.id))
		const timestamp = Number(note.updatedAt) || Number(note.createdAt) || 0
		const age = timestamp > 0 ? Math.max(0, now - timestamp) / DAY : Infinity
		const contribution = 1 + Math.exp(-age / 30)
		for (const label of extractKnowledgeTopics(note)) {
			const key = labelKey(label)
			if (!topics.has(key)) topics.set(key, { id: topicId(label), label, count: 0, heat: 0, noteIds: [], updatedAt: 0 })
			const topic = topics.get(key)
			topic.count += 1
			topic.heat += contribution
			topic.noteIds.push(String(note.id))
			topic.updatedAt = Math.max(topic.updatedAt, timestamp)
		}
	}
	const ranked = [...topics.values()].sort((a, b) => b.heat - a.heat || b.count - a.count || a.label.localeCompare(b.label, 'zh-CN'))
	const maxCount = ranked.reduce((max, topic) => Math.max(max, topic.count), 1)
	const maxHeat = ranked.reduce((max, topic) => Math.max(max, topic.heat), 1)
	const safeLimit = Number.isFinite(Number(limit)) ? Math.max(1, Math.min(96, Math.floor(Number(limit)))) : 48
	const nodes = ranked.slice(0, safeLimit).map(topic => ({
		...topic,
		heat: Math.round(topic.heat * 10) / 10,
		heatRatio: topic.heat / maxHeat,
		weight: 0.55 + 0.8 * Math.sqrt(topic.count / maxCount)
	}))
	const positions = knowledgePositions(nodes)
	return { nodes: nodes.map(node => ({ ...node, ...positions[node.id] })), totalTopics: ranked.length }
}
