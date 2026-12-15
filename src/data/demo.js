import { starterNote } from './starterNote.js'

export const notes = [
	{
		_id: 'zhixu_starter_v1',
		...starterNote,
		updatedAt: '刚刚',
		shared: false,
		author: '我',
		color: '#e9efff'
	},
	{
		_id: 'n1',
		title: '把复杂的事拆成小步骤',
		summary: '遇到任务时，先写下目标，再拆成今天可以完成的动作。行动越具体，越容易开始。',
		category: '学习方法',
		tags: ['效率', '复盘'],
		updatedAt: '今天 09:20',
		shared: true,
		author: '林间笔记',
		color: '#e9efff'
	},
	{
		_id: 'n2',
		title: '读书摘录：专注的力量',
		summary: '专注不是把时间塞满，而是给重要的事情留出完整、不被打断的空间。',
		category: '读书摘录',
		tags: ['阅读'],
		updatedAt: '昨天 20:10',
		shared: true,
		author: '纸上漫游',
		color: '#fff1df'
	},
	{
		_id: 'n3',
		title: '周末灵感清单',
		summary: '去城市边缘走走、整理照片、尝试做一道没做过的菜。',
		category: '灵感',
		tags: ['生活'],
		updatedAt: '11月22日',
		shared: false,
		author: '我',
		color: '#e5f5ed'
	}
]

export const categories = ['全部', '学习方法', '读书摘录', '灵感', '工作记录']
