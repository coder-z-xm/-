<template>
	<view class="formula-card">
		<view class="card-head">
			<view class="card-copy">
				<text class="card-kicker">{{ template.kicker || template.category }}</text>
				<text class="card-title">{{ template.name }}</text>
			</view>
			<text class="card-badge">{{ readonly ? '已保存' : 'LIVE' }}</text>
		</view>
		<view v-if="!readonly && (localCard.type === 'shm' || localCard.type === 'custom')" class="formula-entry">
			<text class="entry-label">{{ localCard.type === 'shm' ? '输入公式 / Formula' : 'y = f(x) · 自由变量自动生成滑块' }}</text>
			<view class="entry-row">
				<input v-model="formulaInput" class="entry-input" :maxlength="localCard.type === 'shm' ? 48 : 300" :placeholder="localCard.type === 'shm' ? '2*cos(6.28*t+1.57)' : 'a*x^2+b*x+c'" @confirm="applyFormula" />
				<button class="small-button" @click="applyFormula">应用</button>
			</view>
			<text class="entry-hint">{{ localCard.type === 'shm' ? '支持 A*cos(B*t+φ) / A*sin(B*t+φ)，初相位可省略' : '支持 + − * / ^、2x、括号乘法、sin / sqrt / ln 等函数；π 写作 pi' }}</text>
			<text v-if="inputError" class="entry-error" role="alert">{{ inputError }}</text>
		</view>
		<view class="formula-zone">
			<text class="formula-display">{{ formula }}</text>
			<button v-if="imageToggle" class="graph-toggle" :class="{ 'is-open': showGraph }" :aria-expanded="showGraph ? 'true' : 'false'" @click="toggleGraph()">{{ showGraph ? '收起图像' : '查看图像' }}</button>
		</view>
		<view v-if="showGraph" class="graph-stage">
			<view class="graph-toolbar">
				<button class="graph-button" aria-label="放大图形" @click="zoomView(0.8)">＋</button>
				<button class="graph-button" aria-label="缩小图形" @click="zoomView(1.25)">−</button>
				<button class="graph-button" @click="resetView">复位</button>
				<button class="graph-button" :class="{ active: panEnabled }" @click="panEnabled = !panEnabled">{{ panEnabled ? '平移已开启' : '拖动平移' }}</button>
				<button v-if="derivativeAllowed" class="graph-button" :class="{ active: showDerivative }" @click="showDerivative = !showDerivative">{{ showDerivative ? '隐藏数值导数' : '显示数值导数' }}</button>
				<button v-if="template.mode === 'surface3d'" class="graph-button" :class="{ active: sectionEnabled }" @click="sectionEnabled = !sectionEnabled">{{ sectionEnabled ? '关闭剖面' : '剖面分析' }}</button>
			</view>
			<view v-if="graph" ref="graphEl" class="graph" :class="{ 'can-pan': panEnabled }" role="img" tabindex="0" :aria-label="graphAria" :style="{ backgroundImage: `url(&quot;${graph.dataUri}&quot;)` }">
				<view v-if="selectedPoint" class="graph-point" :style="{ left: selectedPoint.left + '%', top: selectedPoint.top + '%' }"></view>
			</view>
			<text v-if="selectedPoint" class="point-readout">{{ selectedPoint.label }} · 采样点 ({{ coordinate(selectedPoint.x) }}, {{ coordinate(selectedPoint.y) }})</text>
			<text v-else class="point-hint">{{ graphHint }}</text>
			<text v-if="showDerivative && derivativeAllowed" class="derivative-hint">绿色虚线为数值差分近似；不可导点与不稳定采样会断开。</text>
			<text v-if="graphResult.error" class="entry-error">{{ graphResult.error }}</text>
			<view v-if="sectionEnabled && template.mode === 'surface3d'" class="section-panel">
				<view class="graph-toolbar">
					<text>剖切平面</text>
					<button v-for="axis in ['x', 'y', 'z']" :key="axis" class="graph-button" :class="{ active: sectionAxis === axis }" @click="sectionAxis = axis">{{ axis }} = 常数</button>
				</view>
				<text class="point-readout">{{ sectionAxis }} = {{ sectionOffset.toFixed(2) }}</text>
				<slider :value="sectionOffset" :min="sectionRange[0]" :max="sectionRange[1]" :step="0.01" :activeColor="accent" :block-size="20" @changing="changeSection" @change="changeSection" />
				<view v-if="sectionGraph" class="graph" role="img" :aria-label="'独立剖线图，平面 ' + sectionAxis + ' = ' + sectionOffset" :style="{ backgroundImage: `url(&quot;${sectionGraph.dataUri}&quot;)` }"></view>
				<text class="point-hint">{{ sectionData?.segments.length ? `剖线长度约 ${sectionData.length.toFixed(3)}，${sectionData.segments.length} 条采样线段` : '当前平面未截出可见剖线' }}。网格求交近似；改变平面位置可单独观察剖线。</text>
				<text v-if="sectionData?.coincident" class="point-hint">平面与部分网格面重合，该部分没有唯一剖线。</text>
				<button v-if="sectionData?.segments.length" class="graph-button" @click="copySection">复制剖线坐标</button>
			</view>
			<view class="color-picker">
				<text class="color-label">图形颜色</text>
				<view class="color-options">
					<button class="color-option auto" :class="{ active: !graphColor }" @click="setGraphColor(null)">自动</button>
					<button v-for="option in graphColors" :key="option.value" class="color-option" :class="{ active: graphColor === option.value }" :style="{ backgroundColor: option.value }" :aria-label="'图形颜色 ' + option.label" @click="setGraphColor(option.value)"></button>
				</view>
			</view>
		</view>
		<text class="formula-note">{{ template.note }}</text>
		<view v-for="parameter in parameters" :key="parameter.key" class="slider-block">
			<view class="slider-head">
				<text class="slider-label">{{ parameter.label || parameter.key }}</text>
				<view class="slider-controls">
					<text class="slider-value">{{ localCard.params[parameter.key] }} {{ parameter.unit || '' }}</text>
					<button v-if="!readonly" class="play-button" :aria-label="(animationKey === parameter.key ? '暂停' : '往复播放') + (parameter.label || parameter.key)" @click="toggleAnimation(parameter)">{{ animationKey === parameter.key ? 'Ⅱ 暂停' : '▷ 播放' }}</button>
				</view>
			</view>
			<slider :value="localCard.params[parameter.key]" :min="parameter.min" :max="parameter.max" :step="parameter.step" :disabled="readonly" :block-size="20" :activeColor="accent" :backgroundColor="isDark ? 'rgba(255,255,255,.22)' : 'rgba(25,25,28,.12)'" @changing="changeParameter(parameter.key, $event, false)" @change="changeParameter(parameter.key, $event, true)" />
		</view>
		<view class="card-meta">
			<text v-for="(item, index) in meta" :key="index" class="meta-item">{{ item }}</text>
		</view>
		<view v-if="showActions || saveable" class="card-actions">
			<button v-if="showActions" class="small-button" @click="$emit('add-to-note', snapshot())">加入笔记</button>
			<button v-if="showActions" class="small-button secondary" @click="copyCard">复制卡片</button>
			<button v-if="showActions" class="small-button secondary" @click="copyLink">复制实验链接</button>
			<button v-if="saveable && !readonly" class="small-button" @click="$emit('save', snapshot())">保存参数</button>
			<slot name="actions" :card="localCard"></slot>
		</view>
		<slot :card="localCard"></slot>
	</view>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { onHide } from '@dcloudio/uni-app'
