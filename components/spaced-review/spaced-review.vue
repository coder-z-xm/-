<template>
	<view ref="panel" id="spaced-review" class="review-panel" role="region" aria-label="间隔复习">
		<view class="review-head"><view><text class="review-kicker">SPACED REPETITION</text><text class="review-title">艾宾浩斯记忆曲线</text></view><text class="review-count">{{ dueCount ? dueCount + ' 篇待复习' : queue.length ? '已安排 ' + queue.length + ' 篇' : '建立你的复习节奏' }}</text></view>
		<view class="review-legend"><text class="legend-forget">自然遗忘</text><text class="legend-review">间隔复习</text><text>彩点 · {{ dots.length }} 次笔记复习</text></view>
		<!-- #ifdef H5 -->
		<view class="review-curve" role="img" aria-label="自然遗忘曲线与间隔复习曲线示意图" v-html="curve"></view>
		<!-- #endif -->
		<text class="review-dot-hint">每完成一篇笔记复习，增加一个彩点；同一天的点会错开展示，点越密代表该日复习越多。横轴从最早加入复习时起算，曲线为示意。</text>
		<!-- #ifndef H5 -->
		<image class="review-curve-image" :src="curveImage" mode="widthFix" />
		<!-- #endif -->
		<view class="review-schedule"><text>提醒：1 天 → 2 天 → 6 天 → 31 天</text><text>加入复习满 1 天后开始提醒；每次完成后安排下一次，后续每 31 天巩固。</text></view>
		<view class="review-list-head"><text>按下次复习时间排序</text><button v-if="notificationSupported && reviewState.permission !== 'granted'" @click="enableReviewNotifications">开启桌面提醒</button><text v-else-if="notificationSupported">桌面提醒已开启</text></view>
		<text v-if="reviewState.error" class="review-empty" role="alert">{{ reviewState.error }}</text>
		<view v-else-if="!queue.length" class="review-empty">在笔记编辑页最下方打开「加入复习」，这里会按时间提醒你。</view>
		<scroll-view v-else class="review-list" scroll-y>
			<view v-for="item in queue" :key="item.note.id" class="review-item" :class="{ 'is-due': item.due, 'is-focused': reviewState.focusNoteId === item.note.id }">
				<view class="review-copy"><text class="review-note-title">{{ item.note.title || '未命名笔记' }}</text><text class="review-time">{{ dueLabel(item.nextAt) }} · 已复习 {{ item.stage }} 次</text></view>
				<view class="review-actions"><button @click="readNote(item.note.id)">阅读 ↗</button><button class="review-complete" :disabled="Boolean(reviewState.confirmingId)" @click="confirmFinishNoteReview(item.note)">完成复习 ✓</button></view>
			</view>
		</scroll-view>
		<text class="review-footnote">网页打开时检查到期提醒；复习计划保存在本机，按账号区分。</text>
	</view>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { activePaletteId, currentAccent } from '../../src/core/palette.js'
