<template>
	<view class="light-journey" :style="{opacity:scene.blueOpacity}" aria-hidden="true">
		<!-- #ifdef H5 -->
		<view ref="threeHost" class="journey-three" v-show="renderMode==='three'"></view>
		<svg v-if="renderMode==='fallback'" class="journey-world" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" focusable="false">
			<defs>
				<clipPath :id="prefix+'-earth'"><circle cx="0" cy="0" r="330"/></clipPath>
				<pattern :id="prefix+'-panel'" width="24" height="19" patternUnits="userSpaceOnUse"><path d="M24 0H0V19" fill="none" stroke="white" stroke-width=".8" opacity=".65"/></pattern>
				<pattern :id="prefix+'-table'" width="32" height="32" patternUnits="userSpaceOnUse"><path d="M32 0H0V32" fill="none" stroke="white" stroke-width=".8" opacity=".3"/></pattern>
			</defs>
			<g :opacity="scene.cosmosOpacity" fill="none" stroke="white" stroke-width="1.3">
				<g :transform="scene.cosmicTransform">
					<g stroke="none"><circle v-for="(star,index) in stars" :key="index" :cx="star.x" :cy="star.y" :r="star.r" fill="white" :opacity="star.opacity"/></g>
					<path d="M-250 1050C1100 220 2650 40 3670 350M-150 1100C1420 1250 2750 1150 3650 250" stroke-dasharray="3 12" opacity=".18"/>
					<g transform="translate(200 600)">
						<circle r="292" stroke-dasharray="2 13" opacity=".4"/>
						<circle r="264" stroke-dasharray="64 9 3 9" opacity=".28"/>
						<g class="solar-corona"><path :d="coronaOuter" opacity=".6"/><path :d="coronaInner" opacity=".32"/></g>
						<circle r="236" fill="#000000" stroke-width="2"/><circle r="227" opacity=".5"/>
						<path d="M-178-98C-112-162-41-135-86-55S-174 7-143 65M55-198C137-148 94-95 155-39S183 90 129 159M-88 187C-20 144 80 198 149 115" opacity=".55"/>
						<path d="M-180 42C-110 92-72 17-22 43S18 134 81 128M-95-193C-25-150-70-96-12-86S54-139 93-113" opacity=".3"/>
						<ellipse cx="62" cy="-69" rx="22" ry="11" fill="#0047FD" stroke="none" transform="rotate(-22)"/><ellipse cx="-110" cy="58" rx="13" ry="7" fill="#0047FD" stroke="none"/>
						<path d="M236 0h38m-19-19v38M-260 0h-30M0-260v-30M0 260v30" opacity=".7"/>
					</g>
					<g transform="translate(1620 670) rotate(-14)">
						<ellipse rx="500" ry="204" stroke-dasharray="2 12" opacity=".18"/>
						<path d="M-390 0H390M-325-16H325M-325 16H325" stroke-width="1.7"/>
						<path :d="truss" opacity=".75"/>
						<g v-for="(panel,index) in panels" :key="index" :transform="`translate(${panel.x} ${panel.y})`">
							<path d="M85 0V-28M85 94v28" stroke-width="3"/>
							<rect width="170" height="94" fill="#0047FD" stroke-width="1.8"/>
							<rect x="5" y="5" width="160" height="84" :fill="`url(#${prefix}-panel)`"/>
							<path d="M85 0V94M0 47H170" opacity=".7"/>
						</g>
						<rect x="-128" y="-37" width="256" height="74" rx="36" fill="#000000" stroke-width="2"/>
						<path d="M-90-35v70m40-70v70M50-35v70m40-70v70M-120-15H120M-120 15H120" opacity=".6"/>
						<rect x="-32" y="-91" width="64" height="182" rx="22" fill="#0047FD" stroke-width="1.8"/>
						<path d="M-31-62H31M-31 62H31M-15-90V90M15-90V90" opacity=".65"/>
						<circle r="19" fill="#000000"/><circle r="9"/>
						<path d="M0-91V-133l42-30M28-163l28 13M0 91v30m-16 0h32"/>
					</g>
					<g transform="translate(3150 720) rotate(-18)">
						<circle r="367" stroke-dasharray="2 12" opacity=".34"/>
						<ellipse rx="425" ry="117" transform="rotate(24)" opacity=".25"/>
						<circle r="344" opacity=".35"/>
						<circle r="330" fill="#000000" stroke-width="2"/>
						<g :clip-path="`url(#${prefix}-earth)`">
							<ellipse rx="116" ry="330" opacity=".4"/><ellipse rx="240" ry="330" opacity=".3"/>
							<ellipse cy="-145" rx="300" ry="49" opacity=".35"/><ellipse cy="145" rx="300" ry="49" opacity=".35"/><ellipse rx="330" ry="67" opacity=".4"/>
							<path d="M-216-231l55 9 21 37 47 2 25 39-20 33-18 6-15 48-32 15-9 44-28-5-17-57-36-24-21-58-27-11zM-114 22l46 10 16 47-7 35 24 36-26 57-42 46-24-19 12-43-15-55-22-49zM-4-225l46 12 31-23 35 23 52-4 56 52 70 11 26 41-31 26-47-13-36 36-28-3-18 37-37-2-25-30-26 5-13-28-37-13-36-50-30 3-19-32 28-18zM14-40l58 1 48 35-8 61-29 63-24 39-30-13-1-47-31-34-15-62zM195 151l53-11 53 27-12 35-58 16-41-33z" fill="#0047FD" stroke-width="1.2"/>
							<path d="M-330 11C-197-7-92 24-4 18S189-2 330 11" opacity=".6"/>
						</g>
						<path d="M-388 0h35M353 0h35M0-388v35M0 353v35" opacity=".7"/>
					</g>
					<path :d="cosmicBeamPath" stroke-width="13" opacity=".12" pathLength="1" :style="trace(scene.rayProgress)"/>
					<path :d="cosmicBeamPath" stroke-width="2.5" pathLength="1" :style="trace(scene.rayProgress)"/>
				</g>
			</g>
			<g :opacity="scene.labOpacity" fill="none" stroke="white" stroke-width="1.3">
				<g :transform="scene.labTransform">
					<g :opacity="scene.hardwareOpacity">
						<g opacity=".28"><path d="M-200 720H1800M-200 900L800 170 1800 900M-200 900H1800M-80 900L800 170 1680 900M160 900L800 170 1440 900M400 900L800 170 1200 900M640 900L800 170 960 900M-200 600H1800M-200 510H1800M-200 450H1800"/><path d="M100 110H1500V720H100ZM300 110V720M1300 110V720M100 300H1500"/></g>
						<rect x="118" y="150" width="202" height="288" fill="#0047FD" opacity=".35"/>
						<path d="M118 150H320V438H118ZM219 150V438M118 294H320" opacity=".65"/>
						<path d="M650 86H980V99H650Z" fill="#0047FD"/><path d="M720 86V45M912 86V45" opacity=".5"/>
						<path d="M430 230H1240L1320 754H300Z" fill="#0047FD" fill-opacity=".4" stroke-width="1.8"/>
						<path d="M430 230H1240L1320 754H300Z" :fill="`url(#${prefix}-table)`" stroke="none"/>
						<path d="M300 754V774H1320V754M350 774V900M1270 774V900M470 230V209H1200V230" opacity=".65"/>
						<path d="M450 450H1130M800 190V728" stroke-dasharray="3 9" opacity=".22"/>
						<rect x="370" y="430" width="80" height="40" rx="3" fill="#0047FD"/><path d="M382 430v40m15-40v40m15-40v40M370 450H328" opacity=".6"/>
						<ellipse cx="480" cy="450" rx="6" ry="27" fill="#000000"/><path d="M480 477V505h-14 28"/>
						<path d="M770 480L830 420 842 432 782 492Z" fill="#000000" stroke-width="2"/><path d="M776 486l60-60M806 468V515h-18 36" opacity=".65"/>
						<path d="M1098 404V496H1111V404ZM756 218H846V206H756Z" fill="#0047FD" stroke-width="2"/>
						<path d="M1111 408l12-10m-12 24 12-10m-12 24 12-10m-12 24 12-10m-12 24 12-10m-12 24 12-10M760 206l10-12m4 12 10-12m4 12 10-12m4 12 10-12m4 12 10-12m4 12 10-12" opacity=".65"/>
						<path d="M1105 496v29h-18 36M800 218v-29M754 189H848" opacity=".5"/>
						<path d="M940 420V396H1070M828 286H850V397" stroke-dasharray="2 5" opacity=".4"/>
						<rect x="696" y="571" width="208" height="208" rx="8" fill="#0047FD" stroke-width="2"/><rect x="708" y="583" width="184" height="184" opacity=".5"/>
						<path d="M800 767v45m-35 0h70" opacity=".7"/>
						<g v-for="beam in beams" :key="beam.id"><path :d="beam.path" pathLength="1" stroke-width="10" opacity=".12" :style="trace(beam.value,.12)"/><path :d="beam.path" pathLength="1" :stroke-width="beam.id==='combined'?2.8:1.8" :style="trace(beam.value)"/></g>
						<circle cx="800" cy="450" r="3" fill="white" :opacity="scene.incident"/>
					</g>
					<g :opacity="scene.fringeOpacity"><circle v-for="(ring,index) in fringes" :key="index" cx="800" cy="675" :r="ring" :stroke-width="index===8?2:1.3" :opacity="index===8?1:.38+index*.06"/><circle cx="800" cy="675" r="3" fill="#0047FD" stroke="white"/></g>
				</g>
			</g>
		</svg>
		<!-- #endif -->
		<!-- #ifndef H5 -->
		<view class="native-journey"><view class="native-orbit"></view><text>{{captions[scene.stage]}}</text></view>
		<!-- #endif -->
		<view class="journey-keyword" :style="keywordStyle">
			<view class="journey-keyword-word"><text class="keyword-outline">{{keyword.word}}</text><text class="keyword-fill" :style="{clipPath:`inset(${(1-keyword.fill)*100}% 0 0 0)`}">{{keyword.word}}</text></view>
		</view>
		<view class="journey-chrome" :style="{opacity:1-scene.markOpacity}"><view class="journey-id"><view class="black-tick"></view><text>知序 / LIGHT JOURNEY</text></view><view class="journey-caption"><text class="journey-number">0{{scene.stage+1}} / 06</text><text>{{captions[scene.stage]}}</text></view><view class="journey-ticks"><view v-for="index in 6" :key="index" :class="{'tick-active':index===scene.stage+1}"></view></view></view>
	</view>
