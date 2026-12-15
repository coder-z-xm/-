<template>
	<view class="day-journal" :aria-label="date + ' 的心情与日记'" @mousedown.stop @touchstart.stop @keydown.left.stop @keydown.right.stop>
		<view class="journal-mood"><text class="journal-label" lang="en">MOOD</text><view class="mood-options"><button v-for="item in quickMoods" :key="item.id" class="mood-option" :class="{ 'is-selected': mood === item.id }" :aria-label="item.label" :aria-pressed="String(mood === item.id)" :title="item.label" @click="chooseMood(item.id)"><view v-if="mood === item.id" class="mood-pixel mood-tint" :style="{ maskImage: 'url(/static/moods/' + item.id + '.png)', WebkitMaskImage: 'url(/static/moods/' + item.id + '.png)' }"></view><image v-else class="mood-pixel" :src="'/static/moods/' + item.id + (isDark ? '-light' : '') + '.png'" mode="aspectFit" /></button><button class="mood-option mood-more" :aria-expanded="String(paletteOpen)" :title="'全部 ' + MOODS.length + ' 个表情'" @click="paletteOpen = !paletteOpen">▦</button></view></view>
		<view class="journal-diary"><view class="journal-label-row"><text class="journal-label" lang="en">DIARY</text><text v-if="failed" class="journal-error">尚未保存</text></view><textarea class="journal-input" :value="diary" :maxlength="500" :aria-label="date + ' 的日记备注'" placeholder="给这一天留几句话…" @input="changeDiary($event.detail.value)" @blur="flush" /></view>
		<view v-if="paletteOpen" class="mood-palette"><view class="mood-palette-head"><text>选择心情 · {{ MOODS.length }}</text><button @click="paletteOpen=false" aria-label="关闭表情选择">×</button></view><scroll-view scroll-y class="mood-palette-scroll"><view class="mood-grid"><button v-for="item in MOODS" :key="item.id" class="mood-option" :class="{ 'is-selected':mood===item.id }" :title="item.emoji + ' ' + item.label" :aria-label="item.label" @click="chooseMood(item.id)"><view v-if="mood===item.id" class="mood-pixel mood-tint" :style="{maskImage:'url(/static/moods/'+item.id+'.png)',WebkitMaskImage:'url(/static/moods/'+item.id+'.png)'}"></view><image v-else class="mood-pixel" :src="'/static/moods/'+item.id+(isDark?'-light':'')+'.png'" mode="aspectFit" /></button></view></scroll-view></view>
	</view>
</template>
<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { onHide } from '@dcloudio/uni-app'
import { user } from '../../src/core/userStore.js'
import { isDark } from '../../src/theme.js'
import { MOODS, readDayJournal, saveDayJournal } from '../../src/core/dayJournal.js'
const props = defineProps({ date: { type: String, required: true } })
const scope = computed(() => user.cloud && user.loggedIn && user.id ? user.id : 'local')
const mood = ref(''), diary = ref(''), failed = ref(false)
const paletteOpen = ref(false)
const quickMoods = computed(() => { const items=MOODS.slice(0,5), selected=MOODS.find(item=>item.id===mood.value); if(selected&&!items.some(item=>item.id===selected.id))items[4]=selected; return items })
let pending = null, timer = 0
function load() {
	const result = readDayJournal(scope.value, uni), entry = result.entries[props.date] || {}
	mood.value = entry.mood || ''; diary.value = entry.diary || ''; failed.value = !result.ok
}
function flush() {
	clearTimeout(timer)
	if (!pending) return
	const record = pending
	const result = saveDayJournal(record.scope, record.date, record.value, uni)
	failed.value = !result.ok
	if (result.ok) pending = null
}
function queue() { pending = { scope: scope.value, date: props.date, value: { mood: mood.value, diary: diary.value } }; clearTimeout(timer); timer = setTimeout(flush, 350) }
function chooseMood(id) { mood.value = mood.value === id ? '' : id; paletteOpen.value=false; queue(); flush() }
function changeDiary(value) { diary.value = String(value).slice(0, 500); queue() }
watch([scope, () => props.date], () => { flush(); pending = null; load() })
onMounted(() => {
	load()
	// #ifdef H5
	window.addEventListener('pagehide', flush)
	// #endif
})
onHide(flush)
onBeforeUnmount(() => {
	flush(); clearTimeout(timer)
	// #ifdef H5
	window.removeEventListener('pagehide', flush)
	// #endif
})
</script>
<style scoped>
@font-face { font-family: DayJournalPixel; src: url('/static/note-card-stack/GeistPixel-Square.woff2') format('woff2'); font-display: swap; }
.day-journal { position: relative; display: grid; grid-template-columns: 204px minmax(0, 1fr); gap: 20px; min-width: 0; white-space: normal; color: var(--ink); }
.journal-label { display: block; font: 400 18px/24px DayJournalPixel, monospace; }
.journal-label-row { display: flex; align-items: baseline; justify-content: space-between; gap: 6px; }
.mood-options { display: flex; gap: 4px; margin-top: 6px; }
.mood-option { display: flex; justify-content: center; align-items: center; width: 30px; height: 32px; padding: 3px; margin: 0; background: transparent; border: 1px solid transparent; border-radius: 5px; opacity: .55; }
.mood-option::after { border: 0; }
.mood-option.is-selected { border-color: var(--blue); background: var(--blue-wash); opacity: 1; }
.mood-option:hover, .mood-option:focus-visible { opacity: 1; }
.mood-pixel { display: block; width: 24px; height: 24px; image-rendering: pixelated; }
.mood-tint { background: var(--blue); mask-size: contain; -webkit-mask-size: contain; mask-repeat: no-repeat; -webkit-mask-repeat: no-repeat; }
.mood-more { font-size: 20px; color: var(--ink); }
.mood-palette { position: absolute; left: 0; bottom: 0; z-index: 12; box-sizing: border-box; width: 100%; padding: 10px; background: var(--home-canvas); border: 1px solid var(--line-strong); border-radius: 12px; box-shadow: 0 6px 24px #0005; }
.mood-palette-head { display: flex; align-items: center; justify-content: space-between; padding-bottom: 6px; color: var(--muted); font-size: 12px; line-height: 20px; }
.mood-palette-head button { width: 28px; height: 28px; padding: 0; margin: 0; color: var(--ink); background: transparent; border: 0; line-height: 28px; }
.mood-palette-scroll { height: 180px; }
.mood-grid { display: grid; grid-template-columns: repeat(auto-fit,minmax(30px,1fr)); gap: 6px; }
.journal-input { box-sizing: border-box; width: 100%; height: 48px; margin-top: 4px; padding: 4px 0; border: 0; border-bottom: 1px solid var(--line-strong); background: transparent; color: var(--ink); font: 13px/20px var(--font-body); }
.journal-error { font-size: 11px; line-height: 16px; color: var(--danger, #e85373); }
@media (max-width: 639px) { .day-journal { grid-template-columns: 204px minmax(0,1fr); gap: 12px; } }
@media (max-width: 480px) { .day-journal { grid-template-columns: 1fr; gap: 6px; } .journal-mood { display: flex; gap: 12px; align-items: center; } .mood-options { margin-top: 0; } .journal-diary { display: grid; grid-template-columns: 50px minmax(0,1fr); align-items: start; gap: 12px; } .journal-input { height: 40px; margin-top: 0; } }
</style>
