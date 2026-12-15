export function normalizeTodoColor(value) {
	const text = String(value || '').trim().toLowerCase()
	if (/^#[0-9a-f]{6}$/.test(text)) return text
	if (/^#[0-9a-f]{3}$/.test(text)) return '#' + [...text.slice(1)].map(c => c + c).join('')
	return ''
}
export function formatTodoDate(value, input = false) {
	const time = Number(value), date = new Date(time)
	if (!time || !Number.isFinite(time) || Number.isNaN(date.getTime())) return ''
	const p = n => String(n).padStart(2, '0')
	return `${date.getFullYear()}-${p(date.getMonth()+1)}-${p(date.getDate())}${input ? 'T' : ' '}${p(date.getHours())}:${p(date.getMinutes())}:${p(date.getSeconds())}`
}
export function parseTodoDate(value) {
	const text = String(value || '').trim()
	if (!text) return { ok: true, value: 0 }
	const match = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(text)
	if (!match) return { ok: false, error: '时间格式应为 年-月-日 时:分:秒' }
	const [year,month,day,hour,minute,second] = match.slice(1).map(n => Number(n || 0))
	const date = new Date(year,month-1,day,hour,minute,second)
	if (year < 1900 || date.getFullYear() !== year || date.getMonth() !== month-1 || date.getDate() !== day || date.getHours() !== hour || date.getMinutes() !== minute || date.getSeconds() !== second) return { ok: false, error: '请输入有效的日期和时间' }
	return { ok: true, value: date.getTime() }
}
export function todoTime(item) { return Number(item.startAt) || Number(item.completedAt) || Number(item.createdAt) || Infinity }
export function todoColorInk(color) {
	const valid = normalizeTodoColor(color)
	if (!valid) return '#ffffff'
	const rgb = [1,3,5].map(i => parseInt(valid.slice(i,i+2),16)/255).map(n => n <= .04045 ? n/12.92 : ((n+.055)/1.055)**2.4)
	return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722 > .179 ? '#000000' : '#ffffff'
}
