<template>
	<view class="page page-lab" :class="[{ 'theme-dark': isDark }, paletteClass]">
		<app-header :back="true" />

		<view class="shell">
			<view class="page-head">
				<text class="eyebrow">Interactive Note · 可执行卡片</text>
				<text class="page-title">公式不只是文本。</text>
				<text class="page-desc">
					改参数、看曲线、验证结论——把静态笔记变成可以运行的实验。
				</text>
			</view>

			<view class="lab-card">
				<view class="lab-card-head">
					<view class="lab-card-copy">
						<text class="lab-card-kicker">SHM · 01</text>
						<text class="lab-card-title">简谐振动 · 可执行知识卡片</text>
					</view>
					<text class="lab-card-badge">LIVE</text>
				</view>

				<view class="formula-entry">
					<text class="entry-label">输入公式 / Formula</text>
					<view class="entry-row">
						<input
							v-model="formulaInput"
							class="entry-input"
							maxlength="48"
							placeholder="例如 2*cos(6.28*t+1.57)"
							:placeholder-style="isDark ? 'color: #8e7f9a' : 'color: #8c8c8f'"
						/>
						<text class="entry-apply" @click="applyFormula">应用</text>
					</view>
					<text class="entry-hint">支持 A*cos(B*t+φ) / A*sin(B*t+φ)，φ 为初相位（rad），可省略</text>
				</view>

				<text class="formula-display">{{ formulaText }}</text>

				<view class="graph-wrap">
					<view
						class="graph"
						role="img"
						aria-label="简谐振动曲线"
						:style="{ backgroundImage: `url(&quot;${graphSvg}&quot;)` }"
					></view>
				</view>

				<view class="slider-block">
					<view class="slider-head">
						<text class="slider-label">振幅 A</text>
						<text class="slider-value">{{ amplitude.toFixed(1) }} m</text>
					</view>
					<slider
						:value="amplitude"
						:min="0.5"
						:max="4"
						:step="0.1"
						:block-size="20"
						:activeColor="sliderColor"
						:backgroundColor="sliderTrackColor"
						@changing="onAmplitude"
						@change="onAmplitude"
					/>
				</view>

				<view class="slider-block">
					<view class="slider-head">
						<text class="slider-label">频率 f</text>
						<text class="slider-value">{{ frequency.toFixed(1) }} Hz</text>
					</view>
					<slider
						:value="frequency"
						:min="0.2"
						:max="2"
						:step="0.1"
						:block-size="20"
						:activeColor="sliderColor"
						:backgroundColor="sliderTrackColor"
						@changing="onFrequency"
						@change="onFrequency"
					/>
				</view>

				<view class="slider-block">
					<view class="slider-head">
						<text class="slider-label">初相位 φ</text>
						<text class="slider-value">{{ phase.toFixed(2) }} rad</text>
					</view>
					<slider
						:value="phase"
						:min="-6.28"
						:max="6.28"
						:step="0.01"
						:block-size="20"
						:activeColor="sliderColor"
						:backgroundColor="sliderTrackColor"
						@changing="onPhase"
						@change="onPhase"
					/>
				</view>

				<view class="lab-meta">
					<text class="meta-item">周期 T = {{ period }} s</text>
					<text class="meta-item">角频率 ω = {{ omega }} rad/s</text>
					<text class="meta-item">波形 {{ waveType === 'cos' ? '余弦' : '正弦' }}</text>
				</view>
			</view>

			<view class="lab-foot">
				<text class="lab-foot-title">这是一个小型仿真</text>
				<text class="lab-foot-desc">
					拖动滑块或改公式，曲线、周期与角频率会同步更新。相位改变曲线的位置，不改变周期。后续可以把这张卡片作为笔记里的知识块。
				</text>
			</view>
		</view>
	</view>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { isDark } from '../../src/theme.js'
import { currentAccent, paletteClass } from '../../src/core/palette.js'
import AppHeader from '../../components/app-header/app-header.vue'

const amplitude = ref(2)
const frequency = ref(1)
const waveType = ref('cos')
const phase = ref(0)
const formulaInput = ref('2*cos(6.28*t)')

const omega = computed(() => (2 * Math.PI * frequency.value).toFixed(2))
const period = computed(() => (1 / frequency.value).toFixed(2))
const sliderColor = computed(() => (isDark.value ? currentAccent(true) : '#19191c'))
const sliderTrackColor = computed(() => isDark.value ? 'rgba(255, 255, 255, 0.22)' : 'rgba(25, 25, 28, 0.12)')
const phaseTerm = computed(() => `${phase.value < 0 ? '-' : '+'}${Math.abs(phase.value).toFixed(2)}`)

const formulaText = computed(
	() => `x(t) = ${amplitude.value.toFixed(1)} ${waveType.value}(${omega.value}t ${phaseTerm.value})`
)

