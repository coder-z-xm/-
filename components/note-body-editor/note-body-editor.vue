<template>
	<view class="note-body-editor">
		<template v-for="block in blocks" :key="block.kind + '-' + block.key">
			<markdown-field v-if="block.kind === 'text'" :model-value="block.text" :disabled="disabled" :placeholder="blocks.length === 1 ? '记录此刻的想法…' : '继续书写…'" @update:model-value="input(block, { detail: { value: $event } })" @cursor="cursor(block, $event)" @blur="$emit('blur')" @undo="$emit('undo')" @redo="$emit('redo')" />
			<inline-formula v-else :model-value="block.card" @update:model-value="$emit('update-card', $event)">
				<template #actions>
					<button v-if="!block.inline" class="body-action" :disabled="disabled" @click="$emit('place-card', block.card)">放到光标处</button>
					<button class="body-action" :disabled="disabled" @click="$emit('remove-card', block.card.id)">移除公式</button>
				</template>
			</inline-formula>
		</template>
	</view>
</template>
<script setup>
import { computed } from 'vue'
import InlineFormula from '../inline-formula/inline-formula.vue'
import MarkdownField from '../markdown-field/markdown-field.vue'
import { editorDocumentBlocks } from '../../src/core/noteDocument.js'
const props = defineProps({ modelValue: { type: String, default: '' }, cards: { type: Array, default: () => [] }, disabled: Boolean })
const emit = defineEmits(['update:modelValue', 'cursor', 'blur', 'update-card', 'remove-card', 'place-card', 'undo', 'redo'])
const blocks = computed(() => editorDocumentBlocks(props.modelValue, props.cards))
function cursor(block, event) {
	const at = event.detail?.cursor
	if (Number.isFinite(at) && at >= 0) emit('cursor', { detail: { cursor: block.start + at } })
}
function input(block, event) {
	if (props.disabled) return
	let value = String(event.detail?.value ?? '')
	// Keep a reference on its own line when typing into the initially empty slot before a card.
	if (value && block.end < props.modelValue.length && !value.endsWith('\n')) value += '\n\n'
	emit('update:modelValue', props.modelValue.slice(0, block.start) + value + props.modelValue.slice(block.end))
}
</script>
<style scoped>
.note-body-editor { min-width: 0; min-height: 240px; }
.body-text { width: 100%; height: auto; box-sizing: border-box; min-height: 58px; padding: 8px 0; background: transparent; color: var(--ink); font-family: inherit; font-size: var(--type-p1-size); line-height: var(--type-p1-line); letter-spacing: var(--type-p1-track); font-weight: var(--type-p1-weight); }
.body-text.is-empty { min-height: 50px; }
.body-action { margin: 0; padding: 4px 12px; min-height: 34px; line-height: var(--type-cta-line); border: 1px solid var(--line); border-radius: var(--r-sm); background: var(--surface-top); color: var(--muted); font-size: var(--type-cta-size); letter-spacing: var(--type-cta-track); font-weight: var(--type-cta-weight); }
.body-action::after { border: 0; }
</style>
