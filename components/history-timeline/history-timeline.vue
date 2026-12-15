<template>
	<view class="section history-section">
		<view class="section-head"><view class="section-title-wrap"><text class="eyebrow" lang="en">Retrospect</text><text class="section-title">回溯</text><text class="heading-english" lang="en">Every day leaves a trace.</text></view><text class="history-caption">按笔记最近修改日期回看</text></view>
		<view v-if="groups.length" ref="historyWindow" class="history-window" :class="{'gestures-active':gestureActive}" :style="{'--timeline-height':timelineHeight+'px','--day':dayWidth+'px'}" tabindex="0" role="region" aria-label="笔记回溯，点击后启用触控板手势，Escape 退出" @click="gestureActive=true" @keydown.esc="gestureActive=false" @keydown.enter.self="gestureActive=true" @keydown.left.prevent="select(active - 1)" @keydown.right.prevent="select(active + 1)">
			<view class="history-controls"><button :disabled="active <= 0" @click="select(active - 1)">← 较新</button><text aria-live="polite">{{ groups[active]?.key }} · {{ active + 1 }} / {{ groups.length }}</text><button :disabled="active >= groups.length - 1" @click="select(active + 1)">较早 →</button></view>
			<view class="history-zoom-tools"><button aria-label="缩小时间轴" @click="zoomTimeline(timelineZoom / 1.2)">−</button><text>{{Math.round(timelineZoom*100)}}%</text><button aria-label="放大时间轴" @click="zoomTimeline(timelineZoom * 1.2)">＋</button><text>{{gestureActive?'已激活 · 左右移动 · 上下调高度 · 捏合缩放 · Esc 退出':'点击时间轴，激活触控板手势'}}</text></view>
			<view class="history-ruler-window">
				<scroll-view ref="rail" class="history-rail" scroll-x :scroll-left="scrollLeft" :scroll-with-animation="animate" :show-scrollbar="false" @scroll="onScroll" @touchstart="animate = false" @wheel="animate = false" @mousedown="startMouse" @mousemove="moveMouse" @mouseup="endMouse" @mouseleave="endMouse">
					<view class="history-track">
						<view v-for="(group, index) in groups" :key="group.key" class="history-day" :class="{ 'is-active': active === index }">
							<button class="history-date" :aria-label="group.key + '，' + group.notes.length + ' 条笔记'" :aria-pressed="String(active === index)" @click="select(index)"><text>{{ timelineDateLabel(group.key) }}</text></button>
							<scroll-view class="history-stickers" :scroll-y="active === index" :show-scrollbar="false">
								<view v-if="active === index" class="history-icon-area" :style="{ height: Math.max(200, Math.ceil(group.notes.length / iconColumns) * 82) + 'px', width:iconColumns*88+'px' }">
									<button v-for="(note, noteIndex) in group.notes" :key="note.id" class="history-note" :style="timelineIconStyle(noteIndex,iconColumns)" :aria-label="note.title || '未命名笔记'" :title="note.title || '未命名笔记'" @click="active === index ? openNote(note.id) : select(index)">
										<view class="history-note-mark" :class="'mark-' + noteIndex % 3" aria-hidden="true"><view></view><view></view><view></view></view><text>{{ note.title || '未命名笔记' }}</text>
									</button>
								</view>
								<button v-else class="history-day-summary" :aria-label="group.key+'，'+group.notes.length+'篇笔记，点击展开'" @click="select(index)"><view class="history-summary-icons"><view v-for="(note,n) in group.notes.slice(0,3)" :key="note.id" class="history-note-mark" :class="'mark-'+n%3"><view></view><view></view><view></view></view></view><text>{{group.notes.length}} 篇笔记</text></button>
							</scroll-view>
						</view>
						<view class="history-end-gap" :style="{ width: endGap + 'px' }" aria-hidden="true"></view>
					</view>
				</scroll-view>
				<view class="history-lens" :style="{ transform: 'translateX(' + lens.x + 'px)' }" aria-hidden="true"><view v-for="(bar, index) in lens.bars" :key="index" :style="{ transform: 'scaleY(' + bar.scale + ')', '--tick-ink': bar.ink + '%' }"></view></view>
				<day-journal v-if="groups[active]" :key="groups[active].key" :date="groups[active].key" class="history-journal" />
			</view>
		</view>
		<view v-else class="history-empty">写下第一条笔记，让今天成为起点。</view>
	</view>
