// 发布前的日历演示：计数和点击明细共用同一份数据，不写入真实活动日志。
const COUNTS = [3, 2, 1, 0, 2, 4, 1, 0, 3, 2, 1, 0, 2, 3, 0, 1, 4, 2, 0, 1, 3, 0, 2, 1, 0, 3, 2, 1, 0, 2]
const ACTIVITIES = [
	{ kind: 'created', title: '创建「矩阵与线性变换」笔记' },
	{ kind: 'updated', title: '补充「数据结构」的复习要点' },
	{ kind: 'view', title: '阅读「函数与映射」学习笔记' },
	{ kind: 'favorite', title: '收藏「离散数学」复习清单' },
	{ kind: 'like', title: '点赞「把复杂的事拆成小步骤」' },
	{ kind: 'share', title: '分享「算法复杂度」笔记' },
	{ kind: 'download', title: '导出「集合与逻辑」学习资料' },
	{ kind: 'follow', title: '关注分享数学笔记的作者' }
]
const TIMES = ['09:12', '11:30', '15:40', '20:05']

export function buildHeatmapDemoDays(now = Date.now()) {
	const today = new Date(now)
	if (!Number.isFinite(today.getTime())) return []
	today.setHours(0, 0, 0, 0)
	return COUNTS.map((count, offset) => {
		const date = new Date(today)
		date.setDate(today.getDate() - offset)
		const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
		const items = Array.from({ length: count }, (_, index) => ({
			...ACTIVITIES[(offset * 3 + index) % ACTIVITIES.length],
			key: `demo:${key}:${index}`,
			meta: `演示数据 · ${TIMES[index]}`,
			noteId: '',
			isDemo: true
		}))
		return { key, count: items.length, items }
	})
}
