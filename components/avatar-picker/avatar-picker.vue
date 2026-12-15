<template>
	<view class="avatar-editor">
		<text class="avatar-label">头像 / Avatar</text>
		<view class="avatar-row">
			<button class="avatar-preview" :disabled="disabled || choosing" aria-label="选择头像图片" @click="choose"><profile-avatar :src="modelValue" :name="name" /></button>
			<view class="avatar-options">
				<view class="avatar-buttons">
					<button class="avatar-button" :disabled="disabled || choosing" @click="choose">{{ choosing ? '处理图片中…' : '选择图片' }}</button>
					<button v-if="modelValue" class="avatar-button" :disabled="disabled || choosing" @click="remove">恢复默认</button>
				</view>
				<text class="avatar-hint">JPG、PNG，自动居中裁切；保存资料后生效。</text>
			</view>
		</view>
		<text v-if="error" class="avatar-error" role="alert">{{ error }}</text>
	</view>
</template>
<script setup>
import { onBeforeUnmount, ref, watch } from 'vue'
import { onHide } from '@dcloudio/uni-app'
import ProfileAvatar from '../profile-avatar/profile-avatar.vue'
import { pickFile } from '../../src/core/fileImport.js'
import { prepareAvatar } from '../../src/core/avatar.js'
const props = defineProps({ modelValue: { type: String, default: '' }, name: { type: String, default: '' }, identity: { type: String, default: '' }, disabled: Boolean })
const emit = defineEmits(['update:modelValue', 'busy'])
const choosing = ref(false), error = ref('')
let controller, epoch = 0
function cancel() { epoch++; controller?.abort(); controller = null; choosing.value = false; emit('busy', false) }
watch(() => props.identity, () => { cancel(); error.value = '' })
onBeforeUnmount(cancel)
onHide(cancel)
async function choose() {
	if (props.disabled || choosing.value) return
	const ticket = ++epoch
	controller = new AbortController()
	const signal = controller.signal
	choosing.value = true; error.value = ''; emit('busy', true)
	try {
		const file = await pickFile({ accept: 'image/jpeg,image/png,.jpg,.jpeg,.png', signal })
		if (!file || ticket !== epoch) return
		const image = await prepareAvatar(file, { signal })
		if (ticket === epoch) emit('update:modelValue', image)
	} catch (cause) {
		if (ticket === epoch && cause?.name !== 'AbortError') error.value = cause?.message || '图片处理失败，请重新选择'
	} finally {
		if (ticket === epoch) { controller = null; choosing.value = false; emit('busy', false) }
	}
}
function remove() { error.value = ''; emit('update:modelValue', '') }
</script>
<style scoped>
.avatar-editor { min-width: 0; }
.avatar-label { display: block; color: var(--muted); font-size: var(--type-meta-size); line-height: var(--type-meta-line); }
.avatar-row { display: flex; align-items: center; gap: 18px; margin-top: 14px; }
.avatar-preview { flex: 0 0 80px; width: 80px; height: 80px; padding: 0; margin: 0; border: 1px solid var(--blue-line); border-radius: 16px; overflow: hidden; color: var(--blue); background: var(--blue-wash); font-size: var(--type-h3-size); }
.avatar-preview::after, .avatar-button::after { border: 0; }
.avatar-options { flex: 1; min-width: 0; }
.avatar-buttons { display: flex; flex-wrap: wrap; gap: 8px; }
.avatar-button { min-height: 36px; margin: 0; padding: 8px 12px; border: 1px solid var(--line-strong); border-radius: var(--r-sm); background: var(--paper); color: var(--ink); font-size: var(--type-cta-size); line-height: var(--type-cta-line); }
.avatar-hint { display: block; margin-top: 8px; font-size: var(--type-caption-size); line-height: var(--type-caption-line); color: var(--muted); }
.avatar-error { display: block; margin-top: 8px; color: var(--clay); font-size: var(--type-caption-size); line-height: var(--type-caption-line); }
</style>
