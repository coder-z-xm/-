<template>
	<image class="site-icon" :src="isDark ? '/static/brand/zhixu-192.png' : '/static/brand/zhixu-light-192.png'" :style="{ width: size + 'px', height: size + 'px' }" mode="aspectFit" alt="知序图标" />
</template>

<script setup>
import { isDark } from '../../src/theme.js'
defineProps({ size: { type: Number, default: 34 } })
</script>

<style scoped>
.site-icon { display: block; flex-shrink: 0; border-radius: var(--r-sm); }
</style>
