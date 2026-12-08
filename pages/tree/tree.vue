<template>
	<view class="page page-tree" :class="[{ 'theme-dark': isDark }, paletteClass]">
		<app-header :back="true" />
		<view class="shell">
			<view class="page-head">
				<view>
					<text class="eyebrow">Knowledge Tree · {{ pad(nodes.length) }} Blocks</text>
					<text class="page-title">知识树</text>
					<text class="page-desc">连接笔记、词语、公式和资料。添加节点，拖动整理，沿着箭头发现知识。</text>
				</view>
				<view class="tree-tools">
					<button class="tool-button" :disabled="!undoStack.length" aria-label="撤销布局调整" @click="undoLayout">↶</button>
					<button class="tool-button" :disabled="!redoStack.length" aria-label="重做布局调整" @click="redoLayout">↷</button>
					<button class="tool-button tool-label" @click="resetLayout">重新舒展</button>
				</view>
			</view>
			<knowledge-map-tools ref="mapToolsRef" v-model="mapData" :notes="notes" :selected-id="selectedId" @select="selectNode" />
			<view ref="viewportRef" class="tree-viewport" :class="{ 'is-panning': panning, 'is-moving': !!draggingId }" tabindex="0" role="region" aria-label="知识树画布，可拖动节点或空白处，使用工具栏缩放">
				<view class="canvas-caption"><view class="status-dot"></view><text>我的知识脉络</text></view>
				<view class="tree-world" :style="worldStyle">
					<view class="tree-links" :style="linkStyle"></view>
					<view class="tree-custom-links" :style="customLinkStyle"></view>
					<view class="tree-root"><text class="root-seal">知</text><text class="root-name">知序</text></view>
					<view
						v-for="node in nodes" :key="node.id" class="tree-topic"
						:class="{ 'is-left': node.x < 0, 'is-selected': selectedId === node.id, 'is-dragging': draggingId === node.id, 'is-settling': settlingId === node.id }"
						:style="topicStyle(node)" :data-tree-node="node.id" tabindex="0" role="button"
						:aria-label="node.note.title + '，可拖动调整位置，按 Enter 打开内容'"
						@click.stop="selectNode(node.id)" @dblclick.stop="openNote(node.note)"
					>
						<view class="topic-copy">
							<text class="topic-category">{{ node.note.category || '未分类' }}</text>
							<text class="topic-title">{{ node.note.title || '无题笔记' }}</text>
						</view>
						<view class="topic-line"><view class="topic-dot"></view></view>
					</view>
				</view>
				<view v-if="!nodes.length" class="tree-empty">
					<text>从一篇笔记，长出自己的知识树。</text>
					<button class="tool-button tool-label" @click="goToNotes">前往笔记仓库 ↗</button>
				</view>
				<view class="canvas-bottom">
					<text class="canvas-hint">{{ draggingId ? '松手落位 · Esc 取消' : '拖动枝条整理 · 拖动空白平移' }}</text>
					<view class="zoom-tools" data-tree-controls="true">
						<button class="zoom-button" aria-label="缩小" @click="zoomBy(0.8)">−</button>
						<button class="zoom-value" aria-label="恢复百分之百缩放" @click="setZoom(1)">{{ Math.round(view.scale * 100) }}%</button>
						<button class="zoom-button" aria-label="放大" @click="zoomBy(1.25)">＋</button>
						<button class="zoom-fit" @click="fitTree">适应画布</button>
					</view>
				</view>
			</view>
			<view class="tree-footer">
				<text>{{ pad(nodes.length) }} 个节点 · 双击或按 Enter 查看内容</text>
				<text :class="{ 'save-warning': storageWarning }">{{ storageWarning || '布局仅保存在本机' }}</text>
			</view>
		</view>
		<app-footer />
	</view>
</template>

