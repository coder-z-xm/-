<template>
	<view v-if="owner && !openingState.entered" ref="root" class="site-opening" :class="{'opening-dark':isDark,'is-finishing':finishing}" tabindex="-1" role="dialog" aria-modal="true" aria-label="知序：记录笔记、连接知识、探索公式与代码。开屏自动播放，8 秒后进入网站，按 Esc 可跳过。" @keydown="handleKey">
		<view class="opening-backdrop" aria-hidden="true"></view>
		<opening-light-journey v-if="!finishing" :progress="openingState.progress" :width="viewport.width" :height="viewport.height" :icon-width="initialWidth" />
		<view v-if="finishing" class="opening-warp" aria-hidden="true"><view v-for="index in 28" :key="index" class="warp-streak" :style="{'--angle':index*360/28+'deg','--delay':(index%4)*.018+'s'}"></view><view class="warp-ring"></view><view class="warp-ring warp-ring-late"></view></view>
		<view ref="markRoot" class="opening-mark-shell" :class="{'is-moving':moving,'is-breathing':!finishing&&sequence.markOpacity>0}" :style="markStyle"><intro-chevron-mark :opening="!flightBox" :birth="sequence.birth" :progress="sequence.legacyProgress" /></view>
	</view>
</template>
<script setup>
import { computed,nextTick,onBeforeUnmount,onMounted,ref,watch } from 'vue'
import { isDark } from '../../src/theme.js'
import { startOpeningAutoplay,claimOpening,finishOpening,openingState,releaseOpening } from '../../src/core/siteOpening.js'
import IntroChevronMark from '../intro-chevron-mark/intro-chevron-mark.vue'
import OpeningLightJourney from '../opening-light-journey/opening-light-journey.vue'
import { openingSequence } from '../../src/core/lightJourney.js'
const owner=ref(0),root=ref(null),markRoot=ref(null),finishing=ref(false),moving=ref(false),flightBox=ref(null),initialWidth=ref(240),viewport=ref({width:1600,height:900})
const sequence=computed(()=>openingSequence(openingState.progress))
const graphicWidth=computed(()=>{const value=sequence.value.legacyProgress,p=value*value*(3-2*value);return 240*Math.pow(initialWidth.value/240,1-p)})
const markStyle=computed(()=>flightBox.value?{position:'fixed',left:flightBox.value.left+'px',top:flightBox.value.top+'px',width:flightBox.value.width+'px',opacity:1}:{width:graphicWidth.value+'px',opacity:sequence.value.markOpacity})
let playback,restore,resize,frame,disposed=false,starting=false,entering=false
async function enterSite(){
	if(disposed||entering||openingState.entered)return
	entering=true
	// #ifdef H5
	const marker=markRoot.value?.$el||markRoot.value,source=marker?.querySelector('svg')?.getBoundingClientRect(),target=document.querySelector('.hero-ring svg')?.getBoundingClientRect()
	if(source){
		const origin={left:source.left+147/480*source.width,top:source.top,width:source.width*186/480}
		flightBox.value=origin
		await nextTick();if(disposed||openingState.entered)return
		marker.getBoundingClientRect()
		frame=window.requestAnimationFrame(()=>{
			if(disposed||openingState.entered)return
			moving.value=true;finishing.value=true;openingState.revealing=true
			flightBox.value=target?.width?{left:target.left,top:target.top,width:target.width}:origin
		})
	}else{finishing.value=true;openingState.revealing=true}
	// #endif
	// #ifndef H5
	finishing.value=true;openingState.revealing=true
	// #endif
}
function completeSite(){if(disposed)return;finishOpening();restore?.();restore=null}
function handleKey(event){
	if(event.key==='Escape'||event.key==='Enter'){event.preventDefault?.();playback?.skip()}
	else if(event.key==='Tab')event.preventDefault?.()
}
async function start(){
	if(disposed||starting||owner.value||openingState.entered||openingState.owner)return
	starting=true;owner.value=claimOpening();if(!owner.value){starting=false;return}
	// #ifndef H5
	const screen=uni.getSystemInfoSync();viewport.value={width:screen.windowWidth,height:screen.windowHeight};initialWidth.value=Math.min(screen.windowWidth*1.15,screen.windowHeight*2.6)
	// #endif
	await nextTick();if(disposed)return
	// #ifdef H5
	const host=root.value?.$el||root.value
	if(!host)return
	resize=()=>{viewport.value={width:window.innerWidth,height:window.innerHeight};initialWidth.value=Math.min(window.innerWidth*1.15,window.innerHeight*2.6)};resize();window.addEventListener('resize',resize)
	const previous=document.activeElement,entries=[document.documentElement,document.body].flatMap(node=>['overflow','overscroll-behavior'].map(name=>({node,name,value:node.style.getPropertyValue(name),priority:node.style.getPropertyPriority(name)})))
	for(const node of [document.documentElement,document.body]){node.style.setProperty('overflow','hidden');node.style.setProperty('overscroll-behavior','none')}
	restore=()=>{window.removeEventListener('resize',resize);for(const row of entries){if(row.value)row.node.style.setProperty(row.name,row.value,row.priority);else row.node.style.removeProperty(row.name)}previous?.focus?.({preventScroll:true})}
	host.focus?.({preventScroll:true})
	// #endif
	playback=startOpeningAutoplay({update:value=>{openingState.progress=value},reveal:enterSite,finish:completeSite})
	starting=false
}
onMounted(start)
watch(()=>openingState.owner,value=>{if(!value)start()})
onBeforeUnmount(()=>{disposed=true;playback?.destroy();restore?.();releaseOpening(owner.value)
	// #ifdef H5
	window.removeEventListener('resize',resize)
	window.cancelAnimationFrame(frame)
	// #endif
})
</script>
<style scoped>
.site-opening{position:fixed;inset:0;z-index:100000;display:flex;align-items:center;justify-content:center;overflow:hidden;box-sizing:border-box;background:transparent;color:#19191c;touch-action:none;overscroll-behavior:none;outline:0}
.site-opening.opening-dark{color:#f5f1f8}.opening-backdrop{position:absolute;inset:0;background:#ffffff;opacity:1;transition:opacity .95s cubic-bezier(.65,0,.9,.4)}.opening-dark .opening-backdrop{background:#000000}.is-finishing .opening-backdrop{opacity:0}
.opening-mark-shell{position:relative;z-index:2;flex:none;pointer-events:none}.opening-mark-shell.is-moving{transition:left .95s cubic-bezier(.72,0,.18,1),top .95s cubic-bezier(.72,0,.18,1),width .95s cubic-bezier(.72,0,.18,1)}
.opening-warp{position:absolute;inset:0;z-index:1;overflow:hidden;pointer-events:none;perspective:600px}
.warp-streak{position:absolute;left:50%;top:50%;width:clamp(60px,10vw,160px);height:1px;background:currentColor;transform-origin:0 50%;opacity:0;animation:warp-accelerate .9s cubic-bezier(.55,0,1,.4) var(--delay) both}
.warp-ring{position:absolute;left:calc(50% - 70px);top:calc(50% - 70px);width:140px;height:140px;border:1px solid currentColor;border-radius:50%;opacity:0;animation:warp-open .9s cubic-bezier(.55,0,1,.4) both}.warp-ring-late{animation-delay:.1s}
@keyframes warp-accelerate{0%{opacity:0;transform:rotate(var(--angle)) translateX(90px) scaleX(.15)}20%{opacity:.75}70%{opacity:.9;transform:rotate(var(--angle)) translateX(28vmin) scaleX(1.3)}100%{opacity:0;transform:rotate(var(--angle)) translateX(100vmax) scaleX(4)}}
@keyframes warp-open{0%{opacity:0;transform:translateZ(-500px) scale(.2)}20%{opacity:.55}100%{opacity:0;transform:translateZ(500px) scale(12)}}
.site-opening :deep(.intro-chevron-mark){width:100%;max-width:none;margin:0;color:inherit}
.opening-mark-shell.is-breathing :deep(.mark-fill){animation:identity-breathe 3.6s ease-in-out infinite}
@keyframes identity-breathe{0%,100%{opacity:.84}50%{opacity:1}}
@media(prefers-reduced-motion:reduce){.opening-mark-shell.is-moving,.opening-backdrop{transition:none}.opening-warp{display:none}.opening-mark-shell.is-breathing :deep(.mark-fill){animation:none}}
</style>
