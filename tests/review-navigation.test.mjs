import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { scrollToReviewPanel } from '../src/core/reviewNavigation.js'

function harness({visible=true,animation=null,reduced=false}={}){
	const frames=[],scrolls=[]
	let valid=true,top=1000
	const node={isConnected:true,getClientRects:()=>visible?[{}]:[],getBoundingClientRect:()=>({height:visible?500:0,top}),closest:()=>({querySelector:()=>({getBoundingClientRect(){},getAnimations:()=>animation?[{finished:animation}]:[]})})}
	const options={element:()=>node,current:()=>valid,tick:()=>Promise.resolve(),clock:{scrollY:200,requestAnimationFrame:fn=>frames.push(fn),matchMedia:()=>({matches:reduced})},scroll:value=>{scrolls.push(value);value.success()}}
	return{node,options,frames,scrolls,show(){visible=true},hide(){visible=false},cancel(){valid=false},move(y){top=y},async flush(count=5){for(let i=0;i<count;i++){await Promise.resolve();await Promise.resolve();await Promise.resolve();frames.shift()?.()}}}
}

test('hidden cached pages cannot consume a curve navigation before becoming visible',async()=>{
	const h=harness({visible:false}),pending=scrollToReviewPanel(h.options)
	await h.flush(2);assert.equal(h.scrolls.length,0)
	h.show();await h.flush();assert.equal(await pending,true);assert.equal(h.scrolls.length,1)
	assert.equal(h.scrolls[0].scrollTop,1104)
})

test('scrolling waits for card expansion and measures the final curve position',async()=>{
	let finish
	const animation=new Promise(resolve=>{finish=resolve}),h=harness({animation}),pending=scrollToReviewPanel(h.options)
	await h.flush(2);assert.equal(h.scrolls.length,0)
	h.move(1400);finish();await h.flush();assert.equal(await pending,true)
	assert.equal(h.scrolls[0].scrollTop,1504);assert.equal(h.scrolls[0].duration,300)
})

test('navigation changes, hidden targets and scrolling failures leave the request unconsumed',async()=>{
	const changed=harness({visible:false}),a=scrollToReviewPanel(changed.options);changed.cancel();await changed.flush();assert.equal(await a,false);assert.equal(changed.scrolls.length,0)
	const hidden=harness({visible:false}),b=scrollToReviewPanel(hidden.options);await hidden.flush(65);assert.equal(await b,false);assert.equal(hidden.scrolls.length,0)
	const failed=harness(),c=scrollToReviewPanel({...failed.options,scroll:options=>options.fail()});await failed.flush();assert.equal(await c,false)
})

test('reduced motion scrolls immediately and never changes the motion preference',async()=>{
	const h=harness({reduced:true}),pending=scrollToReviewPanel(h.options);await h.flush()
	assert.equal(await pending,true);assert.equal(h.scrolls[0].duration,0)
	assert.equal(h.options.clock.matchMedia().matches,true)
})

test('a curve request on the current home page restores suspended effects before expanding the cards',async()=>{
	const source=fs.readFileSync(new URL('../pages/index/index.vue',import.meta.url),'utf8')
	const action=source.slice(source.indexOf('async function revealRequestedReview()'),source.indexOf('watch(() => [reviewState.focusRequested'))
	let atHome=true,expands=0
	const context={reviewState:{focusRequested:true},isCurrentPage:()=>atHome,openingState:{entered:true,progress:1},homeActive:{value:false},nextTick:()=>Promise.resolve(),recentStack:{value:{expand(){expands++}}}}
	vm.runInNewContext(action+';globalThis.reveal=revealRequestedReview',context)
	await context.reveal();assert.equal(context.homeActive.value,true);assert.equal(expands,1);assert.equal(context.openingState.progress,1)
	atHome=false;context.homeActive.value=false;await context.reveal();assert.equal(context.homeActive.value,false);assert.equal(expands,1)
})
