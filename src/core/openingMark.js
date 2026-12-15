export const openingColors = ['#087cfa', '#8b46f6', '#00b85e', '#f6a526', '#e64d83', '#12b8c7']

// Each piece keeps its own offset so the final ring stays deliberately staggered.
const radial = [12, -8, 14, -10, 9, -13]
const tangent = [4, -5, 3, 5, -4, -3]
const tilt = [5, -4, 6, -5, 4, -6]
export function openingMarks(progress = 1) {
	const clamped = Math.max(0, Math.min(1, Number(progress) || 0))
	const p = clamped * clamped * (3 - 2 * clamped)
	return openingColors.map((color, index) => {
		const angle = index * Math.PI / 3, startX = 55 + 60 * index
		const endX = 205 + (65 + radial[index]) * Math.cos(angle) - tangent[index] * Math.sin(angle)
		const endY = 80 + (65 + radial[index]) * Math.sin(angle) + tangent[index] * Math.cos(angle)
		const morphX = startX + (endX - startX) * p, morphY = 80 + (endY - 80) * p
		const spin = 2 * Math.PI * p
		const x = 205 + (morphX - 205) * Math.cos(spin) - (morphY - 80) * Math.sin(spin)
		const y = 80 + (morphX - 205) * Math.sin(spin) + (morphY - 80) * Math.cos(spin)
		const rotation = (360 + index * 60 + tilt[index]) * p
		return { color, x, y, rotation, transform: `translate(${x} ${y}) rotate(${rotation})` }
	})
}

const chevron = [[-8.46,-32.65],[10.392,0],[-8.46,32.65],[-24.04,23.65],[-10.392,0],[-24.04,-23.65]]
const chevronSamples = chevron.flatMap((point, index) => Array.from({length:4}, (_, step) => {
	const next = chevron[(index + 1) % chevron.length], t = step / 4
	return [point[0] + (next[0] - point[0]) * t, point[1] + (next[1] - point[1]) * t]
}))
const smooth = value => { const t = Math.max(0,Math.min(1,value)); return t*t*(3-2*t) }
export function openingBirth(value = 1) {
	const birth = Math.max(0,Math.min(1,Number(value)||0)), unfold = smooth((birth-.28)/.72), colorMix = smooth(birth/.32)
	const outer = 79 + 6*smooth(birth/.28), inner = 77 - 10*smooth(birth/.28)
	const arc = Array.from({length:24},(_,index)=>{
		const outside=index<12, step=outside?index:23-index, angle=(-30+step/11*60)*Math.PI/180, radius=outside?outer:inner
		const source=[radius*Math.cos(angle)-65,radius*Math.sin(angle)], target=chevronSamples[index]
		return source.map((n,axis)=>n+(target[axis]-n)*unfold)
	})
	const marks = openingColors.map((color,index)=>{
		const angle=index*Math.PI/3, startX=205+65*Math.cos(angle), startY=80+65*Math.sin(angle)
		const x=startX+(55+60*index-startX)*unfold, y=startY+(80-startY)*unfold
		const rgb=color.match(/\w\w/g).map(channel=>Math.round(255+(parseInt(channel,16)-255)*colorMix))
		return {color:`rgb(${rgb.join(',')})`,x,y,rotation:index*60+(360-index*60)*unfold,transform:`translate(${x} ${y}) rotate(${index*60+(360-index*60)*unfold})`}
	})
	return {marks,shape:arc.map(([x,y],index)=>`${index?'L':'M'}${x.toFixed(3)} ${y.toFixed(3)}`).join('')+'Z'}
}