<script setup>
import AppFooter from '../../components/app-footer/app-footer.vue'
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { onHide, onShow } from '@dcloudio/uni-app'
import { ensureNotesLoaded, visibleNotes as notes } from '../../src/core/notesStore.js'
import { isDark } from '../../src/theme.js'
import { paletteClass } from '../../src/core/palette.js'
import { createTreePointer, defaultTreePositions, readTreePositions, settleTreeNode, treeBounds, zoomTreeAt } from '../../src/core/treeLayout.js'
import AppHeader from '../../components/app-header/app-header.vue'
import KnowledgeMapTools from '../../components/knowledge-map-tools/knowledge-map-tools.vue'
import { MAP_KINDS, knowledgeEdgeSvg } from '../../src/core/knowledgeMap.js'
import { currentAccent } from '../../src/core/palette.js'

const LAYOUT_KEY = 'zhixu-tree-layout:v2'
const mapData = ref({ nodes: [], edges: [] })
const mapToolsRef = ref(null)
const allEntries = computed(() => [...notes, ...mapData.value.nodes.map(node => ({ id: node.id, title: node.title, category: MAP_KINDS[node.kind], mapNode: node }))])
const positions = ref(loadPositions())
const viewportRef = ref(null)
const viewportSize = reactive({ width: 900, height: 600 })
const view = reactive({ x: 450, y: 300, scale: 1 })
const preview = ref(null)
const draggingId = ref('')
const settlingId = ref('')
const selectedId = ref('')
const panning = ref(false)
const storageWarning = ref('')
const undoStack = ref([])
const redoStack = ref([])
let viewport = null
let resizeObserver = null
let motionFrame = 0
let suppressClickUntil = 0
let suspended = true
let fitted = false
let visibilityEpoch = 0
let capturedPointer = null

