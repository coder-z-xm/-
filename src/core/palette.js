import { computed, ref } from 'vue'

/**
 * 知识换肤 · 多套配色 + 按笔记关键词自动选色
 *
 * - 四套配色对应不同知识主题：技术逻辑 / 自然阅读 / 灵感创作 / 工作复盘。
 * - 「自动」模式读取笔记标题、标签、分类、摘要与正文，按命中关键词加权投票。
 * - 手动模式由「我的 → 知识换肤」指定，自动分析不再覆盖。
 * - 只切换 CSS 变量（App.vue 中的 .palette-* 类），不改数据、不依赖云端。
 */

const MODE_KEY = 'zhixu-palette-mode'
const DEFAULT_ID = 'indigo'

// 自动模式：点「自动」先回到靛蓝，之后每 20 秒换下一套；
// 颜色变量本身用 20s 过渡，因此页面一直在缓慢渐变，没有硬切。
export const AUTO_CYCLE_MS = 20000

export const PALETTES = [
	{
		id: 'indigo',
		name: '靛蓝',
		desc: '技术 · 逻辑 · 深度阅读',
		accent: '#6b57ff',
		accentDark: '#e0709f',
		keywords: [
			'技术', '编程', '代码', '算法', '计算机', '软件', '数据', '系统', '网络',
			'数据库', '前端', '后端', '开发', '架构', '接口', '函数', '变量', '数学',
			'物理', '化学', '科学', '研究', '论文', '实验', '原理', '逻辑', '推理',
			'思维', '模型', '机器学习', '人工智能', '编译器', '操作系统',
			'code', 'algorithm', 'data', 'system', 'network', 'database', 'math',
			'science', 'research', 'logic', 'programming', 'software', 'computer',
			'api', 'model', 'debug', 'server'
		]
	},
	{
		id: 'moss',
		name: '苔绿',
		desc: '自然 · 阅读 · 成长',
		accent: '#198754',
		accentDark: '#66d9a5',
		keywords: [
			'自然', '植物', '森林', '生态', '环境', '健康', '运动', '跑步', '饮食',
			'睡眠', '阅读', '读书', '摘录', '书籍', '记忆', '复习', '成长', '生活',
			'旅行', '山', '海', '花', '树', '阳光', '春天', '绿色', '日记', '手账',
			'光合', '季节', '散步', '冥想',
			'nature', 'plant', 'forest', 'green', 'health', 'reading', 'book',
			'memory', 'review', 'growth', 'life', 'travel', 'journal', 'habit'
		]
	},
	{
		id: 'coral',
		name: '珊瑚',
		desc: '灵感 · 创作 · 情感',
		accent: '#c2185b',
		accentDark: '#f27aa8',
		keywords: [
			'灵感', '创意', '设计', '艺术', '音乐', '电影', '摄影', '绘画', '画画',
			'手工', '写作', '故事', '小说', '诗', '情感', '爱情', '友情', '心情',
			'色彩', '审美', '表达', '想象', '创作', '作品', '展览', '戏剧', '舞蹈',
			'idea', 'inspiration', 'design', 'art', 'music', 'film', 'photo',
			'writing', 'story', 'emotion', 'love', 'color', 'create'
		]
	},
	{
		id: 'amber',
		name: '琥珀',
		desc: '工作 · 计划 · 复盘',
		accent: '#b45309',
		accentDark: '#f6b45c',
		keywords: [
			'工作', '项目', '计划', '目标', '时间', '效率', '任务', '复盘', '总结',
			'会议', '日程', '进度', '管理', '团队', '产品', '运营', '财务', '待办',
			'安排', '职业', '实习', '简历', '汇报', '截止', '绩效', '流程', '周报',
			'work', 'project', 'plan', 'goal', 'time', 'task', 'meeting',
			'schedule', 'manage', 'team', 'product', 'review', 'summary',
			'career', 'todo', 'deadline'
		]
	}
]

export const paletteMode = ref('auto')
export const activePaletteId = ref(DEFAULT_ID)

let chromeSync = null

// theme.js 注册回调，用于切换配色后同步原生 tabBar 与 H5 文档底色
export function registerPaletteSync(fn) {
	chromeSync = typeof fn === 'function' ? fn : null
}

function notifyChrome() {
	if (chromeSync) chromeSync()
}

function isValidId(id) {
	return PALETTES.some(item => item.id === id)
}

export const paletteInfo = computed(
	() => PALETTES.find(item => item.id === activePaletteId.value) || PALETTES[0]
)

// 页面根节点绑定：palette-moss / palette-coral / palette-amber / palette-indigo
export const paletteClass = computed(() => 'palette-' + activePaletteId.value)

export function paletteAccent(id, dark) {
	const palette = PALETTES.find(item => item.id === id) || PALETTES[0]

	return dark ? palette.accentDark : palette.accent
}

// 供 switch / slider 等只能用字面量颜色的组件读取当前强调色
export function currentAccent(dark) {
	return paletteAccent(activePaletteId.value, dark)
}

