<template>
	<view ref="host" class="markdown-field">
		<!-- #ifndef H5 -->
		<textarea :value="modelValue" :disabled="disabled" :maxlength="-1" auto-height @input="$emit('update:modelValue', $event.detail.value)" @blur="$emit('blur')" />
		<!-- #endif -->
		<text v-if="error" class="markdown-error" role="status">{{ error }}</text>
	</view>
</template>
<script setup>
import { onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { bindMarkdownEditing } from '../../src/core/markdownEditing.js'
import '../../src/vendor/katex/katex.min.css'
import '../../src/styles/markdown.css'
const props = defineProps({ modelValue: { type: String, default: '' }, disabled: Boolean, placeholder: { type: String, default: '记录此刻的想法…' } })
const emit = defineEmits(['update:modelValue', 'cursor', 'blur', 'undo', 'redo'])
const host = ref(null)
const error = ref('')
let editing
onMounted(() => {
	// #ifdef H5
	const root = document.createElement('div'); root.className = 'md-editor'; root.setAttribute('role', 'textbox'); root.setAttribute('aria-multiline', 'true'); root.setAttribute('aria-label', 'Markdown 自动排版正文'); root.dataset.placeholder = props.placeholder
	;(host.value.$el || host.value).append(root)
	editing = bindMarkdownEditing(root, { onChange: value => { error.value = ''; emit('update:modelValue', value) }, onCursor: value => emit('cursor', { detail: { cursor: value } }), onError: value => { error.value = value }, onBlur: () => emit('blur'), onUndo: () => emit('undo'), onRedo: () => emit('redo') })
	editing.setValue(props.modelValue); editing.setDisabled(props.disabled)
	// #endif
})
watch(() => props.modelValue, value => editing?.setValue(value))
watch(() => props.disabled, value => editing?.setDisabled(value))
onBeforeUnmount(() => editing?.destroy())
</script>
<style scoped>
.markdown-field { min-width: 0; }
.markdown-error { display: block; color: var(--clay); font-size: var(--type-caption-size); padding: 8px 0; line-height: var(--type-caption-line); letter-spacing: var(--type-caption-track); font-weight: var(--type-caption-weight); }
.markdown-field :deep(.md-editor) { min-height: 58px; padding: 8px 0; outline: none; overflow-wrap: anywhere; font-family: var(--font-sans); font-size: var(--type-p1-size); line-height: var(--type-p1-line); white-space: pre-wrap; letter-spacing: var(--type-p1-track); font-weight: var(--type-p1-weight); }
.markdown-field :deep(.md-editor:empty)::before { content: attr(data-placeholder); color: var(--faint); pointer-events: none; }
.markdown-field :deep(p), .markdown-field :deep(.md-p) { margin: 0 0 8px; min-height: 1.9em; }
.markdown-field :deep(h1), .markdown-field :deep(h2), .markdown-field :deep(h3), .markdown-field :deep(h4), .markdown-field :deep(h5), .markdown-field :deep(h6) { font-family: var(--font-display); line-height: 1.4; margin: 12px 0 8px; min-height: 1.4em; }
.markdown-field :deep(h1) { font-size: var(--type-h1-size); line-height: var(--type-h1-line); letter-spacing: var(--type-h1-track); font-weight: var(--type-h1-weight); } .markdown-field :deep(h2) { font-size: var(--type-h2-size); line-height: var(--type-h2-line); letter-spacing: var(--type-h2-track); font-weight: var(--type-h2-weight); } .markdown-field :deep(h3) { font-size: var(--type-h3-size); line-height: var(--type-h3-line); letter-spacing: var(--type-h3-track); font-weight: var(--type-h3-weight); }
.markdown-field :deep(h4), .markdown-field :deep(h5), .markdown-field :deep(h6) { font-family: var(--font-sans); }
.markdown-field :deep(blockquote) { margin: 12px 0; padding: 4px 16px; border-left: 3px solid var(--blue); color: var(--muted); background: var(--blue-wash); }
.markdown-field :deep(pre) { padding: 14px; border-radius: var(--r-sm); background: var(--blue-wash); overflow-x: auto; white-space: pre; }
.markdown-field :deep(pre), .markdown-field :deep(code) { font-family: var(--font-code); }
.markdown-field :deep(.md-task-box) { cursor: pointer; }
.markdown-field :deep(ul), .markdown-field :deep(ol) { padding-left: 26px; margin: 8px 0; }
.markdown-field :deep(img) { max-width: 100%; }
</style>
