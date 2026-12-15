import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'

const libraryContext={window:{},console}
vm.runInNewContext(fs.readFileSync(new URL('../static/note-card-stack/three.global.js',import.meta.url),'utf8'),libraryContext)
const realThree=libraryContext.window.THREE
const html=fs.readFileSync(new URL('../static/note-card-stack/index.html',import.meta.url),'utf8')
const script=[...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map(m=>m[1]).find(source=>source.includes('function boot()'))
function eventTarget(){const events=new Map();return {addEventListener(type,fn){if(!events.has(type))events.set(type,new Set());events.get(type).add(fn)},removeEventListener(type,fn){events.get(type)?.delete(fn)},dispatchEvent(event){for(const fn of events.get(event.type)||[])fn(event)}}}
function classes(){const set=new Set();return {add:name=>set.add(name),remove:name=>set.delete(name),contains:name=>set.has(name),toggle(name,value){if(value)set.add(name);else set.delete(name)}}}
function element(){const node=Object.assign(eventTarget(),{style:{setProperty(){}},classList:classes(),setAttribute(){},removeAttribute(){},offsetWidth:1080,insertBefore(){},appendChild(){},textContent:'',drawn:[]});node.getContext=()=>({fillRect(){},strokeRect(){},beginPath(){},roundRect(){},fill(){},fillText(text){node.drawn.push(String(text))},measureText:text=>({width:String(text).length*25})});return node}
function harness({delayFont=false,intro=true,width=1280}={}) {
	const THREE={...realThree}, elements=new Map(), frames=new Map(), outgoing=[]
	let serial=0, now=0, resolveFont
	const font=delayFont?new Promise(resolve=>{resolveFont=resolve}):Promise.resolve()
	const document=Object.assign(eventTarget(),{hidden:false,fonts:{load:()=>font},body:element(),documentElement:element(),createElement:element,getElementById:id=>{if(!elements.has(id))elements.set(id,element());return elements.get(id)}})
	THREE.WebGLRenderer=class{constructor({canvas}){this.domElement=canvas;this.capabilities={getMaxAnisotropy:()=>1}}setPixelRatio(){}setSize(){}render(){}dispose(){this.disposed=true}forceContextLoss(){}}
	const preference=Object.assign(eventTarget(),{matches:false})
	const parent={postMessage:data=>outgoing.push(data)}
	const context={THREE,document,URLSearchParams,location:{search:'?debug&channel=unit',origin:'https://notes.example'},performance:{now:()=>now},requestAnimationFrame:fn=>{frames.set(++serial,fn);return serial},cancelAnimationFrame:id=>frames.delete(id),innerWidth:width,innerHeight:580,devicePixelRatio:1,matchMedia:()=>preference,parent,console,CustomEvent:class{constructor(type,{detail}){this.type=type;this.detail=detail}},...eventTarget()};context.window=context
	vm.runInNewContext(script,context)
	const message=(command,data={})=>context.dispatchEvent({type:'message',source:parent,origin:context.location.origin,data:{type:'zhixu-note-stack',channel:'unit',command,...data}})
	const notes=[{id:'n1',title:'第一篇笔记',preview:'正文内容',category:'学习方法',author:'本机',date:'今天'},{id:'n2',title:'第二篇',preview:'另一条内容',category:'灵感',date:'昨天'}]
	message('init',{notes,theme:{background:'#000000',ink:'#ffffff'},active:true,intro})
	return {context,frames,outgoing,document,message,resolveFont,pump(ms=16){now+=ms;const callbacks=[...frames.values()];frames.clear();for(const fn of callbacks)fn(now);assert.ok(frames.size<=1)},async settle(){for(let i=0;i<30;i++)await Promise.resolve()}}
}
test('card outlines and covers finish their first entrance at two seconds across viewport sizes',async()=>{
	for(const width of[430,1280,1920]){
		const h=harness({width});await h.settle();const debug=h.context.__lw
		h.pump(1000);assert.equal(debug.introDone,false)
		h.pump(999);assert.equal(debug.introDone,false)
		h.pump(1);assert.equal(debug.introDone,true);assert.equal(debug.introZ,2)
		assert.ok(debug.cards.every(card=>card.mesh.visible&&!card.introHidden&&!card.line.visible&&!card.fill.visible))
		h.message('dispose')
	}
})

test('shipped note renderer initializes aligned outlines, reverses card return and replays without ghosts',async()=>{
	const h=harness();await h.settle();assert.equal(h.context.cardStack.ready,true)
	const debug=h.context.__lw
	for(const card of debug.cards){assert.equal(card.line.rotation.z,card.mesh.rotation.z);assert.equal(card.fill.rotation.z,card.mesh.rotation.z)}
	for(let i=0;i<130;i++)h.pump()
	assert.equal(debug.introDone,true)
	const baseChildren=debug.scene.children.length
	const first=Array.from(debug.fromLeft).findIndex(rank=>rank===4),second=(first+1)%64
	h.context.cardStack.select(first);for(let i=0;i<60;i++)h.pump()
	const position=debug.viewerGroup.position.clone(),quaternion=debug.viewerGroup.quaternion.clone()
	h.context.cardStack.putBack();const returning=debug.returns[first]
	assert.ok(returning.visual.visible);assert.ok(returning.visual.position.distanceTo(position)<1e-7);assert.ok(returning.visual.quaternion.angleTo(quaternion)<1e-7)
	assert.notEqual(returning.visual.children[0].material[0],debug.viewerGroup.children[0].material[0])
	assert.notEqual(returning.visual.children[0].material[1],debug.viewerGroup.children[0].material[1])
	for(let i=0;i<60;i++)h.pump();assert.equal(debug.returns[first],null);assert.equal(debug.cards[first].mesh.visible,true)
	h.context.cardStack.select(first);h.pump();h.context.cardStack.select(second);h.pump();h.context.cardStack.select(first)
	assert.equal(debug.scene.children.length,baseChildren+1)
	for(let i=0;i<60;i++)h.pump();assert.equal(debug.scene.children.length,baseChildren)
	h.context.cardStack.replay();h.context.cardStack.replay();assert.equal(debug.introDone,false);assert.equal(h.frames.size,1)
	h.message('dispose');assert.equal(h.frames.size,0)
})
test('theme updates preserve selected card and timeline; visibility suspends one animation loop',async()=>{
	const h=harness();await h.settle();for(let i=0;i<130;i++)h.pump()
	h.message('select',{id:'n1'});h.pump();assert.equal(h.outgoing.at(-1).id,'n1')
	const debug=h.context.__lw, time=debug.introZ
	h.message('theme',{theme:{background:'#ffffff',ink:'#000000',accent:'#5a1fd0'}})
	assert.equal(debug.introZ,time);assert.equal(debug.viewerGroup.visible,true);assert.equal(debug.scene.background.getHexString(),'ffffff')
	h.message('active',{value:false});assert.equal(h.frames.size,0)
	h.message('active',{value:true});assert.equal(h.frames.size,1)
	h.document.hidden=true;h.document.dispatchEvent({type:'visibilitychange'});assert.equal(h.frames.size,0)
	h.document.hidden=false;h.document.dispatchEvent({type:'visibilitychange'});assert.equal(h.frames.size,1)
	h.message('dispose');assert.equal(h.frames.size,0)
})
test('disposing a note renderer before fonts load cannot create a late GPU scene',async()=>{
	const h=harness({delayFont:true});h.message('dispose');h.resolveFont();await h.settle()
	assert.equal(h.context.cardStack.ready,false);assert.equal(h.context.__lw,undefined);assert.equal(h.frames.size,0)
})

test('stationary hover keeps the unanimated slot instead of oscillating between neighbours',async()=>{
	const h=harness();await h.settle();for(let i=0;i<130;i++)h.pump()
	const debug=h.context.__lw, canvas=debug.renderer.domElement
	let found=false
	for(let y=160;y<520&&!found;y+=24)for(let x=64;x<1240&&!found;x+=24){
		canvas.dispatchEvent({type:'pointermove',clientX:x,clientY:y});h.pump()
		found=debug.hoverSlot>=0
	}
	assert.equal(found,true)
	h.pump();const slot=debug.hoverSlot, offset=debug.flowShift
	for(let i=0;i<120;i++){h.pump();assert.equal(debug.hoverSlot,slot)}
	assert.equal(debug.flowShift,offset)
	canvas.dispatchEvent({type:'pointerleave'});h.pump();assert.equal(debug.hoverSlot,-1)
	for(let i=0;i<20;i++)h.pump();assert.notEqual(debug.flowShift,offset)
	h.message('dispose')
})

test('opening uses full note counts, singular English and yesterday statistics without resetting the timeline',async()=>{
	const h=harness();await h.settle();h.pump()
	const time=h.context.__lw.introZ
	h.message('stats',{stats:{total:120,weekly:9,yesterday:1}})
	assert.equal(h.document.getElementById('noteCount').textContent,'120')
	assert.equal(h.document.getElementById('weekCount').textContent,'9')
	assert.equal(h.document.getElementById('yesterdayCount').textContent,'1')
	assert.equal(h.document.getElementById('yesterdayNoun').textContent,'note written')
	assert.equal(h.context.__lw.introZ,time)
	assert.doesNotMatch(html,/btnReplay|重播入场/)
	assert.match(html,/NoteStackPixel/)
	h.message('dispose')
})

test('the selected card surface shows the note cover rather than the untextured slab',async()=>{
	const h=harness();await h.settle();for(let i=0;i<130;i++)h.pump()
	h.message('select',{id:'n1'});for(let i=0;i<60;i++)h.pump()
	const {viewerGroup,camera,scene}=h.context.__lw
	function visibleCover() {
		scene.updateMatrixWorld(true)
		const ray=new realThree.Raycaster(camera.position.clone(),viewerGroup.position.clone().sub(camera.position).normalize())
		const hits=ray.intersectObject(scene,true).filter(hit=>{let object=hit.object;while(object){if(!object.visible)return false;object=object.parent}const material=Array.isArray(hit.object.material)?hit.object.material[hit.face.materialIndex]:hit.object.material;return material.visible})
		assert.ok(hits.length)
		const hit=hits[0],material=Array.isArray(hit.object.material)?hit.object.material[hit.face.materialIndex]:hit.object.material
		assert.equal(hit.object.parent,viewerGroup,'the stack or an untextured cap cannot cover the selected note')
		assert.ok(material.map?.isCanvasTexture,'closest visible surface must carry the generated note cover')
		assert.ok(material.map.image.drawn.includes('第一篇笔记'))
		assert.ok(material.map.image.drawn.includes('正文内容'))
		return material.map
	}
	const front=visibleCover()
	h.context.cardStack.flip();for(let i=0;i<120;i++)h.pump()
	const back=visibleCover();assert.notEqual(front,back,'flipping exposes the separate reverse cover')
	h.message('theme',{theme:{background:'#ffffff',ink:'#000000'}});h.pump();assert.equal(visibleCover(),back)
	h.context.cardStack.putBack();const ret=h.context.__lw.returns.find(Boolean)
	assert.equal(ret.visual.children[0].material[0].map,front);assert.equal(ret.visual.children[0].material[1].map,back)
	h.message('dispose')
})

test('non-refresh frames and interrupted introductions jump straight to the finished cover layout',async()=>{
	const skipped=harness({intro:false});await skipped.settle();assert.equal(skipped.context.__lw.introDone,true);assert.equal(skipped.context.__lw.introActive,false);assert.ok(skipped.document.documentElement.classList.contains('is-settled'));skipped.message('dispose')
	const interrupted=harness({delayFont:true});interrupted.message('settle');interrupted.resolveFont();await interrupted.settle();assert.equal(interrupted.context.__lw.introDone,true);assert.equal(interrupted.context.__lw.introActive,false);interrupted.message('dispose')
})

test('the viewer button asks the host to locate the selected note and never opens a detail URL',async()=>{
	const h=harness({intro:false});await h.settle();h.message('select',{id:'n2'});h.pump()
	h.document.getElementById('btnLocate').dispatchEvent({type:'click'})
	assert.equal(h.outgoing.at(-1).action,'locate');assert.equal(h.outgoing.at(-1).id,'n2')
	h.context.cardStack.putBack();const count=h.outgoing.length;h.document.getElementById('btnLocate').dispatchEvent({type:'click'});assert.equal(h.outgoing.length,count)
	h.message('dispose')
})
