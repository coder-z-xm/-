import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import * as schedule from '../src/core/reviewSchedule.js'
import { reviewCurvePoints } from '../src/core/reviewCurve.js'
import { fitCategoryTabs } from '../src/core/categoryOverflow.js'
const { REVIEW_INTERVALS, readReviewBook, setReviewEnabled, completeReview, reviewQueue, reviewStorageKey }=schedule
function storage(){const data=new Map();return{data,getStorageSync:key=>data.get(key)||'',setStorageSync:(key,value)=>data.set(key,value)}}
const initial=new Date(2026,11,15,12).getTime()

test('review opt-in, reload, next intervals, pause and resume preserve each note and account',()=>{
	const store=storage()
	assert.equal(setReviewEnabled('local','a',true,store,initial).entry.nextAt,initial+REVIEW_INTERVALS[0])
	setReviewEnabled('local','b',true,store,initial+1000)
	setReviewEnabled('cloud:a','a',true,store,initial+2000)
	const due=readReviewBook('local',store).entries.a.nextAt
	assert.equal(setReviewEnabled('local','a',true,store,initial+3000).entry.nextAt,due)
	let reviewed=completeReview('local','a',store,due).entry
	assert.equal(reviewed.stage,1);assert.equal(reviewed.nextAt,due+REVIEW_INTERVALS[1]);assert.deepEqual(reviewed.history,[due])
	assert.equal(readReviewBook('local',store).entries.b.stage,0);assert.equal(readReviewBook('cloud:a',store).entries.a.stage,0)
	setReviewEnabled('local','a',false,store,due+10);assert.equal(completeReview('local','a',store,due+20).ok,false)
	reviewed=setReviewEnabled('local','a',true,store,due+100).entry;assert.equal(reviewed.stage,1);assert.equal(reviewed.nextAt,due+100+REVIEW_INTERVALS[1])
	for(let i=0;i<80;i++)reviewed=completeReview('local','a',store,reviewed.nextAt).entry
	assert.equal(reviewed.history.length,64);assert.equal(reviewed.nextAt-reviewed.lastReviewedAt,REVIEW_INTERVALS.at(-1))
})
test('queue sorts actual review times and excludes paused, missing or other-account notes',()=>{
	const store=storage();for(const [id,at]of [['a',initial],['b',initial-100],['paused',initial-200],['gone',initial-1000]])setReviewEnabled('local',id,true,store,at)
	setReviewEnabled('local','paused',false,store,initial)
	const entries=readReviewBook('local',store).entries,notes=[{id:'a',ownerId:'local'},{id:'b',ownerId:'local'},{id:'paused',ownerId:'local'},{id:'gone',ownerId:'someone-else'}]
	assert.deepEqual(reviewQueue(notes,entries,'local',initial+REVIEW_INTERVALS[0]).map(x=>x.note.id),['b','a'])
	assert.ok(reviewQueue(notes,entries,'local',initial+REVIEW_INTERVALS[0]).every(x=>x.due))
})
test('corrupt, failed and stale storage is never silently replaced',()=>{
	for(const bad of ['broken',JSON.stringify({version:2,entries:{}}),JSON.stringify({version:1,entries:{a:{enabled:true}}})]){
		const store={getStorageSync:()=>bad,setStorageSync:()=>assert.fail('overwrite')};assert.equal(setReviewEnabled('local','a',true,store,initial).ok,false)
	}
	const store=storage();setReviewEnabled('local','a',true,store,initial);const raw=store.getStorageSync(reviewStorageKey('local'))
	const failed={...store,setStorageSync(){throw Error('quota')}};assert.equal(setReviewEnabled('local','b',true,failed,initial).ok,false);assert.equal(store.getStorageSync(reviewStorageKey('local')),raw)
	let reads=0;const stale={getStorageSync:()=>++reads===1?'':raw,setStorageSync:()=>assert.fail('stale overwrite')};assert.equal(setReviewEnabled('local','b',true,stale,initial).ok,false)
	assert.equal(setReviewEnabled('local','__proto__',true,store,initial).ok,false)
})
test('curve dots count completed reviews only and remain finite at the beginning, crowded times and end',()=>{
	const history=[initial-1,initial,...Array(10).fill(initial+REVIEW_INTERVALS[0]),initial+40*86400000,initial+50*86400000]
	const dots=reviewCurvePoints([{note:{id:'a',title:'笔记'},joinedAt:initial,history}],initial+45*86400000)
	assert.equal(dots.length,12);assert.equal(dots[0].x,50);assert.equal(dots.at(-1).x,925)
	assert.ok(new Set(dots.map(dot=>dot.y)).size>5);assert.ok(dots.every(dot=>Number.isFinite(dot.x)&&Number.isFinite(dot.y)&&dot.y>=28&&dot.y<=210))
	assert.equal(reviewCurvePoints([],initial).length,0)
})
test('many categories collapse with no loss and a selected tail category stays accessible',()=>{
	const labels=['全部',...Array.from({length:40},(_,i)=>'分类'+i)],widths=Object.fromEntries(labels.map(x=>[x,80]))
	for(const available of [272,600,1600]){const result=fitCategoryTabs(labels,widths,available,'分类39',100);assert.ok(result.visible.includes('分类39'));assert.deepEqual([...result.visible,...result.hidden].sort(),[...labels].sort());assert.ok(result.visible.length*88+8+108<=available)}
	assert.deepEqual(fitCategoryTabs(['全部','学习'],{},600,'全部').hidden,[])
})