import { isDark } from '../../src/theme.js'
import { reviewCurvePoints } from '../../src/core/reviewCurve.js'
import { scrollToReviewPanel } from '../../src/core/reviewNavigation.js'
import { confirmFinishNoteReview, enableReviewNotifications, ensureReviewsLoaded, refreshReviews, reviewHistoryFor, reviewsFor, reviewState } from '../../src/core/reviewStore.js'
const props = defineProps({ notes: { type: Array, default: () => [] }, active: { type: Boolean, default: true } })
const panel = ref(null), queue = computed(() => reviewsFor(props.notes)), dueCount = computed(() => queue.value.filter(item => item.due).length)
const notificationSupported = typeof Notification !== 'undefined'
const dots = computed(() => reviewCurvePoints(reviewHistoryFor(props.notes), reviewState.now))
const curve = computed(() => {
	const ink = isDark.value ? '#a4a4ac' : '#666670', accent = currentAccent(isDark.value)
	const xs = [50, 160, 282, 410, 545, 686, 830, 925], labels = ['开始', '20 分钟', '1 小时', '9 小时', '1 天', '2 天', '6 天', '31 天+']
	let path = 'M50 36'
	for (let n = 1; n < xs.length; n++) path += ` Q${xs[n - 1] + 25} ${140 - n * 9} ${xs[n]} ${160 - n * 10}${n < xs.length - 1 ? ' L' + xs[n] + ' 36' : ''}`
	const ticks = xs.map((x, i) => `<text x="${x}" y="245" text-anchor="${i === 0 ? 'start' : i === xs.length - 1 ? 'end' : 'middle'}">${labels[i]}</text>`).join('')
	const colors = reviewDotColors(accent), pointMarks = dots.value.map(dot => `<circle cx="${dot.x}" cy="${dot.y}" r="${dot.r}" fill="${colors[dot.color]}" stroke="${isDark.value ? '#111111' : '#ffffff'}" stroke-width="1"><title>${escapeXml(dot.title)} · ${escapeXml(new Date(dot.time).toLocaleString('zh-CN', { hour12: false }))} · 当日共 ${dot.dayCount} 篇次</title></circle>`).join('')
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 260" fill="none"><defs><linearGradient id="review-line" x1="0%" x2="100%">${colors.map((color, i) => `<stop offset="${i * 25}%" stop-color="${color}"/>`).join('')}</linearGradient><linearGradient id="review-area" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${accent}" stop-opacity=".18"/><stop offset="100%" stop-color="${accent}" stop-opacity="0"/></linearGradient></defs><g stroke="${ink}" opacity=".2"><path d="M50 36H925M50 128H925M50 220H925"/><path d="M50 22V220H935"/></g><path d="${path}L925 220H50Z" fill="url(#review-area)"/><path d="M50 36C68 151 140 202 925 214" stroke="${ink}" stroke-width="2" stroke-dasharray="5 5"/><path d="${path}" stroke="url(#review-line)" stroke-width="3" stroke-linejoin="round"/>${pointMarks}<g fill="${ink}" font-size="12" font-family="sans-serif">${ticks}<text x="50" y="15">记忆保持（示意）</text></g></svg>`
})
function escapeXml(value) { return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char]) }
function reviewDotColors(accent) {
	const colors = { indigo: ['#6b57ff', '#9956c6', '#cf477c', '#e86b4a'], moss: ['#198754', '#269b80', '#26bdb1', '#79c68b'], coral: ['#c2185b', '#e0457b', '#ed7866', '#e4ae28'], amber: ['#b45309', '#d97706', '#df9b29', '#e5c052'] }
	const base = colors[activePaletteId.value] || colors.indigo
	return [base[0], base[1], accent, base[2], base[3]]
}
const curveImage = computed(() => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(curve.value))
function dueLabel(time) {
	const date = new Date(time), label = `${date.getMonth() + 1}月${date.getDate()}日 ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
	return time <= reviewState.now ? '已到期 · ' + label : label
}
function readNote(id) { uni.navigateTo({ url: '/pages/detail/detail?id=' + encodeURIComponent(id) }) }
let focusRun = 0, disposed = false
onBeforeUnmount(() => { disposed = true; focusRun++ })
async function focusRequested() {
	if (!props.active || !reviewState.focusRequested) return
	const request = reviewState.focusRequest, run = ++focusRun
	const current = () => !disposed && props.active && reviewState.focusRequested && request === reviewState.focusRequest && run === focusRun
	// #ifdef H5
	const located = await scrollToReviewPanel({ element: () => panel.value?.$el || panel.value, current, tick: nextTick, scroll: options => uni.pageScrollTo(options), clock: window })
	if (located && current()) reviewState.focusRequested = false
	// #endif
	// #ifndef H5
	await nextTick()
	if (current()) uni.pageScrollTo({ selector: '#spaced-review', duration: 250, success: () => { if (current()) reviewState.focusRequested = false } })
	// #endif
}
watch(() => [props.active, reviewState.focusRequested, reviewState.focusRequest], () => { if (props.active) refreshReviews(); focusRequested() })
onMounted(() => { ensureReviewsLoaded(); focusRequested() })
</script>

<style scoped>
.review-panel{position:relative;z-index:1;margin:0;padding:24px;background:var(--stack-canvas,var(--home-canvas,var(--card)));color:var(--ink);scroll-margin-top:96px}
.review-dot-hint{display:block;margin-top:10px;color:var(--muted);font-size:11px;line-height:18px}
.review-head,.review-list-head,.review-item,.review-actions{display:flex;align-items:center;justify-content:space-between;gap:16px}
.review-kicker{display:block;font:500 10px/16px var(--font-mono);letter-spacing:.1em;color:var(--muted)}
.review-title{display:block;margin-top:5px;font-size:var(--type-h5-size);font-weight:500;line-height:1.5}
.review-count{font-size:12px;color:var(--blue);white-space:nowrap}
.review-legend{display:flex;gap:18px;flex-wrap:wrap;margin-top:22px;font-size:11px;color:var(--muted)}
.legend-forget::before,.legend-review::before{content:'';display:inline-block;vertical-align:middle;width:18px;margin-right:6px;border-top:2px dashed var(--muted)}
.legend-review::before{border-top:2px solid var(--blue)}
.review-curve{width:100%;margin-top:16px}.review-curve :deep(svg){display:block;width:100%;height:auto}.review-curve-image{width:100%;margin-top:16px}
.review-schedule{display:flex;flex-wrap:wrap;gap:4px 16px;margin-top:12px;font-size:11px;line-height:20px;color:var(--muted)}
.review-list-head{flex-wrap:wrap;margin-top:22px;padding-top:18px;border-top:1px solid var(--line);font-size:12px;color:var(--muted)}
.review-panel button{margin:0;padding:6px 10px;border:1px solid var(--line-strong);border-radius:8px;background:transparent;color:var(--ink);font-size:12px;line-height:20px;white-space:nowrap}.review-panel button::after{border:0}
.review-list{max-height:330px;margin-top:12px}.review-item{padding:14px 0;border-bottom:1px solid var(--line)}
.review-item.is-focused{padding-inline:12px;border-radius:10px;outline:1px solid var(--blue-line);outline-offset:-1px;background:var(--blue-wash)}
.review-copy{min-width:0}.review-note-title{display:block;font-size:14px;line-height:22px;overflow-wrap:anywhere}.review-time{display:block;margin-top:4px;font-size:11px;color:var(--muted);line-height:18px}.is-due .review-time{color:var(--blue)}
.review-actions{flex-shrink:0;gap:8px}.review-panel .review-complete{color:var(--blue);background:var(--blue-wash);border-color:var(--blue-line)}
.review-empty{display:block;padding:24px 0;font-size:13px;line-height:22px;color:var(--muted)}.review-footnote{display:block;margin-top:16px;font-size:11px;line-height:18px;color:var(--muted)}
@media(max-width:640px){.review-panel{padding:18px}.review-head{align-items:flex-start;flex-wrap:wrap;gap:8px}.review-item{align-items:flex-start;flex-direction:column;gap:10px}.review-actions{align-self:flex-end}.review-curve{overflow-x:auto}.review-curve :deep(svg){min-width:560px}}
</style>