</template>
<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { noteTimelineGroups } from '../../src/core/noteTimeline.js'
import { timelineLens, timelineDateLabel, timelineIconStyle, bindTimelineGestures } from '../../src/core/timelineRail.js'
import DayJournal from '../day-journal/day-journal.vue'
const props = defineProps({ notes: { type: Array, default: () => [] } })
const groups = computed(() => noteTimelineGroups(props.notes))
const active = ref(0), scrollLeft = ref(0), animate = ref(true), rail = ref(null), currentScroll = ref(0), endGap = ref(0)
const lens = computed(() => timelineLens(currentScroll.value))
const historyWindow = ref(null), timelineHeight = ref(294), gestureActive=ref(false)
const baseDay=ref(518),timelineZoom=ref(1),dayWidth=computed(()=>Math.round(baseDay.value*timelineZoom.value)),iconColumns=computed(()=>Math.max(1,Math.min(3,Math.floor((dayWidth.value-32)/88))))
let stopGestures, gestureUntil = 0
watch(() => Boolean(groups.value.length), async value => { stopGestures?.(); stopGestures=undefined; await nextTick(); if(value)connectResize() })
function zoomTimeline(value,clientX){
	clearTimeout(snapTimer); gestureUntil=Date.now()+400
	const node=rail.value?.$el||rail.value,rect=node?.getBoundingClientRect?.(),local=Number.isFinite(clientX)&&rect?clientX-rect.left:(rect?.width||600)/2
	const anchor=(currentScroll.value+local)/step;timelineZoom.value=Math.max(.65,Math.min(2.5,value));step=dayWidth.value
	animate.value=false;currentScroll.value=scrollLeft.value=Math.max(0,Math.min((groups.value.length-1)*step,anchor*step-local));nextTick(measure)
}
function connectResize() {
	// #ifdef H5
	const host=historyWindow.value?.$el||historyWindow.value
	if(host&&!stopGestures) {
		stopGestures=bindTimelineGestures(host,{isActive:()=>gestureActive.value,getZoom:()=>timelineZoom.value,getHeight:()=>timelineHeight.value,zoom:zoomTimeline,resize:value=>{timelineHeight.value=Math.round(value);gestureUntil=Date.now()+400},pan:delta=>{
			clearTimeout(snapTimer);gestureUntil=Date.now()+400;measure(); animate.value=false
			scrollLeft.value=Math.max(0,Math.min((groups.value.length-1)*step,currentScroll.value+delta))
			currentScroll.value=scrollLeft.value; active.value=Math.round(currentScroll.value/step)
		},settle:()=>{gestureUntil=Date.now()+200}})
	}
	// #endif
}
let step = 518, mouse = null, suppressUntil = 0, snapTimer = 0
function measure() {
	if (typeof uni !== 'undefined') { try { const info = uni.getWindowInfo ? uni.getWindowInfo() : uni.getSystemInfoSync(); step = info.windowWidth <= 639 ? 315 : 518; endGap.value = Math.max(0, info.windowWidth - 48 - step - (info.windowWidth <= 639 ? 36 : 42)) } catch { /* H5 DOM measurement remains available. */ } }
	// #ifdef H5
	const node = rail.value?.$el || rail.value, day = node?.querySelector('.history-day')
	if (day) { baseDay.value=window.innerWidth<=639?315:518;step = dayWidth.value; endGap.value = Math.max(0, node.getBoundingClientRect().width - step - (window.innerWidth <= 639 ? 36 : 42)) }
	// #endif
}
function select(index) { if (!groups.value.length) return; clearTimeout(snapTimer); measure(); active.value = Math.max(0, Math.min(groups.value.length - 1, index)); const target = active.value * step; scrollLeft.value = currentScroll.value; nextTick(() => { animate.value = true; scrollLeft.value = target }) }
function onScroll(event) { currentScroll.value = Number(event.detail?.scrollLeft) || 0; active.value = Math.max(0, Math.min(groups.value.length - 1, Math.round(currentScroll.value / step))); clearTimeout(snapTimer); if (!animate.value && !mouse && Date.now()>gestureUntil) snapTimer = setTimeout(() => select(active.value), 240) }
function startMouse(event) { if (event.button !== 0 || event.target?.closest?.('button')) return; measure(); animate.value = false; mouse = { x: event.clientX, scroll: currentScroll.value, moved: false }; event.preventDefault?.() }
function moveMouse(event) { if (!mouse) return; const dx = event.clientX - mouse.x; if (Math.abs(dx) > 6) mouse.moved = true; scrollLeft.value = Math.max(0, mouse.scroll - dx) }
function endMouse() { if (!mouse) return; if (mouse.moved) { suppressUntil = Date.now() + 350; select(active.value) } mouse = null }
function openNote(id) { if (Date.now() < suppressUntil) return; uni.navigateTo({ url: '/pages/detail/detail?id=' + encodeURIComponent(id) }) }
function resize() { measure(); scrollLeft.value = active.value * step }
function leaveGestures(event){const host=historyWindow.value?.$el||historyWindow.value;if(!host?.contains?.(event.target))gestureActive.value=false}
watch(groups, () => { active.value = 0; scrollLeft.value = currentScroll.value = 0; nextTick(measure) })
onMounted(() => {
	nextTick(() => { measure();connectResize() })
	// #ifdef H5
	window.addEventListener('resize', resize, { passive: true })
	window.addEventListener('pointerdown',leaveGestures,{passive:true})
	// #endif
})
onBeforeUnmount(() => {
	clearTimeout(snapTimer)
	stopGestures?.()
	// #ifdef H5
	window.removeEventListener('resize', resize)
	window.removeEventListener('pointerdown',leaveGestures)
	// #endif
})
</script>
<style scoped>
@font-face { font-family: HistoryRailPixel; src: url('/static/note-card-stack/GeistPixel-Square.woff2') format('woff2'); font-weight: 400; font-display: swap; }
.history-section { position: relative; margin-top: 64px; }
.section-head { display: flex; align-items: end; justify-content: space-between; gap: 24px; margin-bottom: 24px; }
.section-title-wrap { display: flex; flex-direction: column; gap: 12px; }
.section-title { font-family: var(--font-display); font-size: var(--type-h3-size); line-height: var(--type-h3-line); font-weight: var(--type-h3-weight); }
.history-caption { color: var(--muted); font-size: 12px; line-height: 1.5; }
.history-window { --rail: 56px; --bar-step: 7px; --day: 518px; --rail-inset: 42px; --ruler-ink: color-mix(in srgb, var(--ink) 55%, var(--home-canvas)); overflow: hidden; border: 1px solid var(--line-strong); border-radius: 22px; background: var(--home-canvas, #fff); }
.history-controls { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 20px; font-size: 12px; color: var(--muted); }
.history-controls button { margin: 0; padding: 7px 12px; background: transparent; border: 1px solid var(--line); border-radius: 30px; color: var(--ink); line-height: 1.5; font-size: 12px; }
.history-controls button[disabled] { opacity: .35; }
.history-controls button::after, .history-date::after, .history-note::after { border: 0; }
.history-zoom-tools{display:flex;align-items:center;gap:10px;padding:0 20px 10px;color:var(--muted);font-size:11px;line-height:20px}
.history-zoom-tools button{margin:0;padding:0 7px;min-height:24px;border:1px solid var(--line);border-radius:999px;background:transparent;color:var(--ink);font-size:13px;line-height:22px}
.history-zoom-tools button::after{border:0}
.history-window.gestures-active{border-color:var(--blue-line)}
.history-ruler-window { position: relative; padding-top: 12px; }
.history-rail { width: 100%; height: var(--timeline-height, 294px); white-space: nowrap; cursor: grab; touch-action: pan-y; }
.history-window, .history-rail, .history-rail :deep(.uni-scroll-view) { overscroll-behavior-x: none; }
.history-track { display: flex; position: relative; width: max-content; padding-left: var(--rail-inset); }
.history-track::before { content: ''; position: absolute; top: calc(var(--rail) - 4px); left: 0; width: var(--rail-inset); height: 8px; background: repeating-linear-gradient(90deg, var(--ruler-ink) 0 1px, transparent 1px var(--bar-step)); }
.history-end-gap { flex: 0 0 auto; }
.history-day { position: relative; box-sizing: border-box; flex: 0 0 var(--day); width: var(--day); height: calc(var(--timeline-height, 294px) - 14px); padding-right: 32px; background: repeating-linear-gradient(90deg, var(--ruler-ink) 0 1px, transparent 1px var(--bar-step)) 0 calc(var(--rail) - 4px) / 100% 8px no-repeat; }
.history-day::before { content: ''; position: absolute; top: calc(var(--rail) - 8px); left: 0; height: 16px; width: 1px; background: var(--ink); }
.history-date { display: block; width: 100%; margin: 0; padding: 0 0 24px; text-align: left; color: var(--muted); background: none; border: 0; border-radius: 0; font: 400 28px/32px HistoryRailPixel, monospace; white-space: nowrap; }
.history-day.is-active .history-date { color: var(--ink); }
.history-stickers { height: calc(var(--timeline-height, 294px) - 194px); margin-top: 24px; opacity: .45; transition: opacity .3s ease-out; }
.history-journal { position: absolute; left: var(--rail-inset); bottom: 12px; width: calc(100% - var(--rail-inset) * 2); max-width: 560px; }
.history-day.is-active .history-stickers, .history-day:hover .history-stickers, .history-day:focus-within .history-stickers { opacity: 1; }
.history-icon-area { position: relative; width: 300px; }
.history-note { position: absolute; top: 0; left: 0; width: 76px; height: 76px; min-height: 0; padding: 0; margin: 0; border: 0; border-radius: 0; background: none; color: var(--ink); transform: translate(calc(var(--pile-x) - 38px), calc(var(--pile-y) - 38px)) rotate(var(--lean)) scale(.5); transition: transform .5s cubic-bezier(.22,1,.36,1); transform-origin: center; }
.history-day.is-active .history-note { transform: translate(calc(var(--apart-x) - 38px), calc(var(--apart-y) - 38px)) rotate(var(--lean)); }
.history-day.is-active .history-note:hover { transform: translate(calc(var(--apart-x) - 38px), calc(var(--apart-y) - 38px)) rotate(0deg) scale(1.08); }
.history-note > text { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: 12px/20px var(--font-body); }
.history-note-mark { position: relative; width: 48px; height: 50px; margin: 0 auto 4px; }
.history-note-mark > view { position: absolute; width: 31px; height: 31px; border-radius: 8px; background: var(--hero-bands-a); }
.history-note-mark > view:nth-child(2) { left: 10px; top: 7px; background: var(--hero-bands-b); }
.history-note-mark > view:nth-child(3) { width: 23px; height: 23px; left: 24px; top: 23px; background: var(--hero-bands-c); }
.history-note-mark.mark-1 > view { border-radius: 50%; }
.history-note-mark.mark-2 > view { border-radius: 3px 14px 3px 14px; }
.history-day-summary { display:flex;flex-direction:column;align-items:flex-start;gap:10px;margin:0;padding:4px 0;background:transparent;color:var(--muted);border:0;font-size:12px;line-height:20px; }
.history-day-summary::after { border:0; }
.history-summary-icons { display:flex;gap:16px; }
.history-summary-icons .history-note-mark { margin:0;transform:scale(.8);transform-origin:left center; }
.history-lens { position: absolute; top: calc(12px + var(--rail) - 11px); left: calc(var(--rail-inset) - var(--bar-step) * 5); display: flex; align-items: center; gap: 6px; height: 22px; pointer-events: none; background: var(--home-canvas); }
.history-lens > view { width: 1px; height: 22px; transform-origin: center; background: color-mix(in oklab, var(--ink) var(--tick-ink, 0%), var(--ruler-ink)); }
.history-empty { padding: 28px; border: 1px solid var(--line); border-radius: 16px; color: var(--muted); }
@media (max-width: 639px) { .history-window { --day: 315px; --rail-inset: 36px; } .section-head { align-items: start; flex-direction: column; } }
@media (prefers-reduced-motion: reduce) { .history-note, .history-stickers { transition: none; } }
</style>
