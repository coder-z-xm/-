<template>
	<view v-if="owner && !openingState.entered" ref="root" class="site-opening" :class="{'opening-dark':isDark,'is-finishing':openingState.progress>=1}" tabindex="-1" role="dialog" aria-modal="true" aria-label="知序开屏，上下滑动控制箭头成环，按回车进入">
		<intro-chevron-mark opening :progress="openingState.progress" />
		<view class="opening-controls"><text>上下滑动，展开知序</text><view class="opening-progress" role="progressbar" :aria-valuenow="Math.round(openingState.progress*100)" aria-valuemin="0" aria-valuemax="100"><view :style="{width:openingState.progress*100+'%'}"></view></view><button @click="advance(1)">进入网站 ↗</button></view>
	</view>
</template>
<script setup>
import { nextTick,onBeforeUnmount,onMounted,ref } from 'vue'
import { isDark } from '../../src/theme.js'
import { bindOpeningScrub,claimOpening,finishOpening,openingState,releaseOpening } from '../../src/core/siteOpening.js'
import IntroChevronMark from '../intro-chevron-mark/intro-chevron-mark.vue'
const owner=ref(0),root=ref(null)
let controls,timer,restore,disposed=false
function advance(value){openingState.progress=value;clearTimeout(timer);if(value>=1)timer=setTimeout(()=>{finishOpening();controls?.destroy();restore?.();restore=null},260)}
onMounted(async()=>{
	owner.value=claimOpening();if(!owner.value)return
	await nextTick();if(disposed)return
	// #ifdef H5
	const host=root.value?.$el||root.value
	if(!host)return
	const previous=document.activeElement,entries=[document.documentElement,document.body].flatMap(node=>['overflow','overscroll-behavior'].map(name=>({node,name,value:node.style.getPropertyValue(name),priority:node.style.getPropertyPriority(name)})))
	for(const node of [document.documentElement,document.body]){node.style.setProperty('overflow','hidden');node.style.setProperty('overscroll-behavior','none')}
	restore=()=>{for(const row of entries){if(row.value)row.node.style.setProperty(row.name,row.value,row.priority);else row.node.style.removeProperty(row.name)}previous?.focus?.({preventScroll:true})}
	controls=bindOpeningScrub(host,advance,openingState.progress);host.focus?.({preventScroll:true})
	// #endif
})
onBeforeUnmount(()=>{disposed=true;clearTimeout(timer);controls?.destroy();restore?.();releaseOpening(owner.value)})
</script>
<style scoped>
.site-opening{position:fixed;inset:0;z-index:100000;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:42px;box-sizing:border-box;padding:32px;background:#ffffff;color:#19191c;touch-action:none;overscroll-behavior:none;outline:0;opacity:1;transition:opacity .25s ease}
.site-opening.opening-dark{background:#000000;color:#f5f1f8}.site-opening.is-finishing{opacity:0}
.site-opening :deep(.intro-chevron-mark){width:min(800px,90vw);margin:0;color:inherit}
.opening-controls{display:flex;flex-direction:column;align-items:center;gap:16px;font:400 12px/20px var(--font-sans);color:inherit}.opening-progress{width:180px;height:2px;background:currentColor;opacity:.4}.opening-progress>view{height:100%;background:var(--blue)}
.opening-controls button{margin:0;padding:8px 20px;border:1px solid currentColor;border-radius:999px;background:transparent;color:inherit;font-size:13px;line-height:22px}.opening-controls button::after{border:0}
@media(prefers-reduced-motion:reduce){.site-opening{transition:none}}
</style>
