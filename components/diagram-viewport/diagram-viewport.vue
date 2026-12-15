<template>
	<view class="diagram-shell">
		<view class="diagram-tools"><button aria-label="缩小图表" @click="controller?.zoomBy(.8)">−</button><text>{{ Math.round(zoom * 100) }}%</text><button aria-label="放大图表" @click="controller?.zoomBy(1.25)">＋</button><button @click="controller?.fit()">适应画布</button></view>
		<view ref="host" class="diagram-viewport" tabindex="0" role="region" aria-label="Mermaid 图表，拖动平移，双指滑动平移，双指缩放，方向键平移" @keydown="onKey"><view ref="surface" class="diagram-surface" v-html="svg"></view></view>
	</view>
</template>
<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { createDiagramViewport } from '../../src/core/diagramViewport.js'
const props=defineProps({svg:{type:String,default:''}}),host=ref(null),surface=ref(null),zoom=ref(1)
let controller
onMounted(async()=>{await nextTick();const element=host.value?.$el||host.value,content=surface.value?.$el||surface.value;if(element&&content)controller=createDiagramViewport(element,content,state=>{zoom.value=state.scale})})
watch(()=>props.svg,async()=>{await nextTick();controller?.refresh()})
function onKey(event){const directions={ArrowLeft:[32,0],ArrowRight:[-32,0],ArrowUp:[0,32],ArrowDown:[0,-32]};if(directions[event.key]){event.preventDefault();controller?.pan(...directions[event.key])}else if(['+','='].includes(event.key)){event.preventDefault();controller?.zoomBy(1.25)}else if(event.key==='-'){event.preventDefault();controller?.zoomBy(.8)}else if(event.key==='0'){event.preventDefault();controller?.fit()}}
onBeforeUnmount(()=>controller?.destroy())
</script>
<style scoped>
.diagram-shell{width:100%;min-width:0}
.diagram-tools{display:flex;align-items:center;gap:8px;padding-bottom:10px;font-size:12px;color:var(--muted)}
.diagram-tools button{margin:0;padding:5px 10px;border:1px solid var(--line);border-radius:999px;background:transparent;color:var(--ink);font-size:12px;line-height:20px}
.diagram-tools button::after{border:0}
.diagram-viewport{position:relative;width:100%;height:360px;overflow:hidden;touch-action:none;overscroll-behavior:none;cursor:grab;outline-offset:-2px}
.diagram-viewport:active{cursor:grabbing}
.diagram-surface{position:absolute;left:0;top:0;transform-origin:0 0;will-change:transform;user-select:none;pointer-events:none}
.diagram-surface :deep(svg){display:block;max-width:none}
</style>
