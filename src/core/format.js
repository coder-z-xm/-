/**
 * 展示层格式化工具。
 *
 * 存储层统一用 epoch ms 数字，页面负责格式化成「今天 09:20」这类文案。
 * 这样排序、比较、跨天判断都只依赖数字，不会因为展示字符串而写错逻辑。
 */

export function pad2(value) {
	return value < 10 ? '0' + value : String(value)
}

function startOfDay(date) {
	return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}

/** 首页 / 列表 / 详情共用的更新时间文案 */
export function formatUpdatedAt(timestamp) {
	const time = Number(timestamp)
	if (!time) return ''

	const date = new Date(time)
	const now = new Date()
	const today = startOfDay(now)
	const day = startOfDay(date)
	const diffDays = Math.round((today - day) / 86400000)

	if (diffDays === 0) {
		return `今天 ${pad2(date.getHours())}:${pad2(date.getMinutes())}`
	}

	if (diffDays === 1) {
		return `昨天 ${pad2(date.getHours())}:${pad2(date.getMinutes())}`
	}

	if (date.getFullYear() === now.getFullYear()) {
		return `${date.getMonth() + 1}月${date.getDate()}日`
	}

	return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`
}

/** 编辑器右上角的保存状态：已保存 3 秒前 / 已保存 2 分钟前 */
export function formatSavedAgo(timestamp, now = Date.now()) {
	const time = Number(timestamp)
	if (!time) return ''

	const seconds = Math.max(0, Math.floor((now - time) / 1000))

	if (seconds < 5) return '已保存'
	if (seconds < 60) return `已保存 ${seconds} 秒前`
	if (seconds < 3600) return `已保存 ${Math.floor(seconds / 60)} 分钟前`

	return `已保存 ${formatUpdatedAt(time)}`
}

/** 列表摘要：压缩空白，截断到 80 个字符 */
export function summaryFromContent(content) {
	const text = String(content || '')
		.replace(/\s+/g, ' ')
		.trim()

	if (!text) return '还没有正文'

	return text.length > 80 ? text.slice(0, 80) + '…' : text
}

/** 标签输入框：支持中英文逗号、顿号 */
export function parseTags(text) {
	const seen = new Set()

	return String(text || '')
		.split(/[,，、]/)
		.map(tag => tag.trim())
		.filter(tag => {
			if (!tag || seen.has(tag)) return false
			seen.add(tag)
			return true
		})
}

export function tagsToText(tags) {
	return Array.isArray(tags) ? tags.join('，') : ''
}

/** 空标题统一兜底，避免 IDB 里出现没有标题的条目 */
export function normalizeTitle(title) {
	const value = String(title || '').trim()
	return value || '未命名笔记'
}
