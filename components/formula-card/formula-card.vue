<template>
	<view class="formula-card" :class="{ 'is-workspace': workspace, 'is-dark': isDark }">
		<view class="card-head">
			<view class="card-copy">
				<text class="card-title">{{ template.name }}</text>
				<text class="heading-english" lang="en">{{ template.kicker || template.category }}</text>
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
			<math-display class="formula-display" :latex="formulaToLatex(localCard)" :text="formula" block />
			<button v-if="imageToggle" class="graph-toggle" :class="{ 'is-open': showGraph }" :aria-expanded="showGraph ? 'true' : 'false'" @click="toggleGraph()">{{ showGraph ? '收起图像' : '查看图像' }}</button>
		</view>
		<view class="card-workspace" :class="{ 'has-graph': showGraph }">
		<view v-if="showGraph" class="graph-stage">
			<view class="graph-views" :class="{ 'has-section': sectionEnabled && template.mode === 'surface3d' }">
			<view class="main-plot">
			<view v-if="graph" ref="graphEl" class="graph" :class="{ 'can-pan': panEnabled, 'is-3d': is3D }" role="img" tabindex="0" :aria-label="graphAria" :style="{ backgroundImage: `url(&quot;${graph.dataUri}&quot;)` }">
				<view v-if="selectedPoint" class="graph-point" :style="{ left: selectedPoint.left + '%', top: selectedPoint.top + '%' }"></view>
			</view>
			</view>
			<view v-if="sectionEnabled && template.mode === 'surface3d'" class="section-panel">
				<view v-if="sectionGraph" class="graph" role="img" :aria-label="'独立剖线图，平面 ' + sectionAxis + ' = ' + sectionOffset" :style="{ backgroundImage: `url(&quot;${sectionGraph.dataUri}&quot;)` }"></view>
			</view>
			</view>

		</view>
		<view class="parameter-panel">
		<view v-if="showGraph" class="view-controls">
			<view class="graph-toolbar">
				<button class="graph-button" aria-label="放大图形" @click="zoomView(0.8)">＋</button>
				<button class="graph-button" aria-label="缩小图形" @click="zoomView(1.25)">−</button>
				<button v-if="is3D" class="graph-button" @click="resetView">复位</button>
				<button class="graph-button" :class="{ active: panEnabled }" @click="panEnabled = !panEnabled">{{ panEnabled ? '平移已开启' : '拖动平移' }}</button>
				<button v-if="derivativeAllowed" class="graph-button" :class="{ active: showDerivative }" @click="showDerivative = !showDerivative">{{ showDerivative ? '隐藏数值导数' : '显示数值导数' }}</button>
				<button v-if="template.mode === 'surface3d'" class="graph-button" :class="{ active: sectionEnabled }" @click="toggleSection">{{ sectionEnabled ? '关闭剖面' : '剖面分析' }}</button>
				<button v-if="areaAllowed" class="graph-button" :class="{ active: showArea }" @click="showArea = !showArea">面积填充</button>
			</view>
			<view v-if="!is3D" class="graph-locate-row">
				<button class="graph-locate-icon" aria-label="定位到默认视图" title="定位到默认视图" @click="resetView">
					<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
						<circle cx="12" cy="12" r="6.4" fill="none" stroke="currentColor" stroke-width="2.8" />
						<circle cx="12" cy="12" r="2.1" fill="currentColor" />
						<path d="M12 1.4v3.6M12 19v3.6M1.4 12h3.6M19 12h3.6" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" />
					</svg>
				</button>
			</view>
			<text v-if="selectedPoint" class="point-readout">{{ selectedPoint.label }} · 采样点 ({{ coordinate(selectedPoint.x) }}, {{ coordinate(selectedPoint.y) }})</text>
			<text v-else class="point-hint">{{ graphHint }}</text>
			<text v-if="showDerivative && derivativeAllowed" class="derivative-hint">绿色虚线为数值差分近似；不可导点与不稳定采样会断开。</text>
			<text v-if="graphResult.error" class="entry-error">{{ graphResult.error }}</text>
			<text v-if="areaAllowed && showArea" class="point-hint">{{ template.id === 'calc_riemann' ? '浅色矩形为左端点黎曼和；增加等分数，观察面积逼近。' : template.id === 'calc_variable_integral' ? '浅色区域位于被积函数与 x 轴之间，拖动上限观察积累。' : '浅色显示曲线与 x 轴之间的区域；负值区域使用另一种浅色。' }}</text>
			<view v-if="template.id === 'calc_variable_integral' && showArea" class="area-control">
				<math-display :latex="'\\int_{' + localCard.params.h + '}^{' + areaUpper.toFixed(2) + '} t^2\\,dt=' + ((areaUpper ** 3 - localCard.params.h ** 3) / 3).toFixed(3)" />
				<slider :value="areaUpper" :min="template.window.x[0]" :max="template.window.x[1]" :step="0.02" :activeColor="accent" :block-size="16" @changing="changeAreaUpper" @change="changeAreaUpper" />
			</view>
			<view class="color-picker">
				<text class="color-label">图形颜色</text>
				<view class="color-options">
					<button class="color-option auto" :class="{ active: !graphColor }" @click="setGraphColor(null)">自动</button>
					<button v-for="option in graphColors" :key="option.value" class="color-option" :class="{ active: graphColor === option.value }" :style="{ backgroundColor: option.value }" :aria-label="'图形颜色 ' + option.label" @click="setGraphColor(option.value)"></button>
				</view>
			</view>
		</view>
		<view v-if="showGraph && sectionEnabled && template.mode === 'surface3d'" class="section-controls">
				<view class="section-heading"><view><text class="section-title">截面观察</text><text class="point-hint">主图浅色平面与截线实时联动</text></view><button class="graph-button" :class="{ active: sectionPlaying }" @click="toggleSectionAnimation">{{ sectionPlaying ? 'Ⅱ 暂停' : '▷ 播放剖切' }}</button></view>
				<view class="graph-toolbar section-axes">
					<button v-for="axis in ['x', 'y', 'z']" :key="axis" class="graph-button" :class="{ active: sectionAxis === axis }" @click="setSectionAxis(axis)"><math-display :latex="axis + '=c'" /></button>
				</view>
				<math-display class="point-readout" :latex="sectionAxis + '=' + sectionOffset.toFixed(2)" />
				<slider :value="sectionOffset" :min="sectionRange[0]" :max="sectionRange[1]" :step="0.01" :activeColor="accent" :block-size="20" @changing="changeSection" @change="changeSection" />
				<text class="point-hint">{{ sectionData?.segments.length ? `剖线长度约 ${sectionData.length.toFixed(3)}，${sectionData.segments.length} 条采样线段` : '当前平面未截出可见剖线' }}。网格求交近似；改变平面位置可单独观察剖线。</text>
				<text v-if="sectionData?.coincident" class="point-hint">平面与部分网格面重合，该部分没有唯一剖线。</text>
				<button v-if="sectionData?.segments.length" class="graph-button" @click="copySection">复制剖线坐标</button>

		</view>
		<view v-if="showGraph && complexViews" class="complex-panels">
			<view class="signal-panel"><text class="section-title">时域</text><view class="signal-graph" role="img" aria-label="时域信号" :style="{ backgroundImage: `url(&quot;${complexViews.time.dataUri}&quot;)` }"></view><math-display class="point-hint" :latex="complexViews.analysis.numericalSpectrum ? '\\operatorname{Re} w(t)\\quad / \\quad \\operatorname{Im} w(t)' : 'f(' + complexViews.analysis.timeLabel + ')'" /></view>
			<view class="signal-panel"><text class="section-title">频域 · {{ complexViews.analysis.spectrumLabel }}</text><view class="signal-graph" role="img" aria-label="频域幅值" :style="{ backgroundImage: `url(&quot;${complexViews.frequency.dataUri}&quot;)` }"></view><math-display class="point-hint" :text="complexViews.analysis.description" mixed /></view>
		</view>

		<view class="parameter-heading"><text>参数与结果</text><text class="point-hint">{{ parameters.length }} 个可调参数</text></view>
		<math-display class="formula-note" :text="template.note" mixed />
		<view v-for="parameter in parameters" :key="parameter.key" class="slider-block">
			<view class="slider-head">
				<math-display class="slider-label" :text="parameter.label || parameter.key" mixed />
				<view class="slider-controls">
					<text class="slider-value">{{ localCard.params[parameter.key] }} {{ parameter.unit || '' }}</text>
					<button v-if="!readonly" class="play-button" :aria-label="(animationKey === parameter.key ? '暂停' : '往复播放') + (parameter.label || parameter.key)" @click="toggleAnimation(parameter)">{{ animationKey === parameter.key ? 'Ⅱ 暂停' : '▷ 播放' }}</button>
				</view>
			</view>
			<slider :value="localCard.params[parameter.key]" :min="parameter.min" :max="parameter.max" :step="parameter.step" :disabled="readonly" :block-size="20" :activeColor="accent" :backgroundColor="isDark ? 'rgba(255,255,255,.22)' : 'rgba(25,25,28,.12)'" @changing="changeParameter(parameter.key, $event, false)" @change="changeParameter(parameter.key, $event, true)" />
		</view>
		<view class="card-meta">
			<math-display v-for="(item, index) in meta" :key="index" class="meta-item" :text="item" mixed />
		</view>
		<view v-if="showActions || saveable" class="card-actions">
			<button v-if="showActions" class="small-button" @click="$emit('add-to-note', snapshot())">加入笔记</button>
			<button v-if="showActions" class="small-button secondary" @click="copyCard">复制卡片</button>
			<button v-if="showActions" class="small-button secondary" @click="copyLink">复制实验链接</button>
			<button v-if="saveable && !readonly" class="small-button" @click="$emit('save', snapshot())">保存参数</button>
			<slot name="actions" :card="localCard"></slot>
		</view>
		</view>
		</view>
		<slot :card="localCard"></slot>
	</view>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { onHide } from '@dcloudio/uni-app'
