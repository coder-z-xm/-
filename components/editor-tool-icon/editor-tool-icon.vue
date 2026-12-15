<template>
	<view class="editor-tool-icon" aria-hidden="true">
		<!-- #ifdef H5 -->
		<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path v-for="(path, index) in paths" :key="index" :d="path" /></svg>
		<!-- #endif -->
		<!-- #ifndef H5 -->
		<text>{{ glyphs[name] || metadataGlyphs[name] || '◇' }}</text>
		<!-- #endif -->
	</view>
</template>
<script setup>
import { computed } from 'vue'
const props = defineProps({ name: { type: String, default: '' } })
const glyphs = { undo:'↶',redo:'↷',heading:'T',bold:'B',italic:'𝑰',underline:'U̲',strikeThrough:'S̶',highlight:'▰',unordered:'☷',ordered:'≣',quote:'❞',code:'‹›',table:'▦',rule:'―',indent:'⇥',outdent:'⇤',color:'A̲',preview:'◉',formula:'ƒ',symbols:'Ω',markdown:'⇩',print:'⎙',source:'{ }' }
const metadataGlyphs={category:'▣',tag:'◇',attachment:'📎',cloud:'☁'}
const icons = {
	category:['M3 3h12v12H3V3Z','M9 15v6h12V9h-6'],
	tag:['M3 3h8l10 10-8 8L3 11V3Z','M7 7h.1'],
	attachment:['m8 13 7-7a3 3 0 0 1 4 4l-9 9a5 5 0 0 1-7-7L13 2','m6 13 8-8'],
	cloud:['M6 18a5 5 0 0 1-1-10 7 7 0 0 1 13-1 5.5 5.5 0 0 1 0 11H6Z','m9 13 3-3 3 3M12 10v10'],
	undo:['M8 5 3 10l5 5','M3 10h11a6 6 0 0 1 0 12'],
	redo:['m16 5 5 5-5 5','M21 10H10a6 6 0 0 0 0 12'],
	heading:['M4 5h16M12 5v15M8 20h8'],
	bold:['M6 4h7a4 4 0 0 1 0 8H6V4Z','M6 12h8a4 4 0 0 1 0 8H6v-8Z'],
	italic:['M10 4h9M5 20h9M15 4 9 20'],
	underline:['M6 4v8a6 6 0 0 0 12 0V4M4 22h16'],
	strikeThrough:['M18 6c-1-3-11-3-11 1 0 2 2 3 5 3M6 17c1 4 12 4 12-1 0-2-2-3-5-3M3 12h18'],
	highlight:['m7 14 8-10 6 5-8 10-6-5ZM7 14l-3 5 5 1 4-1M3 23h18'],
	unordered:['M9 5h12M9 12h12M9 19h12M3 5h.1M3 12h.1M3 19h.1'],
	ordered:['M9 5h12M9 12h12M9 19h12M2 3h2v5M2 11c0-2 4-2 4 0l-4 4h4M2 18h4l-2 2h2v2H2'],
	quote:['M4 6h6v7H5c0 3 2 4 4 5M14 6h6v7h-5c0 3 2 4 4 5'],
	code:['m8 6-6 6 6 6m8-12 6 6-6 6m-3-15-2 18'],
	table:['M3 4h18v16H3V4ZM3 10h18M9 4v16M15 4v16'],
	rule:['M3 12h18'],
	indent:['M3 4h18M11 9h10M11 15h10M3 20h18m0-11 4 3-4 3'],
	outdent:['M3 4h18M11 9h10M11 15h10M3 20h18M7 9l-4 3 4 3'],
	color:['m6 18 6-15 6 15M8 13h8M3 22h18'],
	preview:['M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z','M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z'],
	formula:['M13 4c-4-2-6 1-6 4v11c0 3-2 4-4 3M3 10h9m2 4 7 7m0-7-7 7'],
	symbols:['M4 20h5v-3a8 8 0 1 1 6 0v3h5'],
	markdown:['M12 3v12m-5-5 5 5 5-5M3 16v5h18v-5'],
	print:['M6 9V3h12v6M6 17H3v-8h18v8h-3M6 14h12v8H6v-8ZM17 11h.1'],
	source:['M9 3H7v6l-3 3 3 3v6h2M15 3h2v6l3 3-3 3v6h-2']
}
const paths = computed(() => icons[props.name] || icons.code)
</script>
<style scoped>
.editor-tool-icon { display: inline-flex; justify-content: center; align-items: center; width: 21px; height: 24px; line-height: 24px; font-size: 20px; pointer-events: none; }
.editor-tool-icon > text { display: block; font-family: var(--font-body); }
</style>
