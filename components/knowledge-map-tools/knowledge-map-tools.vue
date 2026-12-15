<template>
	<view v-if="editing || inspected || showLinks || message" class="map-tools">
		<text v-if="message" class="map-hint map-status" role="status">{{ message }}</text>
		<view v-if="panelOpen" class="map-backdrop" @click="closePanels" @pointerdown.stop @wheel.stop @contextmenu.prevent.stop></view>
		<view v-if="editing" class="map-panel" role="dialog" aria-modal="true" aria-label="编辑知识节点" @pointerdown.stop @click.stop @wheel.stop @keydown.esc.stop="closePanels">
			<view class="map-toolbar">
				<!-- #ifdef H5 -->
				<label class="map-field">类型<select v-model="draft.kind" class="map-select" aria-label="节点类型"><option v-for="(kind, index) in kindIds" :key="kind" :value="kind">{{ kindNames[index] }}</option></select></label>
				<!-- #endif -->
				<!-- #ifndef H5 -->
				<picker :range="kindNames" :value="kindIds.indexOf(draft.kind)" @change="draft.kind = kindIds[Number($event.detail.value)]"><view class="map-button">类型：{{ kindLabel(draft.kind) }} ▾</view></picker>
				<!-- #endif -->
				<button v-if="draft.kind === 'note'" class="map-button" @click="newNote">新建笔记</button>
			</view>
			<text v-if="draft.kind === 'note'" class="map-hint">现有可读笔记已自动加入画布；新建后返回即可看到。</text>
			<template v-else>
				<input v-model="draft.title" class="map-input" maxlength="80" placeholder="节点标题" />
				<input v-model="draft.url" class="map-input" maxlength="2048" placeholder="网址（链接/图片/文档必填，http/https）" />
				<textarea v-model="draft.body" class="map-body" :maxlength="20000" placeholder="词语解释、公式、文章或源码…" />
				<button class="map-button" @click="saveNode">保存节点</button>
			</template>
			<button class="map-button" @click="closePanels">关闭</button>
		</view>
		<view v-if="showLinks" class="map-panel map-link-panel" role="dialog" aria-modal="true" aria-label="连线工具" @pointerdown.stop @click.stop @wheel.stop @keydown.esc.stop="closePanels">
			<view class="map-panel-head"><text class="map-panel-title">{{ editingEdge ? '编辑连线' : '添加连线' }}</text><button class="map-button" @click="closePanels">关闭</button></view>
			<view class="map-endpoints">
				<!-- #ifdef H5 -->
				<label class="map-field">起点<select v-model="fromId" class="map-select" aria-label="连线起点"><option value="">请选择起点</option><option v-for="node in linkOptions" :key="node.id" :value="node.id">{{ node.name }}</option></select></label>
				<label class="map-field">终点<select v-model="toId" class="map-select" aria-label="连线终点"><option value="">请选择终点</option><option v-for="node in linkOptions" :key="node.id" :value="node.id" :disabled="node.id === fromId">{{ node.name }}</option></select></label>
				<!-- #endif -->
				<!-- #ifndef H5 -->
				<picker :range="linkNames" :value="linkOptions.findIndex(node => node.id === fromId) + 1" @change="fromId = linkOptions[Number($event.detail.value) - 1]?.id || ''"><view class="map-button">起点：{{ nodeName(fromId) }} ▾</view></picker>
				<picker :range="linkNames" :value="linkOptions.findIndex(node => node.id === toId) + 1" @change="toId = linkOptions[Number($event.detail.value) - 1]?.id || ''"><view class="map-button">终点：{{ nodeName(toId) }} ▾</view></picker>
				<!-- #endif -->
				<button class="map-button" :disabled="!fromId && !toId" @click="swapEndpoints">交换起终点</button>
			</view>
			<view class="map-toolbar">
				<button class="map-button" :class="{ 'is-active': lineStyle === 'solid' }" :aria-pressed="lineStyle === 'solid'" @click="lineStyle = 'solid'">实线</button>
				<button class="map-button" :class="{ 'is-active': lineStyle === 'dashed' }" :aria-pressed="lineStyle === 'dashed'" @click="lineStyle = 'dashed'">虚线</button>
				<button class="map-button" :class="{ 'is-active': arrow }" role="switch" :aria-checked="arrow" @click="arrow = !arrow">箭头 {{ arrow ? '开' : '关' }}</button>
			</view>
			<view class="map-toolbar"><text class="map-hint">线宽</text><button v-for="width in 6" :key="width" class="map-button map-width-choice" :class="{ 'is-active': lineWidth === width }" :aria-pressed="lineWidth === width" :aria-label="'连线线宽 ' + width" @click="lineWidth = width">{{ width }}</button></view>
			<view class="map-toolbar">
				<button class="map-button" :class="{ 'is-active': !lineColor }" @click="lineColor = ''">跟随主题</button>
				<button v-for="color in colors" :key="color" class="map-swatch" :class="{ 'is-active': lineColor.toLowerCase() === color }" :style="{ backgroundColor: color }" :aria-label="'选择连线颜色 ' + color" :aria-pressed="lineColor.toLowerCase() === color" @click="lineColor = color"></button>
				<input v-model="lineColor" class="map-input color-value" maxlength="7" aria-label="连线颜色，留空跟随主题" placeholder="#6853ff" />
			</view>
			<view class="map-preview" aria-label="连线样式预览"><view class="map-preview-line" :style="{ borderTopWidth: lineWidth + 'px', borderTopStyle: lineStyle, color: validPreviewColor }"><view v-if="arrow" class="map-preview-arrow"></view></view></view>
			<text v-if="edgeValidation" class="map-hint" role="status">{{ edgeValidation }}</text>
			<button class="map-button map-primary" :disabled="!!edgeValidation" @click="saveEdge">{{ editingEdge ? '保存连线修改' : '添加连线' }}</button>
			<button v-if="editingEdge" class="map-button" @click="resetEdgeDraft">取消编辑，添加新连线</button>
			<view class="map-section-head"><text>已有连线 · {{ visibleEdges.length }}</text><button class="map-button" :aria-expanded="showDefaults" @click="showDefaults = !showDefaults">默认样式 {{ showDefaults ? '收起' : '设置' }}</button></view>
			<text v-if="!visibleEdges.length" class="map-hint">还没有连线。也可以关闭工具，按住 Ctrl / Cmd 点击画布节点连线。</text>
			<view class="map-edge-list">
				<view v-for="edge in visibleEdges" :key="edge.id" class="map-edge-row" :class="{ 'is-active': editingEdge === edge.id }">
					<text class="map-edge-name">{{ nodeName(edge.from) }} → {{ nodeName(edge.to) }}</text>
					<button class="map-button" @click="editEdge(edge)">编辑</button><button class="map-button" @click="deleteEdge(edge.id)">删除</button>
				</view>
			</view>
			<view v-if="showDefaults" class="map-defaults">
				<text class="map-hint">用于之后创建的连线；保存到本机，下次打开继续使用</text>
				<view class="map-toolbar"><text class="map-hint">默认线宽</text><button v-for="width in 6" :key="width" class="map-button map-width-choice" :class="{ 'is-active': defaultWidth === width }" :aria-pressed="defaultWidth === width" :aria-label="'默认连线线宽 ' + width" @click="defaultWidth = width">{{ width }}</button></view>
				<view class="map-toolbar"><button class="map-button" :class="{ 'is-active': !defaultColor }" @click="defaultColor = ''">跟随主题</button><button v-for="color in colors" :key="color" class="map-swatch" :class="{ 'is-active': defaultColor.toLowerCase() === color }" :style="{ backgroundColor: color }" :aria-label="'选择默认连线颜色 ' + color" :aria-pressed="defaultColor.toLowerCase() === color" @click="defaultColor = color"></button><input v-model="defaultColor" class="map-input color-value" maxlength="7" aria-label="默认连线颜色，留空跟随主题" placeholder="#6853ff" /></view>
				<button class="map-button" @click="saveDefaults">保存默认样式</button>
			</view>
		</view>
		<view v-if="inspected" class="map-panel" role="dialog" aria-modal="true" aria-label="知识节点内容" @pointerdown.stop @click.stop @wheel.stop @keydown.esc.stop="closePanels">
			<text>{{ kindLabel(inspected.kind) }} · {{ inspected.title }}</text>
			<image v-if="inspected.kind === 'image'" class="map-image" :src="inspected.url" mode="widthFix" />
			<text v-if="['code', 'program'].includes(inspected.kind)" selectable class="map-code">{{ inspected.body }}</text>
			<note-markdown v-else-if="inspected.body" :content="inspected.body" />
			<text v-if="inspected.kind === 'program'" class="map-hint">程序节点保存源码或链接，不在页面内执行。</text>
			<view class="map-toolbar">
				<button v-if="inspected.url" class="map-button" @click="openLink(inspected.url)">打开链接</button>
				<button class="map-button" @click="editNode(inspected)">编辑节点</button>
				<button class="map-button" @click="deleteNode(inspected.id)">删除节点</button>
				<button class="map-button" @click="closePanels">关闭内容</button>
			</view>
		</view>
	</view>
