<template>
	<view ref="root" class="inline-formula" tabindex="0" :aria-label="template.name">
		<view class="formula-line">
			<math-display :latex="latex" :text="template.name" block />
		</view>
		<view class="formula-actions" :class="{ 'is-open': expanded }">
			<button class="formula-action" role="button" tabindex="0" :aria-expanded="String(expanded)" @click.stop="expanded = !expanded">{{ expanded ? '收起图像' : '查看图像' }}</button>
			<slot name="actions" />
		</view>
		<formula-card v-if="expanded" :model-value="modelValue" :saveable="saveable" @update:model-value="$emit('update:modelValue', $event)" @save="$emit('save', $event)" />
	</view>
</template>
<script setup>
import { computed, onMounted, onBeforeUnmount, ref } from 'vue'
import MathDisplay from '../math-display/math-display.vue'
import FormulaCard from '../formula-card/formula-card.vue'
import { getFormulaTemplate } from '../../src/core/formulaCards.js'
import { formulaToLatex } from '../../src/core/formulaLatex.js'
const props = defineProps({ modelValue: { type: Object, required: true }, saveable: Boolean })
defineEmits(['update:modelValue', 'save'])
const expanded = ref(false)
const root = ref(null)
let rootNode
function onKeydown(event) {
	if (event.key === 'Escape') expanded.value = false
	else if (['Enter', ' '].includes(event.key) && event.target.closest?.('.formula-action')) {
		event.preventDefault(); event.stopPropagation(); expanded.value = !expanded.value
	}
}
onMounted(() => {
	// #ifdef H5
	rootNode = root.value?.$el || root.value
	rootNode?.addEventListener('keydown', onKeydown)
	// #endif
})
onBeforeUnmount(() => rootNode?.removeEventListener('keydown', onKeydown))
const template = computed(() => getFormulaTemplate(props.modelValue))
const latex = computed(() => formulaToLatex(props.modelValue))
</script>
<style scoped>
.inline-formula { position: relative; min-width: 0; padding: 22px 0 8px; border-radius: var(--r-sm); outline-offset: 4px; }
.formula-line { min-width: 0; overflow-x: auto; text-align: center; color: var(--ink); }
.formula-line :deep(.math-display) { font-size: var(--type-h4-size); line-height: var(--type-h4-line); letter-spacing: var(--type-h4-track); font-weight: var(--type-h4-weight); }
.formula-actions { display: flex; flex-wrap: wrap; justify-content: center; align-items: center; gap: 8px; min-height: 38px; margin-top: 6px; opacity: 0; pointer-events: none; transition: opacity .18s ease; }
.inline-formula:hover .formula-actions, .inline-formula:focus-within .formula-actions, .formula-actions.is-open { opacity: 1; pointer-events: auto; }
.formula-action { margin: 0; padding: 4px 12px; min-height: 34px; line-height: var(--type-cta-line); font-size: var(--type-cta-size); background: var(--surface-top); color: var(--muted); border: 1px solid var(--line); border-radius: var(--r-sm); letter-spacing: var(--type-cta-track); font-weight: var(--type-cta-weight); }
.formula-action::after { border: 0; }
@media (hover: none) { .formula-actions { opacity: 1; pointer-events: auto; } }
@media (prefers-reduced-motion: reduce) { .formula-actions { transition: none; } }
</style>
