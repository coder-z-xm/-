import { reactive } from 'vue'
import { createJourneyTrack } from './journeyMotion.js'
// Module memory survives in-app navigation; a page refresh creates a fresh opening.
export const openingState=reactive({entered:false,revealing:false,progress:0,owner:0})
let ownerSerial=0
export function claimOpening(){if(openingState.entered||openingState.owner)return 0;openingState.owner=++ownerSerial;return openingState.owner}
export function releaseOpening(owner){if(openingState.owner===owner){openingState.owner=0;openingState.revealing=false}}
export function finishOpening(){openingState.progress=1;openingState.entered=true;openingState.revealing=false}

export const OPENING_DURATION_MS=8000
export const OPENING_REVEAL_MS=1000
export const OPENING_CHEVRON_MS=1800

// Seven seconds of story plus the final one-second flight into the page title.
export function startOpeningAutoplay({update,reveal,finish},clock=globalThis){
	const now=()=>clock.performance?.now?.()??Date.now(),startedAt=now()
	const request=clock.requestAnimationFrame?.bind(clock)|| (fn=>clock.setTimeout(fn,16))
	const cancel=clock.cancelAnimationFrame?.bind(clock)||clock.clearTimeout.bind(clock)
	const storyDuration=OPENING_DURATION_MS-OPENING_REVEAL_MS
	const timeline=createJourneyTrack([[0,[0]],[storyDuration-OPENING_CHEVRON_MS-600,[.72]],[storyDuration-OPENING_CHEVRON_MS,[.82]],[storyDuration,[1]]])
	let frame=0,revealTimer=0,finishTimer=0,stopped=false,revealed=false
	function beginReveal(){
		if(stopped||revealed)return
		revealed=true;cancel(frame);frame=0;update(1);reveal()
	}
	function tick(){
		if(stopped||revealed)return
		const elapsed=Math.max(0,now()-startedAt)
		update(timeline.sample(elapsed)[0])
		if(elapsed>=storyDuration)beginReveal()
		else frame=request(tick)
	}
	function destroy(){stopped=true;cancel(frame);clock.clearTimeout(revealTimer);clock.clearTimeout(finishTimer);frame=0}
	function complete(){if(stopped)return;beginReveal();destroy();finish()}
	revealTimer=clock.setTimeout(beginReveal,storyDuration)
	finishTimer=clock.setTimeout(complete,OPENING_DURATION_MS)
	tick()
	return{destroy,skip:complete}
}
