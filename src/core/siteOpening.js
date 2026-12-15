import { reactive } from 'vue'
// Module memory survives in-app navigation; a page refresh creates a fresh opening.
export const openingState=reactive({entered:false,progress:0,owner:0})
let ownerSerial=0
export function claimOpening(){if(openingState.entered||openingState.owner)return 0;openingState.owner=++ownerSerial;return openingState.owner}
export function releaseOpening(owner){if(openingState.owner===owner)openingState.owner=0}
export function finishOpening(){openingState.progress=1;openingState.entered=true}

export function bindOpeningScrub(host,change,initial=0){
	let progress=Math.max(0,Math.min(1,initial)),pointer=null
	const set=value=>{if(!Number.isFinite(value))return;progress=Math.max(0,Math.min(1,value));change(progress)}
	const wheel=event=>{if(event.ctrlKey||event.metaKey)return;event.preventDefault();const unit=event.deltaMode===1?16:event.deltaMode===2?host.clientHeight||600:1;set(progress+(Number(event.deltaY)||0)*unit*.0018)}
	const down=event=>{if(event.button!==undefined&&event.button!==0||event.target?.closest?.('button'))return;pointer={id:event.pointerId,y:event.clientY,progress};host.setPointerCapture?.(event.pointerId)}
	const move=event=>{if(!pointer||event.pointerId!==pointer.id)return;event.preventDefault();set(pointer.progress+(pointer.y-event.clientY)/Math.max(240,host.clientHeight)*1.6)}
	const end=event=>{if(pointer?.id===event.pointerId)pointer=null}
	const key=event=>{const delta={ArrowDown:.12,PageDown:.25,' ':.18,ArrowUp:-.12,PageUp:-.25}[event.key];if(delta!==undefined){event.preventDefault();set(progress+delta)}else if(event.key==='Enter'||event.key==='Escape'){event.preventDefault();set(1)}}
	const listeners=[['wheel',wheel],['pointerdown',down],['pointermove',move],['pointerup',end],['pointercancel',end],['keydown',key]]
	for(const[name,fn]of listeners)host.addEventListener(name,fn,{passive:false})
	return{set,get value(){return progress},destroy(){pointer=null;for(const[name,fn]of listeners)host.removeEventListener(name,fn)}}
}
