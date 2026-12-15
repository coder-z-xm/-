<template><view ref="root" class="handwritten-intro" :class="{'is-writing':writing,'is-ready':ready}" :style="{'--writing-size':fontSize?fontSize+'px':null}" :aria-label="message"><text v-for="(char,index) in letters" :key="index" class="handwritten-letter" aria-hidden="true" :style="{'--letter':index,color:letterColor(index)}">{{char}}</text></view></template>
<script>
const shownDocuments = new WeakSet()
</script>
<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { openingState } from '../../src/core/siteOpening.js'
const message='A quiet online study. Notes beyond boundaries.'
const accents=[['quiet','#924ff7'],['Notes','#087cfa'],['boundaries','#04b84c']].map(([word,color])=>({start:message.indexOf(word),end:message.indexOf(word)+word.length,color}))
function letterColor(index){return accents.find(word=>index>=word.start&&index<word.end)?.color}
const letters=Array.from(message),writing=ref(false),ready=ref(false),root=ref(null),fontSize=ref(null)
let observer,disposed=false,fontReady=false
function beginWriting(){
	// #ifdef H5
	if(disposed||!fontReady||!openingState.entered||writing.value||ready.value)return
	if(shownDocuments.has(document)||window.matchMedia('(prefers-reduced-motion:reduce)').matches)ready.value=true
	else writing.value=true
	shownDocuments.add(document)
	// #endif
}
watch(()=>openingState.entered,beginWriting)
function fit(){
	const element=root.value?.$el||root.value
	if(!element?.clientWidth)return
	const reference=element.closest('.hero-copy')?.querySelector('.title-english'),base=parseFloat(window.getComputedStyle(reference||element).fontSize)||38
	fontSize.value=base
}
onMounted(async()=>{
	// #ifdef H5
	try{await document.fonts?.ready}catch{}
	if(disposed)return
	await nextTick();fit()
	if(typeof ResizeObserver==='function'){observer=new ResizeObserver(fit);observer.observe(root.value?.$el||root.value)}
	fontReady=true;beginWriting();return
	// #endif
	// #ifndef H5
	ready.value=true
	// #endif
})
onBeforeUnmount(()=>{disposed=true;observer?.disconnect()})
</script>
<style scoped>
.handwritten-intro{width:100%;max-width:100%;margin:10px auto 0;color:var(--ink);font-family:var(--font-latin),var(--font-sans);font-size:var(--writing-size,calc(var(--type-h2-size) - 4px));line-height:1.25;font-weight:var(--type-h2-weight);letter-spacing:var(--type-h2-track);text-align:center;white-space:nowrap}
.handwritten-letter{display:inline-block;white-space:pre;opacity:0;clip-path:inset(0 100% 0 0)}
.is-ready .handwritten-letter{opacity:1;clip-path:none}
.is-writing .handwritten-letter{animation:write-letter .055s linear both;animation-delay:calc(var(--letter)*.055s)}
@keyframes write-letter{0%{opacity:0;clip-path:inset(0 100% 0 0)}20%{opacity:.7}100%{opacity:1;clip-path:inset(0 0 0 0)}}
@media(prefers-reduced-motion:reduce){.handwritten-letter{opacity:1;clip-path:none;animation:none!important}}
@media(max-width:600px){.handwritten-intro{position:relative;left:50%;width:calc(100vw - 24px);max-width:none;transform:translateX(-50%)}}
</style>
