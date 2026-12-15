import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { openingMarks } from '../src/core/openingMark.js'
import { openingSequence } from '../src/core/lightJourney.js'
import { createJourneyTrack } from '../src/core/journeyMotion.js'

function controller(){
	const source=fs.readFileSync(new URL('../src/core/siteOpening.js',import.meta.url),'utf8').replace(/import[^\n]*\n/g,'').replaceAll('export ','')
	const context=vm.createContext({reactive:value=>value,createJourneyTrack})
	vm.runInContext(source+';globalThis.api={openingState,claimOpening,releaseOpening,finishOpening,startOpeningAutoplay,OPENING_DURATION_MS,OPENING_REVEAL_MS,OPENING_CHEVRON_MS}',context)
	return context.api
}
function scheduler(){
	let serial=0,time=0
	const timers=new Map(),frames=new Map()
	const clock={performance:{now:()=>time},setTimeout(fn,delay){timers.set(++serial,{fn,at:time+delay});return serial},clearTimeout:id=>timers.delete(id),requestAnimationFrame(fn){frames.set(++serial,fn);return serial},cancelAnimationFrame:id=>frames.delete(id)}
	return{clock,timers,frames,pump(at,paint=true){time=at;if(paint){const callbacks=[...frames.values()];frames.clear();for(const fn of callbacks)fn(time)}for(const[id,entry]of[...timers].sort((a,b)=>a[1].at-b[1].at))if(entry.at<=time&&timers.has(id)){timers.delete(id);entry.fn()}},async flush(){for(let i=0;i<4;i++)await Promise.resolve()}}
}

test('opening runs once per page load, with one owner across cached route headers',()=>{
	const api=controller(),first=api.claimOpening()
	assert.ok(first);assert.equal(api.claimOpening(),0)
	api.releaseOpening(first+1);assert.equal(api.openingState.owner,first)
	api.releaseOpening(first);assert.ok(api.claimOpening())
	api.finishOpening();assert.equal(api.claimOpening(),0);assert.equal(api.openingState.progress,1)
	assert.equal(controller().openingState.entered,false)
})

test('opening plays without input and finishes the story plus title flight in eight seconds',()=>{
	const api=controller(),h=scheduler(),progress=[],events=[]
	assert.equal(api.OPENING_DURATION_MS,8000);assert.equal(api.OPENING_REVEAL_MS,1000)
	assert.equal(api.OPENING_CHEVRON_MS,1800)
	api.startOpeningAutoplay({update:p=>progress.push(p),reveal:()=>events.push('reveal'),finish:()=>events.push('finish')},h.clock)
	assert.equal(progress.at(-1),0);h.pump(3500);assert.ok(progress.at(-1)>.5&&progress.at(-1)<.6)
	h.pump(5200);assert.equal(openingSequence(progress.at(-1)).legacyProgress,0)
	h.pump(6100);const chevrons=openingSequence(progress.at(-1)).legacyProgress;assert.ok(chevrons>.4&&chevrons<.7,'the six-chevron morph gets a full 1.8 seconds instead of rushing through the final beat')
	h.pump(6999);assert.deepEqual(events,[]);h.pump(7000);assert.deepEqual(events,['reveal']);assert.equal(progress.at(-1),1)
	h.pump(7999);assert.deepEqual(events,['reveal']);h.pump(8000);assert.deepEqual(events,['reveal','finish'])
	assert.equal(h.frames.size,0);assert.equal(h.timers.size,0)
})

test('an overdue paint cannot extend autoplay or require a gesture to enter',()=>{
	const h=scheduler(),events=[]
	controller().startOpeningAutoplay({update:p=>events.push(p),reveal:()=>events.push('reveal'),finish:()=>events.push('finish')},h.clock)
	h.pump(8000,false)
	assert.deepEqual(events,[0,1,'reveal','finish']);assert.equal(h.frames.size,0);assert.equal(h.timers.size,0)
})

test('autoplay cancellation releases scheduled work and an explicit skip finishes only once',()=>{
	const api=controller(),h=scheduler(),events=[]
	const callbacks={update(){},reveal:()=>events.push('reveal'),finish:()=>events.push('finish')}
	const canceled=api.startOpeningAutoplay(callbacks,h.clock);canceled.destroy();h.pump(9000);assert.deepEqual(events,[])
	const skipped=api.startOpeningAutoplay(callbacks,h.clock);skipped.skip();skipped.skip();h.pump(18000)
	assert.deepEqual(events,['reveal','finish']);assert.equal(h.frames.size,0);assert.equal(h.timers.size,0)
})

