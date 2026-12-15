<template><view ref="root" class="handwritten-intro" :class="{'is-writing':writing,'is-ready':ready}" :style="{'--writing-size':fontSize+'px'}" :aria-label="message"><intro-chevron-mark /><text v-for="(char,index) in letters" :key="index" class="handwritten-letter" :class="{'dash-end':index===1}" aria-hidden="true" :style="{'--letter':index}">{{char}}</text></view></template>
<script>
const shownDocuments = new WeakSet()
</script>
<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import IntroChevronMark from '../intro-chevron-mark/intro-chevron-mark.vue'
const message='——一间安静的线上书房，一个全方位推进笔记边界的网站。'
const letters=Array.from(message),writing=ref(false),ready=ref(false),root=ref(null),fontSize=ref(32)
let observer,disposed=false
function fit(){
	const element=root.value?.$el||root.value,canvas=document.createElement('canvas'),context=canvas.getContext('2d')
	if(!element?.clientWidth||!context)return
	context.font='32px "AaGuanWoIntro"'
	const width=context.measureText(message).width+letters.length*32*.04+32*.35
	fontSize.value=Math.min(32,Math.max(8,32*(element.clientWidth-8)/width))
}
onMounted(async()=>{
	// #ifdef H5
	try{await document.fonts?.load('28px "AaGuanWoIntro"',message)}catch{}
	if(disposed)return
	await nextTick();fit()
	if(typeof ResizeObserver==='function'){observer=new ResizeObserver(fit);observer.observe(root.value?.$el||root.value)}
	if(shownDocuments.has(document)){ready.value=true;return}
	shownDocuments.add(document)
	if(window.matchMedia('(prefers-reduced-motion:reduce)').matches){ready.value=true;return}
	writing.value=true;return
	// #endif
	// #ifndef H5
	ready.value=true
	// #endif
})
onBeforeUnmount(()=>{disposed=true;observer?.disconnect()})
</script>
<style scoped>
@font-face{font-family:AaGuanWoIntro;src:url('../../src/assets/fonts/AaGuanWo-Intro.woff2') format('woff2');font-style:normal;font-weight:400;font-display:swap}
.handwritten-intro{width:100%;max-width:100%;margin:clamp(16px,2vw,26px) auto 0;color:var(--ink);font-family:AaGuanWoIntro,cursive;font-size:var(--writing-size,32px);line-height:1.85;font-weight:400;letter-spacing:.04em;text-align:center;white-space:nowrap}
.handwritten-letter{display:inline-block;opacity:0;clip-path:inset(0 100% 0 0)}
.handwritten-letter.dash-end{margin-right:.35em}
.intro-chevrons{display:flex;justify-content:center;gap:9px;margin:0 auto 12px;font:800 clamp(36px,5vw,58px)/1 var(--font-display);letter-spacing:-.12em}
.intro-chevrons>text:nth-child(1){color:#087cfa}.intro-chevrons>text:nth-child(2){color:#8b46f6}.intro-chevrons>text:nth-child(3){color:#00b85e}.intro-chevrons>text:nth-child(4){color:#f6a526}
.is-ready .handwritten-letter{opacity:1;clip-path:none}
.is-writing .handwritten-letter{animation:write-letter .1s linear both;animation-delay:calc(var(--letter)*.1s)}
@keyframes write-letter{0%{opacity:0;clip-path:inset(0 100% 0 0)}20%{opacity:.7}100%{opacity:1;clip-path:inset(0 0 0 0)}}
@media(prefers-reduced-motion:reduce){.handwritten-letter{opacity:1;clip-path:none;animation:none!important}}
</style>
