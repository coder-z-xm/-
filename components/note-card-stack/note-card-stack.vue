<template>
	<view ref="root" class="recent-card-view" :class="{ 'is-empty': !notes.length, 'is-expanded': expanded, 'has-selection': Boolean(selected), 'is-light':!isDark }">
		<view class="card-view-tools"><text>卡片概览 · {{ cardNotes.length }} 条{{ notes.length > 64 ? '（最多 64 条）' : '' }}</text><view class="card-view-actions"><button v-if="failed" @click="retry">重试卡片</button><button v-if="notes.length" @click="toggleExpanded">{{ expanded ? '收起概览' : '展开卡片' }}</button><button v-if="expanded" :disabled="!selected" @click="$emit('locate', selected.id)">在列表中定位</button></view></view>
		<view v-if="expanded && !selected" class="card-overview-stats"><text>{{counts.weekly}} {{counts.weekly===1?'note written':'notes written'}} in the past week</text><text>{{counts.yesterday}} {{counts.yesterday===1?'note written':'notes written'}} yesterday</text></view>
		<!-- #ifdef H5 -->
		<view class="card-stack-window"><view ref="stage" class="card-stack-stage"><text v-if="!notes.length" class="card-stack-empty">写下第一条笔记，让想法进入卡片。</text><text v-else-if="failed" class="card-stack-empty">当前设备可继续使用下方的笔记列表。</text></view><button v-if="notes.length && !expanded && !failed" class="card-preview-open" aria-label="展开最近笔记卡片全貌" @click="toggleExpanded"><text>点击展开卡片全貌 ↗</text></button></view>
		<!-- #endif -->
		<!-- #ifndef H5 -->
		<scroll-view scroll-x class="native-card-track"><view class="native-card-row"><view v-for="note in cardNotes" :key="note.id" class="native-note-card" :class="{ 'is-selected': modelValue === note.id }" @click="$emit('update:modelValue', note.id)"><text>{{ note.category }} · {{ note.date }}</text><text>{{ note.title }}</text><text>{{ note.preview }}</text></view></view></scroll-view>
		<!-- #endif -->
		<view v-if="expanded" class="card-stack-extras"><slot /></view>
	</view>
