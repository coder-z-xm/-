import test from 'node:test'
import assert from 'node:assert/strict'
import { createDiagramViewport } from '../src/core/diagramViewport.js'
function harness(){
	const events=new Map(),capture=new Set(),svg={style:{},viewBox:{baseVal:{width:1000,height:100}}}
	const host={clientWidth:600,clientHeight:360,ownerDocument:{defaultView:{}},getBoundingClientRect:()=>({left:0,top:0}),addEventListener:(name,fn)=>events.set(name,fn),removeEventListener:name=>events.delete(name),setPointerCapture:id=>capture.add(id),hasPointerCapture:id=>capture.has(id),releasePointerCapture:id=>capture.delete(id)}
	const surface={style:{},querySelector:()=>svg},view=createDiagramViewport(host,surface)
	const fire=(name,data={})=>{let prevented=false;events.get(name)?.({pointerId:1,clientX:100,clientY:100,button:0,preventDefault(){prevented=true},...data});return prevented}
	return{events,view,fire,surface,capture}
}
test('diagram fit, mouse drag, anchored trackpad zoom and two-touch pinch share one transform',()=>{
	const h=harness(),initial=h.view.view
	assert.equal(initial.scale,.568);assert.equal(h.surface.style.width,'1000px')
	assert.equal(h.fire('wheel',{deltaX:20,deltaY:30}),true);assert.equal(h.view.view.x,initial.x-20)
	const before=h.view.view,anchor={x:300,y:180},world=(anchor.x-before.x)/before.scale
	h.fire('wheel',{ctrlKey:true,deltaY:-100,clientX:anchor.x,clientY:anchor.y})
	assert.ok(h.view.view.scale>before.scale);assert.ok(Math.abs((anchor.x-h.view.view.x)/h.view.view.scale-world)<1e-8)
	h.view.fit();h.fire('pointerdown');h.fire('pointermove',{clientX:120,clientY:110});assert.equal(h.view.view.x,initial.x+20);h.fire('pointerup')
	h.view.fit();h.fire('pointerdown');h.fire('pointerdown',{pointerId:2,clientX:200})
	h.fire('pointermove',{pointerId:2,clientX:300});assert.equal(h.view.view.scale,initial.scale*2)
	h.fire('pointercancel',{pointerId:2});h.fire('pointerup');assert.equal(h.capture.size,0)
	h.view.zoomBy(1e6);assert.equal(h.view.view.scale,16);h.view.zoomBy(1e-10);assert.equal(h.view.view.scale,.05)
	h.view.destroy();assert.equal(h.events.size,0)
})