</template>
<script setup>
import { computed, ref, watch } from 'vue'
import { MAP_KINDS, newMapId, normalizeKnowledgeMap, putMapNode, removeMapNode, putMapEdge, safeMapUrl, writeKnowledgeMap } from '../../src/core/knowledgeMap.js'
import { ensureUserLoaded, user } from '../../src/core/userStore.js'
import { openNewNote } from '../../src/core/notesStore.js'
import NoteMarkdown from '../note-markdown/note-markdown.vue'
const props = defineProps({ modelValue: Object, notes: { type: Array, default: () => [] }, selectedId: String })
const emit = defineEmits(['update:modelValue', 'select', 'saved', 'removed', 'panel'])
ensureUserLoaded()
const state = ref({ nodes: [], edges: [] }), message = ref(''), editing = ref(false), showLinks = ref(false), inspectId = ref('')
const undoStack = ref([]), redoStack = ref([])
const draft = ref({ id: '', kind: 'word', title: '', body: '', url: '' })
const fromId = ref(''), toId = ref(''), lineStyle = ref('solid'), lineWidth = ref(2), lineColor = ref(''), arrow = ref(true), editingEdge = ref('')
const kindIds = ['note', ...Object.keys(MAP_KINDS)], kindNames = ['笔记', ...Object.values(MAP_KINDS)]
const colors = ['#4a72ca', '#6853ff', '#00824e', '#009688', '#dd0064', '#b75300']
const LINK_DEFAULTS_KEY = 'zhixu-tree-link-defaults:v1'
function readLinkDefaults() {
	const fallback = { width: 2, color: '' }
	try {
		if (typeof uni === 'undefined') return fallback
		const raw = uni.getStorageSync(LINK_DEFAULTS_KEY)
		const value = typeof raw === 'string' ? JSON.parse(raw) : raw
		if (!value || typeof value !== 'object') return fallback
		const width = Number(value.width), color = typeof value.color === 'string' ? value.color : ''
		return { width: Number.isInteger(width) && width >= 1 && width <= 6 ? width : 2, color: color === '' || /^#[0-9a-f]{6}$/i.test(color) ? color : '' }
	} catch { return fallback }
}
const saved = readLinkDefaults()
const defaultWidth = ref(saved.width), defaultColor = ref(saved.color)
const showDefaults = ref(false)
const scope = computed(() => user.loggedIn && user.id ? `${user.cloud ? 'cloud' : 'local'}:${user.id}` : 'guest')
const key = computed(() => 'zhixu:knowledge-map:v1:' + scope.value)
const storage = { getItem: name => uni.getStorageSync(name) || '', setItem: (name, value) => uni.setStorageSync(name, value) }
let expectedRaw = '', blocked = false, pendingParentId = ''
const linkOptions = computed(() => [...props.notes.map(note => ({ id: note.id, name: note.title })), ...state.value.nodes.map(node => ({ id: node.id, name: node.title }))])
const linkNames = computed(() => ['请选择', ...linkOptions.value.map(node => node.name)])
const visibleEdges = computed(() => state.value.edges.filter(edge => linkOptions.value.some(node => node.id === edge.from) && linkOptions.value.some(node => node.id === edge.to)))
const inspected = computed(() => state.value.nodes.find(node => node.id === inspectId.value))
const panelOpen = computed(() => editing.value || !!inspected.value || showLinks.value)
const edgeValidation = computed(() => {
	const ids = new Set(linkOptions.value.map(node => node.id))
	if (ids.size < 2) return '至少需要两个节点才能连线'
	if (!ids.has(fromId.value)) return '请选择起点'
	if (!ids.has(toId.value)) return '请选择终点'
	if (fromId.value === toId.value) return '起点和终点不能相同'
	if (state.value.edges.some(edge => edge.id !== editingEdge.value && edge.from === fromId.value && edge.to === toId.value)) return '这两个节点之间已经存在同方向连线，可在下方编辑'
	if (!Number.isInteger(lineWidth.value) || lineWidth.value < 1 || lineWidth.value > 6) return '线宽需为 1–6 的整数'
	if (lineColor.value !== '' && !/^#[0-9a-f]{6}$/i.test(lineColor.value)) return '颜色需为 #rrggbb 格式，留空则跟随主题'
	return ''
})
const validPreviewColor = computed(() => /^#[0-9a-f]{6}$/i.test(lineColor.value) ? lineColor.value : 'var(--blue)')
function kindLabel(kind) { return kind === 'note' ? '笔记' : MAP_KINDS[kind] || '' }
function nodeName(id) { return linkOptions.value.find(node => node.id === id)?.name || '请选择' }
function load() {
	closePanels()
	undoStack.value = []; redoStack.value = []
	try { expectedRaw = storage.getItem(key.value); const map = expectedRaw ? normalizeKnowledgeMap(JSON.parse(expectedRaw)) : { nodes: [], edges: [] }; state.value = map; emit('update:modelValue', map); message.value = ''; blocked = false; resetEdgeDraft() }
	catch { state.value = { nodes: [], edges: [] }; emit('update:modelValue', state.value); blocked = true; message.value = '本机知识图读取失败，原记录未覆盖，请检查存储后重新读取' }
}
watch(scope, load, { immediate: true, flush: 'sync' })
watch(panelOpen, open => emit('panel', open), { flush: 'sync' })
watch(() => props.selectedId, id => { if (!showLinks.value && !editingEdge.value && linkOptions.value.some(node => node.id === id)) fromId.value = id })
function persist(map, remember = true) {
	try { if (blocked) throw new Error('请先恢复本机存储读取'); expectedRaw = writeKnowledgeMap(storage, key.value, map, expectedRaw); if (remember) { undoStack.value = [...undoStack.value.slice(-29), state.value]; redoStack.value = [] }; state.value = map; emit('update:modelValue', map); message.value = '知识图已保存到本机'; return true }
	catch (error) { message.value = error.message; return false }
}
function undoGraph() { const previous = undoStack.value.at(-1), current = state.value; if (previous && persist(previous, false)) { undoStack.value = undoStack.value.slice(0, -1); redoStack.value = [...redoStack.value, current] } }
function redoGraph() { const next = redoStack.value.at(-1), current = state.value; if (next && persist(next, false)) { redoStack.value = redoStack.value.slice(0, -1); undoStack.value = [...undoStack.value, current] } }
function closePanels() { editing.value = false; inspectId.value = ''; showLinks.value = false; editingEdge.value = ''; showDefaults.value = false }
function startNode(parentId = '') { closePanels(); pendingParentId = typeof parentId === 'string' ? parentId : ''; draft.value = { id: newMapId('map'), kind: 'word', title: '', body: '', url: '' }; editing.value = true }
function newNote() { closePanels(); openNewNote() }
function saveNode() {
	try {
		const id = draft.value.id, created = !state.value.nodes.some(node => node.id === id), parentId = pendingParentId
		if (!persist(putMapNode(state.value, draft.value))) return false
		editing.value = false; inspectId.value = id; pendingParentId = ''
		emit('saved', { id, created, parentId })
		emit('select', id)
		return true
	}
	catch (error) { message.value = error.message; return false }
}
function editNode(node) { closePanels(); pendingParentId = ''; draft.value = { ...node }; editing.value = true }
function editNodeById(id) {
	const node = state.value.nodes.find(item => item.id === id)
	if (!node) { message.value = '未找到可编辑的自定义节点'; return false }
	editNode(node); return true
}
function inspectNode(id) { closePanels(); inspectId.value = id }
function deleteNode(id) {
	const owner = scope.value
	uni.showModal({ title: '删除自定义节点', content: '删除这个节点及其连线？不会删除任何笔记。', success(result) { if (result.confirm && scope.value === owner && persist(removeMapNode(state.value, id))) { inspectId.value = ''; emit('removed', id) } } })
}
function deleteNodeById(id) { deleteNode(id) }
function resetEdgeDraft() {
	editingEdge.value = ''; toId.value = ''
	fromId.value = linkOptions.value.some(node => node.id === props.selectedId) ? props.selectedId : ''
	lineWidth.value = defaultWidth.value; lineColor.value = defaultColor.value; lineStyle.value = 'solid'; arrow.value = true
}
function openLinks() { closePanels(); resetEdgeDraft(); showLinks.value = true; message.value = '' }
function swapEndpoints() { const previous = fromId.value; fromId.value = toId.value; toId.value = previous }
function saveDefaults() {
	const width = Number(defaultWidth.value), color = String(defaultColor.value ?? '')
	if (!Number.isInteger(width) || width < 1 || width > 6) { message.value = '默认线宽需为 1–6 的整数'; return false }
	if (color !== '' && !/^#[0-9a-f]{6}$/i.test(color)) { message.value = '默认颜色需为 #rrggbb 格式，留空则跟随主题'; return false }
	try {
		uni.setStorageSync(LINK_DEFAULTS_KEY, { width, color })
		const stored = uni.getStorageSync(LINK_DEFAULTS_KEY)
		const storedColor = stored && typeof stored === 'object' ? String(stored.color ?? '') : ''
		if (!stored || typeof stored !== 'object' || Number(stored.width) !== width || storedColor !== color) throw new Error('默认连线样式未能可靠保存，请检查本机存储空间')
		defaultWidth.value = width; defaultColor.value = color
		message.value = '默认连线样式已保存'
		return true
	}
	catch (error) { message.value = error?.message || '默认连线样式保存失败'; return false }
}
function createEdge(from, to) {
	try {
		if (!from || !to) { message.value = '请选择起点和终点'; return false }
		if (from === to) { message.value = '起点和终点不能相同'; return false }
		if (state.value.edges.some(edge => edge.from === from && edge.to === to)) { message.value = '这两个节点之间已经存在同方向连线'; return false }
		const width = Number(defaultWidth.value), color = String(defaultColor.value ?? '')
		const edge = {
			id: newMapId('edge'), from, to, style: 'solid', arrow: true,
			width: Number.isInteger(width) && width >= 1 && width <= 6 ? width : 2,
			color: color === '' || /^#[0-9a-f]{6}$/i.test(color) ? color : ''
		}
		if (!persist(putMapEdge(state.value, edge, linkOptions.value.map(node => node.id)))) return false
		message.value = '已创建连线'
		return true
	}
	catch (error) { message.value = error.message; return false }
}
function saveEdge() {
	if (edgeValidation.value) { message.value = edgeValidation.value; return false }
	try {
		const changed = !!editingEdge.value
		const edge = { id: editingEdge.value || newMapId('edge'), from: fromId.value, to: toId.value, style: lineStyle.value, width: lineWidth.value, color: lineColor.value, arrow: arrow.value }
		if (!persist(putMapEdge(state.value, edge, linkOptions.value.map(node => node.id)))) return false
		resetEdgeDraft()
		message.value = changed ? '连线修改已保存' : '已添加连线'
		return true
	} catch (error) { message.value = error.message; return false }
}
function editEdge(edge) { editingEdge.value = edge.id; fromId.value = edge.from; toId.value = edge.to; lineStyle.value = edge.style; lineWidth.value = edge.width; lineColor.value = edge.color; arrow.value = edge.arrow }
function editEdgeById(id) {
	const edge = state.value.edges.find(edge => edge.id === id)
	if (!edge || !visibleEdges.value.some(item => item.id === id)) return false
	openLinks(); editEdge(edge); return true
}
function deleteEdge(id) {
	if (!persist({ ...state.value, edges: state.value.edges.filter(edge => edge.id !== id) })) return false
	if (editingEdge.value === id) resetEdgeDraft()
	message.value = '连线已删除，可通过节点菜单撤销知识图修改'
	return true
}
function openLink(value) { const url = safeMapUrl(value); if (!url) return; if (typeof window !== 'undefined') { window.open(url, '_blank', 'noopener,noreferrer'); return }; uni.setClipboardData({ data: url }) }
defineExpose({
	inspectNode, startNode, editNodeById, deleteNodeById, load, openLinks, undoGraph, redoGraph, createEdge, saveDefaults, defaultWidth, defaultColor,
	state, draft, saveNode, message, key, deleteNode, editing, showLinks, inspected, editNode, saveEdge, closePanels, editEdgeById, deleteEdge
})
</script>
<style scoped>
.map-tools {
	position: fixed; inset: 0; z-index: 120; display: flex; flex-direction: column;
	align-items: center; justify-content: center; gap: 12px; padding: 20px;
	pointer-events: none;
}
.map-tools > * { pointer-events: auto; }
.map-backdrop { position: absolute; inset: 0; background: var(--overlay); touch-action: none; }
.map-toolbar { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.map-button { margin: 0; min-height: 36px; padding: 7px 12px; font-size: var(--type-cta-size); line-height: var(--type-cta-line); color: var(--ink); background: var(--card); border: 1px solid var(--line); border-radius: var(--r-sm); cursor: pointer; letter-spacing: var(--type-cta-track); font-weight: var(--type-cta-weight); }
.map-button.is-active, .map-swatch.is-active { border-color: var(--blue); box-shadow: 0 0 0 2px var(--blue-wash); }
.map-button.is-active { color: var(--blue); background: var(--blue-wash); }
.map-button[disabled] { opacity: 0.45; cursor: not-allowed; }
.map-button:focus-visible, .map-select:focus-visible, .map-swatch:focus-visible { outline: 2px solid var(--blue); outline-offset: 2px; }
.map-hint { color: var(--muted); font-size: var(--type-caption-size); line-height: var(--type-caption-line); letter-spacing: var(--type-caption-track); font-weight: var(--type-caption-weight); }
.map-status {
	position: fixed; left: 50%; bottom: 28px; z-index: 130; transform: translateX(-50%);
	max-width: min(560px, calc(100vw - 32px)); padding: 8px 14px;
	background: var(--card); border: 1px solid var(--line); border-radius: var(--r-sm);
	box-shadow: var(--shadow-sm);
}
.map-tools > .map-status { pointer-events: none; }
.map-panel {
	position: relative; z-index: 1; box-sizing: border-box; min-height: 0; overscroll-behavior: contain;
	width: min(560px, calc(100vw - 32px)); max-height: min(80vh, 720px); overflow-y: auto;
	display: grid; gap: 12px; padding: 20px;
	background: var(--card); border: 1px solid var(--line); border-radius: var(--r-md);
	box-shadow: var(--shadow-lg), var(--edge-highlight);
}
.map-panel-head, .map-section-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.map-panel-title { font-size: var(--type-h4-size); font-weight: var(--type-h4-weight); line-height: var(--type-h4-line); letter-spacing: var(--type-h4-track); }
.map-endpoints { display: flex; align-items: flex-end; flex-wrap: wrap; gap: 10px; }
.map-field { display: grid; gap: 6px; flex: 1; min-width: 140px; color: var(--muted); font-size: var(--type-p2-size); line-height: var(--type-p2-line); letter-spacing: var(--type-p2-track); font-weight: var(--type-p2-weight); }
.map-select { width: 100%; min-width: 0; height: 40px; padding: 0 10px; box-sizing: border-box; border: 1px solid var(--line); border-radius: var(--r-sm); background: var(--paper); color: var(--ink); font: inherit; cursor: pointer; }
.map-width-choice { min-width: 36px; padding: 6px; }
.map-primary { background: var(--blue); color: var(--on-accent); border-color: var(--blue); }
.map-preview { padding: 14px 12px; }
.map-preview-line { position: relative; width: 100%; border-top-color: currentColor; }
.map-preview-arrow { position: absolute; right: -1px; top: -6px; border-left: 10px solid currentColor; border-top: 5px solid transparent; border-bottom: 5px solid transparent; }
.map-edge-list { display: grid; gap: 8px; max-height: 210px; overflow-y: auto; }
.map-edge-row { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; padding: 8px; border: 1px solid var(--line); border-radius: var(--r-sm); }
.map-edge-row.is-active { border-color: var(--blue); }
.map-edge-name { flex: 1; min-width: 160px; overflow-wrap: anywhere; font-size: var(--type-p2-size); line-height: var(--type-p2-line); letter-spacing: var(--type-p2-track); font-weight: var(--type-p2-weight); }
.map-defaults { display: grid; gap: 12px; padding-top: 12px; border-top: 1px solid var(--line); }
.map-input {
	width: 100%;
	height: 40px;
	min-height: 40px;
	padding: 0 10px;
	box-sizing: border-box;
	border: 1px solid var(--line);
	border-radius: var(--r-sm);
	background: var(--paper);
	color: var(--ink);
	font-family: inherit;
	font-size: var(--type-p1-size);
	line-height: var(--type-p1-line);
	letter-spacing: var(--type-p1-track);
	font-weight: var(--type-p1-weight);
}
.map-body {
	width: 100%;
	height: 180px;
	min-height: 180px;
	padding: 9px 10px;
	box-sizing: border-box;
	border: 1px solid var(--line);
	border-radius: var(--r-sm);
	background: var(--paper);
	color: var(--ink);
	font-family: inherit;
	font-size: var(--type-p2-size);
	line-height: var(--type-p2-line);
	resize: vertical;
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}
.map-body :deep(.uni-textarea-textarea) { padding: 9px 10px; box-sizing: border-box; }
.map-input :deep(.uni-input-placeholder),
.map-body :deep(.uni-textarea-placeholder) { color: var(--faint); }
.map-input:focus-within,
.map-body:focus-within { border-color: var(--blue); }
.color-value { max-width: 120px; }
.map-swatch { flex: 0 0 32px; margin: 0; padding: 0; width: 32px; height: 32px; border: 2px solid transparent; border-radius: 50%; cursor: pointer; }
.map-image { width: 100%; max-width: 500px; }
.map-code { white-space: pre-wrap; font-family: var(--font-code); font-size: var(--type-code-snippet-size); overflow-wrap: anywhere; line-height: var(--type-code-snippet-line); letter-spacing: var(--type-code-snippet-track); font-weight: var(--type-code-snippet-weight); }
</style>