// 滑块变化时，把输入框同步成当前公式
function syncFormulaInput() {
	formulaInput.value = `${amplitude.value.toFixed(1)}*${waveType.value}(${omega.value}*t${phaseTerm.value})`
}
watch([amplitude, frequency, waveType, phase], syncFormulaInput)

const graphSvg = computed(() => buildGraphSvg())

function applyFormula() {
	const cleaned = String(formulaInput.value || '')
		.toLowerCase()
		.replace(/\s+/g, '')
		.replace(/×/g, '*')

	const match = cleaned.match(
		/^([+-]?(?:\d+\.?\d*|\.\d+))\*?(cos|sin)\(([+-]?(?:\d+\.?\d*|\.\d+))\*?t([+-](?:\d+\.?\d*|\.\d+))?\)$/
	)

	if (!match) {
		uni.showToast({
			title: '请输入 A*cos(B*t+φ) 或 A*sin(B*t+φ)',
			icon: 'none'
		})
		return
	}

	const nextAmplitude = Number(match[1])
	const nextFrequency = Number(match[3]) / (2 * Math.PI)
	const nextPhase = Number(match[4] || 0)

	if (
		!Number.isFinite(nextAmplitude) ||
		!Number.isFinite(nextFrequency) ||
		!Number.isFinite(nextPhase) ||
		Math.abs(nextPhase) > 6.28 ||
		nextAmplitude < 0.5 ||
		nextAmplitude > 4 ||
		nextFrequency < 0.2 ||
		nextFrequency > 2
	) {
		uni.showToast({
			title: '振幅 0.5–4，频率 0.2–2，相位 ±6.28',
			icon: 'none'
		})
		return
	}

	amplitude.value = Number(nextAmplitude.toFixed(1))
	frequency.value = Number(nextFrequency.toFixed(1))
	waveType.value = match[2]
	phase.value = Number(nextPhase.toFixed(2))
	syncFormulaInput()

	uni.showToast({ title: '公式已应用', icon: 'none' })
}

function onAmplitude(event) {
	const value = Number(event.detail.value)
	if (Number.isFinite(value)) amplitude.value = value
}

function onFrequency(event) {
	const value = Number(event.detail.value)
	if (Number.isFinite(value)) frequency.value = value
}

function onPhase(event) {
	const value = Number(event.detail.value)
	if (Number.isFinite(value)) phase.value = value
}

function buildGraphSvg() {
	const width = 560
	const height = 280
	const left = 48
	const right = 24
	const top = 20
	const bottom = 36
	const plotWidth = width - left - right
	const plotHeight = height - top - bottom
	const yMax = 4

	const x = value => left + (value / 2) * plotWidth
	const y = value => top + ((yMax - value) / (2 * yMax)) * plotHeight

	const textColor = isDark.value ? '#8f8f98' : '#8a8a8f'
	const gridColor = isDark.value ? 'rgba(255, 255, 255, 0.08)' : '#ececec'
	const axisColor = isDark.value ? 'rgba(255, 255, 255, 0.18)' : '#d9d9d9'
	const curveColor = isDark.value ? '#9db8ff' : '#4a8fd8'

	const points = []

	for (let index = 0; index <= 220; index += 1) {
		const t = (2 * index) / 220
		const angle = 2 * Math.PI * frequency.value * t + phase.value
		const value =
			amplitude.value * (waveType.value === 'sin' ? Math.sin(angle) : Math.cos(angle))
		points.push(`${x(t).toFixed(1)},${y(value).toFixed(1)}`)
	}

	let grid = ''

	for (const value of [-4, -2, 0, 2, 4]) {
		const yy = y(value)
		grid += `<line x1="${left}" y1="${yy}" x2="${width - right}" y2="${yy}" stroke="${value === 0 ? axisColor : gridColor}" stroke-width="${value === 0 ? 1.4 : 1}"/>`
		grid += `<text x="${left - 10}" y="${yy + 4}" text-anchor="end" fill="${textColor}" font-size="12" font-family="sans-serif">${value}</text>`
	}

	for (const value of [0, 1, 2]) {
		grid += `<line x1="${x(value)}" y1="${top}" x2="${x(value)}" y2="${height - bottom}" stroke="${gridColor}" stroke-width="1"/>`
		grid += `<text x="${x(value)}" y="${height - 12}" text-anchor="middle" fill="${textColor}" font-size="12" font-family="sans-serif">${value}${value === 2 ? 's' : ''}</text>`
	}

	const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="简谐振动曲线"><rect width="${width}" height="${height}" fill="none"/>${grid}<path d="M ${points.join(' L ')}" fill="none" stroke="${curveColor}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`

	return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}
</script>

<style scoped>
.page-lab {
	padding-bottom: 88px;
}

.page-head {
	padding: 48px 0 28px;
}