import { isDark } from '../../src/theme.js'
import { currentAccent } from '../../src/core/palette.js'
import { SURFACE_DEFAULT_VIEW, SURFACE_MAX_ELEVATION, buildFormulaGraph, nearestFormulaPoint, panFormulaWindow, zoomFormulaWindow } from '../../src/core/formulaGraph.js'
import { sliceSurface, buildSectionGraph } from '../../src/core/surfaceSection.js'
import {
	buildFormulaCardLink, createFormulaCard, formulaAnimationValue, formulaCardText, formulaParameters, getFormulaTemplate,
	normalizeFormulaCard, parseShmFormula, validateCustomFormula
} from '../../src/core/formulaCards.js'

const props = defineProps({
	modelValue: { type: Object, default: null }, card: { type: Object, default: null },
	readonly: { type: Boolean, default: false }, showActions: { type: Boolean, default: false },
	saveable: { type: Boolean, default: false },
	// 只有写笔记的编辑器会传入 true：图像默认收起并显示“查看图像”按钮；
	// 交互卡片页、详情/分享阅读态都直接展示图像。
	imageToggle: { type: Boolean, default: false }
})
const emit = defineEmits(['update:modelValue', 'change', 'save', 'add-to-note', 'copy'])
const localCard = ref(normalizeFormulaCard(props.modelValue || props.card) || createFormulaCard('shm'))
const formulaInput = ref('')
const inputError = ref('')
const selectedPoint = ref(null)
const selectedAxis = ref(null)
const axisScale = ref({ x: 1, y: 1, z: 1 })
const graphEl = ref(null)
const animationKey = ref('')
const viewWindow = ref(null)
const viewAngles = ref({ ...SURFACE_DEFAULT_VIEW })
const showDerivative = ref(false)
const showGraph = ref(!props.imageToggle)
const sectionEnabled = ref(false), sectionAxis = ref('z'), sectionOffset = ref(0)
// Dragging is the primary way to move the drawing; the toolbar button can lock it.
const panEnabled = ref(true)
let animationFrame = 0
let graphDrag = null
let suppressPointUntil = 0
const accent = computed(() => currentAccent(isDark.value))
const graphColors = [
	{ value: '#4a72ca', label: '蓝' },
	{ value: '#6853ff', label: '靛蓝' },
	{ value: '#00824e', label: '绿' },
	{ value: '#009688', label: '青' },
	{ value: '#dd0064', label: '玫红' },
	{ value: '#b75300', label: '橙' },
	{ value: '#8a4fbf', label: '紫' },
	{ value: '#c25858', label: '红' }
]
const graphColor = ref(null)
const graphAccent = computed(() => graphColor.value || accent.value)
const colorKey = type => `zhixu:formula-color:v1:${type}`
function loadGraphColor(type = localCard.value.type) {
	if (typeof uni === 'undefined' || typeof uni.getStorageSync !== 'function') { graphColor.value = null; return }
	try {
		const saved = uni.getStorageSync(colorKey(type))
		graphColor.value = typeof saved === 'string' && /^#[0-9a-fA-F]{6}$/.test(saved) ? saved.toLowerCase() : null
	} catch { graphColor.value = null }
}
function setGraphColor(value) {
	graphColor.value = typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value) ? value.toLowerCase() : null
	try {
		if (typeof uni === 'undefined') return
		if (graphColor.value && typeof uni.setStorageSync === 'function') uni.setStorageSync(colorKey(localCard.value.type), graphColor.value)
		else if (!graphColor.value && typeof uni.removeStorageSync === 'function') uni.removeStorageSync(colorKey(localCard.value.type))
	} catch { /* 颜色偏好只是本机显示设置，存储失败不影响使用 */ }
}
const template = computed(() => getFormulaTemplate(localCard.value))
const parameters = computed(() => formulaParameters(template.value))
const derivativeAllowed = computed(() => !template.value.mode || template.value.mode === 'cartesian')
const sectionRange = computed(() => template.value.window?.[sectionAxis.value] || [-3, 3])
const sectionData = computed(() => sectionEnabled.value && template.value.mode === 'surface3d' ? sliceSurface(template.value, localCard.value.params, { axis: sectionAxis.value, offset: sectionOffset.value }) : null)
const sectionGraph = computed(() => sectionData.value ? buildSectionGraph(sectionData.value, { accent: graphAccent.value, dark: isDark.value }) : null)
watch(sectionRange, range => { sectionOffset.value = Math.min(range[1], Math.max(range[0], sectionOffset.value)) })
function changeSection(event) { const value = Number(event.detail.value); if (Number.isFinite(value)) sectionOffset.value = Math.min(sectionRange.value[1], Math.max(sectionRange.value[0], value)) }
function copySection() { if (sectionData.value) uni.setClipboardData({ data: JSON.stringify(sectionData.value, null, 2) }) }
const formula = computed(() => formulaCardText(localCard.value))
const meta = computed(() => {
	try { return typeof template.value.meta === 'function' ? template.value.meta(localCard.value.params) : template.value.meta || [] }
	catch { return ['当前参数无可用说明'] }
})
const graphHint = computed(() => {
	if (template.value.complexPlane) return '横轴 Re(w)、纵轴 Im(w)；点标记为当前频率/角度的值，播放扫描参数可观察动态轨迹'
	if (template.value.mode !== 'surface3d') return '点击曲线读取最近采样点坐标'
	if (!selectedAxis.value) return '点击坐标轴选中，Ctrl + / − 缩放该轴'
	return `已选中 ${selectedAxis.value.toUpperCase()} 轴 · 缩放 ${axisScale.value[selectedAxis.value].toFixed(2)}× · Ctrl + / − 调整`
})
const graphAria = computed(() => template.value.mode === 'surface3d'
	? `${template.value.name}曲面，点击坐标轴选中，Ctrl 加号或减号缩放该轴`
	: `${template.value.name}曲线，点击曲线可读取采样点坐标`)
