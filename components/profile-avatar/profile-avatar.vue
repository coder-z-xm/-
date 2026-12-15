<template>
	<view class="profile-avatar">
		<image v-if="image && !failed" class="avatar-image" :src="image" mode="aspectFill" :alt="`${name || '用户'}的头像`" @error="failed = true" />
		<text v-else>{{ (name || '知').slice(0, 1) }}</text>
	</view>
</template>
<script setup>
import { computed, ref, watch } from 'vue'
import { normalizeAvatar } from '../../src/core/avatar.js'
const props = defineProps({ src: { type: String, default: '' }, name: { type: String, default: '' } })
const failed = ref(false)
const image = computed(() => normalizeAvatar(props.src))
watch(() => props.src, () => { failed.value = false })
</script>
<style scoped>
.profile-avatar { display: flex; align-items: center; justify-content: center; width: 100%; height: 100%; overflow: hidden; border-radius: inherit; }
.avatar-image { display: block; width: 100%; height: 100%; border-radius: inherit; }
</style>