test('six thick arrows become a bounded, deliberately staggered ring instead of a seamless hexagon',()=>{
	const initial=openingMarks(0),final=openingMarks(1)
	assert.equal(final.length,6);assert.equal(new Set(final.map(mark=>mark.color)).size,6)
	assert.ok(openingMarks(.02)[5].y>80,'the rightmost arrow starts moving downward around the center, establishing clockwise rotation')
	for(let i=0;i<6;i++){
		assert.equal(initial[i].x,55+60*i);assert.equal(initial[i].y,80);assert.equal(initial[i].rotation,0)
		const distance=Math.hypot(final[i].x-205,final[i].y-80)
		assert.ok(Math.abs(distance-65)>=7)
		assert.ok(Math.abs(final[i].rotation-i*60)>=4)
	}
	const shape=[[-8.46,-32.65],[10.392,0],[-8.46,32.65],[-24.04,23.65],[-10.392,0],[-24.04,-23.65]]
	const positions=final.flatMap(mark=>shape.map(([x,y])=>{const a=mark.rotation*Math.PI/180;return{x:mark.x+x*Math.cos(a)-y*Math.sin(a),y:mark.y+x*Math.sin(a)+y*Math.cos(a)}}))
	assert.ok(positions.every(point=>point.x>=112&&point.x<=298&&point.y>=-12&&point.y<=172),'settled glyph stays in its title-sized SVG box')
	assert.deepEqual(openingMarks(-1),initial);assert.deepEqual(openingMarks(2),final)
})

function openingComponent(){
	const state=controller(),hooks={},schedule=scheduler()
	let focus=0
	const style=()=>{const map=new Map([['overflow','auto']]);return{getPropertyValue:key=>map.get(key)||'',getPropertyPriority:()=>'',setProperty:(key,value)=>map.set(key,value),removeProperty:key=>map.delete(key)}}
	const source={left:563,top:340,width:240,height:92},target={left:80,top:100,width:90}
	const marker={querySelector:()=>({getBoundingClientRect:()=>source}),getBoundingClientRect:()=>source}
	const document={documentElement:{style:style()},body:{style:style()},activeElement:{focus(){focus++}},querySelector:()=>({getBoundingClientRect:()=>target})}
	const window={innerWidth:1366,innerHeight:768,addEventListener(){},removeEventListener(){},requestAnimationFrame:schedule.clock.requestAnimationFrame,cancelAnimationFrame:schedule.clock.cancelAnimationFrame}
	const setup=fs.readFileSync(new URL('../components/site-opening/site-opening.vue',import.meta.url),'utf8').match(/<script setup>([\s\S]*?)<\/script>/)[1].replace(/import[^\n]*\n/g,'').replace(/\/\/ #ifndef H5[\s\S]*?\/\/ #endif/g,'')
	const context=vm.createContext({...state,startOpeningAutoplay:callbacks=>state.startOpeningAutoplay(callbacks,schedule.clock),openingSequence,document,window,ref:value=>({value}),computed:fn=>({get value(){return fn()}}),watch(){},nextTick:async()=>{},onMounted:fn=>hooks.mount=fn,onBeforeUnmount:fn=>hooks.unmount=fn})
	vm.runInContext(setup+';globalThis.component={root,markRoot,graphicWidth,flightBox,finishing,moving,handleKey}',context)
	const api=context.component;api.root.value={focus(){}};api.markRoot.value=marker
	return{state,api,hooks,...schedule,document,source,target,get focus(){return focus}}
}

test('autoplay crossfades the backdrop and flies the centered logo to the title in the last second',async()=>{
	const h=openingComponent();await h.hooks.mount()
	assert.equal(h.document.body.style.getPropertyValue('overflow'),'hidden')
	const start=h.api.graphicWidth.value;assert.ok(start>1000&&start<1600)
	h.pump(6440);assert.ok(h.api.graphicWidth.value<start)
	h.pump(7000);await h.flush()
	assert.equal(h.api.graphicWidth.value,240)
	assert.equal(h.api.flightBox.value.left,h.source.left+h.source.width*147/480)
	assert.equal(h.api.flightBox.value.width,h.source.width*186/480)
	h.pump(7016)
	assert.equal(h.api.moving.value,true);assert.equal(h.api.finishing.value,true);assert.equal(h.state.openingState.revealing,true)
	assert.deepEqual(JSON.parse(JSON.stringify(h.api.flightBox.value)),h.target)
	h.pump(7999);assert.equal(h.state.openingState.entered,false)
	h.pump(8000);assert.equal(h.state.openingState.entered,true);assert.equal(h.state.openingState.revealing,false)
	assert.equal(h.document.body.style.getPropertyValue('overflow'),'auto');assert.equal(h.focus,1)
	h.hooks.unmount();assert.equal(h.timers.size,0);assert.equal(h.frames.size,0)
})

test('leaving during autoplay cancels pending entry and releases scroll lock and ownership',async()=>{
	const h=openingComponent();await h.hooks.mount();h.pump(2000);h.hooks.unmount()
	assert.equal(h.timers.size,0);assert.equal(h.frames.size,0);assert.equal(h.state.openingState.owner,0);assert.equal(h.state.openingState.entered,false)
	assert.equal(h.document.body.style.getPropertyValue('overflow'),'auto')
})

test('the opening uses keyword introductions and no longer advertises manual scrubbing',()=>{
	const opening=fs.readFileSync(new URL('../components/site-opening/site-opening.vue',import.meta.url),'utf8'),journey=fs.readFileSync(new URL('../components/opening-light-journey/opening-light-journey.vue',import.meta.url),'utf8')
	assert.doesNotMatch(opening,/上下滑动|bindOpeningScrub|nativeTouch/)
	assert.match(journey,/journey-keyword/);assert.match(journey,/keyword\.word/);assert.doesNotMatch(journey,/journey-product-body/)
})
