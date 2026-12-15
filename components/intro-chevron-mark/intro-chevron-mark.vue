<template>
	<view ref="root" class="intro-chevron-mark" :class="{'is-settled':!opening}" aria-label="六个彩色箭头首尾相接成环">
		<!-- #ifdef H5 -->
		<svg :viewBox="opening?'-35 -12 480 184':'112 -12 186 184'" aria-hidden="true" focusable="false">
			<g v-for="(mark,index) in marks" :key="index" class="mark-glyph" :style="{color:mark.color}" :transform="mark.transform">
				<path class="mark-fill" :d="shape"/><path class="mark-outline" :d="shape"/>
				<g class="mark-points"><circle v-for="(point,n) in points" :key="n" :cx="point[0]" :cy="point[1]" r="2"/></g>
			</g>
			<path v-if="opening && birth>=1" class="mark-underscore" d="M390 109H422"/>
			<path v-if="opening && birth>=1" class="mark-caret" d="M434 55V113"/>
		</svg>
		<!-- #endif -->
		<!-- #ifndef H5 -->
		<view class="mark-native" :style="{paddingBottom:opening?'38.3333%':'98.9247%'}"><view v-for="(mark,index) in marks" :key="index" class="native-chevron" :style="nativeStyle(mark)"></view></view>
		<!-- #endif -->
	</view>
</template>
<script setup>
import { computed } from 'vue'
import { openingBirth, openingMarks } from '../../src/core/openingMark.js'
const props=defineProps({progress:{type:Number,default:1},birth:{type:Number,default:1},opening:{type:Boolean,default:false}})
const born=computed(()=>openingBirth(props.birth))
const shape=computed(()=>props.opening&&props.birth<1?born.value.shape:'M-8.46-32.65L10.392 0L-8.46 32.65L-24.04 23.65L-10.392 0L-24.04-23.65Z')
const points=[[-8.46,-32.65],[10.392,0],[-8.46,32.65],[-24.04,23.65],[-10.392,0],[-24.04,-23.65]]
const marks=computed(()=>props.opening&&props.birth<1?born.value.marks:openingMarks(props.opening?props.progress:1))
function nativeStyle(mark){const width=props.opening?480:186,origin=props.opening?-35:112;return{color:mark.color,left:(mark.x-24.04-origin)/width*100+'%',top:(mark.y-32.65+12)/184*100+'%',width:34.432/width*100+'%',height:65.3/184*100+'%',transform:`rotate(${mark.rotation}deg)`}}
</script>
<style scoped>
.intro-chevron-mark{width:min(420px,90%);margin:0 auto 8px;color:var(--ink);font:800 42px/1 var(--font-display)}
.intro-chevron-mark svg{display:block;width:100%;height:auto;overflow:visible}
.mark-native{position:relative;width:100%;height:0}.native-chevron{position:absolute;background:currentColor;transform-origin:69.818% 50%;clip-path:polygon(45.25% 0,100% 50%,45.25% 100%,0 86.2%,39.64% 50%,0 13.8%)}
.mark-glyph{cursor:default}
.mark-fill{fill:currentColor;transition:opacity .25s}.mark-outline{fill:none;stroke:currentColor;stroke-width:1.1;opacity:0;stroke-dasharray:260;stroke-dashoffset:260;transition:opacity .2s,stroke-dashoffset .8s ease}
.mark-points{fill:var(--ink);opacity:0;transition:opacity .25s}.mark-glyph:hover .mark-fill{opacity:.08}.mark-glyph:hover .mark-outline{opacity:1;stroke-dashoffset:0}.mark-glyph:hover .mark-points{opacity:.8}
.mark-underscore{fill:none;stroke:currentColor;stroke-width:7}.mark-caret{fill:none;stroke:currentColor;stroke-width:3;animation:caret-pulse 1.1s steps(2,end) infinite}
@keyframes caret-pulse{0%,100%{opacity:1}50%{opacity:.35}}
@media(prefers-reduced-motion:reduce){.mark-caret{animation:none}}
</style>