</template>
<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { createNoteCardFrame, noteCardWindow } from '../../src/core/noteCardFrame.js'
import { noteCardStats } from '../../src/core/noteCardStats.js'
import { notePreviewText } from '../../src/core/noteDocument.js'
import { formatUpdatedAt } from '../../src/core/format.js'
import { isDark } from '../../src/theme.js'
import { paletteClass } from '../../src/core/palette.js'
const props = defineProps({ notes: { type: Array, default: () => [] }, modelValue: { type: String, default: '' }, active: { type: Boolean, default: true } })
const emit = defineEmits(['update:modelValue', 'locate', 'open'])
const root = ref(null), stage = ref(null), ready = ref(false), failed = ref(false)
const focusedId = ref('')
const expanded = ref(false)
const cardNotes = computed(() => noteCardWindow(props.notes, focusedId.value).map(note => ({ id: note.id, title: note.title || '未命名笔记', category: note.category || '未分类', author: note.author || '', preview: notePreviewText(note, 600), date: formatUpdatedAt(note.updatedAt) })))
const selected = computed(() => cardNotes.value.find(note => note.id === props.modelValue))
const counts = computed(() => noteCardStats(props.notes))
let frame
function readTheme() {
	const defaults = { background: isDark.value ? '#000000' : '#ffffff', card: isDark.value ? '#000000' : '#e5e4df', ink: isDark.value ? '#ffffff' : '#000000', muted: '#888888', border: '#888888', accent: '#087cfa', a:'#10583e', b:'#229c7b', c:'#63d6a6' }
	// #ifdef H5
	const node = root.value?.$el || root.value
	const style = window.getComputedStyle(node), canvas = document.createElement('canvas'); canvas.width = canvas.height = 1
	const ctx = canvas.getContext('2d')
	if (!ctx) return defaults
	const variables = { background:'--stack-canvas', ink:'--ink', muted:'--muted', border:'--home-frame-line', accent:'--blue', a:'--hero-bands-a', b:'--hero-bands-b', c:'--hero-bands-c' }
	for (const [key, variable] of Object.entries(variables)) { ctx.clearRect(0,0,1,1); ctx.fillStyle=defaults.background; ctx.fillRect(0,0,1,1); ctx.fillStyle=style.getPropertyValue(variable).trim() || defaults[key]; ctx.fillRect(0,0,1,1); const pixel=ctx.getImageData(0,0,1,1).data; defaults[key]='#'+[...pixel.slice(0,3)].map(n=>n.toString(16).padStart(2,'0')).join('') }
	// #endif
	// Mode contrast must not be sampled midway through a skin color transition.
	defaults.background=isDark.value?'#000000':'#ffffff'
	defaults.card=isDark.value?'#000000':'#e5e4df'
	defaults.ink=isDark.value?'#f5f1f8':'#19191c'
	return defaults
}
function retry() { failed.value=false; frame?.retry() }
function toggleExpanded() { expanded.value=!expanded.value; if(!expanded.value)frame?.putBack() }
function expand() { expanded.value = true }
async function select(id) { expanded.value=true; focusedId.value = id; emit('update:modelValue', id); await nextTick(); if (props.modelValue === id) frame?.select(id) }
defineExpose({ select, expand })
onMounted(() => {
	// #ifdef H5
	frame = createNoteCardFrame(stage.value?.$el || stage.value, { notes: cardNotes.value, theme: readTheme(), stats: counts.value, getStats: () => noteCardStats(props.notes), active: props.active, onReady: value => { ready.value=value }, onSelect: id => emit('update:modelValue', id), onLocate: id => emit('locate', id), onError: () => { failed.value=true } })
	if (props.modelValue) { expanded.value=true; frame.select(props.modelValue) }
	// #endif
})
watch(() => JSON.stringify(cardNotes.value), () => { failed.value=false; frame?.setNotes(cardNotes.value) })
watch(() => props.modelValue, async id => { if (id) { expanded.value=true; focusedId.value = id; await nextTick(); if (props.modelValue === id) frame?.select(id) } else frame?.putBack() })
watch(() => props.active, value => frame?.setActive(value))
watch(expanded, value => frame?.setExpanded(value))
watch(counts, value => frame?.setStats(value))
watch([isDark, paletteClass], async () => { await nextTick(); frame?.setTheme(readTheme()) })
onBeforeUnmount(() => frame?.destroy())
</script>
<style scoped>
.recent-card-view { --stack-canvas:var(--home-canvas);position: relative; isolation: isolate; margin-bottom: 24px; overflow: clip; border: 1px solid var(--home-frame-line); border-radius: var(--home-frame-radius); background: var(--stack-canvas); }
.recent-card-view.is-light{--stack-canvas:#ffffff}
.recent-card-view:not(.is-expanded){padding-bottom:10px}
.card-view-tools { position: relative; z-index: 1; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; padding: 16px 20px; font-size: 12px; color: var(--muted); border-bottom: 1px solid var(--line); }
.card-view-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.card-view-actions button { margin: 0; min-height: 34px; padding: 7px 12px; font: inherit; line-height: 18px; color: var(--ink); background: var(--stack-canvas); border: 1px solid var(--line-strong); border-radius: 999px; }
.card-view-actions button::after { border: 0; }
.card-view-actions button[disabled] { opacity: .35; }
.card-stack-window { position: relative; height: 225px; overflow: hidden; transition: height .3s ease; }
.card-stack-extras { border-top: 1px solid var(--line); }
.card-stack-stage { position: absolute; top: -80px; left: 0; width: 100%; height: 580px; }
.recent-card-view:not(.is-expanded):not(.is-empty) .card-stack-window{height:288px}
.recent-card-view:not(.is-expanded):not(.is-empty) .card-stack-stage{top:-72px}
.is-expanded.has-selection .card-stack-stage { top: 0; }
/* 只收紧可见窗口，画布仍保留原高度，避免改变卡片透视与操作区位置。 */
.is-expanded.has-selection .card-stack-window { height: 460px; }
.is-empty .card-stack-window, .is-empty .card-stack-stage { height: 160px; }
.is-empty .card-stack-stage{top:0}
.card-preview-open { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; padding: 0; border: 0; background: transparent; color: var(--ink); cursor: pointer; }
.card-preview-open::after { border: 0; }
.card-preview-open text { position: absolute; left: 50%; bottom: 12px; transform: translateX(-50%); padding: 6px 14px; border: 1px solid var(--line-strong); border-radius: 999px; background: var(--home-canvas); font-size: 12px; white-space: nowrap; }
.card-preview-open:focus-visible { outline: 2px solid var(--blue); outline-offset: -4px; }
.card-stack-stage :deep(.note-card-frame) { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; display: block; }
.card-stack-empty { position: absolute; inset: 0; display: flex; justify-content: center; align-items: center; padding: 24px; color: var(--muted); font-size: 13px; }
.native-card-row { display: flex; gap: 16px; padding: 20px; }
.native-note-card { flex: 0 0 260px; padding: 20px; border: 1px solid var(--line-strong); border-radius: 14px; background: var(--home-canvas); white-space: normal; }
.native-note-card > text { display: block; font-size: 12px; line-height: 1.6; color: var(--muted); }
.native-note-card > text:nth-child(2) { font-size: 20px; margin: 16px 0; color: var(--ink); }
.native-note-card.is-selected { border-color: var(--blue); }
@media (max-width: 600px) { .card-stack-stage { height: 480px; } .card-stack-stage{top:-100px}.is-expanded.has-selection .card-stack-stage{top:0}.card-stack-window { height: 190px; } .card-view-tools { padding: 12px; } .card-view-actions button { padding: 7px 10px; } }
@media(max-width:600px){.recent-card-view:not(.is-expanded):not(.is-empty) .card-stack-window{height:246px}.recent-card-view:not(.is-expanded):not(.is-empty) .card-stack-stage{top:-83px}}
@media (prefers-reduced-motion: reduce) { .card-stack-window { transition: none; } }
@font-face{font-family:StackStatsPixel;src:url('/static/note-card-stack/GeistPixel-Square.woff2') format('woff2');font-weight:400;font-display:swap}
.card-overview-stats{display:flex;flex-direction:column;gap:5px;padding:16px 24px 0;font:400 16px/23px StackStatsPixel,monospace;color:var(--ink)}.card-overview-stats text+text{color:var(--muted)}
@media(max-width:600px){.card-overview-stats{font-size:13px;line-height:19px;padding:12px 16px 0}}
</style>
