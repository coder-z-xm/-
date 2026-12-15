<template>
	<view ref="root" class="hero-wordmark" role="heading" aria-level="1" :aria-label="title" :class="{ 'is-intro': intro, 'reduce-motion': reducedMotion }" :style="{ '--play-state': visible && (openingState.entered || openingState.revealing) ? 'running' : 'paused' }">
		<!-- #ifdef H5 -->
		<svg v-for="(line, lineIndex) in artwork.lines" :key="lineIndex" class="wordmark-line" :viewBox="`0 0 ${line.width} ${artwork.height}`" :style="{ '--line-ratio': line.width / totalWidth, '--stacked-ratio': line.width / maxWidth }" aria-hidden="true" focusable="false">
			<g v-for="(letter, letterIndex) in line.letters" :key="letter.index" class="letter" :data-hover-state="states[letter.index] || 'idle'" :transform="`translate(${letter.x} 0)`" :style="{ '--letter-delay': `${450 + letter.index * 40}ms`, color: letterColor(line, letterIndex) }">
				<defs><clipPath :id="`${clipPrefix}-${letter.index}`"><path :d="letter.path" /></clipPath></defs>
				<path class="stroke" :d="letter.path" :clip-path="`url(#${clipPrefix}-${letter.index})`" />
				<path class="fill" :d="letter.path" />
				<g v-for="(point, pointIndex) in letter.points" :key="pointIndex" class="point" :style="{ '--point-delay': `${pointIndex * 35}ms` }">
					<circle class="intro-large" :cx="point[0]" :cy="point[1]" r="5.4" />
					<circle class="intro-small" :cx="point[0]" :cy="point[1]" r="3.3" @animationend="finishPoint(letter.index, pointIndex)" />
					<circle class="hover-large" :cx="point[0]" :cy="point[1]" r="5.4" />
					<circle class="hover-small" :cx="point[0]" :cy="point[1]" r="3.3" />
				</g>
				<rect class="hit-area" x="0" y="0" :width="letter.advance" :height="artwork.height" @pointerenter="enter(letter, $event)" @pointerleave="leave(letter)" @mouseenter="enter(letter, $event)" @mouseleave="leave(letter)" @pointerdown="touch(letter, $event)" />
			</g>
		</svg>
		<!-- #endif -->
		<!-- #ifndef H5 -->
		<text v-for="line in artwork.lines" :key="line.text" class="fallback-line"><text v-for="(letter, letterIndex) in line.letters" :key="letter.index" :style="{ color: letterColor(line, letterIndex) }">{{ letter.character }}</text></text>
		<!-- #endif -->
	</view>
</template>

<script setup>
import { getCurrentInstance, onBeforeUnmount, onMounted, ref } from 'vue'
import artwork from '../../src/data/heroWordmark.json'
import { openingState } from '../../src/core/siteOpening.js'

// Adapted from the user's Desktop/openai字效/index.html; paths use only the homepage wording.
const titleAccents = [
	{ text: '想法', color: '#087CFA' },
	{ text: '自己', color: '#924FF7' },
	{ text: '位置', color: '#04B84C' }
]
function letterColor(line, index) {
	for (const accent of titleAccents) {
		const start = line.text.indexOf(accent.text)
		if (start >= 0 && index >= start && index < start + accent.text.length) return accent.color
	}
	return undefined
}
const title = artwork.lines.map(line => line.text).join('，')
const maxWidth = Math.max(...artwork.lines.map(line => line.width))
const totalWidth = artwork.lines.reduce((width, line) => width + line.width, 0)
const clipPrefix = `hero-glyph-${getCurrentInstance().uid}`
const letters = artwork.lines.flatMap(line => line.letters)
const lastPoint = letters.map(letter => ({
	index: letter.index, point: letter.points.length - 1,
	end: 450 + letter.index * 40 + (letter.points.length - 1) * 35 + 240
})).reduce((last, point) => point.end > last.end ? point : last)
const root = ref(null)
const intro = ref(false)
const visible = ref(true)
const reducedMotion = ref(false)
const states = ref({})
const hovering = new Set()
const timers = new Map()
let observer, motionQuery, started = false