.page-title {
	display: block;
	margin-top: 10px;
	font-family: var(--font-display);
	font-size: clamp(30px, 6vw, 44px);
	font-weight: 600;
	line-height: 1.2;
	letter-spacing: -0.03em;
}

.page-desc {
	display: block;
	max-width: 620px;
	margin-top: 12px;
	color: var(--muted);
	font-size: 14px;
	line-height: 1.8;
}

.lab-card {
	position: relative;
	margin-top: 12px;
	padding: 26px;
	background: linear-gradient(180deg, var(--surface-top) 0%, var(--surface-bottom) 100%);
	border: 1px solid var(--surface-border);
	border-radius: var(--r-lg);
	box-shadow: var(--shadow-lg), var(--edge-highlight);
}

.lab-card-head {
	display: flex;
	align-items: flex-start;
	justify-content: space-between;
	gap: 16px;
}

.lab-card-copy {
	display: flex;
	flex-direction: column;
	gap: 8px;
	min-width: 0;
}

.lab-card-kicker {
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: 9px;
	letter-spacing: 0.14em;
	text-transform: uppercase;
}

.lab-card-title {
	font-family: var(--font-display);
	font-size: clamp(20px, 3.6vw, 26px);
	font-weight: 600;
	line-height: 1.3;
	letter-spacing: -0.02em;
}

.lab-card-badge {
	flex-shrink: 0;
	padding: 4px 8px;
	background: rgba(0, 216, 134, 0.1);
	border: 1px solid rgba(0, 216, 134, 0.24);
	border-radius: var(--r-sm);
	color: var(--moss);
	font-family: var(--font-mono);
	font-size: 8px;
	letter-spacing: 0.12em;
}

.formula-entry {
	margin-top: 24px;
	padding: 16px;
	background: var(--blue-wash);
	border: 1px solid var(--frame);
	border-radius: var(--r-md);
}

.entry-label {
	display: block;
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: 9px;
	letter-spacing: 0.12em;
	text-transform: uppercase;
}

.entry-row {
	display: flex;
	align-items: center;
	gap: 12px;
	margin-top: 8px;
}

.entry-input {
	flex: 1;
	min-width: 0;
	height: 34px;
	padding: 0 12px;
	background: var(--surface-top);
	border: 1px solid var(--line-strong);
	border-radius: var(--r-sm);
	color: var(--ink);
	font-family: var(--font-mono);
	font-size: 13px;
}

.entry-apply {
	flex-shrink: 0;
	padding: 8px 12px;
	background: var(--fill);
	border-radius: var(--r-sm);
	color: var(--onfill);
	font-size: 11px;
	cursor: pointer;
}

.entry-hint {
	display: block;
	margin-top: 8px;
	color: var(--faint);
	font-size: 10px;
	line-height: 1.6;
}

.formula-display {
	display: block;
	margin-top: 30px;
	color: var(--ink);
	font-family: "Times New Roman", serif;
	font-size: clamp(28px, 5vw, 40px);
	line-height: 1.3;
	text-align: center;
	letter-spacing: 0.01em;
}

.graph-wrap {
	margin-top: 18px;
	padding: 4px 0;
}

.graph {
	width: 100%;
	aspect-ratio: 2 / 1;
	background-repeat: no-repeat;
	background-position: center;
	background-size: 100% 100%;
}

.slider-block {
	margin-top: 20px;
}

.slider-head {
	display: flex;
	align-items: baseline;
	justify-content: space-between;
	gap: 12px;
	margin-bottom: 4px;
}

.slider-label {
	color: var(--ink-2);
	font-size: 13px;
	font-weight: 500;
}

.slider-value {
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: 10px;
	letter-spacing: 0.06em;
}

.lab-meta {
	display: flex;
	flex-wrap: wrap;
	gap: 10px 20px;
	margin-top: 26px;
	padding-top: 18px;
	border-top: 1px solid var(--line);
}

.meta-item {
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: 9px;
	letter-spacing: 0.06em;
}

.lab-foot {
	max-width: 680px;
	margin: 28px auto 0;
	text-align: center;
}

.lab-foot-title {
	display: block;
	color: var(--ink-2);
	font-size: 13px;
	font-weight: 600;
}

.lab-foot-desc {
	display: block;
	margin-top: 6px;
	color: var(--faint);
	font-size: 11px;
	line-height: 1.8;
}

@media (min-width: 900px) {
	.page-head {
		padding-top: 64px;
	}

	.lab-card {
		max-width: 760px;
		margin-right: auto;
		margin-left: auto;
		padding: 32px;
	}
}

@media (max-width: 600px) {
	.lab-card {
		padding: 18px;
	}

	.formula-entry {
		padding: 12px;
	}

	.entry-input {
		font-size: 12px;
	}

	.graph-wrap {
		margin-top: 10px;
	}
}
</style>
