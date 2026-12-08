export const MAP_KINDS = { word: '词语', formula: '公式', article: '文章', link: '链接', image: '图片', document: '文档', code: '代码', program: '程序' }
const ID = /^[A-Za-z0-9_-]{1,80}$/
const validId = id => typeof id === 'string' && ID.test(id) && !['constructor', '__proto__', 'prototype'].includes(id)
export const newMapId = prefix => `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
export function safeMapUrl(raw) {
	if (!raw) return ''
	try { const url = new URL(String(raw)); return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && url.href.length <= 2048 ? url.href : '' }
	catch { return '' }
}
export function normalizeMapNode(raw) {
	if (!raw || !validId(raw.id) || !Object.hasOwn(MAP_KINDS, raw.kind) || typeof raw.title !== 'string' || !raw.title.trim() || raw.title.length > 80 || typeof raw.body !== 'string' || raw.body.length > 20000) throw new Error('节点内容无效：标题最多80字，正文最多20000字')
	const url = safeMapUrl(raw.url)
	if (raw.url && !url || ['link', 'image', 'document'].includes(raw.kind) && !url) throw new Error('链接/图片/文档节点需要有效的 http 或 https 地址')
	return { id: raw.id, kind: raw.kind, title: raw.title.trim(), body: raw.body, url }
}
export function normalizeKnowledgeMap(raw = { nodes: [], edges: [] }) {
	if (!raw || !Array.isArray(raw.nodes) || !Array.isArray(raw.edges) || raw.nodes.length > 100 || raw.edges.length > 300) throw new Error('知识图最多100个自定义节点和300条连线')
	const ids = new Set(), edgeIds = new Set()
	const nodes = raw.nodes.map(node => {
		const result = normalizeMapNode(node)
		if (ids.has(result.id)) throw new Error('节点ID重复')
		ids.add(result.id); return result
	})
	const edges = raw.edges.map(edge => {
		if (!edge || !validId(edge.id) || edgeIds.has(edge.id) || !validId(edge.from) || !validId(edge.to) || edge.from === edge.to || !['solid', 'dashed'].includes(edge.style) || !(edge.color === '' || /^#[0-9a-f]{6}$/i.test(edge.color)) || !Number.isInteger(edge.width) || edge.width < 1 || edge.width > 6 || typeof edge.arrow !== 'boolean') throw new Error('连线参数无效')
		edgeIds.add(edge.id)
		return { id: edge.id, from: edge.from, to: edge.to, style: edge.style, color: edge.color, width: edge.width, arrow: edge.arrow }
	})
	return { nodes, edges }
}
export function putMapNode(map, input) {
	const node = normalizeMapNode(input), exists = map.nodes.some(item => item.id === node.id)
	return normalizeKnowledgeMap({ ...map, nodes: exists ? map.nodes.map(item => item.id === node.id ? node : item) : [...map.nodes, node] })
}
export function removeMapNode(map, id) { return normalizeKnowledgeMap({ nodes: map.nodes.filter(node => node.id !== id), edges: map.edges.filter(edge => edge.from !== id && edge.to !== id) }) }
export function putMapEdge(map, edge, availableIds) {
	const allowed = new Set(availableIds)
	if (!allowed.has(edge.from) || !allowed.has(edge.to)) throw new Error('请选择当前可见节点作为起点和终点')
	const exists = map.edges.some(item => item.id === edge.id)
	return normalizeKnowledgeMap({ ...map, edges: exists ? map.edges.map(item => item.id === edge.id ? edge : item) : [...map.edges, edge] })
}
export function writeKnowledgeMap(storage, key, map, expectedRaw) {
	const normalized = normalizeKnowledgeMap(map)
	if ((storage.getItem(key) || '') !== (expectedRaw || '')) throw new Error('其他页面已更新知识图，请重新读取后再修改')
	const raw = JSON.stringify(normalized)
	storage.setItem(key, raw)
	if (storage.getItem(key) !== raw) throw new Error('知识图未能可靠保存，请检查本机存储空间')
	return raw
}

/** Colored arrows use a separate SVG; the existing root-branch mask is preserved. */
export function knowledgeEdgeSvg(nodes, edges, box, accent = '#6853ff') {
	const byId = new Map(nodes.map(node => [node.id, node])), definitions = [], paths = []
	const defaultColor = /^#[0-9a-f]{6}$/i.test(accent) ? accent : '#6853ff'
	for (const [index, edge] of edges.entries()) {
		const from = byId.get(edge.from), to = byId.get(edge.to)
		if (!from || !to || ![from.x, from.y, to.x, to.y].every(Number.isFinite)) continue
		const dx = to.x - from.x, dy = to.y - from.y
		if (![dx, dy].every(Number.isFinite) || Math.hypot(dx, dy) < 1) continue
		const ratio = Math.max(Math.abs(dx) / 110, Math.abs(dy) / 46), trim = Math.min(0.45, 1 / ratio)
		const x1 = from.x + dx * trim - box.left, y1 = from.y + dy * trim - box.top
		const x2 = to.x - dx * trim - box.left, y2 = to.y - dy * trim - box.top
		const color = /^#[0-9a-f]{6}$/i.test(edge.color) ? edge.color : defaultColor
		if (edge.arrow) definitions.push(`<marker id="edge-${index}" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M 0 0 L 7 3.5 L 0 7 Z" fill="${color}"/></marker>`)
		const width = Number.isInteger(edge.width) && edge.width >= 1 && edge.width <= 6 ? edge.width : 2
		paths.push(`<path d="M ${x1} ${y1} L ${x2} ${y2}" fill="none" stroke="${color}" stroke-width="${width}"${edge.style === 'dashed' ? ' stroke-dasharray="7 5"' : ''}${edge.arrow ? ` marker-end="url(#edge-${index})"` : ''}/>`)
	}
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${box.width}" height="${box.height}" viewBox="0 0 ${box.width} ${box.height}"><defs>${definitions.join('')}</defs>${paths.join('')}</svg>`
}
