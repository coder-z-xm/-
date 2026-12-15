import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { createNoteCardFrame, noteCardWindow } from '../src/core/noteCardFrame.js'

function target() { const events=new Map();return {events,addEventListener(name,fn){events.set(name,fn)},removeEventListener(name){events.delete(name)},emit(name,event){events.get(name)?.(event)}} }
function harness() {
	let observer
	const win={...target(),IntersectionObserver:class{constructor(fn){this.callback=fn;observer=this}observe(){}disconnect(){this.disconnected=true}}}
	const doc={...target(),defaultView:win,baseURI:'https://notes.example/project/',hidden:false,createElement(){return {...target(),contentWindow:{sent:[],postMessage(data,origin){this.sent.push({data,origin})}},setAttribute(){},remove(){this.removed=true}}}}
	const host={ownerDocument:doc,children:[],appendChild(frame){this.children.push(frame)}}
	return {win,doc,host,show(value){observer.callback([{isIntersecting:value}])},get observer(){return observer}}
}

test('list linkage can preview a note beyond the initial 64 without dropping or reordering the original list',()=>{
	const notes=Array.from({length:80},(_,i)=>({id:'n'+i}))
	const window=noteCardWindow(notes,'n78')
	assert.equal(window.length,64);assert.equal(window.at(-1).id,'n78')
	assert.equal(window[0].id,'n0');assert.equal(notes.length,80);assert.equal(notes[63].id,'n63')
	assert.equal(noteCardWindow(notes).at(-1).id,'n63')
})
test('note cards load only near the viewport and validate origin, frame, channel and note ID',()=>{
	const h=harness(), selected=[]
	const view=createNoteCardFrame(h.host,{notes:[{id:'n1',title:'私有内容'}],onSelect:id=>selected.push(id)})
	assert.equal(h.host.children.length,0)
	h.show(true);const frame=h.host.children[0], channel=new URL(frame.src).searchParams.get('channel')
	assert.doesNotMatch(frame.src,/私有内容|n1/)
	const message=(overrides={})=>({source:frame.contentWindow,origin:'https://notes.example',data:{type:'zhixu-note-stack',channel,action:'select',id:'n1'},...overrides})
	h.win.emit('message',message({origin:'https://untrusted.example'}));h.win.emit('message',message({source:{}}));h.win.emit('message',message({data:{type:'zhixu-note-stack',channel:'old',action:'select',id:'n1'}}));assert.equal(selected.length,0)
	h.win.emit('message',message());assert.deepEqual(selected,['n1'])
	view.setTheme({accent:'#087cfa'});assert.equal(frame.contentWindow.sent.at(-1).data.command,'theme')
	h.show(false);assert.equal(frame.contentWindow.sent.at(-1).data.value,false)
	h.show(true);assert.equal(frame.contentWindow.sent.at(-1).data.value,true)
	view.destroy();assert.equal(frame.removed,true);assert.equal(h.win.events.size,0);assert.equal(h.doc.events.size,0);assert.equal(h.observer.disconnected,true)
})
test('data refresh rejects stale frames and keeps selection only when the note still exists',()=>{
	const h=harness(), selected=[]
	const view=createNoteCardFrame(h.host,{notes:[{id:'n1'}],onSelect:id=>selected.push(id)})
	h.show(true);const old=h.host.children[0],oldChannel=new URL(old.src).searchParams.get('channel')
	view.select('n1');view.setNotes([{id:'n2'}]);assert.equal(selected.at(-1),'');assert.equal(old.removed,true)
	h.win.emit('message',{source:old.contentWindow,origin:'https://notes.example',data:{type:'zhixu-note-stack',channel:oldChannel,action:'select',id:'n1'}});assert.equal(selected.at(-1),'')
	view.destroy()
})

test('list-location requests validate the frame, channel and current selected note',()=>{
	const h=harness(),located=[],view=createNoteCardFrame(h.host,{notes:[{id:'n1'},{id:'n2'}],onLocate:id=>located.push(id)})
	h.show(true);const frame=h.host.children[0],channel=new URL(frame.src).searchParams.get('channel')
	const send=(action,id)=>h.win.emit('message',{source:frame.contentWindow,origin:'https://notes.example',data:{type:'zhixu-note-stack',channel,action,id}})
	send('locate','n1');assert.equal(located.length,0);send('select','n1');send('locate','n2');assert.equal(located.length,0);send('locate','n1');assert.deepEqual(located,['n1'])
	view.destroy()
})
test('the shipped renderer has valid JavaScript and no reference card images or remote resources',()=>{
	const html=fs.readFileSync(new URL('../static/note-card-stack/index.html',import.meta.url),'utf8')
	for(const script of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g))new vm.Script(script[1])
	assert.doesNotMatch(html,/front_data\.js|back_data\.js|tamtesttech|src="https?:/)
	assert.match(html,/MeshBasicMaterial/);assert.match(html,/event\.source!==parent/)
})

test('only the first frame in a freshly loaded document introduces; all returns and data refreshes stay settled',()=>{
	const h=harness(), view=createNoteCardFrame(h.host,{notes:[{id:'n1'}],stats:{total:80},getStats:()=>({total:81,weekly:3,yesterday:1})})
	h.show(true);const frame=h.host.children[0],channel=new URL(frame.src).searchParams.get('channel'),sent=frame.contentWindow.sent
	frame.emit('load');assert.equal(sent.at(-1).data.intro,true)
	h.win.emit('message',{source:frame.contentWindow,origin:'https://notes.example',data:{type:'zhixu-note-stack',channel,action:'ready'}})
	const count=()=>sent.filter(item=>item.data.command==='replay').length
	assert.equal(count(),0);h.show(true);view.setTheme({accent:'#ff0000'})
	h.show(false);assert.equal(sent.at(-2).data.command,'settle');h.show(true)
	view.setActive(false);view.setActive(true)
	h.doc.hidden=true;h.doc.emit('visibilitychange');h.doc.hidden=false;h.doc.emit('visibilitychange');assert.equal(count(),0)
	assert.deepEqual(sent.filter(item=>item.data.command==='stats').at(-1).data.stats,{total:81,weekly:3,yesterday:1})
	h.win.emit('pageshow',{persisted:true});assert.equal(frame.removed,true);assert.equal(h.host.children.length,2)
	const restored=h.host.children.at(-1);restored.emit('load');assert.equal(restored.contentWindow.sent.at(-1).data.intro,false)
	view.setNotes([{id:'n2'}]);const refreshed=h.host.children.at(-1);refreshed.emit('load');assert.equal(refreshed.contentWindow.sent.at(-1).data.intro,false)
	view.destroy()
	const remount=createNoteCardFrame(h.host,{notes:[{id:'n1'}]});h.show(true);const remounted=h.host.children.at(-1);remounted.emit('load');assert.equal(remounted.contentWindow.sent.at(-1).data.intro,false);remount.destroy()
	const fresh=harness(),newDocument=createNoteCardFrame(fresh.host,{notes:[{id:'n1'}]});fresh.show(true);const reloaded=fresh.host.children.at(-1);reloaded.emit('load');assert.equal(reloaded.contentWindow.sent.at(-1).data.intro,true);newDocument.destroy()
})
