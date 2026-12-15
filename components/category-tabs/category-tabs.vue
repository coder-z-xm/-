<template>
	<view ref="root" class="category-tabs" @keydown.esc="open=false">
		<view class="category-capsule" role="group" aria-label="笔记分类">
			<button v-for="label in layout.visible" :key="label" class="category-tab" :class="{'is-active':active===label}" :aria-pressed="active===label" :title="label" @click="choose(label)">{{label}}</button>
			<button v-if="layout.hidden.length" class="category-tab category-more" :class="{'is-active':open}" :aria-expanded="open" aria-controls="category-overflow" @click="open=!open">更多分类 · {{layout.hidden.length}} {{open?'⌃':'⌄'}}</button>
		</view>
		<view v-if="open && layout.hidden.length" id="category-overflow" class="category-overflow" role="region" aria-label="更多分类">
			<input v-model="query" aria-label="查找分类" placeholder="查找分类" maxlength="80" />
			<scroll-view class="category-menu" scroll-y><button v-for="label in matches" :key="label" class="category-menu-item" :title="label" @click="choose(label)">{{label}}</button><text v-if="!matches.length" class="category-empty">没有匹配的分类</text></scroll-view>
		</view>
		<view ref="measureRoot" class="category-measure" aria-hidden="true"><text v-for="label in labels" :key="label" class="category-tab">{{label}}</text><text class="category-tab category-measure-more">更多分类 · {{labels.length}} ⌄</text></view>
	</view>
</template>
<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { fitCategoryTabs } from '../../src/core/categoryOverflow.js'
const props=defineProps({labels:{type:Array,default:()=>[]},active:{type:String,default:''}})
const emit=defineEmits(['select']),root=ref(null),measureRoot=ref(null),open=ref(false),query=ref(''),width=ref(600),widths=ref({}),moreWidth=ref(116)
let observer
const layout=computed(()=>fitCategoryTabs(props.labels,widths.value,width.value,props.active,moreWidth.value))
const matches=computed(()=>layout.value.hidden.filter(label=>label.toLowerCase().includes(query.value.trim().toLowerCase())))
function choose(label){open.value=false;query.value='';emit('select',label)}
async function measure(){
	await nextTick()
	// #ifdef H5
	const node=root.value?.$el||root.value,measureNode=measureRoot.value?.$el||measureRoot.value
	if(!node?.clientWidth||!measureNode)return
	width.value=node.clientWidth
	const children=Array.from(measureNode.children),next={}
	props.labels.forEach((label,index)=>{next[label]=children[index]?.getBoundingClientRect().width||80})
	widths.value=next;moreWidth.value=children.at(-1)?.getBoundingClientRect().width||116
	// #endif
	// #ifndef H5
	try{
		width.value=(uni.getWindowInfo?uni.getWindowInfo():uni.getSystemInfoSync()).windowWidth-48
		widths.value=Object.fromEntries(props.labels.map(label=>[label,Math.min(160,32+Array.from(label).reduce((sum,char)=>sum+(char.charCodeAt(0)>255?13:7),0))]))
	}catch{}
	// #endif
}
function outside(event){const node=root.value?.$el||root.value;if(!node?.contains?.(event.target))open.value=false}
watch(()=>[props.labels,props.active],measure,{deep:true})
watch(()=>layout.value.hidden.length,value=>{if(!value)open.value=false})
onMounted(()=>{measure();
	// #ifdef H5
	if(typeof ResizeObserver==='function'){observer=new ResizeObserver(measure);observer.observe(root.value?.$el||root.value)}
	window.addEventListener('resize',measure,{passive:true});window.addEventListener('pointerdown',outside,{passive:true})
	document.fonts?.ready.then(measure)
	// #endif
})
onBeforeUnmount(()=>{observer?.disconnect();
	// #ifdef H5
	window.removeEventListener('resize',measure);window.removeEventListener('pointerdown',outside)
	// #endif
})
</script>
<style scoped>
.category-tabs{position:relative;z-index:8;width:100%;margin-top:30px}
.category-capsule{display:inline-flex;align-items:center;gap:8px;max-width:100%;box-sizing:border-box;padding:4px;border:1px solid var(--category-line,var(--line-strong));border-radius:999px;background:transparent;vertical-align:top}
.category-tab{display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;box-sizing:border-box;min-height:40px;max-width:180px;margin:0;padding:12px 16px;border:0;border-radius:999px;background:transparent;color:var(--category-ink,var(--ink));font:500 var(--type-cta-size)/var(--type-cta-line) var(--font-body);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.category-tab::after{border:0}.category-tab.is-active{background:var(--category-selected,var(--blue-wash))}.category-tab:focus-visible{outline:2px solid var(--blue);outline-offset:-2px}
.category-overflow{position:absolute;top:calc(100% + 8px);right:0;width:min(360px,100%);box-sizing:border-box;padding:10px;border:1px solid var(--line-strong);border-radius:16px;background:var(--paper);box-shadow:var(--shadow-sm)}
.category-overflow input{width:100%;height:36px;box-sizing:border-box;padding:0 10px;border:1px solid var(--line);border-radius:8px;background:var(--card);color:var(--ink);font-size:13px}.category-menu{max-height:260px;margin-top:8px}
.category-menu-item{display:block;width:100%;margin:0;padding:10px;border:0;border-radius:6px;background:transparent;color:var(--ink);text-align:left;white-space:normal;overflow-wrap:anywhere;font-size:13px;line-height:20px}.category-menu-item::after{border:0}.category-menu-item:hover{background:var(--blue-wash)}.category-empty{display:block;padding:12px;font-size:12px;color:var(--muted)}
.category-measure{position:absolute;left:0;top:0;display:flex;visibility:hidden;pointer-events:none;width:max-content;height:0;overflow:hidden}
@media(max-width:420px){.category-tab{padding:10px 12px;max-width:120px}.category-capsule{gap:2px}}
</style>
