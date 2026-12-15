export function createDiagramViewport(host, surface, change = () => {}) {
	const win=host.ownerDocument.defaultView, view={x:0,y:0,scale:1}, points=new Map(), listeners=[]
	let size={width:800,height:400}, gesture=null, dimensions={width:host.clientWidth,height:host.clientHeight}
	const clamp=value=>Math.max(.05,Math.min(16,value))
	const render=()=>{surface.style.transform=`translate(${view.x}px,${view.y}px) scale(${view.scale})`;change({...view})}
	function fit(){view.scale=clamp(Math.min((host.clientWidth-32)/size.width,(host.clientHeight-32)/size.height));view.x=(host.clientWidth-size.width*view.scale)/2;view.y=(host.clientHeight-size.height*view.scale)/2;render()}
	function refresh(){
		const svg=surface.querySelector('svg');if(!svg)return
		const box=svg.viewBox?.baseVal, previous=size
		size={width:box?.width||parseFloat(svg.getAttribute('width'))||800,height:box?.height||parseFloat(svg.getAttribute('height'))||400}
		surface.style.width=size.width+'px';surface.style.height=size.height+'px';svg.style.width='100%';svg.style.height='100%';svg.style.maxWidth='none'
		if(!gesture&&(previous.width!==size.width||previous.height!==size.height||!surface.style.transform))fit();else render()
	}
	function zoom(scale,point={x:host.clientWidth/2,y:host.clientHeight/2}){const next=clamp(scale),ratio=next/view.scale;view.x=point.x-(point.x-view.x)*ratio;view.y=point.y-(point.y-view.y)*ratio;view.scale=next;render()}
	function pan(dx,dy){view.x+=dx;view.y+=dy;render()}
	const local=event=>{const r=host.getBoundingClientRect();return{x:event.clientX-r.left,y:event.clientY-r.top}}
	function wheel(event){event.preventDefault();const unit=event.deltaMode===1?16:event.deltaMode===2?host.clientHeight:1;if(event.ctrlKey||event.metaKey)zoom(view.scale*Math.exp(-event.deltaY*unit*.002),local(event));else pan(-(event.deltaX||0)*unit,-(event.deltaY||0)*unit)}
	function begin(){
		const list=[...points.values()];if(!list.length){gesture=null;return}
		gesture={view:{...view},point:list[0]}
		if(list.length>1){gesture.mid={x:(list[0].x+list[1].x)/2,y:(list[0].y+list[1].y)/2};gesture.distance=Math.hypot(list[1].x-list[0].x,list[1].y-list[0].y)||1}
	}
	function down(event){if(event.button>0)return;points.set(event.pointerId,local(event));try{host.setPointerCapture(event.pointerId)}catch{}begin();event.preventDefault()}
	function move(event){
		if(!points.has(event.pointerId)||!gesture)return;points.set(event.pointerId,local(event));const list=[...points.values()]
		if(list.length>1&&gesture.mid){const mid={x:(list[0].x+list[1].x)/2,y:(list[0].y+list[1].y)/2},next=clamp(gesture.view.scale*Math.hypot(list[1].x-list[0].x,list[1].y-list[0].y)/gesture.distance),ratio=next/gesture.view.scale;Object.assign(view,{scale:next,x:mid.x-(gesture.mid.x-gesture.view.x)*ratio,y:mid.y-(gesture.mid.y-gesture.view.y)*ratio})}
		else{view.x=gesture.view.x+list[0].x-gesture.point.x;view.y=gesture.view.y+list[0].y-gesture.point.y}
		event.preventDefault();render()
	}
	function end(event){points.delete(event.pointerId);try{if(host.hasPointerCapture(event.pointerId))host.releasePointerCapture(event.pointerId)}catch{}begin()}
	for(const [type,fn] of [['wheel',wheel],['pointerdown',down],['pointermove',move],['pointerup',end],['pointercancel',end],['lostpointercapture',end]]){host.addEventListener(type,fn,{passive:false});listeners.push(()=>host.removeEventListener(type,fn))}
	const observer=win.ResizeObserver?new win.ResizeObserver(()=>{const width=host.clientWidth,height=host.clientHeight;view.x+=(width-dimensions.width)/2;view.y+=(height-dimensions.height)/2;dimensions={width,height};render()}):null
	observer?.observe(host);refresh()
	return{fit,refresh,pan,zoomBy:factor=>zoom(view.scale*factor),get view(){return{...view}},destroy(){observer?.disconnect();listeners.forEach(fn=>fn());points.clear();gesture=null}}
}
