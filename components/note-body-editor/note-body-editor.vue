<template>
	<view class="note-body-editor">
		<template v-for="block in blocks" :key="block.kind + '-' + block.key">
			<textarea v-if="block.kind === 'text'" class="body-text" :class="{ 'is-empty': !block.text }" :value="block.text" :disabled="disabled" :maxlength="-1" auto-height :placeholder="blocks.length === 1 ? '记录此刻的想法…' : '继续书写…'" placeholder-style="color: var(--faint)" @input="input(block, $event)" @focus="cursor(block, $event)" @blur="blur(block, $event)" />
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
import { editorDocumentBlocks } from '../../src/core/noteDocument.js'
const props = defineProps({ modelValue: { type: String, default: '' }, cards: { type: Array, default: () => [] }, disabled: Boolean })
const emit = defineEmits(['update:modelValue', 'cursor', 'blur', 'update-card', 'remove-card', 'place-card'])
const blocks = computed(() => editorDocumentBlocks(props.modelValue, props.cards))
function cursor(block, event, value = block.text) {
	const at = event.detail?.cursor
	if (Number.isFinite(at) && at >= 0) emit('cursor', { detail: { cursor: block.start + Math.min(at, value.length) } })
}
function input(block, event) {
	if (props.disabled) return
	const value = String(event.detail?.value ?? '')
	emit('update:modelValue', props.modelValue.slice(0, block.start) + value + props.modelValue.slice(block.end))
	cursor(block, event, value)
}
function blur(block, event) { cursor(block, event); emit('blur') }
</script>
<style scoped>
.note-body-editor { min-width: 0; min-height: 240px; }
.body-text { width: 100%; height: auto; box-sizing: border-box; min-height: 58px; padding: 8px 0; background: transparent; color: var(--ink); font-family: inherit; font-size: 16px; line-height: 1.9; }
.body-text.is-empty { min-height: 50px; }
.body-action { margin: 0; padding: 4px 12px; min-height: 34px; line-height: 24px; border: 1px solid var(--line); border-radius: var(--r-sm); background: var(--surface-top); color: var(--muted); font-size: 12px; }
.body-action::after { border: 0; }
</style>