const defaults = computed(() => defaultTreePositions(allEntries.value.map(note => note.id).sort()))
const nodes = computed(() => allEntries.value.map(note => {
	const saved = Object.prototype.hasOwnProperty.call(positions.value, note.id) ? positions.value[note.id] : null
	const point = preview.value?.id === note.id ? preview.value : saved || defaults.value[note.id]
	return { id: note.id, note, x: point.x, y: point.y }
}))
const bounds = computed(() => treeBounds(nodes.value))
const customLinkStyle = computed(() => {
	if (!mapData.value.edges.length) return {}
	const box = bounds.value, svg = knowledgeEdgeSvg(nodes.value, mapData.value.edges, box, currentAccent(isDark.value))
	return { left: box.left + 'px', top: box.top + 'px', width: box.width + 'px', height: box.height + 'px', backgroundImage: `url("data:image/svg+xml,${encodeURIComponent(svg)}")` }
})
const worldStyle = computed(() => ({ transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.scale})` }))
const linkStyle = computed(() => {
	const box = bounds.value
	const paths = nodes.value.map(node => {
		const side = node.x < 0 ? -1 : 1
		const sx = side * 44 - box.left
		const sy = -box.top
		const ex = node.x - side * 102 - box.left
		const ey = node.y + 27 - box.top
		const active = draggingId.value === node.id || selectedId.value === node.id
		return `<path d="M ${sx} ${sy} C ${sx + side * 104} ${sy}, ${ex - side * 86} ${ey}, ${ex} ${ey}" fill="none" stroke="black" stroke-width="${active ? 2.2 : 1.6}" stroke-opacity="${active ? 0.85 : 0.38}" stroke-linecap="round"/>`
	}).join('')
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${box.width}" height="${box.height}" viewBox="0 0 ${box.width} ${box.height}">${paths}</svg>`
	return {
		left: box.left + 'px', top: box.top + 'px', width: box.width + 'px', height: box.height + 'px',
		'--tree-link-mask': `url("data:image/svg+xml,${encodeURIComponent(svg)}")`
	}
})
function pad(value) { return String(value).padStart(2, '0') }
function topicStyle(node) { return { transform: `translate3d(${node.x}px, ${node.y}px, 0) translate(-50%, -50%)` } }
function loadPositions() {
	try { return readTreePositions(uni.getStorageSync(LAYOUT_KEY)) } catch { return {} }
}
function persistLayout() {
	try {
		uni.setStorageSync(LAYOUT_KEY, JSON.stringify(positions.value))
		storageWarning.value = ''
	} catch { storageWarning.value = '本机存储不可用，布局仅保留至本次页面关闭' }
}
function rememberLayout() {
	undoStack.value = [...undoStack.value.slice(-29), { ...positions.value }]
	redoStack.value = []
}
function stopMotion() {
	// #ifdef H5
	if (motionFrame) window.cancelAnimationFrame(motionFrame)
	// #endif
	motionFrame = 0
	preview.value = null
	settlingId.value = ''
}
function animateReturn(id, from, to) {
	stopMotion()
	// #ifdef H5
	if (!suspended && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
		const started = performance.now()
		settlingId.value = id
		const tick = now => {
			const t = Math.min(1, (now - started) / 220)
			const ease = 1 - Math.pow(1 - t, 3)
			preview.value = { id, x: from.x + (to.x - from.x) * ease, y: from.y + (to.y - from.y) * ease }
			if (t < 1) motionFrame = window.requestAnimationFrame(tick)
			else { motionFrame = 0; preview.value = null; settlingId.value = '' }
		}
		preview.value = { id, x: from.x, y: from.y }
		motionFrame = window.requestAnimationFrame(tick)
	}
	// #endif
}
const pointer = createTreePointer({
	onStart(data) {
		if (data.kind === 'node') draggingId.value = data.id
		else panning.value = true
	},
	onMove({ data, dx, dy }) {
		if (data.kind === 'node') preview.value = { id: data.id, x: Math.max(-6000, Math.min(6000, data.origin.x + dx / data.view.scale)), y: Math.max(-6000, Math.min(6000, data.origin.y + dy / data.view.scale)) }
		else { view.x = data.view.x + dx; view.y = data.view.y + dy }
	},
	onEnd({ data, moved }) {
		detachDragListeners()
		draggingId.value = ''
		panning.value = false
		if (!moved) {
			if (data.kind === 'node' && preview.value) animateReturn(data.id, preview.value, data.restore)
			return
		}
		suppressClickUntil = Date.now() + 350
		if (data.kind !== 'node') return
		const from = preview.value || data.origin
		const to = settleTreeNode(data.id, from, nodes.value)
		rememberLayout()
		positions.value = { ...positions.value, [data.id]: to }
		persistLayout()
		animateReturn(data.id, from, to)
	},
	onCancel({ data, moved }) {
		detachDragListeners()
		draggingId.value = ''
		panning.value = false
		if (moved) suppressClickUntil = Date.now() + 350
		if (data.kind === 'node') animateReturn(data.id, preview.value || data.origin, data.restore)
		else { view.x = data.view.x; view.y = data.view.y }
	}
})
function onPointerDown(event) {
	if (suspended || event.target.closest?.('[data-tree-controls], .tree-empty')) return
	const element = event.target.closest?.('[data-tree-node]')
	const node = element && nodes.value.find(item => item.id === element.getAttribute('data-tree-node'))
	if (!node && event.target.closest?.('.tree-root, .canvas-caption')) return
	const restore = node && (Object.prototype.hasOwnProperty.call(positions.value, node.id) ? positions.value[node.id] : defaults.value[node.id])
	const interrupted = node && preview.value?.id === node.id
	const data = node
		? { kind: 'node', id: node.id, origin: { x: node.x, y: node.y }, restore, view: { ...view } }
		: { kind: 'pan', view: { ...view } }
	if (!pointer.start(data, event)) return
	stopMotion()
	if (interrupted) preview.value = { id: node.id, x: node.x, y: node.y }
	selectedId.value = node ? node.id : ''
	;(element || viewport)?.focus?.({ preventScroll: true })
	event.preventDefault()
	// #ifdef H5
	window.addEventListener('pointermove', onPointerMove, { passive: false })
	window.addEventListener('pointerup', onPointerUp)
	window.addEventListener('pointercancel', onPointerCancel)
	window.addEventListener('keydown', onDragKey)
	try {
		const target = element || viewport
		target.setPointerCapture(event.pointerId)
		capturedPointer = { target, id: event.pointerId }
	} catch { /* 老浏览器仍用 window 监听 */ }
	// #endif
}
function onPointerMove(event) { if (pointer.move(event)) event.preventDefault() }
function onPointerUp(event) { pointer.end(event) }
function onPointerCancel(event) { pointer.cancel(event) }
function onDragKey(event) { if (event.key === 'Escape') { event.preventDefault(); pointer.cancel() } }
function onBlur() { pointer.cancel() }
function detachDragListeners() {
	// #ifdef H5
	window.removeEventListener('pointermove', onPointerMove)
	window.removeEventListener('pointerup', onPointerUp)
	window.removeEventListener('pointercancel', onPointerCancel)
	window.removeEventListener('keydown', onDragKey)
	if (capturedPointer) {
		const { target, id } = capturedPointer
		capturedPointer = null
		try { if (target.hasPointerCapture(id)) target.releasePointerCapture(id) } catch { /* 节点可能已离开页面 */ }
	}
	// #endif
}
function selectNode(id) { if (Date.now() >= suppressClickUntil) selectedId.value = id }
function openNote(note) {
	if (Date.now() < suppressClickUntil || pointer.active) return
	if (note.mapNode) { selectedId.value = note.id; mapToolsRef.value?.inspectNode(note.id); return }
	uni.navigateTo({ url: '/pages/detail/detail?id=' + encodeURIComponent(note.id) })
}
function goToNotes() { uni.switchTab({ url: '/pages/notes/notes' }) }
function setZoom(scale, point = { x: viewportSize.width / 2, y: viewportSize.height / 2 }) {
	if (pointer.active) return
	Object.assign(view, zoomTreeAt(view, point, scale))
}
function zoomBy(factor) { setZoom(view.scale * factor) }
function fitTree() {
	if (pointer.active) return
	const box = bounds.value
	const scale = Math.max(0.08, Math.min(1, (viewportSize.width - 48) / box.width, (viewportSize.height - 136) / box.height))
	Object.assign(view, { x: viewportSize.width / 2 - (box.left + box.width / 2) * scale, y: viewportSize.height / 2 - (box.top + box.height / 2) * scale, scale })
}
function onWheel(event) {
	if (pointer.active) return
	event.preventDefault()
	const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewportSize.height : 1
	if (event.ctrlKey || event.metaKey) {
		const rect = viewport.getBoundingClientRect()
		setZoom(view.scale * Math.exp(-event.deltaY * unit * 0.002), { x: event.clientX - rect.left, y: event.clientY - rect.top })
	} else { view.x -= event.deltaX * unit; view.y -= event.deltaY * unit }
}
function resetLayout() {
	if (pointer.active) return
	stopMotion()
	rememberLayout()
	positions.value = {}
	persistLayout()
	fitTree()
}
function undoLayout() {
	if (pointer.active || !undoStack.value.length) return
	stopMotion()
	redoStack.value = [...redoStack.value, { ...positions.value }]
	positions.value = undoStack.value[undoStack.value.length - 1]
	undoStack.value = undoStack.value.slice(0, -1)
	persistLayout()
}
function redoLayout() {
	if (pointer.active || !redoStack.value.length) return
	stopMotion()
	undoStack.value = [...undoStack.value, { ...positions.value }]
	positions.value = redoStack.value[redoStack.value.length - 1]
	redoStack.value = redoStack.value.slice(0, -1)
	persistLayout()
}
function onCanvasKey(event) {
	if (event.key === 'Escape') { event.preventDefault(); pointer.cancel(); return }
	if (event.ctrlKey || event.metaKey) {
		if (event.key.toLowerCase() === 'z') {
			event.preventDefault()
			if (event.shiftKey) redoLayout()
			else undoLayout()
		}
		return
	}
	// 统一使用原生 KeyboardEvent 处理方向键和 Ctrl / Cmd 组合键。
	const element = event.target?.closest?.('[data-tree-node]')
	const node = element && nodes.value.find(item => item.id === element.getAttribute('data-tree-node'))
	if (node) onNodeKey(event, node)
}
function onNodeKey(event, node) {
	if (event.key === 'Escape') { pointer.cancel(); return }
	if (event.ctrlKey || event.metaKey) return
	if (event.key === 'Enter') { openNote(node.note); return }
	if (event.key === ' ') { event.preventDefault(); selectedId.value = node.id; return }
	const directions = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
	const direction = directions[event.key]
	if (!direction || pointer.active) return
	event.preventDefault()
	stopMotion()
	const step = event.shiftKey ? 48 : 16
	const to = settleTreeNode(node.id, { x: node.x + direction[0] * step, y: node.y + direction[1] * step }, nodes.value)
	rememberLayout()
	positions.value = { ...positions.value, [node.id]: to }
	selectedId.value = node.id
	persistLayout()
	animateReturn(node.id, node, to)
}
function measureViewport() {
	if (!viewport) return
	const rect = viewport.getBoundingClientRect()
	if (!rect.width || !rect.height) return
	const oldWidth = viewportSize.width
	const oldHeight = viewportSize.height
	viewportSize.width = rect.width
	viewportSize.height = rect.height
	if (!fitted) { fitTree(); fitted = true }
	else { view.x += (rect.width - oldWidth) / 2; view.y += (rect.height - oldHeight) / 2 }
}
function connectViewport() {
	// #ifdef H5
	const element = viewportRef.value?.$el || viewportRef.value
	if (!element?.addEventListener) return
	if (viewport === element) { measureViewport(); return }
	viewport = element
	viewport.addEventListener('pointerdown', onPointerDown)
	viewport.addEventListener('lostpointercapture', onPointerCancel)
	viewport.addEventListener('wheel', onWheel, { passive: false })
	viewport.addEventListener('keydown', onCanvasKey)
	window.addEventListener('blur', onBlur)
	window.addEventListener('resize', measureViewport)
	if (typeof ResizeObserver !== 'undefined') { resizeObserver = new ResizeObserver(measureViewport); resizeObserver.observe(viewport) }
	measureViewport()
	// #endif
}
function disconnectViewport() {
	visibilityEpoch++
	suspended = true
	pointer.cancel()
	detachDragListeners()
	stopMotion()
	// #ifdef H5
	viewport?.removeEventListener('pointerdown', onPointerDown)
	viewport?.removeEventListener('lostpointercapture', onPointerCancel)
	viewport?.removeEventListener('wheel', onWheel)
	viewport?.removeEventListener('keydown', onCanvasKey)
	window.removeEventListener('blur', onBlur)
	window.removeEventListener('resize', measureViewport)
	resizeObserver?.disconnect()
	// #endif
	resizeObserver = null
	viewport = null
}
onMounted(() => { suspended = false; connectViewport() })
onShow(async () => {
	const epoch = ++visibilityEpoch
	suspended = false
	await ensureNotesLoaded()
	await nextTick()
	if (epoch !== visibilityEpoch || suspended) return
	connectViewport()
	if (!fitted) fitTree()
})
onHide(disconnectViewport)
onUnmounted(disconnectViewport)
watch(() => allEntries.value.map(note => note.id).join('\u0000'), () => {
	if (pointer.active?.data.kind === 'node' && !allEntries.value.some(note => note.id === pointer.active.data.id)) pointer.cancel()
	if (selectedId.value && !allEntries.value.some(note => note.id === selectedId.value)) selectedId.value = ''
	if (!Object.keys(positions.value).length && !pointer.active) fitTree()
})
</script>

