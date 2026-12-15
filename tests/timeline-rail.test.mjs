import test from 'node:test'
import assert from 'node:assert/strict'
import { timelineLens, timelineDateLabel, timelineIconStyle, bindTimelineNavigation, bindTimelineGestures } from '../src/core/timelineRail.js'
import { noteCardStats } from '../src/core/noteCardStats.js'

test('timeline lens preserves the reference bar heights, inks, 7px phase and date typography content',()=>{
	const lens=timelineLens(0);assert.equal(lens.bars.length,12)
	assert.equal(lens.bars[5].scale,1);assert.equal(lens.bars[5].ink,100)
	assert.equal(lens.bars[4].scale,18/22);assert.equal(lens.bars[4].ink,52)
	assert.deepEqual(timelineLens(7),lens)
	assert.equal(timelineLens(3.5).bars[5].scale,20/22)
	assert.equal(timelineDateLabel('2026-12-14'),'Mon 14 Dec')
	assert.notEqual(timelineIconStyle(2)['--apart-x'],timelineIconStyle(1)['--apart-x'])
	assert.notEqual(timelineIconStyle(3)['--apart-y'],timelineIconStyle(0)['--apart-y'])
})

test('opening counts newly created notes, yesterday in local calendar time, and excludes future/invalid dates',()=>{
	const now=new Date(2026,11,15,12).getTime(), yesterday=new Date(2026,11,14,0).getTime(), today=new Date(2026,11,15,0).getTime()
	const result=noteCardStats([{createdAt:now},{createdAt:now-7*86400000},{createdAt:yesterday},{createdAt:today-1},{createdAt:today},{createdAt:now+1},{createdAt:now-8*86400000,updatedAt:now},{createdAt:'bad'},{updatedAt:now}],now)
	assert.deepEqual(result,{total:9,weekly:5,yesterday:2})
	assert.deepEqual(noteCardStats([],now),{total:0,weekly:0,yesterday:0})
})

test('horizontal trackpad swipes are consumed at both ends while pinch and vertical page scroll remain available',()=>{
	let listener,removed=false,options;const deltas=[]
	const host={clientWidth:600,addEventListener(name,fn,value){listener=fn;options=value},removeEventListener(){removed=true}}
	const stop=bindTimelineNavigation(host,delta=>deltas.push(delta))
	assert.equal(options.capture,true);assert.equal(options.passive,false)
	for(const deltaX of [-120,120]){let prevented=false;listener({deltaX,deltaY:0,preventDefault(){prevented=true}});assert.equal(prevented,true)}
	assert.deepEqual(deltas,[-120,120])
	for(const event of [{deltaY:100,deltaX:0},{deltaY:-100,deltaX:0,ctrlKey:true}])listener({...event,preventDefault(){throw Error('Unrelated gesture must retain its handler')}})
	listener({shiftKey:true,deltaY:3,deltaMode:1,preventDefault(){}});assert.equal(deltas.at(-1),48)
	stop();assert.equal(removed,true)
})

test('timeline gestures require activation, follow corrected vertical direction and read the latest zoom value',()=>{
	const events=new Map();let active=false,scale=1,height=400,position=0
	const host={addEventListener:(name,fn)=>events.set(name,fn),removeEventListener:name=>events.delete(name)}
	const stop=bindTimelineGestures(host,{isActive:()=>active,getZoom:()=>scale,getHeight:()=>height,zoom:value=>{scale=value},resize:value=>{height=value},pan:value=>{position+=value}})
	let prevented=0;const fire=(name,data)=>events.get(name)?.({preventDefault(){prevented++},...data})
	fire('wheel',{deltaY:40});assert.equal(height,400);assert.equal(prevented,0)
	active=true;fire('wheel',{deltaY:40});assert.equal(height,340);assert.equal(prevented,1)
	fire('wheel',{ctrlKey:true,deltaY:-20,clientX:50});assert.ok(scale>1)
	scale=2;fire('wheel',{ctrlKey:true,deltaY:-20,clientX:50});assert.ok(scale>2)
	fire('wheel',{deltaX:50,deltaY:0,shiftKey:true});assert.ok(position>0)
	const before=height;fire('wheel',{deltaY:20,target:{closest:()=>({})}});assert.equal(height,before)
	fire('touchstart',{touches:[{clientX:0,clientY:0},{clientX:100,clientY:0}]});fire('touchmove',{touches:[{clientX:0,clientY:0},{clientX:200,clientY:0}]});assert.equal(scale,2.5)
	fire('touchend',{});stop();assert.equal(events.size,0)
})
