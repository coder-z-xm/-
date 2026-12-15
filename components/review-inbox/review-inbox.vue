<template>
	<view class="review-inbox" :class="{ 'is-open': open, 'is-dark': isDark }">
		<button ref="trigger" class="review-mail" :class="{ 'has-unread': unreadReviewCount > 0 }" :aria-label="'复习邮件：' + reviewNotices.length + ' 篇待复习，' + unreadReviewCount + ' 条未读'" :aria-expanded="String(open)" :aria-controls="panelId" title="复习提醒" @click="toggleInbox">
			<!-- #ifdef H5 -->
			<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="m4 7 8 6 8-6"/></svg>
			<!-- #endif -->
			<!-- #ifndef H5 -->
			<text class="review-mail-glyph" aria-hidden="true">✉</text>
			<!-- #endif -->
			<text v-if="unreadReviewCount" class="review-mail-count">{{ unreadReviewCount > 99 ? '99+' : unreadReviewCount }}</text>
		</button>
		<view v-if="open" class="inbox-dismiss" aria-hidden="true" @click="closeInbox()"></view>
		<view v-if="open" :id="panelId" class="inbox-panel" role="region" aria-label="复习提醒邮件">
			<view class="inbox-head"><view><text class="inbox-title">复习提醒</text><text class="inbox-summary">{{ reviewNotices.length }} 篇待复习 · {{ unreadReviewCount }} 条未读</text></view><button class="inbox-close" aria-label="关闭复习提醒" @click="closeInbox(true)">×</button></view>
			<text v-if="reviewState.error" class="inbox-empty" role="alert">{{ reviewState.error }}</text>
			<view v-else-if="!reviewNotices.length" class="inbox-empty"><text>暂时没有到期的复习</text><text class="inbox-empty-hint">加入复习满 1 天后开始提醒</text></view>
			<scroll-view v-else scroll-y class="inbox-list" :style="{ height: Math.min(reviewNotices.length, 4) * 112 + 'px' }">
				<button v-for="item in reviewNotices" :key="item.note.id + ':' + item.nextAt" class="inbox-item" :class="{ 'is-read': item.read }" :aria-label="(item.read ? '已读：' : '未读：') + (item.note.title || '未命名笔记') + '，前往记忆曲线'" @click="openNotice(item)">
					<view class="inbox-dot" aria-hidden="true"></view>
					<view class="inbox-copy"><text class="inbox-note-title">{{ item.note.title || '未命名笔记' }}</text><text class="inbox-preview">{{ preview(item.note) }}</text><view class="inbox-meta"><text>{{ dueLabel(item.nextAt) }}</text><text>{{ item.read ? '已读' : '未读' }}</text></view></view>
					<text class="inbox-arrow" aria-hidden="true">↗</text>
				</button>
			</scroll-view>
			<button class="inbox-footer" @click="openCurve">查看艾宾浩斯记忆曲线 <text aria-hidden="true">→</text></button>
		</view>
	</view>
</template>

