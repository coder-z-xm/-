import { computed, reactive, watch } from 'vue'
import { user } from './userStore.js'
import { isCurrentPage } from './navigation.js'
import { changeReviewEntry, completeReview, markReviewRead, readReviewBook, reviewQueue, reviewReminderAt, setReviewEnabled } from './reviewSchedule.js'

export const reviewState = reactive({ entries: {}, now: Date.now(), error: '', permission: 'default', focusRequested: false, focusRequest: 0, focusNoteId: '', confirmingId: '' })
const scope = () => user.cloud ? user.loggedIn && user.id ? 'cloud:' + user.id : '' : 'local'
const owner = () => user.cloud ? user.id : 'local'
const store = () => typeof uni === 'undefined' ? null : uni
let loadedScope = null, getNotes = () => [], timer, started = false, foreground = true
let navigationRequest = 0

export function refreshReviews() {
	const result = readReviewBook(scope(), store())
	loadedScope = scope()
	reviewState.entries = result.entries
	reviewState.now = Date.now()
	reviewState.error = result.ok ? '' : '复习记录暂时无法读取，请保留站点数据后重试。'
	if (typeof Notification !== 'undefined') reviewState.permission = Notification.permission
	return result.ok
}
watch(() => scope(), () => { loadedScope = null; reviewState.entries = {}; reviewState.error = ''; reviewState.focusNoteId = ''; reviewState.focusRequested = false })
export function ensureReviewsLoaded() { if (loadedScope !== scope()) refreshReviews() }
export function reviewsFor(notes) { return reviewQueue(notes, reviewState.entries, owner(), reviewState.now) }
export function reviewHistoryFor(notes) {
	return notes.filter(note => note.ownerId === owner() && Object.hasOwn(reviewState.entries, note.id)).map(note => ({ note, ...reviewState.entries[note.id] }))
}
export const reviewNotices = computed(() => reviewsFor(getNotes()).filter(item => item.due).map(item => ({ ...item, read: item.noticeReadFor === item.nextAt })))
export const dueReviewCount = computed(() => reviewNotices.value.length)
export const unreadReviewCount = computed(() => reviewNotices.value.filter(item => !item.read).length)

export function readReviewNotice(id, nextAt) {
	const note = getNotes().find(item => item.id === id)
	if (!canReview(note)) return { ok: false }
	return apply(markReviewRead(scope(), id, nextAt, store(), Date.now()))
}

function apply(result) {
	if (result.ok) { reviewState.entries = result.entries; reviewState.error = ''; reviewState.now = Date.now() }
	else { refreshReviews(); uni.showToast({ title: '复习设置保存失败，请重试', icon: 'none' }) }
	return result
}
function canReview(note) { return Boolean(scope() && note?.id && note.ownerId === owner() && note.ownerId !== 'demo-other') }
export function toggleNoteReview(note, enabled) {
	if (!canReview(note)) return { ok: false }
	return apply(setReviewEnabled(scope(), note.id, enabled, store(), Date.now()))
}
export function finishNoteReview(note) {
	if (!canReview(note)) return { ok: false }
	const result = apply(completeReview(scope(), note.id, store(), Date.now()))
	if (result.ok) { if (reviewState.focusNoteId === note.id) reviewState.focusNoteId = ''; uni.showToast({ title: '已完成，下次复习时间已更新', icon: 'none' }) }
	return result
}
export function confirmFinishNoteReview(note) {
	if (!canReview(note) || reviewState.confirmingId) return
	const identity = scope()
	reviewState.confirmingId = note.id
	try {
		uni.showModal({
			title: '完成复习',
			content: `确定已完成「${note.title || '未命名笔记'}」的复习吗？确认后将记录本次复习，并安排下一次时间。`,
			confirmText: '确定完成', cancelText: '取消',
			success: result => { if (result.confirm && identity === scope()) finishNoteReview(note) },
			complete: () => { reviewState.confirmingId = '' }
		})
	} catch { reviewState.confirmingId = '' }
}
export function openReviewQueue(noteId = '') {
	const identity = scope(), request = ++navigationRequest
	const target = typeof noteId === 'string' && reviewsFor(getNotes()).some(item => item.note.id === noteId) ? noteId : ''
	const focus = () => {
		if (request !== navigationRequest || identity !== scope()) return
		reviewState.focusNoteId = target; reviewState.focusRequest++; reviewState.focusRequested = true
	}
	// Repeating switchTab on the active H5 tab fires onHide without onShow.
	if (isCurrentPage('/pages/index/index')) { focus(); return }
	reviewState.focusRequested = false
	uni.switchTab({ url: '/pages/index/index', success: focus, fail: () => {
		if (request === navigationRequest && identity === scope()) uni.showToast({ title: '暂时无法打开复习区，请重试', icon: 'none' })
	} })
}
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
	const due = reviewsFor(getNotes()).filter(item => item.due && item.notifiedAt !== item.nextAt && item.noticeReadFor !== item.nextAt)
	if (!due.length) return
	let delivered = false
	if (foreground && (typeof document === 'undefined' || !document.hidden)) { uni.showToast({ title: `${due.length} 篇笔记待复习，前往首页复习区查看`, icon: 'none', duration: 4500 }); delivered = true }
	else if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
		try { const notice = new Notification('知序 · 复习提醒', { body: `${due.length} 篇笔记已到复习时间`, tag: 'zhixu-review' }); notice.onclick = () => { window.focus(); openReviewQueue(); notice.close() }; delivered = true } catch { /* Show the in-app reminder when the page returns. */ }
	}
	if (delivered) for (const item of due) {
		const result = changeReviewEntry(scope(), item.note.id, old => old && reviewReminderAt(old) === item.nextAt ? { ...old, notifiedAt: item.nextAt } : old, store())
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
