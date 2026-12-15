import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { MOODS,readDayJournal,saveDayJournal } from '../src/core/dayJournal.js'
import { bindTimelineResize } from '../src/core/timelineRail.js'
test('pixel moods include at least fifty distinct faces and persist date entries in isolated accounts',()=>{
	assert.ok(MOODS.length>=50);assert.equal(new Set(MOODS.map(item=>item.id)).size,MOODS.length)
	const pictures=new Set();for(const item of MOODS){const bytes=fs.readFileSync(new URL('../static/moods/'+item.id+'.png',import.meta.url));assert.equal(bytes.readUInt32BE(16),24);pictures.add(bytes.toString('base64'))}assert.equal(pictures.size,MOODS.length)
	const data=new Map(),store={getStorageSync:key=>data.get(key)||'',setStorageSync:(key,value)=>data.set(key,value)}
	assert.equal(saveDayJournal('alice','2026-12-15',{mood:'happy',diary:'今天做完了'},store).ok,true)
	assert.equal(saveDayJournal('alice','2026-12-14',{mood:'sad',diary:'昨日'},store).ok,true)
	assert.equal(readDayJournal('alice',store).entries['2026-12-15'].diary,'今天做完了');assert.deepEqual(readDayJournal('bob',store).entries,{})
	saveDayJournal('alice','2026-12-15',{mood:'heart-eyes',diary:'a'.repeat(501)},store);assert.equal(readDayJournal('alice',store).entries['2026-12-15'].diary.length,500)
	assert.equal(readDayJournal('alice',store).entries['2026-12-14'].mood,'sad')
	saveDayJournal('alice','2026-12-15',{mood:'',diary:''},store);assert.equal(readDayJournal('alice',store).entries['2026-12-15'],undefined)
	const broken={getStorageSync:()=>'{bad',setStorageSync:()=>assert.fail('must not overwrite corrupt data')};assert.equal(saveDayJournal('x','2026-12-15',{mood:'happy'},broken).ok,false)
})
test('trackpad pinch resizes only the timeline; ordinary scrolling and other page controls retain their gestures',()=>{
	const events=new Map(),host={addEventListener:(type,fn)=>events.set(type,fn),removeEventListener:type=>events.delete(type)};let height=294,prevented=0
	const stop=bindTimelineResize(host,value=>{height=value})
	events.get('wheel')({ctrlKey:false,deltaY:-100,preventDefault(){prevented++}});assert.equal(height,294);assert.equal(prevented,0)
	events.get('wheel')({ctrlKey:true,deltaY:-100,preventDefault(){prevented++}});assert.equal(height,374);assert.equal(prevented,1)
	events.get('wheel')({ctrlKey:true,deltaY:10000,preventDefault(){}});assert.equal(height,294)
	events.get('touchstart')({touches:[{clientX:0,clientY:0},{clientX:100,clientY:0}]});events.get('touchmove')({touches:[{clientX:0,clientY:0},{clientX:200,clientY:0}],preventDefault(){}});assert.equal(height,444)
	stop();assert.equal(events.size,0)
})