<script setup>
import { getCurrentInstance, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { isDark } from '../../src/theme.js'
import { user } from '../../src/core/userStore.js'
import { notePreviewText } from '../../src/core/noteDocument.js'
import { openReviewQueue, readReviewNotice, refreshReviews, reviewNotices, reviewState, unreadReviewCount } from '../../src/core/reviewStore.js'
const open = ref(false), trigger = ref(null), panelId = 'review-inbox-' + getCurrentInstance().uid
const preview = note => notePreviewText(note, 80) || '复习这篇笔记，让记忆更牢固。'
function dueLabel(time) { const date = new Date(time); return `${date.getMonth() + 1}月${date.getDate()}日 ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')} 到期` }
function toggleInbox() { if (!open.value) refreshReviews(); open.value = !open.value }
function closeInbox(restoreFocus = false) {
	open.value = false
	// #ifdef H5
	if (restoreFocus) nextTick(() => (trigger.value?.$el || trigger.value)?.focus?.())
	// #endif
}
function openNotice(item) { readReviewNotice(item.note.id, item.nextAt); closeInbox(); openReviewQueue(item.note.id) }
function openCurve() { closeInbox(); openReviewQueue() }
function closeForNavigation() { closeInbox() }
function keydown(event) { if (open.value && event.key === 'Escape') { event.preventDefault(); closeInbox(true) } }
watch(() => [user.id, user.cloud, user.loggedIn], closeForNavigation)
onMounted(() => {
	// #ifdef H5
	window.addEventListener('keydown', keydown)
	window.addEventListener('hashchange', closeForNavigation)
	window.addEventListener('popstate', closeForNavigation)
	// #endif
})
onBeforeUnmount(() => {
	// #ifdef H5
	window.removeEventListener('keydown', keydown)
	window.removeEventListener('hashchange', closeForNavigation)
	window.removeEventListener('popstate', closeForNavigation)
	// #endif
})
</script>

<style scoped>
.review-inbox{--review-read:#707078;position:relative;flex-shrink:0;line-height:1;color:var(--header-ink,var(--ink))}
.review-inbox.is-dark{--review-read:#929298}
.review-mail{position:relative;display:flex;align-items:center;justify-content:center;width:40px;height:40px;box-sizing:border-box;margin:0;padding:0;border:0;border-radius:999px;background:transparent;color:var(--review-read);cursor:pointer;overflow:visible;line-height:1}
.review-mail.has-unread{color:var(--blue)}
.review-mail::after,.inbox-panel button::after{border:0}
.review-mail-glyph{font-size:24px}
.review-mail-count{position:absolute;top:0;right:-1px;display:flex;align-items:center;justify-content:center;min-width:15px;height:15px;box-sizing:border-box;padding:0 3px;border-radius:999px;background:var(--blue);color:var(--header-bg,var(--home-canvas));font:700 9px/15px var(--font-sans,sans-serif)}
.is-open .review-mail{z-index:42;background:var(--header-selected,var(--blue-wash))}
.inbox-dismiss{position:fixed;inset:0;z-index:40;background:transparent}
.inbox-panel{position:absolute;z-index:43;top:calc(100% + 14px);right:0;width:380px;max-width:calc(100vw - 24px);box-sizing:border-box;border:1px solid var(--header-line,var(--line-strong));border-radius:16px;background:var(--header-bg,var(--home-canvas));box-shadow:0 16px 48px #00000026;overflow:hidden;text-align:left}
.inbox-head{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:18px 18px 14px;border-bottom:1px solid var(--header-line,var(--line))}
.inbox-title{display:block;color:var(--header-ink,var(--ink));font-size:16px;font-weight:600;line-height:24px}
.inbox-summary{display:block;margin-top:4px;color:var(--review-read);font-size:11px;line-height:18px}
.inbox-close{display:flex;align-items:center;justify-content:center;flex-shrink:0;width:30px;height:30px;margin:0;padding:0;border:0;border-radius:50%;background:transparent;color:var(--review-read);font-size:24px;line-height:30px;cursor:pointer}
.inbox-list{max-height:calc(100dvh - 210px)}
.inbox-item{display:flex;align-items:flex-start;gap:10px;width:100%;height:112px;box-sizing:border-box;margin:0;padding:14px 18px;border:0;border-bottom:1px solid var(--header-line,var(--line));border-radius:0;background:transparent;color:var(--header-ink,var(--ink));text-align:left;white-space:normal;cursor:pointer}
.inbox-dot{flex:0 0 6px;width:6px;height:6px;margin-top:7px;border-radius:50%;background:var(--blue)}
.inbox-copy{flex:1;min-width:0}
.inbox-note-title{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:14px;font-weight:600;line-height:20px}
.inbox-preview{display:-webkit-box;overflow:hidden;-webkit-box-orient:vertical;-webkit-line-clamp:2;min-height:32px;margin-top:4px;color:var(--review-read);font-size:11px;line-height:16px;overflow-wrap:anywhere}
.inbox-meta{display:flex;justify-content:space-between;gap:8px;margin-top:6px;color:var(--review-read);font-size:10px;line-height:16px}
.inbox-arrow{flex-shrink:0;margin-top:2px;color:var(--review-read);font-size:16px;line-height:20px}
.inbox-item.is-read{color:var(--review-read)}
.inbox-item.is-read .inbox-note-title{font-weight:400}
.inbox-item.is-read .inbox-dot{background:var(--review-read);opacity:.45}
.inbox-empty{display:block;padding:30px 18px;color:var(--review-read);font-size:13px;line-height:22px;text-align:center}
.inbox-empty-hint{display:block;margin-top:5px;font-size:11px}
.inbox-footer{display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;box-sizing:border-box;margin:0;padding:14px 18px;border:0;border-radius:0;background:transparent;color:var(--blue);font-size:13px;line-height:22px;text-align:left;cursor:pointer}
.review-mail:focus-visible,.inbox-panel button:focus-visible{outline:2px solid var(--blue);outline-offset:-3px}
@media(hover:hover){.review-mail:hover,.inbox-item:hover,.inbox-close:hover,.inbox-footer:hover{background:var(--header-hover,var(--blue-wash))}}
@media(max-width:600px){.inbox-panel{position:fixed;left:12px;right:12px;top:calc(var(--status-bar-height,0px) + env(safe-area-inset-top,0px) + 68px);width:auto;max-width:none}.inbox-list{max-height:calc(100dvh - 230px)}}
</style>
