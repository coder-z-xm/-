import { computed, reactive, watch } from 'vue'
import { user } from './userStore.js'
import { changeReviewEntry, completeReview, readReviewBook, reviewQueue, setReviewEnabled } from './reviewSchedule.js'

export const reviewState = reactive({ entries: {}, now: Date.now(), error: '', permission: 'default', focusRequested: false })
const scope = () => user.cloud ? user.loggedIn && user.id ? 'cloud:' + user.id : '' : 'local'
const owner = () => user.cloud ? user.id : 'local'
const store = () => typeof uni === 'undefined' ? null : uni
let loadedScope = null, getNotes = () => [], timer, started = false, foreground = true

export function refreshReviews() {
	const result = readReviewBook(scope(), store())
	loadedScope = scope()
	reviewState.entries = result.entries
	reviewState.now = Date.now()
	reviewState.error = result.ok ? '' : '复习记录暂时无法读取，请保留站点数据后重试。'
	if (typeof Notification !== 'undefined') reviewState.permission = Notification.permission
	return result.ok
}
watch(() => scope(), () => { loadedScope = null; reviewState.entries = {}; reviewState.error = '' })
export function ensureReviewsLoaded() { if (loadedScope !== scope()) refreshReviews() }
export function reviewsFor(notes) { return reviewQueue(notes, reviewState.entries, owner(), reviewState.now) }
export function reviewHistoryFor(notes) {
	return notes.filter(note => note.ownerId === owner() && Object.hasOwn(reviewState.entries, note.id)).map(note => ({ note, ...reviewState.entries[note.id] }))
}
export const dueReviewCount = computed(() => reviewsFor(getNotes()).filter(item => item.due).length)

function apply(result) {
	if (result.ok) { reviewState.entries = result.entries; reviewState.error = ''; reviewState.now = Date.now() }
	else { refreshReviews(); uni.showToast({ title: '复习设置保存失败，请重试', icon: 'none' }) }
	return result
}
function canReview(note) { return Boolean(scope() && note?.id && note.ownerId === owner() && note.ownerId !== 'demo-other') }
export function toggleNoteReview(note, enabled) {
	if (!canReview(note)) return { ok: false }
	return apply(setReviewEnabled(scope(), note.id, enabled, store()))
}
export function finishNoteReview(note) {
	if (!canReview(note)) return { ok: false }
	const result = apply(completeReview(scope(), note.id, store()))
	if (result.ok) uni.showToast({ title: '已完成，下次复习时间已更新', icon: 'none' })
	return result
}
export function openReviewQueue() { reviewState.focusRequested = true; uni.switchTab({ url: '/pages/index/index' }) }
export async function enableReviewNotifications() {
	if (typeof Notification === 'undefined') { uni.showToast({ title: '当前浏览器不支持桌面提醒，页面内仍会提示', icon: 'none' }); return }
	try { reviewState.permission = await Notification.requestPermission() } catch { reviewState.permission = Notification.permission }
	if (reviewState.permission !== 'granted') uni.showToast({ title: '未开启桌面提醒，页面内仍会提示', icon: 'none' })
}

export function checkReviewReminders() {
	if (!started) return
	// A public URL must stay a read-only experience even after in-app navigation.
	if (typeof window !== 'undefined' && window.location.hash.includes('/pages/share-view/share-view')) return
	if (!refreshReviews()) return
	const due = reviewsFor(getNotes()).filter(item => item.due && item.notifiedAt !== item.nextAt)
	if (!due.length) return
	let delivered = false
	if (foreground && (typeof document === 'undefined' || !document.hidden)) { uni.showToast({ title: `${due.length} 篇笔记待复习，前往首页复习区查看`, icon: 'none', duration: 4500 }); delivered = true }
	else if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
		try { const notice = new Notification('知序 · 复习提醒', { body: `${due.length} 篇笔记已到复习时间`, tag: 'zhixu-review' }); notice.onclick = () => { window.focus(); openReviewQueue(); notice.close() }; delivered = true } catch { /* Show the in-app reminder when the page returns. */ }
	}
	if (delivered) for (const item of due) {
		const result = changeReviewEntry(scope(), item.note.id, old => old?.nextAt === item.nextAt ? { ...old, notifiedAt: item.nextAt } : old, store())
		if (result.ok) reviewState.entries = result.entries
	}
}
export function startReviewReminders(notes) {
	getNotes = notes
	if (timer) return
	started = true
	checkReviewReminders()
	timer = setInterval(checkReviewReminders, 30000)
	if (typeof window !== 'undefined') {
		window.addEventListener('storage', event => { if (event.key?.startsWith('zhixu:review:v1:')) refreshReviews() })
		document.addEventListener('visibilitychange', () => { if (!document.hidden) checkReviewReminders() })
	}
}
export function setReviewForeground(value) { foreground = Boolean(value); if (foreground) checkReviewReminders() }
