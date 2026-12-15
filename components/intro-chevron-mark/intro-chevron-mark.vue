<template>
	<view ref="root" class="intro-chevron-mark" :class="{'is-settled':!opening}" aria-label="六个彩色箭头首尾相接成环">
		<!-- #ifdef H5 -->
		<svg :viewBox="opening?'0 0 480 160':'120 0 170 160'" aria-hidden="true" focusable="false">
			<g v-for="(mark,index) in marks" :key="index" class="mark-glyph" :style="{color:mark.color}" :transform="mark.transform">
				<path class="mark-fill" :d="shape"/><path class="mark-outline" :d="shape"/>
				<g class="mark-points"><circle v-for="(point,n) in points" :key="n" :cx="point[0]" :cy="point[1]" r="2"/></g>
			</g>
			<path v-if="opening" class="mark-underscore" d="M390 109H422"/>
			<path v-if="opening" class="mark-caret" d="M434 55V113"/>
		</svg>
		<!-- #endif -->
		<!-- #ifndef H5 -->
		<text v-for="(mark,index) in marks" :key="index" :style="{color:mark.color}">&gt;</text><text v-if="opening">_▏</text>
		<!-- #endif -->
	</view>
</template>
<script setup>
import { computed } from 'vue'
const props=defineProps({progress:{type:Number,default:1},opening:{type:Boolean,default:false}})
const colors=['#087cfa','#8b46f6','#00b85e','#f6a526','#e64d83','#12b8c7']
const shape='M-8.46-32.65L10.392 0L-8.46 32.65L-24.04 23.65L-10.392 0L-24.04-23.65Z'
const points=[[-8.46,-32.65],[10.392,0],[-8.46,32.65],[-24.04,23.65],[-10.392,0],[-24.04,-23.65]]
const marks=computed(()=>{const progress=props.opening?Math.max(0,Math.min(1,props.progress)):1,p=progress*progress*(3-2*progress);return colors.map((color,index)=>{const angle=index*Math.PI/3,x=55+60*index,y=0;return{color,transform:`translate(${x+(205+65*Math.cos(angle)-x)*p} ${80+y+65*Math.sin(angle)*p}) rotate(${index*60*p})`}})})
</script>
<style scoped>
.intro-chevron-mark{width:min(420px,90%);margin:0 auto 8px;color:var(--ink);font:800 42px/1 var(--font-display)}
.intro-chevron-mark svg{display:block;width:100%;height:auto;overflow:visible}
.mark-glyph{cursor:default}
.mark-fill{fill:currentColor;transition:opacity .25s}.mark-outline{fill:none;stroke:currentColor;stroke-width:1.1;opacity:0;stroke-dasharray:260;stroke-dashoffset:260;transition:opacity .2s,stroke-dashoffset .8s ease}
.mark-points{fill:var(--ink);opacity:0;transition:opacity .25s}.mark-glyph:hover .mark-fill{opacity:.08}.mark-glyph:hover .mark-outline{opacity:1;stroke-dashoffset:0}.mark-glyph:hover .mark-points{opacity:.8}
.mark-underscore{fill:none;stroke:currentColor;stroke-width:7}.mark-caret{fill:none;stroke:currentColor;stroke-width:3;animation:caret-pulse 1.1s steps(2,end) infinite}
@keyframes caret-pulse{0%,100%{opacity:1}50%{opacity:.35}}
@media(prefers-reduced-motion:reduce){.mark-caret{animation:none}}
</style>
