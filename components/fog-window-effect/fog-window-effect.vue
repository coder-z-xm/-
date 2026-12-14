<template>
	<view ref="root" class="fog-window-effect" aria-hidden="true" />
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { createFogWindowEffect } from '../../src/core/fogWindowEffect.js'

const root = ref(null)
let dispose = () => {}
onMounted(() => {
	// #ifdef H5
	const layer = root.value?.$el || root.value
	if (layer?.parentElement) dispose = createFogWindowEffect(layer.parentElement, layer)
	// #endif
})
onBeforeUnmount(() => dispose())
</script>

<style scoped>
.fog-window-effect {
	position: absolute;
	inset: 0;
	z-index: 0;
	overflow: hidden;
	border-radius: inherit;
	pointer-events: none;
	background:
		radial-gradient(48% 30% at 100% 0%, color-mix(in srgb, var(--home-canvas) 92%, transparent), transparent 75%),
		radial-gradient(60% 40% at 100% 100%, color-mix(in srgb, var(--home-canvas) 60%, transparent), transparent),
		radial-gradient(30% 26% at 76% 24%, color-mix(in srgb, var(--blue) 14%, transparent), transparent 75%),
		radial-gradient(30% 16% at 48% 0%, color-mix(in srgb, var(--hero-bands-c) 25%, transparent), transparent 80%),
		radial-gradient(44% 36% at 20% 62%, color-mix(in srgb, var(--hero-bands-b) 30%, transparent), transparent 70%),
		linear-gradient(90deg,
			color-mix(in srgb, var(--hero-bands-b) 36%, var(--home-canvas)),
			color-mix(in srgb, var(--hero-bands-a) 26%, var(--home-canvas)) 60%,
			color-mix(in srgb, var(--hero-bands-a) 12%, var(--home-canvas)));
}

/* 纹理和绘制层始终在内容下方，不对文字使用模糊滤镜。 */
.fog-window-effect::after {
	content: '';
	position: absolute;
	inset: 0;
	background:
		repeating-linear-gradient(180deg, #ffffff0d 0 1px, #00000010 1px 2px),
		repeating-linear-gradient(90deg, #ffffff05 0 8px, #00000007 8px 16px);
	mix-blend-mode: overlay;
	pointer-events: none;
}

.fog-window-effect :deep(canvas) {
	position: absolute;
	inset: 0;
	display: block;
	box-sizing: border-box;
	width: 100%;
	height: 100%;
	margin: 0;
	padding: 0;
	border: 0;
	opacity: 0;
	mix-blend-mode: var(--fog-blend, multiply);
	transition: opacity 1.5s ease-out;
	pointer-events: none;
}
.fog-window-effect.is-ready :deep(canvas) { opacity: 1; }
@media (prefers-reduced-motion: reduce) {
	.fog-window-effect :deep(canvas) { transition: none; }
}
</style>