const graphResult = computed(() => {
	try { return { graph: buildFormulaGraph(template.value, localCard.value.params, { dark: isDark.value, accent: graphAccent.value, window: viewWindow.value || undefined, view: viewAngles.value, axisScale: axisScale.value, selectedAxis: selectedAxis.value, derivative: showDerivative.value && derivativeAllowed.value, sectionSegments: sectionData.value?.segments }), error: '' } }
	catch (error) { return { graph: null, error: error.message } }
})
const graph = computed(() => graphResult.value.graph)
watch(() => props.modelValue || props.card, value => {
	const normalized = normalizeFormulaCard(value)
	if (normalized) localCard.value = normalized
}, { deep: true })
watch(() => props.readonly, value => { if (value) stopAnimation() })
watch(panEnabled, value => { if (!value) cancelGraphPan() })
watch(graph, () => { selectedPoint.value = null })
watch(() => localCard.value.type, () => { resetView(); showDerivative.value = false; sectionEnabled.value = false; loadGraphColor() })

function syncInput() {
	const p = localCard.value.params
	if (localCard.value.type === 'shm') formulaInput.value = `${p.amplitude}*${p.waveType}(${(2 * Math.PI * p.frequency).toFixed(2)}*t${p.phase < 0 ? '' : '+'}${p.phase})`
	if (localCard.value.type === 'custom') formulaInput.value = localCard.value.expression
}
watch(localCard, syncInput, { immediate: true, deep: true })
function snapshot() { return normalizeFormulaCard(localCard.value) }
// uni-app normalizes DOM events and drops the native currentTarget, so read the
// plot element from the template ref instead of event.currentTarget.
function graphNode(event) {
	const value = graphEl.value
	return value?.$el || value?.$?.proxy?.$el || value || event?.currentTarget || null
}
function update(next, commit = true) {
	const normalized = normalizeFormulaCard(next)
	if (!normalized) return
	localCard.value = normalized
	inputError.value = ''
	emit('update:modelValue', snapshot())
	if (commit) emit('change', snapshot())
}
function changeParameter(key, event, commit) {
	if (props.readonly) return
	stopAnimation(false)
	update({ ...localCard.value, params: { ...localCard.value.params, [key]: event.detail.value } }, commit)
}
function applyFormula() {
	if (props.readonly) return
	stopAnimation(false)
	if (localCard.value.type === 'shm') {
		const result = parseShmFormula(formulaInput.value)
		if (!result.ok) { inputError.value = result.message; return }
		update({ ...localCard.value, params: result.params })
	} else {
		const result = validateCustomFormula(formulaInput.value)
		if (!result.ok) { inputError.value = result.message; return }
		update({ ...localCard.value, expression: result.expression })
	}
}
function copyCard() {
	const card = snapshot()
	emit('copy', card)
	if (typeof uni !== 'undefined' && uni.setClipboardData) {
		uni.setClipboardData({ data: JSON.stringify(card), success() { uni.showToast({ title: '卡片与参数已复制', icon: 'none' }) } })
	}
}
function copyLink() {
	const link = buildFormulaCardLink(snapshot())
	if (!link) { uni.showToast({ title: '请在可访问的网站地址中分享实验', icon: 'none' }); return }
	uni.setClipboardData({ data: link, success() { uni.showToast({ title: '实验链接已复制', icon: 'none' }) } })
}
function coordinate(value) { return Number(value.toFixed(3)).toString() }
function inspectPoint(event) {
	if (Date.now() < suppressPointUntil) return
	const element = graphNode(event)
	if (!element || !element.getBoundingClientRect) return
	element.focus?.()
	const rect = element.getBoundingClientRect()
	const source = event.changedTouches?.[0] || event
	const x = Number(source.clientX ?? event.detail?.x), y = Number(source.clientY ?? event.detail?.y)
	if (!Number.isFinite(x) || !Number.isFinite(y)) return
	if (template.value.mode === 'surface3d') {
		selectedPoint.value = null
		const point = { x: (x - rect.left) / rect.width * 560, y: (y - rect.top) / rect.height * 300 }
		const axes = graph.value?.axes || {}
		const xAxis = axes.x
		const origin = xAxis ? { x: (xAxis.a.x + xAxis.b.x) / 2, y: (xAxis.a.y + xAxis.b.y) / 2 } : null
		const offset = origin ? { x: point.x - origin.x, y: point.y - origin.y } : null
		const offsetLength = offset ? Math.hypot(offset.x, offset.y) : 0
		const candidates = []
		for (const [name, segment] of Object.entries(axes)) {
			const distance = distanceToSegment(point, segment.a, segment.b)
			if (distance > 14) continue
			// All three axes cross at the origin; use the click direction to break the tie.
			const direction = { x: segment.b.x - segment.a.x, y: segment.b.y - segment.a.y }
			const directionLength = Math.hypot(direction.x, direction.y)
			const alignment = offset && offsetLength > 1 && directionLength > 1
				? Math.abs(offset.x * direction.x + offset.y * direction.y) / (offsetLength * directionLength)
				: 0
			candidates.push({ name, score: distance - alignment * 10 - (name === 'z' ? 1 : 0) })
		}
		candidates.sort((first, second) => first.score - second.score)
		selectedAxis.value = candidates[0]?.name || null
		return
	}
	selectedPoint.value = nearestFormulaPoint(graph.value, { x: x - rect.left, y: y - rect.top }, rect)
}
function distanceToSegment(point, first, second) {
	const dx = second.x - first.x, dy = second.y - first.y
	const length = dx * dx + dy * dy
	const ratio = length ? Math.min(1, Math.max(0, ((point.x - first.x) * dx + (point.y - first.y) * dy) / length)) : 0
	return Math.hypot(point.x - (first.x + ratio * dx), point.y - (first.y + ratio * dy))
}
function handleGraphKey(event) {
	if (!(event.ctrlKey || event.metaKey) || template.value.mode !== 'surface3d' || !selectedAxis.value) return
	const zoomIn = event.key === '+' || event.key === '=' || event.code === 'NumpadAdd'
	const zoomOut = event.key === '-' || event.key === '_' || event.code === 'NumpadSubtract'
	if (!zoomIn && !zoomOut) return
	event.preventDefault()
	const axis = selectedAxis.value
	const factor = zoomIn ? 1.15 : 1 / 1.15
	axisScale.value = { ...axisScale.value, [axis]: Math.min(4, Math.max(0.25, axisScale.value[axis] * factor)) }
}
function zoomView(amount, anchor) {
	if (graph.value) viewWindow.value = zoomFormulaWindow(graph.value.window, amount, anchor)
}
function toggleGraph(next) {
	showGraph.value = typeof next === 'boolean' ? next : !showGraph.value
	if (!showGraph.value) { cancelGraphPan(); selectedPoint.value = null }
}
function resetView() {
	cancelGraphPan()
	viewWindow.value = null
	viewAngles.value = { ...SURFACE_DEFAULT_VIEW }
	selectedAxis.value = null
	axisScale.value = { x: 1, y: 1, z: 1 }
	selectedPoint.value = null
}
function wheelZoom(event) {
	const element = graphNode(event)
	if (!element?.getBoundingClientRect) return
	if (!event.ctrlKey && !event.metaKey) {
		if (!panEnabled.value || !graph.value) return
		const rect = element.getBoundingClientRect()
		const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1
		const deltaX = (Number.isFinite(event.deltaX) ? event.deltaX : 0) * unit
		const deltaY = (Number.isFinite(event.deltaY) ? event.deltaY : 0) * unit
		if (!deltaX && !deltaY) return
		event.preventDefault()
		if (template.value.mode === 'surface3d') {
			viewAngles.value = {
				azimuth: viewAngles.value.azimuth - deltaX * 0.006,
				elevation: Math.min(SURFACE_MAX_ELEVATION, Math.max(-SURFACE_MAX_ELEVATION, viewAngles.value.elevation - deltaY * 0.006))
			}
			selectedPoint.value = null
			return
		}
		viewWindow.value = panFormulaWindow(graph.value.window, {
			x: -deltaX / (rect.width * 488 / 560),
			y: -deltaY / (rect.height * 242 / 300)
		})
		selectedPoint.value = null
		return
	}
	if (!Number.isFinite(event.deltaY)) return
	event.preventDefault()
	const rect = element.getBoundingClientRect()
	const x = ((event.clientX - rect.left) / rect.width * 560 - 52) / 488
	const y = 1 - ((event.clientY - rect.top) / rect.height * 300 - 20) / 242
	zoomView(event.deltaY > 0 ? 1.15 : 1 / 1.15, { x, y })
}
function startGraphPan(event) {
	// Touchpads can report a right-button drag for a two-finger press; accept it too.
	if (!panEnabled.value || !graph.value || graphDrag || event.isPrimary === false || event.button !== undefined && event.button !== 0 && event.button !== 2) return
	const element = graphNode(event)
	if (!element?.getBoundingClientRect || !Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return
	element.focus?.()
	stopAnimation()
	// Left drag pans; right drag moves the 3D viewpoint, mirroring one/two fingers.
	// On 2D cards the viewpoint gesture is an inverted pan.
	const orbit = event.button === 2 && template.value.mode === 'surface3d'
	const reverse = event.button === 2 && template.value.mode !== 'surface3d'
	graphDrag = { id: event.pointerId, x: event.clientX, y: event.clientY, window: graph.value.window, rect: element.getBoundingClientRect(), element, moved: false, mode: orbit ? 'orbit' : 'pan', reverse, angles: { ...viewAngles.value } }
	try { element.setPointerCapture?.(event.pointerId) } catch { /* Element may already have detached. */ }
	event.preventDefault()
}
function moveGraphPan(event) {
	if (!graphDrag || event.pointerId !== graphDrag.id || !Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return
	const dx = event.clientX - graphDrag.x, dy = event.clientY - graphDrag.y
	if (Math.hypot(dx, dy) < 4 && !graphDrag.moved) return
	graphDrag.moved = true
	if (graphDrag.mode === 'orbit') {
		viewAngles.value = {
			azimuth: graphDrag.angles.azimuth - dx * 0.006,
			elevation: Math.min(SURFACE_MAX_ELEVATION, Math.max(-SURFACE_MAX_ELEVATION, graphDrag.angles.elevation - dy * 0.006))
		}
	} else {
		const direction = graphDrag.reverse ? -1 : 1
		viewWindow.value = panFormulaWindow(graphDrag.window, { x: direction * -dx / (graphDrag.rect.width * 488 / 560), y: direction * dy / (graphDrag.rect.height * 242 / 300) })
	}
	event.preventDefault()
}
function finishGraphPan(cancelled, event) {
	if (!graphDrag || event?.pointerId !== undefined && event.pointerId !== graphDrag.id) return
	const drag = graphDrag
	graphDrag = null
	if (cancelled) viewWindow.value = drag.window
	if (drag.moved) suppressPointUntil = Date.now() + 250
	try { drag.element.releasePointerCapture?.(drag.id) } catch { /* Pointer capture may already be released. */ }
}
function endGraphPan(event) { finishGraphPan(false, event) }
function cancelGraphPan(event) { finishGraphPan(true, event) }
function stopAnimation(commit = true) {
	if (typeof window !== 'undefined' && animationFrame) window.cancelAnimationFrame(animationFrame)
	animationFrame = 0
	if (animationKey.value && commit) emit('change', snapshot())
	animationKey.value = ''
}
function toggleAnimation(parameter) {
	if (props.readonly || typeof window === 'undefined' || !window.requestAnimationFrame) return
	if (animationKey.value === parameter.key) { stopAnimation(); return }
	stopAnimation()
	animationKey.value = parameter.key
	const start = performance.now()
	const initial = localCard.value.params[parameter.key]
	let lastFrame = 0
	function tick(now) {
		if (!animationKey.value) return
		if (now - lastFrame >= 32) {
			lastFrame = now
			const next = normalizeFormulaCard({ ...localCard.value, params: { ...localCard.value.params, [parameter.key]: formulaAnimationValue(parameter, initial, now - start) } })
			if (next.params[parameter.key] !== localCard.value.params[parameter.key]) update(next, false)
		}
		animationFrame = window.requestAnimationFrame(tick)
	}
	animationFrame = window.requestAnimationFrame(tick)
}
function pauseWhenHidden() { if (document.hidden) { stopAnimation(); cancelGraphPan() } }
function pauseOnBlur() { stopAnimation(); cancelGraphPan() }
// uni-app replaces pointer/wheel events with a reduced event object that has no
// clientX/clientY, so bind the graph interactions to the native DOM node instead.
let nativeNode = null
function preventContextMenu(event) { event.preventDefault() }
function detachNative() {
	if (!nativeNode) return
	nativeNode.removeEventListener('pointerdown', startGraphPan)
	nativeNode.removeEventListener('pointermove', moveGraphPan)
	nativeNode.removeEventListener('pointerup', endGraphPan)
	nativeNode.removeEventListener('pointercancel', cancelGraphPan)
	nativeNode.removeEventListener('lostpointercapture', cancelGraphPan)
	nativeNode.removeEventListener('wheel', wheelZoom)
	nativeNode.removeEventListener('click', inspectPoint)
	nativeNode.removeEventListener('dblclick', resetView)
	nativeNode.removeEventListener('contextmenu', preventContextMenu)
	nativeNode.removeEventListener('keydown', handleGraphKey)
	nativeNode = null
}
function attachNative() {
	const node = graphNode()
	if (!node || node === nativeNode || typeof node.addEventListener !== 'function') return
	detachNative()
	nativeNode = node
	node.addEventListener('pointerdown', startGraphPan)
	node.addEventListener('pointermove', moveGraphPan)
	node.addEventListener('pointerup', endGraphPan)
	node.addEventListener('pointercancel', cancelGraphPan)
	node.addEventListener('lostpointercapture', cancelGraphPan)
	node.addEventListener('wheel', wheelZoom, { passive: false })
	node.addEventListener('click', inspectPoint)
	node.addEventListener('dblclick', resetView)
	node.addEventListener('contextmenu', preventContextMenu)
	node.addEventListener('keydown', handleGraphKey)
}
watch(graphEl, value => { if (value) attachNative(); else detachNative() }, { flush: 'post' })
onHide(() => { stopAnimation(); cancelGraphPan() })
onMounted(() => {
	loadGraphColor()
	if (typeof window === 'undefined') return
	attachNative()
	window.addEventListener('blur', pauseOnBlur)
	document.addEventListener('visibilitychange', pauseWhenHidden)
})
onBeforeUnmount(() => {
	stopAnimation(false)
	cancelGraphPan()
	detachNative()
	if (typeof window === 'undefined') return
	window.removeEventListener('blur', pauseOnBlur)
	document.removeEventListener('visibilitychange', pauseWhenHidden)
})
</script>

<style scoped>
.section-panel { display: grid; gap: 8px; margin: 10px 0; padding: 10px; border: 1px solid var(--line); border-radius: var(--r-sm); }
.formula-card { position: relative; padding: 18px; background: linear-gradient(180deg,var(--surface-top),var(--surface-bottom)); border: 1px solid var(--surface-border); border-radius: var(--r-lg); box-shadow: var(--shadow-lg),var(--edge-highlight); }
.card-head,.entry-row,.slider-head,.card-actions { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
.card-copy { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.card-kicker { color: var(--faint); font-family: var(--font-mono); font-size: 9px; letter-spacing: .14em; }
.card-title { color: var(--ink); font-family: var(--font-display); font-size: clamp(17px,3vw,22px); line-height: 1.25; font-weight: 600; }
.card-badge { flex-shrink: 0; padding: 3px 7px; border: 1px solid rgba(25,135,84,.24); border-radius: var(--r-sm); color: var(--moss); font-family: var(--font-mono); font-size: 9px; }
.formula-entry { margin-top: 14px; padding: 12px; background: var(--blue-wash); border: 1px solid var(--frame); border-radius: var(--r-md); }
.entry-label,.entry-hint,.entry-error,.formula-note { display: block; color: var(--muted); font-size: 10.5px; line-height: 1.6; }
.entry-row { margin-top: 6px; }
.entry-input { flex: 1; min-width: 0; height: 32px; padding: 0 8px; border: 1px solid var(--line-strong); border-radius: var(--r-sm); background: var(--surface-top); color: var(--ink); font-family: var(--font-mono); font-size: 11.5px; }
.entry-hint { margin-top: 6px; color: var(--faint); font-size: 9.5px; }
.entry-error { margin-top: 6px; color: var(--coral,#c25858); }
.formula-zone { display: flex; flex-direction: column; align-items: center; margin-top: 16px; }
.formula-display { display: block; align-self: stretch; margin-top: 0; color: var(--ink); font-family: "Times New Roman",serif; font-size: clamp(20px,4vw,30px); line-height: 1.3; text-align: center; overflow-wrap: anywhere; }
.graph-toggle {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	min-height: 32px;
	margin: 8px 0 0;
	padding: 6px 16px;
	border: 1px solid var(--line-strong);
	border-radius: 999px;
	background: var(--surface-top);
	color: var(--ink);
	font-family: inherit;
	font-size: 13px;
	font-weight: 500;
	line-height: 1.5;
	cursor: pointer;
	box-shadow: var(--shadow-xs);
	transition: transform .16s ease, color .16s ease, border-color .16s ease, background .16s ease;
}
.graph-toggle::after { border: 0; }
.graph-toggle:hover,.graph-toggle:focus-visible,.graph-toggle.is-open { color: var(--blue); border-color: var(--blue-line); background: var(--blue-wash); }
.graph-toggle:hover { transform: translateY(-1px); }
.graph-stage { margin-top: 10px; }
.graph-toolbar { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
.graph-button { margin: 0; padding: 4px 8px; border: 1px solid var(--line); border-radius: var(--r-sm); background: var(--surface-top); color: var(--ink); font-size: 9.5px; line-height: 1.5; cursor: pointer; }
.graph-button::after { border: 0; }
.graph-button.active { background: var(--fill); color: var(--onfill); }
.graph { position: relative; width: 100%; margin-top: 10px; aspect-ratio: 28 / 15; background-repeat: no-repeat; background-position: center; background-size: 100% 100%; cursor: crosshair; }
.graph.can-pan { cursor: grab; touch-action: none; }
.derivative-hint { display: block; margin-top: 4px; color: var(--muted); font-size: 9.5px; line-height: 1.5; }
.graph-point { position: absolute; width: 9px; height: 9px; transform: translate(-50%,-50%); border: 2px solid var(--surface-top); border-radius: 50%; background: var(--ink); pointer-events: none; box-shadow: 0 0 0 1px var(--ink); }
.point-readout,.point-hint { display: block; margin-top: 4px; color: var(--muted); font-family: var(--font-mono); font-size: 9.5px; line-height: 1.5; }
.color-picker { display: flex; align-items: center; flex-wrap: wrap; gap: 7px; margin-top: 8px; }
.color-label { color: var(--muted); font-size: 9.5px; line-height: 1.5; }
.color-options { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.color-option { width: 18px; height: 18px; margin: 0; padding: 0; border: 1px solid var(--line-strong); border-radius: 50%; background: var(--surface-top); box-shadow: none; cursor: pointer; }
.color-option::after { border: 0; }
.color-option.active { outline: 2px solid var(--ink); outline-offset: 2px; }
.color-option.auto { width: auto; height: 20px; padding: 0 8px; border-radius: var(--r-sm); color: var(--muted); font-size: 9.5px; line-height: 18px; }
.color-option.auto.active { color: var(--ink); }
.formula-note { margin-top: 8px; }
.slider-block { margin-top: 12px; }
.slider-label { color: var(--ink-2); font-size: 12px; }
.slider-value { color: var(--muted); font-family: var(--font-mono); font-size: 10px; }
.slider-controls { display: flex; align-items: center; gap: 8px; }
.play-button { margin: 0; padding: 3px 6px; border: 1px solid var(--line); border-radius: var(--r-sm); background: var(--surface-top); color: var(--ink); font-size: 9.5px; line-height: 1.5; cursor: pointer; }
.play-button::after { border: 0; }
.card-meta { display: flex; flex-wrap: wrap; gap: 6px 14px; margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--line); }
.meta-item { color: var(--muted); font-size: 10px; line-height: 1.6; }
.card-actions { justify-content: flex-start; flex-wrap: wrap; gap: 8px; margin-top: 14px; }
.small-button { flex-shrink: 0; margin: 0; padding: 6px 11px; border: 0; border-radius: var(--r-sm); background: var(--fill); color: var(--onfill); font-size: 10.5px; line-height: 1.5; cursor: pointer; }
.small-button::after { border: 0; }
.small-button.secondary { background: var(--blue-wash); color: var(--ink); border: 1px solid var(--line); }
@media (min-width:900px) { .formula-card { padding: 24px; } }
@media (max-width:600px) { .formula-card { padding: 14px; } .formula-entry { margin-top: 10px; padding: 10px; } .formula-zone { margin-top: 12px; } .card-title { font-size: 17px; } .entry-input { font-size: 11px; } .small-button { padding: 6px 9px; } }
</style>
