import { createJourneyTrack } from './journeyMotion.js'

const clamp = value => Math.max(0, Math.min(1, Number(value) || 0))
const mix = (a, b, t) => a + (b - a) * t
export function journeyGate(value, start, end) {
	const t = clamp((value - start) / (end - start))
	return t * t * (3 - 2 * t)
}
export function openingSequence(value) {
	const progress = clamp(value)
	return {
		progress,
		birth: clamp((progress - .72) / .10),
		legacyProgress: clamp((progress - .82) / .18),
		markOpacity: journeyGate(progress, .71, .735),
		blueOpacity: 1 - journeyGate(progress, .82, .91)
	}
}

const cameras = [
	[0, 450, 620, 1.12], [.13, 960, 590, .98], [.28, 1700, 650, 1.14],
	[.43, 2870, 720, 1.02], [.51, 3250, 620, 2.45]
]
const cosmicTrack=createJourneyTrack(cameras.map(([time,...value])=>[time,value]))
function cameraAt(progress) {
	const [x,y,zoom]=cosmicTrack.sample(progress)
	return{x,y,zoom}
}
const matrix = camera => `translate(800 450) scale(${camera.zoom}) translate(${-camera.x} ${-camera.y})`
export const cosmicBeamPath = 'M440 600L2880 720'
// Source -> 45-degree splitter -> perpendicular mirrors -> splitter -> detector.
export const interferometerPaths = {
	incident: 'M450 450H800',
	horizontal: 'M800 450H1100',
	vertical: 'M800 450V220',
	horizontalReturn: 'M1100 456H806',
	verticalReturn: 'M806 220V450',
	combined: 'M800 450V675'
}
export function lightJourneyState(value, { width = 1600, height = 900, iconWidth = 1200 } = {}) {
	const sequence = openingSequence(value), p = sequence.progress
	const cosmicCamera = cameraAt(p), labMove = journeyGate(p, .595, .69)
	const screenScale = Math.max(Math.max(1, width) / 1600, Math.max(1, height) / 900)
	const labCamera = { x: 800, y: mix(450, 675, labMove), zoom: mix(.9, iconWidth / (480 * screenScale), labMove) }
	const rayProgress = clamp((p - .025) / .465)
	const stage = p < .16 ? 0 : p < .34 ? 1 : p < .50 ? 2 : p < .625 ? 3 : p < .72 ? 4 : 5
	return {
		...sequence, stage,
		cosmicTransform: matrix(cosmicCamera), labTransform: matrix(labCamera),
		cosmicCamera, labCamera, rayProgress,
		cosmosOpacity: 1 - journeyGate(p, .47, .535),
		labOpacity: journeyGate(p, .47, .535) * (1 - journeyGate(p, .72, .76)),
		hardwareOpacity: 1 - journeyGate(p, .625, .69),
		fringeOpacity: journeyGate(p, .60, .635) * (1 - journeyGate(p, .715, .755)),
		incident: journeyGate(p, .495, .535), arms: journeyGate(p, .535, .57),
		returns: journeyGate(p, .57, .605), combined: journeyGate(p, .60, .635)
	}
}

export function solarContour(radius, phase = 0) {
	return Array.from({ length: 181 }, (_, index) => {
		const angle = index / 180 * Math.PI * 2
		const r = radius + Math.sin(angle * 17 + phase) * 5 + Math.sin(angle * 29 - phase) * 3
		return `${index ? 'L' : 'M'}${(Math.cos(angle) * r).toFixed(2)} ${(Math.sin(angle) * r).toFixed(2)}`
	}).join('') + 'Z'
}
export const journeyStars = Array.from({ length: 82 }, (_, index) => ({
	x: (index * 947 + 113) % 3900 - 180,
	y: (index * 367 + 91) % 1400,
	r: index % 11 === 0 ? 2 : .8,
	opacity: .14 + index % 5 * .045
}))
