<template>
	<view v-if="editing || inspected || showLinks || message" class="map-tools">
		<text v-if="message" class="map-hint" role="status">{{ message }}</text>
		<view v-if="editing" class="map-panel">
			<view class="map-toolbar">
				<picker :range="kindNames" @change="draft.kind = kindIds[Number($event.detail.value)]"><view class="map-button">类型：{{ kindLabel(draft.kind) }} ▾</view></picker>
				<button v-if="draft.kind === 'note'" class="map-button" @click="newNote">新建笔记</button>
			</view>
			<text v-if="draft.kind === 'note'" class="map-hint">现有可读笔记已自动加入画布；新建后返回即可看到。</text>
			<template v-else>
				<input v-model="draft.title" class="map-input" maxlength="80" placeholder="节点标题" />
				<input v-model="draft.url" class="map-input" maxlength="2048" placeholder="网址（链接/图片/文档必填，http/https）" />
				<textarea v-model="draft.body" class="map-body" :maxlength="20000" placeholder="词语解释、公式、文章或源码…" />
				<button class="map-button" @click="saveNode">保存节点</button>
			</template>
			<button class="map-button" @click="editing = false">关闭</button>
		</view>
		<view v-if="showLinks" class="map-panel">
			<text class="map-hint">默认连线样式 · 页面按住 Ctrl 点击两个节点可直接创建连线</text>
			<view class="map-toolbar">
				<text>默认线宽 {{ defaultWidth }}</text><slider class="map-width" :value="defaultWidth" :min="1" :max="6" :step="1" @change="defaultWidth = Number($event.detail.value)" />
			</view>
			<view class="map-toolbar">
				<button class="map-button" @click="defaultColor = ''">跟随主题</button>
				<button v-for="color in colors" :key="color" class="map-swatch" :style="{ backgroundColor: color }" :aria-label="'选择默认连线颜色 ' + color" @click="defaultColor = color"></button>
				<input v-model="defaultColor" class="map-input color-value" maxlength="7" placeholder="#6853ff" />
				<button class="map-button" @click="saveDefaults">保存默认样式</button>
			</view>
			<text class="map-hint">单条连线</text>
			<view class="map-toolbar">
				<picker :range="linkNames" @change="fromId = linkOptions[Number($event.detail.value)]?.id || ''"><view class="map-button">起点：{{ nodeName(fromId) }} ▾</view></picker>
				<picker :range="linkNames" @change="toId = linkOptions[Number($event.detail.value)]?.id || ''"><view class="map-button">终点：{{ nodeName(toId) }} ▾</view></picker>
				<picker :range="['实线', '虚线']" @change="lineStyle = Number($event.detail.value) ? 'dashed' : 'solid'"><view class="map-button">{{ lineStyle === 'solid' ? '实线' : '虚线' }} ▾</view></picker>
				<text>箭头</text><switch :checked="arrow" @change="arrow = $event.detail.value" />
			</view>
			<view class="map-toolbar">
				<text>线宽 {{ lineWidth }}</text><slider class="map-width" :value="lineWidth" :min="1" :max="6" :step="1" @change="lineWidth = Number($event.detail.value)" />
				<button class="map-button" @click="lineColor = ''">跟随主题</button>
				<input v-model="lineColor" class="map-input color-value" maxlength="7" placeholder="#6853ff" />
				<button v-for="color in colors" :key="color" class="map-swatch" :style="{ backgroundColor: color }" :aria-label="'选择连线颜色 ' + color" @click="lineColor = color"></button>
			</view>
			<button class="map-button" :disabled="linkOptions.length < 2" @click="saveEdge">{{ editingEdge ? '保存连线修改' : '＋ 添加连线' }}</button>
			<button v-if="editingEdge" class="map-button" @click="editingEdge = ''">结束编辑连线</button>
			<view v-for="edge in visibleEdges" :key="edge.id" class="map-toolbar">
				<text>{{ nodeName(edge.from) }} → {{ nodeName(edge.to) }}</text>
				<button class="map-button" @click="editEdge(edge)">编辑</button><button class="map-button" @click="deleteEdge(edge.id)">删除连线</button>
			</view>
			<button class="map-button" @click="showLinks = false">关闭连线工具</button>
		</view>
		<view v-if="inspected" class="map-panel">
			<text>{{ kindLabel(inspected.kind) }} · {{ inspected.title }}</text>
			<image v-if="inspected.kind === 'image'" class="map-image" :src="inspected.url" mode="widthFix" />
			<text v-if="['code', 'program'].includes(inspected.kind)" selectable class="map-code">{{ inspected.body }}</text>
			<note-markdown v-else-if="inspected.body" :content="inspected.body" />
			<text v-if="inspected.kind === 'program'" class="map-hint">程序节点保存源码或链接，不在页面内执行。</text>
			<view class="map-toolbar">
				<button v-if="inspected.url" class="map-button" @click="openLink(inspected.url)">打开链接</button>
				<button class="map-button" @click="editNode(inspected)">编辑节点</button>
				<button class="map-button" @click="deleteNode(inspected.id)">删除节点</button>
				<button class="map-button" @click="inspectId = ''">关闭内容</button>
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
const emit = defineEmits(['update:modelValue', 'select', 'saved', 'removed'])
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
const scope = computed(() => user.loggedIn && user.id ? `${user.cloud ? 'cloud' : 'local'}:${user.id}` : 'guest')
const key = computed(() => 'zhixu:knowledge-map:v1:' + scope.value)
const storage = { getItem: name => uni.getStorageSync(name) || '', setItem: (name, value) => uni.setStorageSync(name, value) }
let expectedRaw = '', blocked = false, pendingParentId = ''
const linkOptions = computed(() => [...props.notes.map(note => ({ id: note.id, name: note.title })), ...state.value.nodes.map(node => ({ id: node.id, name: node.title }))])
const linkNames = computed(() => linkOptions.value.map(node => node.name))
const visibleEdges = computed(() => state.value.edges.filter(edge => linkOptions.value.some(node => node.id === edge.from) && linkOptions.value.some(node => node.id === edge.to)))
const inspected = computed(() => state.value.nodes.find(node => node.id === inspectId.value))
function kindLabel(kind) { return kind === 'note' ? '笔记' : MAP_KINDS[kind] || '' }
function nodeName(id) { return linkOptions.value.find(node => node.id === id)?.name || '请选择' }
function load() {
	editing.value = false; inspectId.value = ''; editingEdge.value = ''; showLinks.value = false
	undoStack.value = []; redoStack.value = []
	try { expectedRaw = storage.getItem(key.value); const map = expectedRaw ? normalizeKnowledgeMap(JSON.parse(expectedRaw)) : { nodes: [], edges: [] }; state.value = map; emit('update:modelValue', map); message.value = ''; blocked = false }
	catch { state.value = { nodes: [], edges: [] }; emit('update:modelValue', state.value); blocked = true; message.value = '本机知识图读取失败，原记录未覆盖，请检查存储后重新读取' }
}
watch(scope, load, { immediate: true, flush: 'sync' })
watch(() => props.selectedId, id => { if (linkOptions.value.some(node => node.id === id)) fromId.value = id })
function persist(map, remember = true) {
	try { if (blocked) throw new Error('请先恢复本机存储读取'); expectedRaw = writeKnowledgeMap(storage, key.value, map, expectedRaw); if (remember) { undoStack.value = [...undoStack.value.slice(-29), state.value]; redoStack.value = [] }; state.value = map; emit('update:modelValue', map); message.value = '知识图已保存到本机'; return true }
	catch (error) { message.value = error.message; return false }
}
function undoGraph() { const previous = undoStack.value.at(-1), current = state.value; if (previous && persist(previous, false)) { undoStack.value = undoStack.value.slice(0, -1); redoStack.value = [...redoStack.value, current] } }
function redoGraph() { const next = redoStack.value.at(-1), current = state.value; if (next && persist(next, false)) { redoStack.value = redoStack.value.slice(0, -1); undoStack.value = [...undoStack.value, current] } }
function startNode(parentId = '') { pendingParentId = typeof parentId === 'string' ? parentId : ''; draft.value = { id: newMapId('map'), kind: 'word', title: '', body: '', url: '' }; editing.value = true; inspectId.value = '' }
function newNote() { editing.value = false; openNewNote() }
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
function editNode(node) { pendingParentId = ''; draft.value = { ...node }; editing.value = true }
function editNodeById(id) {
	const node = state.value.nodes.find(item => item.id === id)
	if (!node) { message.value = '未找到可编辑的自定义节点'; return false }
	editNode(node); return true
}
function inspectNode(id) { inspectId.value = id }
function deleteNode(id) {
	const owner = scope.value
	uni.showModal({ title: '删除自定义节点', content: '删除这个节点及其连线？不会删除任何笔记。', success(result) { if (result.confirm && scope.value === owner && persist(removeMapNode(state.value, id))) { inspectId.value = ''; emit('removed', id) } } })
}
function deleteNodeById(id) { deleteNode(id) }
function openLinks() { showLinks.value = true }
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
	try { const edge = { id: editingEdge.value || newMapId('edge'), from: fromId.value, to: toId.value, style: lineStyle.value, width: lineWidth.value, color: lineColor.value, arrow: arrow.value }; if (persist(putMapEdge(state.value, edge, linkOptions.value.map(node => node.id)))) editingEdge.value = '' }
	catch (error) { message.value = error.message }
}
function editEdge(edge) { editingEdge.value = edge.id; fromId.value = edge.from; toId.value = edge.to; lineStyle.value = edge.style; lineWidth.value = edge.width; lineColor.value = edge.color; arrow.value = edge.arrow }
function deleteEdge(id) { persist({ ...state.value, edges: state.value.edges.filter(edge => edge.id !== id) }); if (editingEdge.value === id) editingEdge.value = '' }
function openLink(value) { const url = safeMapUrl(value); if (!url) return; if (typeof window !== 'undefined') { window.open(url, '_blank', 'noopener,noreferrer'); return }; uni.setClipboardData({ data: url }) }
defineExpose({
	inspectNode, startNode, editNodeById, deleteNodeById, load, openLinks, undoGraph, redoGraph, createEdge, saveDefaults, defaultWidth, defaultColor,
	state, draft, saveNode, message, key, deleteNode, editing, showLinks, inspected, editNode, saveEdge
})
</script>
<style scoped>
.map-tools { display: grid; gap: 10px; margin: 20px 0; }
.map-toolbar { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.map-button { margin: 0; padding: 6px 12px; font-size: 12px; line-height: 1.6; color: var(--ink); background: var(--card); border: 1px solid var(--line); border-radius: var(--r-sm); }
.map-hint { color: var(--muted); font-size: 12px; line-height: 1.8; }
.map-panel { display: grid; gap: 12px; padding: 18px; border: 1px solid var(--line); border-radius: var(--r-sm); }
.map-input { padding: 8px; border: 1px solid var(--line); min-width: 0; }
.map-body { width: 100%; height: 160px; padding: 8px; box-sizing: border-box; border: 1px solid var(--line); }
.map-width { min-width: 120px; flex: 1; }
.color-value { max-width: 120px; }
.map-swatch { margin: 0; padding: 0; width: 24px; height: 24px; border-radius: 50%; }
.map-image { width: 100%; max-width: 500px; }
.map-code { white-space: pre-wrap; font-family: var(--font-mono); font-size: 12px; overflow-wrap: anywhere; }
</style>
