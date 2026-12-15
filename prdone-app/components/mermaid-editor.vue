<template>
	<view ref="host" class="mermaid-editor">
		<!-- #ifndef H5 -->
		<textarea class="mermaid-native" :value="modelValue" :maxlength="-1" auto-height @input="$emit('update:modelValue', $event.detail.value)" @focus="$emit('focus')" @blur="$emit('blur')" />
		<!-- #endif -->
	</view>
</template>
<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { bindMermaidEditor } from '../common/mermaidEditor.js'
const props = defineProps({ modelValue: { type: String, default: '' } })
const emit = defineEmits(['update:modelValue', 'focus', 'blur'])
const host = ref(null)
let editor
onMounted(() => {
	// #ifdef H5
	editor = bindMermaidEditor(host.value?.$el || host.value, { value: props.modelValue, onChange: value => emit('update:modelValue', value), onFocus: () => emit('focus'), onBlur: () => emit('blur') })
	// #endif
})
watch(() => props.modelValue, value => editor?.setValue(value))
onBeforeUnmount(() => editor?.destroy())
</script>
<style scoped>
.mermaid-editor { position: relative; min-width: 0; height: clamp(360px, 62vh, 620px); overflow: hidden; border: 1px solid var(--line); border-radius: var(--r-md); background: var(--paper); }
.mermaid-editor.is-focused { border-color: var(--blue); box-shadow: 0 0 0 3px var(--blue-wash); }
.mermaid-editor :deep(.mermaid-input), .mermaid-editor :deep(.mermaid-mirror) { box-sizing: border-box; margin: 0; padding: 16px; border: 0; font-family: var(--font-code); font-size: 13px; font-weight: 400; font-style: normal; font-variant-ligatures: none; line-height: 24px; letter-spacing: 0; tab-size: 2; white-space: pre; overflow-wrap: normal; word-break: normal; text-align: left; }
.mermaid-editor :deep(.mermaid-mirror) { position: absolute; left: 0; top: 0; min-width: 100%; min-height: 100%; width: max-content; pointer-events: none; color: var(--ink); }
.mermaid-editor :deep(.mermaid-input) { position: absolute; inset: 0; display: block; width: 100%; height: 100%; resize: none; outline: 0; overflow: auto; background: transparent; color: transparent; -webkit-text-fill-color: transparent; caret-color: var(--ink); }
.mermaid-editor :deep(.mermaid-input)::placeholder { color: var(--faint); -webkit-text-fill-color: var(--faint); }
.mermaid-editor :deep(.mermaid-input)::selection { background: color-mix(in srgb, var(--blue) 25%, transparent); }
.mermaid-editor :deep(.pd-tok) { font: inherit; letter-spacing: inherit; }
.mermaid-editor :deep(.pd-tok-keyword) { color: var(--pd-syn-keyword); }
.mermaid-editor :deep(.pd-tok-diagram) { color: var(--pd-syn-diagram); }
.mermaid-editor :deep(.pd-tok-string) { color: var(--pd-syn-string); }
.mermaid-editor :deep(.pd-tok-label) { color: var(--pd-syn-label); }
.mermaid-editor :deep(.pd-tok-arrow) { color: var(--pd-syn-arrow); }
.mermaid-editor :deep(.pd-tok-number) { color: var(--pd-syn-number); }
.mermaid-editor :deep(.pd-tok-comment) { color: var(--pd-syn-comment); }
.mermaid-editor :deep(.pd-tok-directive) { color: var(--pd-syn-directive); }
.mermaid-editor.is-composing :deep(.mermaid-mirror) { visibility: hidden; }
.mermaid-editor.is-composing :deep(.mermaid-input) { color: var(--ink); -webkit-text-fill-color: var(--ink); }
.mermaid-native { width: 100%; min-height: 360px; padding: 16px; box-sizing: border-box; font-family: var(--font-code); font-size: 13px; line-height: 24px; color: var(--ink); }
</style>