function schedule(index, callback, delay) {
	clearTimeout(timers.get(index))
	timers.set(index, setTimeout(() => { timers.delete(index); callback() }, delay))
}
function release(letter) {
	states.value[letter.index] = 'releasing'
	schedule(letter.index, () => { states.value[letter.index] = 'idle' }, 200)
}
function play(letter) {
	if (intro.value || reducedMotion.value || !visible.value) return
	const state = states.value[letter.index]
	if (state === 'playing' || state === 'active') return
	states.value[letter.index] = 'playing'
	schedule(letter.index, () => {
		if (hovering.has(letter.index)) states.value[letter.index] = 'active'
		else release(letter)
	}, 91 + 35 * (letter.points.length - 1))
}
function enter(letter, event) {
	if (event.pointerType === 'touch') return
	hovering.add(letter.index)
	// Mouse hover takes over immediately, even while the intro is still playing.
	intro.value = false
	play(letter)
}
function leave(letter) {
	hovering.delete(letter.index)
	if (states.value[letter.index] === 'active' || states.value[letter.index] === 'playing') release(letter)
}
function touch(letter, event) {
	if (event.pointerType === 'touch') play(letter)
}
function finishPoint(index, point) {
	if (lastPoint.index !== index || lastPoint.point !== point) return
	intro.value = false
	for (const letter of letters) if (hovering.has(letter.index)) play(letter)
}
function resetHover() {
	for (const timer of timers.values()) clearTimeout(timer)
	timers.clear()
	hovering.clear()
	states.value = {}
}
function updateMotion() {
	reducedMotion.value = motionQuery.matches
	if (reducedMotion.value) { intro.value = false; resetHover() }
}
onMounted(() => {
	// #ifdef H5
	motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
	updateMotion()
	motionQuery.addEventListener?.('change', updateMotion)
	const target = root.value?.$el || root.value
	const show = (inView) => {
		visible.value = inView
		if (inView && !started) { started = true; intro.value = !reducedMotion.value }
		if (!inView) resetHover()
	}
	if (target && typeof IntersectionObserver !== 'undefined') {
		observer = new IntersectionObserver(entries => show(entries[0].isIntersecting), { threshold: 0.15 })
		observer.observe(target)
	} else show(true)
	// #endif
})
onBeforeUnmount(() => {
	observer?.disconnect()
	motionQuery?.removeEventListener?.('change', updateMotion)
	resetHover()
})
</script>

<style scoped>
.hero-wordmark { --line-gap: clamp(10px, 2vw, 24px); display: flex; align-items: flex-start; gap: var(--line-gap); width: 100%; max-width: 100%; color: inherit; }
.wordmark-line { display: block; flex: none; width: calc((100% - var(--line-gap)) * var(--line-ratio)); height: auto; overflow: visible; fill: currentColor; }
.stroke, .fill, .point { pointer-events: none; }
.stroke { fill: none; stroke: currentColor; stroke-width: 2.3; stroke-linejoin: round; opacity: 0; }
.fill { opacity: 1; }
.intro-large, .intro-small, .hover-large, .hover-small { opacity: 0; }
.hit-area { fill: transparent; pointer-events: all; }
.fill, .stroke { transition: opacity 120ms ease 60ms; }
.hover-large, .hover-small { transition: opacity 90ms ease 40ms; }
.is-intro .stroke { animation: wm-outline .28s step-end forwards; animation-delay: calc(var(--letter-delay) + .16s); }
.is-intro .fill { animation: wm-show 1ms linear backwards; animation-delay: calc(var(--letter-delay) + .44s); }
.is-intro .intro-large, .is-intro .intro-small { animation: wm-point-large .24s linear forwards; animation-delay: calc(var(--letter-delay) + var(--point-delay)); }
.is-intro .intro-small { animation-name: wm-point-small; }
.is-intro .stroke, .is-intro .fill, .is-intro .intro-large, .is-intro .intro-small { animation-play-state: var(--play-state, running); }
.letter[data-hover-state="playing"] .stroke, .letter[data-hover-state="active"] .stroke { opacity: 1; transition-delay: 0s; }
.letter[data-hover-state="playing"] .fill, .letter[data-hover-state="active"] .fill { opacity: 0; transition-delay: 0s; }
.letter[data-hover-state="playing"] .hover-large { animation: wm-hover-point 90ms step-end var(--point-delay) forwards; transition-delay: 0s; }
.letter[data-hover-state="playing"] .hover-small { opacity: 1; transition-delay: calc(var(--point-delay) + 90ms); }
.letter[data-hover-state="active"] .hover-small { opacity: 1; transition-delay: 0s; }
.fallback-line { display: block; font-family: var(--font-display); font-size: var(--type-xl-size); font-weight: var(--type-xl-weight); line-height: var(--type-xl-line); letter-spacing: var(--type-xl-track); }
@media (max-width: 700px) {
	.hero-wordmark { display: block; }
	.wordmark-line { width: calc(100% * var(--stacked-ratio)); }
}
@keyframes wm-outline { 0% { opacity: 1; } to { opacity: 0; } }
@keyframes wm-show { from { opacity: 0; } to { opacity: 1; } }
@keyframes wm-point-large { 0%, 8.18% { opacity: 1; } 8.19%, to { opacity: 0; } }
@keyframes wm-point-small { 0%, 8.18% { opacity: 0; } 8.19%, 78% { opacity: 1; } 78.01%, to { opacity: 0; } }
@keyframes wm-hover-point { from { opacity: 1; } to { opacity: 0; } }
/* Native hover also works before Vue's event handler runs; no click is required. */
@media (hover: hover) {
	.letter:hover .stroke { animation: none; opacity: 1; transition-delay: 0s; }
	.letter:hover .fill { animation: none; opacity: 0; transition-delay: 0s; }
	.letter:hover .hover-small { opacity: 1; transition-delay: calc(var(--point-delay) + 90ms); }
}
.reduce-motion .letter .fill { animation: none; opacity: 1; transition: none; }
.reduce-motion .letter .stroke, .reduce-motion .letter circle { animation: none; opacity: 0; transition: none; }
@media (prefers-reduced-motion: reduce) {
	.hero-wordmark .letter .fill { animation: none; opacity: 1; transition: none; }
	.hero-wordmark .letter .stroke, .hero-wordmark .letter circle { animation: none; opacity: 0; transition: none; }
}
</style>