</template>
<script setup>
import { computed, getCurrentInstance, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { cosmicBeamPath, interferometerPaths, journeyStars, lightJourneyState, solarContour } from '../../src/core/lightJourney.js'
import { journeyKeyword, journeyKeywordLayout } from '../../src/core/journeyMotion.js'
// #ifdef H5
import { createLightJourney3D, loadJourneyThree } from '../../src/core/lightJourney3D.js'
import earthLand from '../../src/data/earthLand.json'
// #endif
const props=defineProps({progress:{type:Number,default:0},width:{type:Number,default:1600},height:{type:Number,default:900},iconWidth:{type:Number,default:1200}})
const prefix='light-journey-'+getCurrentInstance().uid
const threeHost=ref(null),renderMode=ref('loading'),presentation=ref(null)
let engine,canvas,frame,disposed=false,renderedWidth=0,renderedHeight=0,startedAt=0
function animate(now){
	// #ifdef H5
	if(disposed||!engine)return
	if(!document.hidden){
		if(renderedWidth!==props.width||renderedHeight!==props.height){engine.resize(props.width,props.height);renderedWidth=props.width;renderedHeight=props.height}
		presentation.value=engine.update(props.progress,props.iconWidth,(now-startedAt)/1000)
	}
	frame=window.requestAnimationFrame(animate)
	// #endif
}
onMounted(async()=>{
	// #ifdef H5
	try{
		await nextTick();const THREE=await loadJourneyThree();if(disposed)return
		const host=threeHost.value?.$el||threeHost.value;if(!host)return
		canvas=document.createElement('canvas');canvas.setAttribute('aria-hidden','true');host.appendChild(canvas)
		engine=createLightJourney3D(THREE,canvas,{width:props.width,height:props.height,pixelRatio:window.devicePixelRatio||1,landData:earthLand,onContextLost:()=>{renderMode.value='fallback';engine?.dispose();engine=null}})
		renderedWidth=props.width;renderedHeight=props.height;presentation.value=engine.update(props.progress,props.iconWidth);renderMode.value='three';startedAt=performance.now();frame=window.requestAnimationFrame(animate)
	}catch{engine?.dispose();engine=null;canvas?.remove();renderMode.value='fallback'}
	// #endif
})
onBeforeUnmount(()=>{disposed=true;engine?.dispose();engine=null;canvas?.remove()
	// #ifdef H5
	window.cancelAnimationFrame(frame)
	// #endif
})
const scene=computed(()=>lightJourneyState(props.progress,{width:props.width,height:props.height,iconWidth:props.iconWidth}))
const keyword=computed(()=>{if(renderMode.value==='three'&&presentation.value)return presentation.value;const value=journeyKeyword(props.progress);return{...value,...journeyKeywordLayout(value,props.width,props.height)}})
const keywordStyle=computed(()=>({'--keyword-color':keyword.value.color,visibility:keyword.value.gpuText?'hidden':'visible',opacity:keyword.value.opacity*keyword.value.textOpacity,left:keyword.value.x+'px',top:keyword.value.y+'px',transform:'translate(-60%,-50%)',clipPath:`inset(0 0 0 ${keyword.value.breakup*100}%)`}))
const stars=journeyStars,coronaOuter=solarContour(248),coronaInner=solarContour(255,2)
const panels=[{x:-365,y:-150},{x:195,y:-150},{x:-365,y:56},{x:195,y:56}]
const truss=Array.from({length:20},(_,index)=>`M${-320+index*32}-16l32 32m-32 0 32-32`).join('')
const fringes=Array.from({length:9},(_,index)=>78*Math.sqrt((index+1)/9))
const captions=['太阳 · 光的起点','轨道 · 掠过空间站','地球 · 抵达实验室','分束 · 沿两臂往返','干涉 · 圆环逐渐显现','知序 · 一个想法的形状']
const beams=computed(()=>Object.entries(interferometerPaths).map(([id,path])=>({id,path,value:id==='incident'?scene.value.incident:id==='combined'?scene.value.combined:id.endsWith('Return')?scene.value.returns:scene.value.arms})))
function trace(value,opacity=1){return{strokeDasharray:`${value} 1`,opacity:value>0?opacity:0}}
</script>
<style scoped>
.light-journey{position:absolute;inset:0;overflow:hidden;background:#000000;color:#fff;pointer-events:none}
.journey-world{display:block;width:100%;height:100%}
.journey-three{position:absolute;inset:0}.journey-three :deep(canvas){display:block;width:100%;height:100%}
.journey-keyword{position:absolute;z-index:2;width:max-content;font-family:var(--font-sans);color:#fff;pointer-events:none;white-space:nowrap;will-change:transform,opacity,filter}
.journey-keyword-word{position:relative;display:block;font-size:clamp(58px,6vw,112px);font-weight:700;line-height:1.08;letter-spacing:-.045em}
.keyword-outline{display:block;color:transparent;-webkit-text-stroke:1.25px var(--keyword-color)}
.keyword-fill{position:absolute;inset:0;color:var(--keyword-color)}
.solar-corona{animation:corona-turn 70s linear infinite;transform-box:fill-box;transform-origin:center}
.journey-chrome{position:absolute;inset:clamp(24px,3vw,48px);font:400 11px/1.6 var(--font-sans);letter-spacing:.12em}
.journey-id{display:flex;align-items:center;gap:10px}.black-tick{width:28px;height:5px;background:#0047fd}
.journey-caption{position:absolute;bottom:10px;left:0;display:flex;flex-direction:column;gap:12px;font-size:15px;letter-spacing:.1em}
.journey-number{font-size:10px;letter-spacing:.18em;opacity:.65}
.journey-ticks{position:absolute;top:0;right:0;display:flex;gap:5px}.journey-ticks>view{width:18px;height:4px;background:#ffffff55}.journey-ticks>.tick-active{background:#0047fd}
.native-journey{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:32px;font-size:18px}.native-orbit{width:180px;height:180px;border:1px solid #fff;border-radius:50%;box-shadow:0 0 0 16px #ffffff22,0 0 0 40px #ffffff11}
@keyframes corona-turn{to{transform:rotate(360deg)}}
@media(max-width:600px){.journey-caption{font-size:12px;bottom:72px}.journey-id{font-size:9px}.journey-ticks>view{width:12px}.journey-keyword-word{font-size:clamp(36px,10vw,52px)}}
@media(prefers-reduced-motion:reduce){.solar-corona{animation:none}}
</style>