<style scoped>
.tree-custom-links { position: absolute; pointer-events: none; background-repeat: no-repeat; background-size: 100% 100%; }
.page-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 24px; padding-top: 48px; }
.page-title { display: block; margin-top: 10px; font-family: var(--font-display); font-size: clamp(30px, 6vw, 44px); font-weight: 600; letter-spacing: -0.03em; }
.page-desc { display: block; margin-top: 12px; color: var(--muted); font-size: 13px; line-height: 1.8; }
.tree-tools { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
.tool-button, .zoom-button, .zoom-value, .zoom-fit {
	display: flex; align-items: center; justify-content: center; margin: 0; padding: 0;
	border: 1px solid var(--line); border-radius: var(--r-sm); background: var(--card); color: var(--ink);
	font-family: inherit; font-size: 16px; line-height: 1; cursor: pointer; transition: background 160ms ease, color 160ms ease;
}
.tool-button::after, .zoom-button::after, .zoom-value::after, .zoom-fit::after { border: none; }
.tool-button { min-width: 36px; height: 36px; }
.tool-label { padding: 0 14px; font-size: 12px; }
.tool-button[disabled] { opacity: 0.35; color: var(--muted); cursor: default; }
.tree-viewport {
	position: relative; height: clamp(460px, 68vh, 760px); margin-top: 28px; overflow: hidden;
	border: 1px solid var(--line); border-radius: 20px; background-color: var(--paper);
	background-image: radial-gradient(circle, var(--line-strong) 0.7px, transparent 0.9px); background-size: 24px 24px;
	box-shadow: var(--shadow-sm), var(--edge-highlight); touch-action: none; user-select: none; cursor: grab;
}
.tree-viewport:focus-visible { outline: 2px solid var(--blue); outline-offset: 3px; }
.tree-viewport.is-panning, .tree-viewport.is-moving { cursor: grabbing; }
.canvas-caption { position: absolute; top: 22px; left: 24px; z-index: 2; display: flex; align-items: center; gap: 8px; color: var(--muted); font-size: 11px; pointer-events: none; }
.status-dot { width: 5px; height: 5px; border-radius: 50%; background: var(--blue); }
.tree-world { position: absolute; left: 0; top: 0; width: 0; height: 0; transform-origin: 0 0; }
.tree-links {
	position: absolute;
	pointer-events: none;
	background: var(--blue);
	-webkit-mask-image: var(--tree-link-mask);
	mask-image: var(--tree-link-mask);
	-webkit-mask-size: 100% 100%;
	mask-size: 100% 100%;
	-webkit-mask-repeat: no-repeat;
	mask-repeat: no-repeat;
}
.tree-root {
	position: absolute; left: 0; top: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px;
	width: 96px; height: 96px; border: 1px solid var(--blue-line); border-radius: 38% 44% 42% 40%;
	background: linear-gradient(155deg, var(--surface-top), var(--blue-wash)); box-shadow: var(--shadow-md), var(--edge-highlight);
	color: var(--blue); transform: translate(-50%, -50%); cursor: default;
}
.root-seal { font-family: var(--font-display); font-size: 32px; font-weight: 600; line-height: 1.2; }
.root-name { font-size: 10px; letter-spacing: 0.24em; padding-left: 0.24em; color: var(--muted); }
.tree-topic { position: absolute; left: 0; top: 0; width: 204px; height: 76px; cursor: grab; outline: none; }
.topic-copy { display: flex; flex-direction: column; justify-content: center; gap: 7px; height: 59px; margin: 0 6px; padding: 0 12px; border-radius: 9px; background: var(--paper); transition: background 160ms ease, box-shadow 160ms ease, transform 160ms ease; }
.topic-category { color: var(--faint); font-family: var(--font-mono); font-size: 9px; letter-spacing: 0.05em; }
.topic-title { display: block; max-width: 100%; overflow: hidden; color: var(--ink); font-size: 13px; font-weight: 500; line-height: 1.5; text-overflow: ellipsis; white-space: nowrap; }
.topic-line { position: absolute; left: 0; right: 0; top: 65px; height: 2px; border-radius: 2px; background: var(--blue-line); transition: background 160ms ease; }
.topic-dot { position: absolute; right: -3px; top: -2px; width: 6px; height: 6px; border-radius: 50%; background: var(--blue); opacity: 0.6; }
.is-left .topic-copy { align-items: flex-end; text-align: right; }
.is-left .topic-dot { right: auto; left: -3px; }
.tree-topic.is-selected .topic-copy, .tree-topic:focus-visible .topic-copy { background: var(--blue-wash); box-shadow: 0 0 0 1px var(--blue-line); }
.tree-topic.is-selected .topic-line, .tree-topic.is-dragging .topic-line { background: var(--blue); }
.tree-topic.is-dragging { z-index: 3; cursor: grabbing; }
.tree-topic.is-dragging .topic-copy { background: var(--card); box-shadow: var(--shadow-md); transform: translateY(-3px); }
.tree-topic.is-settling .topic-copy { box-shadow: var(--shadow-sm); }
.canvas-bottom { position: absolute; left: 22px; right: 22px; bottom: 18px; z-index: 5; display: flex; align-items: center; justify-content: space-between; gap: 16px; pointer-events: none; }
.canvas-hint { color: var(--faint); font-size: 10px; }
.zoom-tools { display: flex; align-items: center; padding: 4px; border: 1px solid var(--line); border-radius: 10px; background: var(--card); box-shadow: var(--shadow-xs); pointer-events: auto; }
.zoom-button, .zoom-value, .zoom-fit { height: 32px; border: 0; background: transparent; }
.zoom-button { width: 32px; }
.zoom-value { min-width: 48px; font-family: var(--font-mono); font-size: 10px; }
.zoom-fit { margin-left: 4px; padding: 0 12px; border-left: 1px solid var(--line); border-radius: 0; color: var(--muted); font-size: 11px; }
.tree-footer { display: flex; justify-content: space-between; gap: 12px; margin-top: 14px; color: var(--faint); font-size: 10px; line-height: 1.8; }
.save-warning { color: var(--ink); }
.tree-empty { position: absolute; left: 24px; right: 24px; bottom: 100px; display: flex; flex-direction: column; align-items: center; gap: 16px; color: var(--muted); font-size: 12px; text-align: center; }
@media (hover: hover) {
	.tool-button:not([disabled]):hover, .zoom-button:hover, .zoom-value:hover, .zoom-fit:hover { background: var(--blue-wash); color: var(--blue); }
	.tree-topic:hover .topic-copy { background: var(--blue-wash); transform: translateY(-2px); }
}
@media (max-width: 600px) {
	.page-head { align-items: flex-start; flex-direction: column; gap: 16px; padding-top: 32px; }
	.tree-viewport { height: 62vh; min-height: 440px; margin-top: 20px; border-radius: 14px; }
	.canvas-caption { top: 18px; left: 18px; }
	.canvas-bottom { align-items: flex-end; flex-direction: column; left: 14px; right: 14px; bottom: 14px; gap: 12px; }
	.canvas-hint { align-self: flex-start; }
	.tree-footer { flex-direction: column; gap: 3px; }
}
@media (prefers-reduced-motion: reduce) {
	.topic-copy, .topic-line, .tool-button, .zoom-button, .zoom-value, .zoom-fit { transition: none; }
	.tree-topic:hover .topic-copy, .tree-topic.is-dragging .topic-copy { transform: none; }
}
</style>