/**
 * 统计关键词命中次数；正文里同一词重复出现只算前 3 次，
 * 避免长文把某一主题刷成压倒性高分。
 */
function countHits(text, word, cap) {
	if (!text || !word) return 0

	let count = 0
	let index = 0

	while (count < cap) {
		const found = text.indexOf(word, index)
		if (found === -1) break

		count += 1
		index = found + word.length
	}

	return count
}

function buildFields(note) {
	const tags = Array.isArray(note.tags) ? note.tags.join(' ') : ''
	const content = String(note.content || '').slice(0, 4000)

	// 标题 / 标签 / 分类是「重点」，权重高于摘要与正文
	return [
		{ text: String(note.title || '').toLowerCase(), weight: 5 },
		{ text: String(tags).toLowerCase(), weight: 4 },
		{ text: String(note.category || '').toLowerCase(), weight: 3 },
		{ text: String(note.summary || '').toLowerCase(), weight: 2 },
		{ text: content.toLowerCase(), weight: 1 }
	]
}

/**
 * 按笔记重点选出配色。
 * 返回 { id, name, score, hits }；没有命中任何关键词时返回 null。
 */
export function analyzeNote(note) {
	if (!note) return null

	const fields = buildFields(note)
	const ranked = PALETTES.map(palette => {
		let score = 0
		const hits = new Set()

		fields.forEach(field => {
			if (!field.text) return

			palette.keywords.forEach(keyword => {
				const count = countHits(field.text, keyword.toLowerCase(), 3)
				if (!count) return

				score += count * field.weight
				hits.add(keyword)
			})
		})

		return {
			id: palette.id,
			name: palette.name,
			score,
			hits: [...hits].slice(0, 4)
		}
	})

	ranked.sort((a, b) => b.score - a.score)

	const best = ranked[0]

	// 没有任何命中时保持当前配色，不强行换肤
	if (!best || best.score === 0) return null

	return best
}

let autoTimer = null

/** 标记页面是否处于自动轮播：CSS 据此把颜色过渡拉长到 20 秒 */
function syncAutoClass() {
	// #ifdef H5
	try {
		if (typeof document !== 'undefined') {
			document.documentElement.classList.toggle(
				'zhixu-auto-palette',
				paletteMode.value === 'auto'
			)
		}
	} catch (error) {
		// 拿不到 document 时忽略，仍按默认过渡时间切换
	}
	// #endif
}

function nextPaletteId(id) {
	const index = PALETTES.findIndex(item => item.id === id)

	return PALETTES[(index + 1) % PALETTES.length].id
}

/** 前进一套配色；导出供单测直接验证顺序，不必真等 20 秒 */
export function cyclePaletteOnce() {
	// 手动模式固定配色，不允许轮播覆盖
	if (paletteMode.value !== 'auto') return activePaletteId.value

	const next = nextPaletteId(activePaletteId.value)

	activePaletteId.value = next
	notifyChrome()

	return next
}

function tickAutoPalette() {
	if (paletteMode.value !== 'auto') return

	// #ifdef H5
	// 标签页隐藏时不切色，避免后台空转；回到前台后等下一次间隔
	if (typeof document !== 'undefined' && document.hidden) return
	// #endif

	cyclePaletteOnce()
}

function startAutoCycle() {
	stopAutoCycle()

	if (typeof setInterval !== 'function') return

	autoTimer = setInterval(tickAutoPalette, AUTO_CYCLE_MS)
}

function stopAutoCycle() {
	if (!autoTimer) return

	clearInterval(autoTimer)
	autoTimer = null
}

export function initPalette() {
	const savedMode = uni.getStorageSync(MODE_KEY)
	const mode = savedMode === 'auto' || isValidId(savedMode) ? savedMode : 'auto'

	paletteMode.value = mode

	if (mode === 'auto') {
		// 自动模式每次启动都从靛蓝开始，再按 20 秒缓慢轮播
		activePaletteId.value = DEFAULT_ID
		startAutoCycle()
	} else {
		activePaletteId.value = mode
		stopAutoCycle()
	}

	syncAutoClass()
}

export function setPaletteMode(mode) {
	if (mode !== 'auto' && !isValidId(mode)) return

	paletteMode.value = mode
	uni.setStorageSync(MODE_KEY, mode)

	if (mode === 'auto') {
		// 点「自动」立即回到靛蓝，然后开始缓慢轮播
		activePaletteId.value = DEFAULT_ID
		startAutoCycle()
	} else {
		activePaletteId.value = mode
		stopAutoCycle()
	}

	syncAutoClass()
	notifyChrome()
}

/**
 * 按笔记内容选一个起始配色。
 *
 * 自动模式现在以 20 秒轮播为主，不再由页面调用这里；
 * 保留给后续「按内容推荐一套配色」等手动入口使用。
 */
export function applyNotePalette(note) {
	if (paletteMode.value !== 'auto') return null

	const result = analyzeNote(note)
	if (!result) return null

	if (result.id !== activePaletteId.value) {
		activePaletteId.value = result.id
		notifyChrome()
	}

	return result
}