function reminderHarness(){
	const store=storage(),toasts=[],events=new Map(),user={cloud:false,loggedIn:false,id:''},document={hidden:false,addEventListener:(name,fn)=>events.set(name,fn)},window={location:{hash:'#/pages/index/index'},addEventListener:(name,fn)=>events.set(name,fn)},notes=[{id:'a',ownerId:'local'}]
	let now=initial
	const context={...schedule,uni:{...store,showToast:value=>toasts.push(value),switchTab(){}},user,document,window,reactive:value=>value,computed:fn=>({get value(){return fn()}}),watch(){},Date:class extends Date{static now(){return now}},setInterval:fn=>{events.set('tick',fn);return 1},Notification:undefined}
	let source=fs.readFileSync(new URL('../src/core/reviewStore.js',import.meta.url),'utf8').replace(/^import .*\n/gm,'').replace(/export /g,'')
	source+='\n;globalThis.api={startReviewReminders,checkReviewReminders,refreshReviews,reviewState,finishNoteReview,dueReviewCount}'
	vm.runInNewContext(source,context)
	return{...context,store,toasts,notes,events,api:context.api,advance:time=>{now=time}}
}
test('reminders persist one delivery per due time and resume after the next completed review',()=>{
	const h=reminderHarness();setReviewEnabled('local','a',true,h.store,initial);h.api.startReviewReminders(()=>h.notes)
	h.advance(initial+REVIEW_INTERVALS[0]);h.api.checkReviewReminders();h.api.checkReviewReminders();assert.equal(h.toasts.length,1);assert.equal(h.api.dueReviewCount.value,1)
	h.api.finishNoteReview(h.notes[0]);const next=readReviewBook('local',h.store).entries.a.nextAt;h.toasts.length=0
	h.advance(next);h.api.checkReviewReminders();assert.equal(h.toasts.length,1)
})
test('background without permission defers its reminder and readonly shares or another account receive no private reminder',()=>{
	const h=reminderHarness();setReviewEnabled('local','a',true,h.store,initial);h.document.hidden=true;h.api.startReviewReminders(()=>h.notes)
	h.advance(initial+REVIEW_INTERVALS[0]);h.api.checkReviewReminders();assert.equal(h.toasts.length,0);assert.equal(readReviewBook('local',h.store).entries.a.notifiedAt,0)
	h.document.hidden=false;h.window.location.hash='#/pages/share-view/share-view';h.api.checkReviewReminders();assert.equal(h.toasts.length,0)
	h.window.location.hash='#/pages/index/index';h.user.cloud=true;h.user.loggedIn=true;h.user.id='b';h.api.checkReviewReminders();assert.equal(h.toasts.length,0)
	h.user.cloud=false;h.api.checkReviewReminders();assert.equal(h.toasts.length,1)
})