import { isDark } from '../../src/theme.js'
import { currentAccent } from '../../src/core/palette.js'
import { SURFACE_DEFAULT_VIEW, SURFACE_MAX_ELEVATION, buildFormulaGraph, createSurfaceScene, buildComplexViews, sampleSurface, formulaWindow, limitFormulaWindow, nearestFormulaPoint, panFormulaWindow, zoomFormulaWindow } from '../../src/core/formulaGraph.js'
import { sliceSurface, buildSectionGraph } from '../../src/core/surfaceSection.js'
import { formulaAreaAllowed } from '../../src/core/formulaShading.js'
import { formulaToLatex } from '../../src/core/formulaLatex.js'
import MathDisplay from '../math-display/math-display.vue'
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
	imageToggle: { type: Boolean, default: false }, workspace: { type: Boolean, default: false }
})
const emit = defineEmits(['update:modelValue', 'change', 'save', 'add-to-note', 'copy'])
const localCard = ref(normalizeFormulaCard(props.modelValue || props.card) || createFormulaCard('shm'))
const formulaInput = ref('')
const inputError = ref('')
const selectedPoint = ref(null)
const selectedAxis = ref(null)
const axisScale = ref({ x: 1, y: 1, z: 1 })
const graphEl = ref(null)
const plotViewport = ref({ width: 560, height: 300 })
const animationKey = ref('')
const viewWindow = ref(null)
const viewAngles = ref({ ...SURFACE_DEFAULT_VIEW })
const showDerivative = ref(false)
const showGraph = ref(!props.imageToggle)
const sectionEnabled = ref(Boolean(props.workspace && getFormulaTemplate(localCard.value).mode === 'surface3d')), sectionAxis = ref('z'), sectionOffset = ref(0)
const sectionPlaying = ref(false), showArea = ref(true), areaUpper = ref(1)
let sectionAnimationFrame = 0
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
const is3D = computed(() => template.value.mode === 'surface3d' || Boolean(template.value.complexPlane))
const parameters = computed(() => formulaParameters(template.value))
const derivativeAllowed = computed(() => !template.value.mode || template.value.mode === 'cartesian')
const surfaceMesh = computed(() => template.value.mode === 'surface3d' ? sampleSurface(template.value, localCard.value.params) : null)
const surfaceScene = computed(() => surfaceMesh.value ? createSurfaceScene(template.value, localCard.value.params, { surfaceMesh: surfaceMesh.value, viewport: plotViewport.value, window: viewWindow.value || undefined, view: viewAngles.value, axisScale: axisScale.value }) : null)
const complexViews = computed(() => template.value.complexPlane ? buildComplexViews(template.value, localCard.value.params, { dark: isDark.value, accent: graphAccent.value }) : null)
const areaAllowed = computed(() => formulaAreaAllowed(template.value))
const sectionRange = computed(() => {
	const values = surfaceMesh.value?.vertices.map(point => point[sectionAxis.value]) || []
	return values.length ? [Math.min(...values), Math.max(...values)] : [-3, 3]
})
const sectionBounds = computed(() => {
	if (!surfaceScene.value) return null
	const axis = sectionAxis.value, [min, max] = sectionRange.value
	const points = surfaceScene.value.mesh.vertices.filter(point => point[axis] >= min && point[axis] <= max)
	return points.length ? Object.fromEntries(['x', 'y', 'z'].map(key => [key, [Math.min(...points.map(p => p[key])), Math.max(...points.map(p => p[key]))]])) : null
})
const sectionData = computed(() => {
	if (!sectionEnabled.value || template.value.mode !== 'surface3d') return null
	const result = sliceSurface(template.value, localCard.value.params, { axis: sectionAxis.value, offset: sectionOffset.value, mesh: surfaceScene.value?.mesh || surfaceMesh.value })
	if (sectionBounds.value) result.bounds = sectionBounds.value
	return result
})
const sectionGraph = computed(() => sectionData.value ? buildSectionGraph(sectionData.value, { accent: graphAccent.value, dark: isDark.value, viewport: plotViewport.value }) : null)
watch(sectionRange, (range, previous) => {
	if (!previous && range[0] >= -1e-6 && range[1] > 0) sectionOffset.value = range[0] + (range[1] - range[0]) * 0.3
	else sectionOffset.value = Math.min(range[1], Math.max(range[0], sectionOffset.value))
}, { immediate: true })
function changeSection(event) { stopSectionAnimation(); const value = Number(event.detail.value); if (Number.isFinite(value)) sectionOffset.value = Math.min(sectionRange.value[1], Math.max(sectionRange.value[0], value)) }
function changeAreaUpper(event) { const value = Number(event.detail.value); if (Number.isFinite(value)) areaUpper.value = Math.min(template.value.window.x[1], Math.max(template.value.window.x[0], value)) }
function setSectionAxis(axis) { stopSectionAnimation(); sectionAxis.value = axis; sectionOffset.value = Math.min(sectionRange.value[1], Math.max(sectionRange.value[0], sectionOffset.value)) }
function toggleSection() { stopSectionAnimation(); sectionEnabled.value = !sectionEnabled.value }
function stopSectionAnimation() { if (typeof window !== 'undefined' && sectionAnimationFrame) window.cancelAnimationFrame(sectionAnimationFrame); sectionAnimationFrame = 0; sectionPlaying.value = false }
function toggleSectionAnimation() {
	if (sectionPlaying.value) { stopSectionAnimation(); return }
	if (!sectionEnabled.value || typeof window === 'undefined' || !window.requestAnimationFrame || sectionRange.value[1] <= sectionRange.value[0]) return
	sectionPlaying.value = true
	const initial = sectionOffset.value, start = performance.now()
	let last = -Infinity
	const tick = now => {
		if (!sectionPlaying.value) return
		if (now - last >= 50) {
			last = now
			const [min, max] = sectionRange.value
			sectionOffset.value = formulaAnimationValue({ min, max, step: Math.max(0.001, (max - min) / 600) }, initial, now - start)
		}
		sectionAnimationFrame = window.requestAnimationFrame(tick)
	}
	sectionAnimationFrame = window.requestAnimationFrame(tick)
}
function copySection() { if (sectionData.value) uni.setClipboardData({ data: JSON.stringify(sectionData.value, null, 2) }) }
const formula = computed(() => formulaCardText(localCard.value))
const meta = computed(() => {
	try { return typeof template.value.meta === 'function' ? template.value.meta(localCard.value.params) : template.value.meta || [] }
	catch { return ['当前参数无可用说明'] }
})
const graphHint = computed(() => {
	if (template.value.complexPlane) return '三轴为扫描量、Re(w)、Im(w)；播放扫描参数观察轨迹，右键拖动旋转，Ctrl + 滚轮缩放'
	if (template.value.mode !== 'surface3d') return '点击曲线读取最近采样点坐标'
	if (!selectedAxis.value) return '点击坐标轴选中，Ctrl + / − 缩放该轴'
	return `已选中 ${selectedAxis.value.toUpperCase()} 轴 · 缩放 ${axisScale.value[selectedAxis.value].toFixed(2)}× · Ctrl + / − 调整`
})
const graphAria = computed(() => is3D.value
	? `${template.value.name}曲面，点击坐标轴选中，Ctrl 加号或减号缩放该轴`
	: `${template.value.name}曲线，点击曲线可读取采样点坐标`)
