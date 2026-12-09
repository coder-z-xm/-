<template>
	<view class="math-display" :class="{ 'is-block': block, 'is-prose': mixed }" :aria-label="text || latex">
		<!-- #ifdef H5 -->
		<view class="math-content" v-html="html"></view>
		<!-- #endif -->
		<!-- #ifndef H5 -->
		<rich-text :nodes="html"></rich-text>
		<!-- #endif -->
	</view>
</template>
<script setup>
import { computed } from 'vue'
import { mathTextToLatex } from '../../src/core/formulaLatex.js'
import { renderLatex } from '../../src/core/renderLatex.js'
import '../../src/vendor/katex/katex.min.css'
const props = defineProps({ latex: { type: String, default: '' }, text: { type: String, default: '' }, block: Boolean, mixed: Boolean })
const escape = value => value.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]))
const html = computed(() => {
	if (!props.mixed) return renderLatex(props.latex || mathTextToLatex(props.text), props.block)
	return (props.text.match(/[\u3400-\u9fff，。；：、！？]+|[^\u3400-\u9fff，。；：、！？]+/g) || []).map(part =>
		/[a-zA-Z0-9πφωθεμσλγτρ∞≈≥≤≠∫Σ√]/.test(part) ? renderLatex(mathTextToLatex(part)) : escape(part)).join('')
})
</script>
<style scoped>
.math-display { min-width: 0; max-width: 100%; color: inherit; line-height: 1.6; }
.math-content { max-width: 100%; overflow-x: auto; overflow-y: hidden; scrollbar-width: thin; scrollbar-color: var(--line-strong) transparent; }
.math-display :deep(.katex) { font-size: 1.05em; }
.math-display :deep(.katex-display) { margin: 0.35em 0; }
.math-display :deep(.katex-display > .katex) { text-align: left; }
.math-display.is-block :deep(.katex-display > .katex) { text-align: center; }
.math-display.is-prose .math-content { overflow: visible; }
.math-content::-webkit-scrollbar { height: 3px; }
.math-content::-webkit-scrollbar-thumb { background: var(--line-strong); border-radius: 3px; }
</style>