const graphResult = computed(() => {
	try { return { graph: buildFormulaGraph(template.value, localCard.value.params, { dark: isDark.value, accent: graphAccent.value, viewport: plotViewport.value, window: viewWindow.value || undefined, view: viewAngles.value, axisScale: axisScale.value, selectedAxis: selectedAxis.value, derivative: showDerivative.value && derivativeAllowed.value, fillArea: showArea.value, areaUpper: areaUpper.value, surfaceMesh: surfaceMesh.value, surfaceScene: surfaceScene.value, sectionSegments: sectionData.value?.segments, sectionContours: sectionData.value?.contours, sectionPlane: sectionEnabled.value ? { axis: sectionAxis.value, offset: sectionOffset.value } : null }), error: '' } }
	catch (error) { return { graph: null, error: error.message } }
})
const graph = computed(() => graphResult.value.graph)
const graphSize = computed(() => graph.value?.viewport || plotViewport.value)
watch(() => props.modelValue || props.card, value => {
	const normalized = normalizeFormulaCard(value)
	if (normalized) localCard.value = normalized
}, { deep: true })
watch(() => props.readonly, value => { if (value) stopAnimation() })
watch(panEnabled, value => { if (!value) cancelGraphPan() })
watch(graph, () => { selectedPoint.value = null })
watch(() => localCard.value.type, () => { stopSectionAnimation(); resetView(); showDerivative.value = false; showArea.value = true; sectionEnabled.value = Boolean(props.workspace && template.value.mode === 'surface3d'); loadGraphColor() })
watch(sectionEnabled, value => { if (!value) stopSectionAnimation() })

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
	if (is3D.value) {
		selectedPoint.value = null
		const point = { x: (x - rect.left) / rect.width * graphSize.value.width, y: (y - rect.top) / rect.height * graphSize.value.height }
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
	if (!(event.ctrlKey || event.metaKey) || !is3D.value || !selectedAxis.value) return
	const zoomIn = event.key === '+' || event.key === '=' || event.code === 'NumpadAdd'
	const zoomOut = event.key === '-' || event.key === '_' || event.code === 'NumpadSubtract'
	if (!zoomIn && !zoomOut) return
	event.preventDefault()
	const axis = selectedAxis.value
	const factor = zoomIn ? 1.15 : 1 / 1.15
	axisScale.value = { ...axisScale.value, [axis]: Math.min(4, Math.max(0.25, axisScale.value[axis] * factor)) }
}
function limitedWindow(next) {
	return is3D.value ? next : limitFormulaWindow(next, formulaWindow(template.value, {}, plotViewport.value))
}
function zoomView(amount, anchor) {
	if (graph.value) viewWindow.value = limitedWindow(zoomFormulaWindow(graph.value.window, amount, anchor))
}
function toggleGraph(next) {
	showGraph.value = typeof next === 'boolean' ? next : !showGraph.value
	if (!showGraph.value) { stopSectionAnimation(); cancelGraphPan(); selectedPoint.value = null }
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
		if (is3D.value) {
			viewAngles.value = {
				azimuth: viewAngles.value.azimuth - deltaX * 0.006,
				elevation: Math.min(SURFACE_MAX_ELEVATION, Math.max(-SURFACE_MAX_ELEVATION, viewAngles.value.elevation - deltaY * 0.006))
			}
			selectedPoint.value = null
			return
		}
		viewWindow.value = limitedWindow(panFormulaWindow(graph.value.window, {
			// 横向与纵向都按「滚动内容」方向移动：双指右滑时图像内容向左走。
			x: deltaX / (rect.width * 488 / 560),
			y: -deltaY / (rect.height * (graphSize.value.height - 58) / graphSize.value.height)
		}))
		selectedPoint.value = null
		return
	}
	if (!Number.isFinite(event.deltaY)) return
	event.preventDefault()
	const rect = element.getBoundingClientRect()
	const x = ((event.clientX - rect.left) / rect.width * 560 - 52) / 488
	const y = 1 - ((event.clientY - rect.top) / rect.height * graphSize.value.height - 20) / (graphSize.value.height - 58)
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
	const orbit = event.button === 2 && is3D.value
	const reverse = event.button === 2 && !is3D.value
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
		viewWindow.value = limitedWindow(panFormulaWindow(graphDrag.window, { x: direction * -dx / (graphDrag.rect.width * 488 / 560), y: direction * dy / (graphDrag.rect.height * (graphSize.value.height - 58) / graphSize.value.height) }))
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
function pauseWhenHidden() { if (document.hidden) { stopAnimation(); stopSectionAnimation(); cancelGraphPan() } }
function pauseOnBlur() { stopAnimation(); stopSectionAnimation(); cancelGraphPan() }
// uni-app replaces pointer/wheel events with a reduced event object that has no
// clientX/clientY, so bind the graph interactions to the native DOM node instead.
let nativeNode = null, plotObserver = null
function preventContextMenu(event) { event.preventDefault() }
function detachNative() {
	plotObserver?.disconnect(); plotObserver = null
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
	if (props.workspace && typeof ResizeObserver !== 'undefined') {
		const resize = () => {
			const rect = node.getBoundingClientRect()
			if (!(rect.width > 0 && rect.height > 0)) return
			const height = Math.max(180, Math.min(1600, Math.round(560 * rect.height / rect.width)))
			if (Math.abs(plotViewport.value.height - height) > 1) plotViewport.value = { width: 560, height }
		}
		plotObserver = new ResizeObserver(resize)
		plotObserver.observe(node)
		resize()
	}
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
onHide(() => { stopAnimation(); stopSectionAnimation(); cancelGraphPan() })
onMounted(() => {
	loadGraphColor()
	if (typeof window === 'undefined') return
	attachNative()
	window.addEventListener('blur', pauseOnBlur)
	document.addEventListener('visibilitychange', pauseWhenHidden)
})
onBeforeUnmount(() => {
	stopAnimation(false)
	stopSectionAnimation()
	cancelGraphPan()
	detachNative()
	if (typeof window === 'undefined') return
	window.removeEventListener('blur', pauseOnBlur)
	document.removeEventListener('visibilitychange', pauseWhenHidden)
})
</script>

<style scoped>
.section-panel { display: grid; align-content: start; gap: 10px; min-width: 0; margin: 10px 0; padding: 16px; border: 1px solid var(--blue-line); border-radius: var(--r-md); background: var(--blue-wash); }
.section-heading { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; }
.section-title { color: var(--ink); font-size: var(--type-h5-size); font-weight: var(--type-h5-weight); line-height: var(--type-h5-line); letter-spacing: var(--type-h5-track); }
.section-axes { margin-top: 0; }
.graph-views, .main-plot { min-width: 0; }
.parameter-panel { min-width: 0; }
.parameter-heading { display: none; }
.formula-card:not(.is-workspace) .parameter-panel { margin-top: 12px; }
.formula-card:not(.is-workspace) .view-controls { margin-top: 10px; }
.area-control { margin-top: 10px; padding: 12px; border: 1px solid var(--line); border-radius: var(--r-sm); background: var(--blue-wash); }
.is-workspace .card-workspace.has-graph { --plot-height: clamp(360px, 58vh, 560px); display: grid; grid-template-columns: minmax(0, 1fr) 264px; gap: 16px; margin-top: 12px; align-items: start; }
.is-workspace .parameter-panel { box-sizing: border-box; height: var(--plot-height, auto); overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; scrollbar-color: var(--line-strong) transparent; padding: 14px; border: 1px solid var(--line); border-radius: var(--r-md); background: var(--surface-top); }
.formula-card.is-workspace { --formula-canvas: #ffffff; padding: 16px; background: var(--formula-canvas); }
.formula-card.is-workspace.is-dark { --formula-canvas: #000000; }
.formula-card.is-workspace .parameter-panel,
.formula-card.is-workspace .formula-entry { background: var(--formula-canvas); }
.is-workspace .formula-display { font-size: var(--type-h3-size); line-height: var(--type-h3-line); letter-spacing: var(--type-h3-track); font-weight: var(--type-h3-weight); }
.is-workspace .formula-zone { margin-top: 8px; }
.is-workspace .parameter-heading { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 6px; margin: 16px 0 10px; color: var(--ink); font-size: var(--type-h5-size); font-weight: var(--type-h5-weight); line-height: var(--type-h5-line); letter-spacing: var(--type-h5-track); }
.is-workspace .graph-stage { margin-top: 0; min-width: 0; position: static; height: var(--plot-height); }
.is-workspace .graph-toolbar { margin-top: 0; padding-bottom: 4px; }
.is-workspace .graph-button { min-height: 28px; padding: 4px 7px; font-size: var(--type-cta-size); line-height: var(--type-cta-line); letter-spacing: var(--type-cta-track); font-weight: var(--type-cta-weight); }
.is-workspace .card-meta { display: grid; gap: 8px; }
.is-workspace .card-actions { display: grid; grid-template-columns: 1fr; }
.is-workspace .small-button { min-height: 32px; font-size: var(--type-cta-size); line-height: var(--type-cta-line); letter-spacing: var(--type-cta-track); font-weight: var(--type-cta-weight); }
.is-workspace .formula-note { margin-top: 0; font-size: var(--type-p2-size); line-height: var(--type-p2-line); letter-spacing: var(--type-p2-track); font-weight: var(--type-p2-weight); }
.is-workspace .graph-views { height: 100%; }
.is-workspace .graph-views.has-section { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.is-workspace .main-plot, .is-workspace .section-panel { display: flex; min-width: 0; height: 100%; }
.is-workspace .section-panel { margin: 0; padding: 0; border: 0; background: transparent; }
.is-workspace .graph.is-3d, .is-workspace .section-panel .graph { box-sizing: border-box; height: 100%; aspect-ratio: auto; margin: 0; background-size: contain; border: 1px solid var(--line); border-radius: var(--r-md); overflow: hidden; }
.is-workspace .main-plot > .graph:not(.is-3d) { height: 100%; aspect-ratio: auto; margin-top: 0; background-size: contain; }
.section-controls { margin: 14px 0; padding: 12px 0; border-top: 1px solid var(--line); border-bottom: 1px solid var(--line); }
.section-controls .section-heading { gap: 6px; }
.section-controls .section-heading .point-hint { display: none; }
.section-controls .section-title, .signal-panel .section-title { font-size: var(--type-h5-size); line-height: var(--type-h5-line); letter-spacing: var(--type-h5-track); font-weight: var(--type-h5-weight); }
.section-controls .section-axes { margin-top: 8px; }
.complex-panels { display: grid; gap: 12px; margin-top: 14px; }
.signal-panel { min-width: 0; padding-top: 12px; border-top: 1px solid var(--line); }
.signal-graph { width: 100%; aspect-ratio: 28 / 15; background-repeat: no-repeat; background-position: center; background-size: 100% 100%; }
@media (max-width: 850px) { .is-workspace .card-workspace.has-graph { grid-template-columns: minmax(0, 1fr) 240px; gap: 12px; } .is-workspace .graph-views.has-section { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 620px) { .is-workspace .card-workspace.has-graph { grid-template-columns: 1fr; } .is-workspace .graph-stage { position: static; height: 340px; } .is-workspace .parameter-panel { height: auto; overflow: visible; } .is-workspace .graph-views.has-section { grid-template-columns: repeat(2, minmax(0, 1fr)); }  .is-workspace .card-actions { grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); } }
.formula-card { position: relative; padding: 18px; background: linear-gradient(180deg,var(--surface-top),var(--surface-bottom)); border: 1px solid var(--surface-border); border-radius: var(--r-lg); box-shadow: var(--shadow-lg),var(--edge-highlight); }
.card-head,.entry-row,.slider-head,.card-actions { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
.card-copy { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.card-kicker { color: var(--faint); font-family: var(--font-mono); font-size: var(--type-meta-size); letter-spacing: var(--type-meta-track); line-height: var(--type-meta-line); font-weight: var(--type-meta-weight); }
.card-title { color: var(--ink); font-family: var(--font-display); font-size: var(--type-h4-size); line-height: var(--type-h4-line); font-weight: var(--type-h4-weight); letter-spacing: var(--type-h4-track); }
.card-badge { flex-shrink: 0; padding: 3px 7px; border: 1px solid var(--blue-line); border-radius: var(--r-sm); color: var(--blue); font-family: var(--font-mono); font-size: var(--type-meta-size); line-height: var(--type-meta-line); letter-spacing: var(--type-meta-track); font-weight: var(--type-meta-weight); }
.formula-entry { margin-top: 14px; padding: 12px; background: var(--blue-wash); border: 1px solid var(--frame); border-radius: var(--r-md); }
.entry-label,.entry-hint,.entry-error,.formula-note { display: block; color: var(--muted); font-size: var(--type-meta-size); line-height: var(--type-meta-line); letter-spacing: var(--type-meta-track); font-weight: var(--type-meta-weight); }
.entry-row { margin-top: 6px; }
.entry-input { flex: 1; min-width: 0; height: 32px; padding: 0 8px; border: 1px solid var(--line-strong); border-radius: var(--r-sm); background: var(--surface-top); color: var(--ink); font-family: var(--font-mono); font-size: var(--type-p1-size); line-height: var(--type-p1-line); letter-spacing: var(--type-p1-track); font-weight: var(--type-p1-weight); }
.entry-hint { margin-top: 6px; color: var(--faint); font-size: var(--type-caption-size); line-height: var(--type-caption-line); letter-spacing: var(--type-caption-track); font-weight: var(--type-caption-weight); }
.entry-error { margin-top: 6px; color: var(--coral,#c25858); }
.formula-zone { display: flex; flex-direction: column; align-items: center; margin-top: 16px; }
.formula-display { display: block; align-self: stretch; margin-top: 0; color: var(--ink); font-family: "Times New Roman",serif; font-size: var(--type-h3-size); line-height: var(--type-h3-line); text-align: center; overflow-wrap: anywhere; letter-spacing: var(--type-h3-track); font-weight: var(--type-h3-weight); }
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
	font-size: var(--type-cta-size);
	font-weight: var(--type-cta-weight);
	line-height: var(--type-cta-line);
	cursor: pointer;
	box-shadow: var(--shadow-xs);
	transition: transform .16s ease, color .16s ease, border-color .16s ease, background .16s ease;
	letter-spacing: var(--type-cta-track);
}
.graph-toggle::after { border: 0; }
.graph-toggle:hover,.graph-toggle:focus-visible,.graph-toggle.is-open { color: var(--blue); border-color: var(--blue-line); background: var(--blue-wash); }
.graph-toggle:hover { transform: translateY(-1px); }
.graph-stage { margin-top: 10px; }
.graph-toolbar { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
.graph-button { margin: 0; padding: 4px 8px; border: 1px solid var(--line); border-radius: var(--r-sm); background: var(--surface-top); color: var(--ink); font-size: var(--type-cta-size); line-height: var(--type-cta-line); cursor: pointer; letter-spacing: var(--type-cta-track); font-weight: var(--type-cta-weight); }
.graph-button::after { border: 0; }
.graph-button.active { background: var(--fill); color: var(--onfill); }
.graph-locate-row { display: flex; justify-content: flex-end; margin-top: 6px; }
.graph-locate-icon {
	display: inline-flex; align-items: center; justify-content: center;
	width: 32px; height: 32px; margin: 0; padding: 0;
	border: 1px solid var(--blue-line); border-radius: 50%;
	background: var(--blue-wash); color: var(--blue);
	font-size: 0; line-height: 1;
	cursor: pointer; transition: background .16s ease, border-color .16s ease, transform .16s ease;
}
.graph-locate-icon svg { display: block; width: 19px; height: 19px; }
.graph-locate-icon::after { border: 0; }
.graph-locate-icon:hover, .graph-locate-icon:focus-visible { border-color: var(--blue); background: var(--card); transform: translateY(-1px); }
.graph { position: relative; width: 100%; margin-top: 10px; aspect-ratio: 28 / 15; background-repeat: no-repeat; background-position: center; background-size: 100% 100%; cursor: crosshair; }
.graph.can-pan { cursor: grab; touch-action: none; }
.derivative-hint { display: block; margin-top: 4px; color: var(--muted); font-size: var(--type-caption-size); line-height: var(--type-caption-line); letter-spacing: var(--type-caption-track); font-weight: var(--type-caption-weight); }
.graph-point { position: absolute; width: 9px; height: 9px; transform: translate(-50%,-50%); border: 2px solid var(--surface-top); border-radius: 50%; background: var(--ink); pointer-events: none; box-shadow: 0 0 0 1px var(--ink); }
.point-readout,.point-hint { display: block; margin-top: 4px; color: var(--muted); font-family: var(--font-mono); font-size: var(--type-caption-size); line-height: var(--type-caption-line); letter-spacing: var(--type-caption-track); font-weight: var(--type-caption-weight); }
.color-picker { display: flex; align-items: center; flex-wrap: wrap; gap: 7px; margin-top: 8px; }
.color-label { color: var(--muted); font-size: var(--type-meta-size); line-height: var(--type-meta-line); letter-spacing: var(--type-meta-track); font-weight: var(--type-meta-weight); }
.color-options { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.color-option { width: 18px; height: 18px; margin: 0; padding: 0; border: 1px solid var(--line-strong); border-radius: 50%; background: var(--surface-top); box-shadow: none; cursor: pointer; }
.color-option::after { border: 0; }
.color-option.active { outline: 2px solid var(--ink); outline-offset: 2px; }
.color-option.auto { width: auto; height: 20px; padding: 0 8px; border-radius: var(--r-sm); color: var(--muted); font-size: var(--type-cta-size); line-height: var(--type-cta-line); letter-spacing: var(--type-cta-track); font-weight: var(--type-cta-weight); }
.color-option.auto.active { color: var(--ink); }
.formula-note { margin-top: 8px; }
.slider-block { margin-top: 12px; }
.slider-label { color: var(--ink-2); font-size: var(--type-p1-size); line-height: var(--type-p1-line); letter-spacing: var(--type-p1-track); font-weight: var(--type-p1-weight); }
.slider-value { color: var(--muted); font-family: var(--font-mono); font-size: var(--type-p2-size); line-height: var(--type-p2-line); letter-spacing: var(--type-p2-track); font-weight: var(--type-p2-weight); }
.slider-controls { display: flex; align-items: center; gap: 8px; }
.play-button { margin: 0; padding: 3px 6px; border: 1px solid var(--line); border-radius: var(--r-sm); background: var(--surface-top); color: var(--ink); font-size: var(--type-cta-size); line-height: var(--type-cta-line); cursor: pointer; letter-spacing: var(--type-cta-track); font-weight: var(--type-cta-weight); }
.play-button::after { border: 0; }
.card-meta { display: flex; flex-wrap: wrap; gap: 6px 14px; margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--line); }
.meta-item { color: var(--muted); font-size: var(--type-meta-size); line-height: var(--type-meta-line); letter-spacing: var(--type-meta-track); font-weight: var(--type-meta-weight); }
.card-actions { justify-content: flex-start; flex-wrap: wrap; gap: 8px; margin-top: 14px; }
.small-button { flex-shrink: 0; margin: 0; padding: 6px 11px; border: 0; border-radius: var(--r-sm); background: var(--fill); color: var(--onfill); font-size: var(--type-cta-size); line-height: var(--type-cta-line); cursor: pointer; letter-spacing: var(--type-cta-track); font-weight: var(--type-cta-weight); }
.small-button::after { border: 0; }
.small-button.secondary { background: var(--blue-wash); color: var(--ink); border: 1px solid var(--line); }
@media (min-width:900px) { .formula-card { padding: 24px; } }
@media (max-width:600px) { .formula-card { padding: 14px; } .formula-entry { margin-top: 10px; padding: 10px; } .formula-zone { margin-top: 12px; } .card-title { font-size: var(--type-h4-size); line-height: var(--type-h4-line); letter-spacing: var(--type-h4-track); font-weight: var(--type-h4-weight); } .entry-input { font-size: var(--type-p1-size); line-height: var(--type-p1-line); letter-spacing: var(--type-p1-track); font-weight: var(--type-p1-weight); } .small-button { padding: 6px 9px; } }
</style>
