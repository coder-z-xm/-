<template>
	<view class="page page-tree" :class="[{ 'theme-dark': isDark }, paletteClass]">
		<app-header :back="true" />
		<view class="shell">
			<view class="page-head">
				<view>
					<text class="eyebrow" lang="en">Knowledge Tree · {{ pad(nodes.length) }} Blocks</text>
					<text class="page-title">知识树</text>
					<text class="title-english" lang="en">One thought leads onward.</text>
					<text class="page-desc">连接笔记、词语、公式和资料。拖动节点整理，点击连线选中，右键修改连线样式或删除。</text>
				</view>
			</view>
			<knowledge-map-tools ref="mapToolsRef" v-model="mapData" :notes="notes" :selected-id="selectedId" @select="selectNode" @saved="onNodeSaved" @removed="onNodeRemoved" @panel="onToolsPanel" />
			<view class="touch-tree-tools" data-tree-controls="true">
				<button class="tree-box-tool" :class="{ active: selectionMode }" :aria-pressed="String(selectionMode)" title="框选节点：向右完全包含，向左相交选择；Shift 追加" @click="selectionMode = !selectionMode"><view class="tree-box-icon" aria-hidden="true"></view><text>框选</text></button>
				<button :class="{ active: connectMode }" :aria-pressed="String(connectMode)" @click="connectMode = !connectMode">{{ connectMode ? '连线已开启' : '连线模式' }}</button>
				<button :class="{ active: freeDrag }" :aria-pressed="String(freeDrag)" @click="freeDrag = !freeDrag">{{ freeDrag ? '自由拖动' : '吸附已开启' }}</button>
				<button :disabled="!selectedId" @click="selectedNodeMenu">所选节点菜单</button>
				<button v-if="selectedEdgeId" @click="openEdgeMenu(selectedEdgeId, { clientX: 24, clientY: 160 })">所选连线菜单</button>
				<button :disabled="!selectedId" @click="openNote(nodes.find(node => node.id === selectedId)?.note)">打开所选</button>
				<button @click="undoLayout">撤销布局</button><button @click="redoLayout">重做布局</button>
			</view>
			<view class="tree-search" data-tree-controls="true" role="search">
				<input v-model="searchText" aria-label="查找知识树节点" placeholder="查找节点标题或分类" @confirm="findNextNode" />
				<text v-if="searchText.trim()">{{ searchMatches.length ? searchIndex % searchMatches.length + 1 : 0 }} / {{ searchMatches.length }}</text>
				<button :disabled="!searchMatches.length" @click="findNextNode">{{ searchFocused ? '下一处' : '定位' }}</button>
				<button v-if="searchText" @click="clearSearch">清除</button>
				<view v-if="searchText.trim()" class="tree-search-results"><button v-for="node in searchMatches.slice(0,8)" :key="node.id" @click="focusSearchNode(node.id)">{{ node.note.title || '无题笔记' }}</button><text v-if="!searchMatches.length">没有匹配的节点</text></view>
			</view>
			<view class="canvas-style-bar" role="group" aria-label="画布背景"><button v-for="item in canvasStyles" :key="item.id" :class="{'is-active':canvasStyle===item.id}" :aria-pressed="canvasStyle===item.id" @click="setCanvasStyle(item.id)"><view class="canvas-style-icon" :class="'icon-'+item.id" aria-hidden="true"></view>{{item.label}}</button></view>
			<view
				ref="viewportRef" class="tree-viewport" :class="[{ 'is-panning': panning, 'is-moving': !!draggingId, 'is-box-selecting': selectionMode },'canvas-'+canvasStyle]"
				tabindex="0" role="region" aria-label="知识树画布，可拖动节点或空白处，右键打开菜单，使用底部工具缩放"
				@contextmenu.prevent="openCanvasMenu($event)"
			>
				<view class="canvas-caption"><view class="status-dot"></view><text>我的知识脉络</text></view>
				<view class="tree-world" :style="worldStyle">
					<view class="tree-links" :style="linkStyle"></view>
					<view class="tree-custom-links" :style="customLinkStyle"></view>
					<view class="tree-root"><site-icon :size="38" /><text class="root-name">知序</text></view>
					<view
						v-for="node in nodes" :key="node.id" class="tree-topic"
						:class="{
							'is-left': node.x < 0,
							'is-selected': selectedId === node.id || selectedNodeIds.includes(node.id),
							'is-search-match': searchMatches.some(match => match.id === node.id),
							'is-search-target': searchFocused === node.id,
							'is-dragging': draggingId === node.id,
							'is-settling': settlingId === node.id,
							'is-hook-target': hookTargetId === node.id,
							'is-child': !!parentMap[node.id],
							'has-children': childIds.has(node.id)
						}"
						:style="topicStyle(node)" :data-tree-node="node.id" tabindex="0" role="button"
						:aria-label="node.note.title + '，可拖动调整位置，右键打开菜单，按 Enter 打开内容'"
						@click.stop="selectNode(node.id, $event)" @dblclick.stop="openNote(node.note)"
						@contextmenu.prevent.stop="openNodeMenu(node, $event)"
					>
						<view class="topic-copy">
							<text class="topic-category">{{ node.note.category || '未分类' }}</text>
							<text class="topic-title">{{ node.note.title || '无题笔记' }}</text>
						</view>
						<view class="topic-hook" aria-hidden="true"></view>
						<view class="topic-line"><view class="topic-dot"></view></view>
					</view>
				</view>
				<view v-if="selectionRect" class="tree-selection-rect" :class="{crossing:selectionRect.crossing}" :style="{left:selectionRect.left+'px',top:selectionRect.top+'px',width:selectionRect.width+'px',height:selectionRect.height+'px'}" aria-hidden="true"></view>
				<view v-if="!nodes.length" class="tree-empty">
					<text>从一篇笔记，长出自己的知识树。</text>
					<button class="tool-button tool-label" @click="goToNotes">前往笔记仓库 ↗</button>
				</view>
				<view class="canvas-bottom">
					<text class="canvas-hint">{{ canvasHint }}</text>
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
		<view
			v-if="menu.open"
			class="tree-menu"
			role="menu"
			:style="menuStyle"
			@pointerdown.stop
			@click.stop
			@contextmenu.prevent.stop
		>
			<text class="tree-menu-title">{{ menu.edgeId ? '所选连线' : menu.nodeId ? menu.title : '画布' }}</text>
			<template v-if="menu.pickParent">
				<text v-if="!parentOptions.length" class="tree-menu-note">没有可选的父节点</text>
				<view v-for="option in parentOptions" :key="option.id" class="tree-menu-row">
					<button class="tree-menu-item" role="menuitem" @click="attachToParent(option.id)">{{ option.title }}</button>
				</view>
				<view class="tree-menu-row">
					<button class="tree-menu-item" role="menuitem" @click="attachToParent('')">设为一级节点（无父节点）</button>
				</view>
				<view class="tree-menu-row">
					<button class="tree-menu-item" role="menuitem" @click="runMenu('cancel-parent')">返回</button>
				</view>
			</template>
			<template v-else>
				<view v-for="item in menuItems" :key="item.key" class="tree-menu-row">
					<text v-if="item.hint" class="tree-menu-note">{{ item.label }}</text>
					<button v-else class="tree-menu-item" role="menuitem" :disabled="item.disabled" @click="runMenu(item.key)">{{ item.label }}</button>
				</view>
			</template>
		</view>
		<app-footer />
	</view>
</template>

<script setup>
import AppFooter from '../../components/app-footer/app-footer.vue'
import SiteIcon from '../../components/site-icon/site-icon.vue'
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { onHide, onShow } from '@dcloudio/uni-app'
import { ensureNotesLoaded, visibleNotes as notes } from '../../src/core/notesStore.js'
import { requestNoteDelete } from '../../src/core/noteActions.js'
import { isDark } from '../../src/theme.js'
import { paletteClass } from '../../src/core/palette.js'
import {
	childTreePosition, createTreePointer, defaultTreePositions, descendantsOf, endPointOf, findHookTarget, treeNodesInBox, planTreeParenting, selectedTreeRoots,
	hookPointOf, MAX_SCALE, MIN_SCALE, readTreeParents, readTreePositions, sanitizeTreeParents,
	settleChildTreeNode, settleTreeNode, treeBounds, zoomTreeAt
} from '../../src/core/treeLayout.js'
import AppHeader from '../../components/app-header/app-header.vue'
import KnowledgeMapTools from '../../components/knowledge-map-tools/knowledge-map-tools.vue'
import { EDGE_ROUTE_PADDING, MAP_KINDS, knowledgeEdgeRoute, knowledgeEdgeSvg, pickKnowledgeEdge } from '../../src/core/knowledgeMap.js'
import { currentAccent } from '../../src/core/palette.js'

const connectMode = ref(false), freeDrag = ref(false)
function selectedNodeMenu() { const node = nodes.value.find(node => node.id === selectedId.value); if (node) openNodeMenu(node, { clientX: 24, clientY: 160 }) }
const LAYOUT_KEY = 'zhixu-tree-layout:v2'
const PARENTS_KEY = 'zhixu-tree-parents:v1'
const mapData = ref({ nodes: [], edges: [] })
const mapToolsRef = ref(null)
const toolsOpen = ref(false)
const allEntries = computed(() => [...notes, ...mapData.value.nodes.map(node => ({ id: node.id, title: node.title, category: MAP_KINDS[node.kind], mapNode: node }))])
const positions = ref(loadPositions())
const parents = ref(loadParents())
const viewportRef = ref(null)
const viewportSize = reactive({ width: 900, height: 600 })
const view = reactive({ x: 450, y: 300, scale: 1 })
const preview = ref(null)
const draggingId = ref('')
const dragAlt = ref(false)
const settlingId = ref('')
const selectedId = ref('')
const selectedEdgeId = ref('')
const selectionMode = ref(false), selectedNodeIds = ref([]), selectionRect = ref(null), groupPreview = ref({})
const searchText = ref(''), searchIndex = ref(0), searchFocused = ref('')
const hookTargetId = ref('')
const panning = ref(false)
const storageWarning = ref('')
const undoStack = ref([])
const redoStack = ref([])
const menu = reactive({ open: false, x: 0, y: 0, nodeId: '', edgeId: '', title: '', custom: false, canvas: false, worldPoint: null, pickParent: false })
let pendingInsert = null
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
	const point = Object.hasOwn(groupPreview.value,note.id) ? groupPreview.value[note.id] : (preview.value?.id === note.id ? preview.value : saved || defaults.value[note.id])
	return { id: note.id, note, x: point.x, y: point.y }
}))
const searchMatches = computed(() => {
	const query=searchText.value.trim().toLocaleLowerCase()
	return query ? nodes.value.filter(node => `${node.note.title || ''} ${node.note.category || ''}`.toLocaleLowerCase().includes(query)) : []
})
watch(searchText,()=>{searchIndex.value=0;searchFocused.value=''})
function clearSearch(){ searchText.value='';searchFocused.value='' }
function focusSearchNode(id){
	const node=nodes.value.find(node=>node.id===id);if(!node)return
	pointer.cancel();stopMotion();closeMenu();selectedEdgeId.value='';selectedId.value=id;selectedNodeIds.value=[id];searchFocused.value=id
	searchIndex.value=Math.max(0,searchMatches.value.findIndex(node=>node.id===id))
	const scale=Math.max(.8,view.scale);Object.assign(view,{scale,x:viewportSize.width/2-node.x*scale,y:viewportSize.height/2-node.y*scale})
}
function findNextNode(){
	const matches=searchMatches.value;if(!matches.length)return
	const next=searchFocused.value?(searchIndex.value+1)%matches.length:0;focusSearchNode(matches[next].id)
}
const parentMap = computed(() => sanitizeTreeParents(nodes.value, parents.value))
const childIds = computed(() => {
	const result = new Set()
	const map = parentMap.value
	for (const id of Object.keys(map)) result.add(map[id])
	return result
})
const bounds = computed(() => treeBounds(nodes.value))
const edgeRouteNodes = computed(() => [...nodes.value, { id: '__root__', x: 0, y: 0, width: 96, height: 96 }])
const edgeRouteBox = computed(() => {
	const box = bounds.value
	// 绕行曲线可能超出节点包围盒，单独给自定义连线留出更大的 SVG 画布。
	return {
		left: box.left - EDGE_ROUTE_PADDING,
		top: box.top - EDGE_ROUTE_PADDING,
		width: box.width + EDGE_ROUTE_PADDING * 2,
		height: box.height + EDGE_ROUTE_PADDING * 2
	}
})
const edgeRoutes = computed(() => mapData.value.edges.map(edge => ({ edge, route: knowledgeEdgeRoute(edgeRouteNodes.value, edge, { x: edgeRouteBox.value.left, y: edgeRouteBox.value.top }) })))
const customLinkStyle = computed(() => {
	if (!mapData.value.edges.length) return {}
	const routeBox = edgeRouteBox.value
	const svg = knowledgeEdgeSvg(edgeRouteNodes.value, mapData.value.edges, routeBox, currentAccent(isDark.value), { selectedId: selectedEdgeId.value, routes: edgeRoutes.value })
	return { left: routeBox.left + 'px', top: routeBox.top + 'px', width: routeBox.width + 'px', height: routeBox.height + 'px', backgroundImage: `url("data:image/svg+xml,${encodeURIComponent(svg)}")` }
})
const worldStyle = computed(() => ({ transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.scale})` }))
const linkStyle = computed(() => {
	const box = bounds.value
	const map = parentMap.value
	const byId = new Map(nodes.value.map(node => [node.id, node]))
	const paths = nodes.value.map(node => {
		const parentId = map[node.id]
		if (parentId) {
			const parent = byId.get(parentId)
			if (!parent) return ''
			const from = endPointOf(parent)
			const to = hookPointOf(node)
			const sx = from.x - box.left
			const sy = from.y - box.top
			const ex = to.x - box.left
			const ey = to.y - box.top
			const middle = sy + (ey - sy) / 2
			const active = draggingId.value === node.id || selectedId.value === node.id || hookTargetId.value === node.id ||
				draggingId.value === parentId || selectedId.value === parentId || hookTargetId.value === parentId
			return `<path d="M ${sx} ${sy} C ${sx} ${middle}, ${ex} ${middle}, ${ex} ${ey}" fill="none" stroke="black" stroke-width="${active ? 2.4 : 1.5}" stroke-opacity="${active ? 0.88 : 0.42}" stroke-linecap="round"/>`
		}
		const side = node.x < 0 ? -1 : 1
		const sx = side * 44 - box.left
		const sy = -box.top
		const ex = node.x - side * 102 - box.left
		const ey = node.y + 27 - box.top
		const active = draggingId.value === node.id || selectedId.value === node.id || hookTargetId.value === node.id
		return `<path d="M ${sx} ${sy} C ${sx + side * 104} ${sy}, ${ex - side * 86} ${ey}, ${ex} ${ey}" fill="none" stroke="black" stroke-width="${active ? 2.2 : 1.6}" stroke-opacity="${active ? 0.85 : 0.38}" stroke-linecap="round"/>`
	}).join('')
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${box.width}" height="${box.height}" viewBox="0 0 ${box.width} ${box.height}">${paths}</svg>`
	return {
		left: box.left + 'px', top: box.top + 'px', width: box.width + 'px', height: box.height + 'px',
		'--tree-link-mask': `url("data:image/svg+xml,${encodeURIComponent(svg)}")`
	}
})
const canvasHint = computed(() => {
	if (selectionRect.value) return selectionRect.value.crossing ? '交叉框选 · 相交即选中 · Esc 取消' : '窗口框选 · 完全框住即选中 · Esc 取消'
	if (selectedNodeIds.value.length>1) {
		if (draggingId.value && hookTargetId.value) {
			const target = nodes.value.find(node => node.id === hookTargetId.value)
			const bound = selectedTreeRoots(selectedNodeIds.value, parentMap.value).some(id => parentMap.value[id])
			return bound && !dragAlt.value ? '所选分支已有父级 · 按住 Alt 可一起改挂到高亮节点' : `松开将所选分支挂到「${target?.note?.title || '该节点'}」下`
		}
		return `已选中 ${selectedNodeIds.value.length} 个节点 · 拖到其他节点建立父子关系 · 右键批量设置 · Alt 改挂/解绑`
	}
	if (selectionMode.value) return '拖动框选节点 · 向右完全包含，向左相交选择 · Shift 追加'
	const draggedParent = draggingId.value ? parentMap.value[draggingId.value] : ''
	if (draggingId.value && draggedParent) {
		if (dragAlt.value) {
			if (hookTargetId.value) {
				const target = nodes.value.find(node => node.id === hookTargetId.value)
				return `松开改挂到「${target?.note?.title || '该节点'}」下`
			}
			return '松开解绑当前父级 · Esc 取消'
		}
		return '松手保持父子关系 · 按住 Alt 解绑/改挂'
	}
	if (hookTargetId.value) {
		const target = nodes.value.find(node => node.id === hookTargetId.value)
		return `松开挂到「${target?.note?.title || '该节点'}」下`
	}
	if (draggingId.value) return '松手落位 · Esc 取消'
	if (selectedEdgeId.value) return '已选中连线 · 右键修改样式或删除 · Esc 取消选择'
	if (selectedId.value) {
		const node = nodes.value.find(item => item.id === selectedId.value)
		return `已选起点「${node?.note?.title || '节点'}」· 按住 Ctrl 点击终点连线 · 右键节点打开菜单`
	}
	return '拖动卡片整理 · 右键节点打开菜单'
})
const menuStyle = computed(() => ({ left: menu.x + 'px', top: menu.y + 'px' }))
const menuItems = computed(() => {
	if (!menu.open) return []
	if (menu.edgeId) return [{ key: 'edit-edge', label: '更改样式…' }, { key: 'delete-edge', label: '删除连线' }, { key: 'undo-graph', label: '撤销知识图修改' }]
	if (!menu.nodeId) return [{ key: 'insert', label: '插入节点' }]
	const items = []
	if (menu.custom) {
		items.push({ key: 'inspect', label: '查看内容' })
		items.push({ key: 'edit', label: '编辑节点' })
		items.push({ key: 'insert', label: '插入节点' })
		items.push({ key: 'delete', label: '删除节点' })
	} else {
		items.push({ key: 'open-note', label: '打开笔记' })
		items.push({ key: 'edit-note', label: '编辑笔记' })
		items.push({ key: 'insert', label: '插入节点' })
		items.push({ key: 'delete-note', label: '删除笔记' })
	}
	const batch = menuTargets.value.length > 1
	items.push({ key: 'set-parent', label: batch ? `将所选 ${menuTargets.value.length} 个设为子节点…` : '设为子节点…' })
	if (batch) items.push({ key: 'parent-of-selection', label: '以此节点为父节点', disabled: !planTreeParenting(menuTargets.value.filter(id => id !== menu.nodeId), menu.nodeId, nodes.value, parentMap.value) })
	if (menuTargets.value.some(id => parentMap.value[id])) items.push({ key: 'detach-parent', label: batch ? '解除所选分支的父子关系' : '解除父子关系' })
	items.push({ key: 'start-edge', label: '设为连线起点' })
	items.push({ key: 'links', label: '连线管理与默认样式' })
	items.push({ key: 'undo-layout', label: '撤销布局', disabled: !undoStack.value.length })
	items.push({ key: 'redo-layout', label: '重做布局', disabled: !redoStack.value.length })
	items.push({ key: 'undo-graph', label: '撤销内容' })
	items.push({ key: 'redo-graph', label: '重做内容' })
	items.push({ key: 'reset', label: '重新舒展' })
	items.push({ key: 'reload', label: '重新读取本机知识图' })
	return items
})
const menuTargets = computed(() => selectedNodeIds.value.includes(menu.nodeId) ? [...selectedNodeIds.value] : menu.nodeId ? [menu.nodeId] : [])
const parentOptions = computed(() => {
	if (!menu.open || !menu.pickParent || !menu.nodeId) return []
	return nodes.value
		.filter(node => planTreeParenting(menuTargets.value, node.id, nodes.value, parentMap.value))
		.map(node => ({ id: node.id, title: node.note?.title || '无题笔记' }))
})
function pad(value) { return String(value).padStart(2, '0') }
function topicStyle(node) { return { transform: `translate3d(${node.x}px, ${node.y}px, 0) translate(-50%, -50%)` } }
function loadPositions() {
	try { return readTreePositions(uni.getStorageSync(LAYOUT_KEY)) } catch { return {} }
}
function loadParents() {
	try { return readTreeParents(uni.getStorageSync(PARENTS_KEY)) } catch { return {} }
}
function persistLayout() {
	let failed = false
	try { uni.setStorageSync(LAYOUT_KEY, JSON.stringify(positions.value)) } catch { failed = true }
	try { uni.setStorageSync(PARENTS_KEY, JSON.stringify(parents.value)) } catch { failed = true }
	storageWarning.value = failed ? '本机存储不可用，布局仅保留至本次页面关闭' : ''
}
function snapshot() { return { positions: { ...positions.value }, parents: { ...parents.value } } }
function rememberLayout() {
	undoStack.value = [...undoStack.value.slice(-29), snapshot()]
	redoStack.value = []
}
function stopMotion() {
	// #ifdef H5
	if (motionFrame) window.cancelAnimationFrame(motionFrame)
	// #endif
	motionFrame = 0
	preview.value = null
	groupPreview.value = {}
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
function finishEdge(data) {
	const from = data.edgeFrom
	const to = data.edgeTo
	if (!from || !to || from === to) return
	const create = mapToolsRef.value?.createEdge
	if (typeof create !== 'function') return
	let ok = false
	try { ok = create.call(mapToolsRef.value, from, to) } catch { ok = false }
	selectedId.value = ok === false ? from : to
}
const pointer = createTreePointer({
	onStart(data) {
		if (data.kind === 'node') draggingId.value = data.id
		else if(data.kind==='group')draggingId.value=data.id
		else if (data.kind === 'pan') panning.value = true
	},
	onMove({ data, dx, dy }) {
		if (data.kind === 'marquee') {
			const end={x:data.origin.x+dx/data.view.scale,y:data.origin.y+dy/data.view.scale}
			const hits=treeNodesInBox(nodes.value,data.origin,end)
			selectedNodeIds.value=[...new Set([...(data.additive?data.before:[]),...hits])];selectedId.value=selectedNodeIds.value.at(-1)||''
			selectionRect.value={left:Math.min(data.local.x,data.local.x+dx),top:Math.min(data.local.y,data.local.y+dy),width:Math.abs(dx),height:Math.abs(dy),crossing:dx<0}
		} else if (data.kind === 'group') {
			const entries=Object.entries(data.origins),xs=entries.map(([,p])=>p.x),ys=entries.map(([,p])=>p.y)
			const x=Math.max(-6000-Math.min(...xs),Math.min(6000-Math.max(...xs),dx/data.view.scale)),y=Math.max(-6000-Math.min(...ys),Math.min(6000-Math.max(...ys),dy/data.view.scale))
			groupPreview.value=Object.fromEntries(entries.map(([id,p])=>[id,{x:p.x+x,y:p.y+y}]))
			const ids = Object.keys(data.origins), blocked = new Set(ids)
			for (const id of selectedTreeRoots(ids, parentMap.value)) for (const child of descendantsOf(id, parentMap.value)) blocked.add(child)
			hookTargetId.value = findHookTarget(data.id, groupPreview.value[data.id], nodes.value.filter(node => !blocked.has(node.id)), parentMap.value) || ''
		} else if (data.kind === 'node') {
			const point = {
				id: data.id,
				x: Math.max(-6000, Math.min(6000, data.origin.x + dx / data.view.scale)),
				y: Math.max(-6000, Math.min(6000, data.origin.y + dy / data.view.scale))
			}
			preview.value = point
			hookTargetId.value = findHookTarget(data.id, point, nodes.value.filter(node => node.id !== data.id), parentMap.value) || ''
		} else if (data.kind === 'pan') {
			view.x = data.view.x + dx
			view.y = data.view.y + dy
		}
	},
	onEnd({ data, moved }) {
		detachDragListeners()
		draggingId.value = ''
		panning.value = false
		if (data.kind === 'marquee') {
			selectionRect.value=null;selectionMode.value=false;if(!moved&&!data.additive){selectedNodeIds.value=[];selectedId.value=''}
			suppressClickUntil=Date.now()+350;return
		}
		if (data.kind === 'group') {
			if (moved) {
				const ids = Object.keys(data.origins), roots = selectedTreeRoots(ids, parentMap.value)
				const bound = roots.some(id => parentMap.value[id]), target = hookTargetId.value
				if (target && (!bound || dragAlt.value)) applySelectionParent(ids, target)
				else if (!target && bound && dragAlt.value) applySelectionParent(ids, '')
				else { rememberLayout(); positions.value = { ...positions.value, ...groupPreview.value }; persistLayout() }
				suppressClickUntil = Date.now() + 350
			}
			groupPreview.value={};hookTargetId.value='';dragAlt.value=false;return
		}
		if (data.kind === 'edge') {
			hookTargetId.value = ''
			dragAlt.value = false
			if (!moved) finishEdge(data)
			return
		}
		if (!moved) {
			hookTargetId.value = ''
			dragAlt.value = false
			if (data.kind === 'node' && preview.value) animateReturn(data.id, preview.value, data.restore)
			return
		}
		suppressClickUntil = Date.now() + 350
		if (data.kind !== 'node') { hookTargetId.value = ''; dragAlt.value = false; return }
		const from = preview.value || data.origin
		const target = hookTargetId.value
		const hadParent = parentMap.value[data.id] || ''
		const alt = dragAlt.value
		let nextParent = hadParent
		let snapTo = ''
		if (target) {
			// 未绑定：拖到末端即挂上；已绑定：只有按住 Alt 才允许改挂。
			if (!hadParent || alt) { nextParent = target; snapTo = target }
		} else if (hadParent && alt) {
			nextParent = ''
		}
		const parent = nextParent ? nodes.value.find(node => node.id === nextParent) : null
		const base = parent && snapTo ? childTreePosition(parent) : from
		// 有父节点的卡片在未按 Alt 时保持关系，只在落点附近避让，不轻易断联。
		const to = parent
			? settleChildTreeNode(data.id, base, nodes.value.filter(node => node.id !== data.id && node.id !== nextParent))
			: settleTreeNode(data.id, from, nodes.value)
		const nextParents = { ...parents.value }
		if (nextParent) nextParents[data.id] = nextParent
		else delete nextParents[data.id]
		hookTargetId.value = ''
		dragAlt.value = false
		rememberLayout()
		parents.value = nextParents
		positions.value = { ...positions.value, [data.id]: to }
		persistLayout()
		animateReturn(data.id, from, to)
	},
	onCancel({ data, moved }) {
		detachDragListeners()
		draggingId.value = ''
		panning.value = false
		hookTargetId.value = ''
		dragAlt.value = false
		if (moved) suppressClickUntil = Date.now() + 350
		if(data.kind==='marquee'){selectionRect.value=null;selectedNodeIds.value=data.before;selectedId.value=data.before.at(-1)||''}
		if(data.kind==='group')groupPreview.value={}
		if (data.kind === 'node') animateReturn(data.id, preview.value || data.origin, data.restore)
		else if (data.kind === 'pan') { view.x = data.view.x; view.y = data.view.y }
	}
})
function onPointerDown(event) {
	if (suspended || toolsOpen.value || pointer.active || event.isPrimary === false || event.target.closest?.('[data-tree-controls], .tree-empty')) return
	if (menu.open) { closeMenu(); return }
	const element = event.target.closest?.('[data-tree-node]')
	const node = element && nodes.value.find(item => item.id === element.getAttribute('data-tree-node'))
	if (!selectionMode.value && !node && (event.button === 0 || event.button === undefined)) {
		const edgeId = pickKnowledgeEdge(edgeRoutes.value, screenToWorld(event, false), view.scale)
		if (edgeId) { selectedEdgeId.value = edgeId; selectedId.value = ''; event.preventDefault?.(); viewport?.focus?.({ preventScroll: true }); return }
	}
	if (!selectionMode.value && !node && event.target.closest?.('.tree-root, .canvas-caption')) return
	const restore = node && (Object.prototype.hasOwnProperty.call(positions.value, node.id) ? positions.value[node.id] : defaults.value[node.id])
	const interrupted = node && preview.value?.id === node.id
	const withEdge = node && (event.ctrlKey || event.metaKey || connectMode.value)
	const edgeMode = withEdge && !!selectedId.value && selectedId.value !== node.id
	const group = !selectionMode.value && !edgeMode && !event.shiftKey && node && selectedNodeIds.value.length>1 && selectedNodeIds.value.includes(node.id)
	const origin=screenToWorld(event,false),local={x:origin.x*view.scale+view.x,y:origin.y*view.scale+view.y}
	const data = selectionMode.value
		? {kind:'marquee',origin,local,view:{...view},before:[...selectedNodeIds.value],additive:Boolean(event.shiftKey)}
		: group ? {kind:'group',id:node.id,origins:Object.fromEntries(nodes.value.filter(node=>selectedNodeIds.value.includes(node.id)).map(node=>[node.id,{x:node.x,y:node.y}])),view:{...view}}
		: edgeMode
		? { kind: 'edge', id: node.id, edgeFrom: selectedId.value, edgeTo: node.id, origin: { x: node.x, y: node.y }, restore, view: { ...view } }
		: node
			? { kind: 'node', id: node.id, origin: { x: node.x, y: node.y }, restore, view: { ...view } }
			: { kind: 'pan', view: { ...view } }
	if (!pointer.start(data, event)) return
	if(data.kind!=='marquee'&&data.kind!=='group'&&!event.shiftKey)selectedNodeIds.value=node?[node.id]:[]
	selectedEdgeId.value = ''
	stopMotion()
	dragAlt.value = Boolean(event.altKey || freeDrag.value)
	hookTargetId.value = ''
	if (interrupted) preview.value = { id: node.id, x: node.x, y: node.y }
	if (edgeMode) suppressClickUntil = Date.now() + 400
	else if(data.kind!=='marquee')selectedId.value = node ? node.id : ''
	;(element || viewport)?.focus?.({ preventScroll: true })
	event.preventDefault()
	// #ifdef H5
	window.addEventListener('pointermove', onPointerMove, { passive: false })
	window.addEventListener('pointerup', onPointerUp)
	window.addEventListener('pointercancel', onPointerCancel)
	window.addEventListener('keydown', onDragKey)
	window.addEventListener('keyup', onDragKeyUp)
	try {
		const target = element || viewport
		target.setPointerCapture(event.pointerId)
		capturedPointer = { target, id: event.pointerId }
	} catch { /* 老浏览器仍用 window 监听 */ }
	// #endif
}
function onPointerMove(event) {
	dragAlt.value = Boolean(event.altKey || freeDrag.value)
	if (pointer.move(event)) event.preventDefault()
}
function onPointerUp(event) {
	dragAlt.value = Boolean(event.altKey || freeDrag.value)
	pointer.end(event)
}
function onPointerCancel(event) {
	dragAlt.value = false
	pointer.cancel(event)
}
function onDragKey(event) {
	if (event.key === 'Escape') { event.preventDefault(); pointer.cancel() }
	else if (event.key === 'Alt') dragAlt.value = true
}
function onDragKeyUp(event) {
	if (event.key === 'Alt') dragAlt.value = false
}
function onBlur() { pointer.cancel() }
function detachDragListeners() {
	// #ifdef H5
	window.removeEventListener('pointermove', onPointerMove)
	window.removeEventListener('pointerup', onPointerUp)
	window.removeEventListener('pointercancel', onPointerCancel)
	window.removeEventListener('keydown', onDragKey)
	window.removeEventListener('keyup', onDragKeyUp)
	if (capturedPointer) {
		const { target, id } = capturedPointer
		capturedPointer = null
		try { if (target.hasPointerCapture(id)) target.releasePointerCapture(id) } catch { /* 节点可能已离开页面 */ }
	}
	// #endif
}
function menuViewportSize() {
	if (typeof window === 'undefined') return { width: 1024, height: 768 }
	return {
		width: Number.isFinite(window.innerWidth) ? window.innerWidth : 1024,
		height: Number.isFinite(window.innerHeight) ? window.innerHeight : 768
	}
}
function clampMenuPosition(x, y, boxHeight = 380) {
	const size = menuViewportSize()
	const boxWidth = 220
	const left = Number.isFinite(x) ? x : 0
	const top = Number.isFinite(y) ? y : 0
	return {
		x: Math.max(8, Math.min(size.width - boxWidth - 8, left)),
		y: Math.max(8, Math.min(size.height - boxHeight - 8, top))
	}
}
function screenToWorld(event, bounded = true) {
	let left = 0
	let top = 0
	// #ifdef H5
	if (viewport?.getBoundingClientRect) {
		const rect = viewport.getBoundingClientRect()
		left = rect.left
		top = rect.top
	}
	// #endif
	const clientX = Number.isFinite(event?.clientX) ? event.clientX : 0
	const clientY = Number.isFinite(event?.clientY) ? event.clientY : 0
	const scale = view.scale || 1
	const x = (clientX - left - view.x) / scale, y = (clientY - top - view.y) / scale
	return bounded ? { x: Math.max(-6000, Math.min(6000, x)), y: Math.max(-6000, Math.min(6000, y)) } : { x, y }
}
function attachMenuListeners() {
	// #ifdef H5
	if (typeof window === 'undefined') return
	window.removeEventListener('pointerdown', onMenuOutside, true)
	window.addEventListener('pointerdown', onMenuOutside, true)
	window.removeEventListener('keydown', onMenuKey)
	window.addEventListener('keydown', onMenuKey)
	// #endif
}
function onMenuOutside(event) {
	if (!menu.open) return
	const target = event?.target
	if (target?.closest?.('.tree-menu')) return
	if (target?.closest?.('.tree-viewport')) event.stopPropagation?.()
	closeMenu()
}
function onMenuKey(event) {
	if (event?.key === 'Escape') { event.preventDefault?.(); closeMenu() }
}
function closeMenu() {
	if (!menu.open) return
	menu.open = false
	menu.nodeId = ''
	menu.edgeId = ''
	menu.custom = false
	menu.canvas = false
	menu.worldPoint = null
	menu.pickParent = false
	// #ifdef H5
	if (typeof window !== 'undefined') {
		window.removeEventListener('pointerdown', onMenuOutside, true)
		window.removeEventListener('keydown', onMenuKey)
	}
	// #endif
}
function openNodeMenu(node, event) {
	if (suspended || !node) return
	pendingInsert = null
	selectedEdgeId.value = ''
	if(!selectedNodeIds.value.includes(node.id))selectedNodeIds.value=[node.id]
	menu.edgeId = ''
	const point = clampMenuPosition(Number(event?.clientX), Number(event?.clientY))
	menu.open = true
	menu.x = point.x
	menu.y = point.y
	menu.nodeId = node.id
	menu.title = node.note?.title || '无题笔记'
	menu.custom = !!node.note?.mapNode
	menu.canvas = false
	menu.worldPoint = null
	menu.pickParent = false
	attachMenuListeners()
}
function openCanvasMenu(event) {
	if (suspended) return
	const edgeId = pickKnowledgeEdge(edgeRoutes.value, screenToWorld(event, false), view.scale) || selectedEdgeId.value
	if (edgeId && mapData.value.edges.some(edge => edge.id === edgeId)) { openEdgeMenu(edgeId, event); return }
	pendingInsert = null
	const point = clampMenuPosition(Number(event?.clientX), Number(event?.clientY), 96)
	menu.open = true
	menu.x = point.x
	menu.y = point.y
	menu.nodeId = ''
	menu.edgeId = ''
	menu.title = ''
	menu.custom = false
	menu.canvas = true
	menu.worldPoint = screenToWorld(event)
	menu.pickParent = false
	attachMenuListeners()
}
function openEdgeMenu(id, event) {
	if (suspended || !mapData.value.edges.some(edge => edge.id === id)) return
	closeMenu(); selectedEdgeId.value = id; selectedId.value = ''
	const point = clampMenuPosition(Number(event?.clientX), Number(event?.clientY), 180)
	Object.assign(menu, { open: true, x: point.x, y: point.y, edgeId: id, nodeId: '', title: '所选连线', custom: false, canvas: false, pickParent: false })
	attachMenuListeners()
}
function menuInsert() {
	if (menu.canvas) {
		const point = menu.worldPoint || null
		pendingInsert = { parentId: '', point }
		closeMenu()
		mapToolsRef.value?.startNode?.('')
		return
	}
	const parentId = menu.nodeId
	if (!parentId) { closeMenu(); return }
	pendingInsert = { parentId, point: null }
	closeMenu()
	mapToolsRef.value?.startNode?.(parentId)
}
function attachToParent(parentId) {
	if (menu.nodeId) { applySelectionParent(menuTargets.value, parentId); selectedId.value = menu.nodeId }
	closeMenu()
}
function applySelectionParent(ids, parentId) {
	const current = nodes.value, currentParents = parentMap.value
	const plan = planTreeParenting(ids, parentId, current, currentParents)
	if (!plan) return false
	const byId = new Map(current.map(node => [node.id, node])), selected = new Set(plan.selected)
	const parent = byId.get(parentId), nextPositions = { ...positions.value }, nextParents = { ...parents.value }
	const occupied = current.filter(node => !selected.has(node.id))
	for (const rootId of [...plan.roots].sort((a, b) => byId.get(a).y - byId.get(b).y)) {
		const root = byId.get(rootId), point = parent ? childTreePosition(parent) : { x: root.x, y: root.y }
		const destination = parent ? settleChildTreeNode(rootId, point, occupied.filter(node => node.id !== parentId)) : settleTreeNode(rootId, point, occupied)
		const dx = destination.x - root.x, dy = destination.y - root.y
		const branch = [rootId, ...descendantsOf(rootId, currentParents)].filter(id => selected.has(id))
		for (const id of branch) {
			const node = byId.get(id), point = { x: Math.max(-6000, Math.min(6000, node.x + dx)), y: Math.max(-6000, Math.min(6000, node.y + dy)) }
			nextPositions[id] = point; occupied.push({ ...node, ...point })
		}
		if (parentId) nextParents[rootId] = parentId
		else delete nextParents[rootId]
	}
	rememberLayout(); parents.value = nextParents; positions.value = nextPositions; persistLayout()
	return true
}
function detachParent(id) {
	const child = nodes.value.find(node => node.id === id)
	if (!child || !parents.value[id]) return
	const nextParents = { ...parents.value }
	delete nextParents[id]
	const placed = settleTreeNode(id, { x: child.x, y: child.y }, nodes.value)
	rememberLayout()
	parents.value = nextParents
	positions.value = { ...positions.value, [id]: placed }
	persistLayout()
	selectedId.value = id
}
function runMenu(key) {
	const id = menu.nodeId
	const edgeId = menu.edgeId
	const node = id ? nodes.value.find(item => item.id === id) : null
	switch (key) {
		case 'edit-edge': closeMenu(); mapToolsRef.value?.editEdgeById?.(edgeId); return
		case 'delete-edge': closeMenu(); if (mapToolsRef.value?.deleteEdge?.(edgeId)) selectedEdgeId.value = ''; return
		case 'insert': return menuInsert()
		case 'set-parent': {
			if (!node) { closeMenu(); return }
			menu.pickParent = true
			menu.title = menuTargets.value.length > 1 ? `为所选 ${menuTargets.value.length} 个节点选择父节点` : `选择「${node.note?.title || '无题笔记'}」的父节点`
			return
		}
		case 'parent-of-selection': { const ids = menuTargets.value.filter(child => child !== id); applySelectionParent(ids, id); closeMenu(); return }
		case 'detach-parent': if (id) applySelectionParent(menuTargets.value, ''); closeMenu(); return
		case 'cancel-parent': menu.pickParent = false; menu.title = node?.note?.title || '无题笔记'; return
		case 'delete-note': closeMenu(); if (node) requestNoteDelete(node.note); return
		case 'edit-note': closeMenu(); if (node) uni.navigateTo({ url: '/pages/editor/editor?id=' + encodeURIComponent(node.id) }); return
		case 'inspect': closeMenu(); mapToolsRef.value?.inspectNode?.(id); return
		case 'open-note': closeMenu(); if (node) openNote(node.note); return
		case 'edit': closeMenu(); mapToolsRef.value?.editNodeById?.(id); return
		case 'delete': closeMenu(); mapToolsRef.value?.deleteNodeById?.(id); return
		case 'start-edge': selectedId.value = id; closeMenu(); return
		case 'links': closeMenu(); mapToolsRef.value?.openLinks?.(); return
		case 'undo-layout': closeMenu(); undoLayout(); return
		case 'redo-layout': closeMenu(); redoLayout(); return
		case 'undo-graph': closeMenu(); mapToolsRef.value?.undoGraph?.(); return
		case 'redo-graph': closeMenu(); mapToolsRef.value?.redoGraph?.(); return
		case 'reset': closeMenu(); resetLayout(); return
		case 'reload': closeMenu(); mapToolsRef.value?.load?.(); return
		default: closeMenu()
	}
}
function onNodeSaved(payload) {
	const info = payload || {}
	const id = info.id
	if (!id) return
	if (!info.created) { selectedId.value = id; return }
	const parentId = info.parentId || pendingInsert?.parentId || ''
	const parentNode = parentId ? nodes.value.find(node => node.id === parentId) : null
	let point = null
	if (parentNode) point = childTreePosition(parentNode)
	else if (!parentId && pendingInsert?.point) point = pendingInsert.point
	const placed = point ? settleChildTreeNode(id, point, nodes.value.filter(node => node.id !== id && node.id !== parentId)) : null
	const nextParents = { ...parents.value }
	if (parentId) nextParents[id] = parentId
	else delete nextParents[id]
	rememberLayout()
	parents.value = nextParents
	if (placed) positions.value = { ...positions.value, [id]: placed }
	pendingInsert = null
	persistLayout()
	selectedId.value = id
}
function onNodeRemoved(payload) {
	const id = typeof payload === 'string' ? payload : payload?.id
	if (!id) return
	const nextParents = { ...parents.value }
	delete nextParents[id]
	for (const childId of Object.keys(nextParents)) if (nextParents[childId] === id) delete nextParents[childId]
	parents.value = nextParents
	if (Object.prototype.hasOwnProperty.call(positions.value, id)) {
		const nextPositions = { ...positions.value }
		delete nextPositions[id]
		positions.value = nextPositions
	}
	if (selectedId.value === id) selectedId.value = ''
	if (hookTargetId.value === id) hookTargetId.value = ''
	persistLayout()
}
function selectNode(id,event={}) {
	if(Date.now()<suppressClickUntil||selectionMode.value)return
	selectedEdgeId.value=''
	selectedNodeIds.value=event.shiftKey?(selectedNodeIds.value.includes(id)?selectedNodeIds.value.filter(item=>item!==id):[...selectedNodeIds.value,id]):[id]
	selectedId.value=selectedNodeIds.value.at(-1)||''
}
function onToolsPanel(open) {
	toolsOpen.value = Boolean(open)
	if (open) { pointer.cancel(); closeMenu() }
}
function openNote(note) {
	if (!note || Date.now() < suppressClickUntil || pointer.active) return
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
	// treeBounds 自带 58px 外扩；适应画布时只留 16px 视觉留白，允许放大到 MAX_SCALE。
	const inset = 42
	const width = Math.max(1, box.width - inset * 2)
	const height = Math.max(1, box.height - inset * 2)
	const scale = Math.max(MIN_SCALE, Math.min(
		MAX_SCALE,
		(viewportSize.width - 40) / width,
		(viewportSize.height - 120) / height
	))
	Object.assign(view, { x: viewportSize.width / 2 - (box.left + box.width / 2) * scale, y: viewportSize.height / 2 - (box.top + box.height / 2) * scale, scale })
}
function onWheel(event) {
	if (toolsOpen.value || pointer.active) return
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
	parents.value = {}
	persistLayout()
	fitTree()
}
function undoLayout() {
	if (pointer.active || !undoStack.value.length) return
	stopMotion()
	redoStack.value = [...redoStack.value, snapshot()]
	const entry = undoStack.value[undoStack.value.length - 1]
	undoStack.value = undoStack.value.slice(0, -1)
	positions.value = { ...entry.positions }
	parents.value = { ...entry.parents }
	persistLayout()
}
function redoLayout() {
	if (pointer.active || !redoStack.value.length) return
	stopMotion()
	undoStack.value = [...undoStack.value, snapshot()]
	const entry = redoStack.value[redoStack.value.length - 1]
	redoStack.value = redoStack.value.slice(0, -1)
	positions.value = { ...entry.positions }
	parents.value = { ...entry.parents }
	persistLayout()
}
function onCanvasKey(event) {
	if (toolsOpen.value) return
	if (event.key === 'Escape') {
		event.preventDefault()
		if (menu.open) { closeMenu(); return }
		selectedEdgeId.value = ''
		pointer.cancel()
		selectionMode.value=false;selectedNodeIds.value=[];selectedId.value=''
		return
	}
	if (event.ctrlKey || event.metaKey) {
		if (event.key.toLowerCase() === 'z') {
			event.preventDefault()
			if (event.shiftKey) redoLayout()
			else undoLayout()
		}
		return
	}
	if (selectedEdgeId.value && (event.key === 'Delete' || event.key === 'Backspace')) {
		event.preventDefault()
		if (mapToolsRef.value?.deleteEdge?.(selectedEdgeId.value)) selectedEdgeId.value = ''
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
	closeMenu()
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
const canvasStyles=[{id:'dots',label:'点阵'},{id:'grid',label:'格子'},{id:'fine',label:'细格子'},{id:'plain',label:'空白'}]
const canvasStyle=ref('dots')
function setCanvasStyle(value){if(!canvasStyles.some(item=>item.id===value))return;canvasStyle.value=value;try{uni.setStorageSync('zhixu:tree-canvas:v1',value)}catch{uni.showToast({title:'本次已切换，背景偏好未能保存',icon:'none'})}}
onMounted(() => {try{const value=uni.getStorageSync('zhixu:tree-canvas:v1');if(canvasStyles.some(item=>item.id===value))canvasStyle.value=value}catch{}suspended = false; connectViewport() })
onShow(async () => {
	const epoch = ++visibilityEpoch
	suspended = false
	await ensureNotesLoaded()
	await nextTick()
	if (epoch !== visibilityEpoch || suspended) return
	connectViewport()
	// 每次进入页面都按当前节点重新适应画布，避免沿用上一次的缩放显得过小。
	fitTree()
	fitted = true
})
onHide(disconnectViewport)
onUnmounted(disconnectViewport)
watch(() => mapData.value.edges, edges => {
	if (selectedEdgeId.value && !edges.some(edge => edge.id === selectedEdgeId.value)) selectedEdgeId.value = ''
	if (menu.open && menu.edgeId && !edges.some(edge => edge.id === menu.edgeId)) closeMenu()
})
watch(() => allEntries.value.map(note => note.id).join('\u0000'), () => {
	selectedNodeIds.value=selectedNodeIds.value.filter(id=>allEntries.value.some(note=>note.id===id))
	if (pointer.active?.data.kind === 'node' && !allEntries.value.some(note => note.id === pointer.active.data.id)) pointer.cancel()
	if (selectedId.value && !allEntries.value.some(note => note.id === selectedId.value)) selectedId.value = ''
	if (hookTargetId.value && !allEntries.value.some(note => note.id === hookTargetId.value)) hookTargetId.value = ''
	if (menu.open && menu.nodeId && !allEntries.value.some(note => note.id === menu.nodeId)) closeMenu()
	if (!Object.keys(positions.value).length && !pointer.active) fitTree()
})
</script>

<style scoped>
.tree-box-tool { display: inline-flex; align-items: center; gap: 8px; }
.tree-box-icon { position: relative; width: 18px; height: 18px; border: 1.5px solid currentColor; border-radius: 3px; }
.tree-box-icon::before { content: ''; position: absolute; left: 3px; top: -5px; height: 26px; border-left: 1.5px solid currentColor; }
.tree-box-icon::after { content: ''; position: absolute; top: 3px; left: -5px; width: 26px; border-top: 1.5px solid currentColor; }
.tree-viewport.is-box-selecting, .tree-viewport.is-box-selecting .tree-topic { cursor: crosshair; }
.tree-selection-rect { position: absolute; z-index: 30; pointer-events: none; box-sizing: border-box; border: 1px solid #328dd4; background: #328dd422; }
.tree-selection-rect.crossing { border: 1px dashed #2aa974; background: #2aa97422; }
.tree-topic.is-search-match .topic-copy { background: var(--blue-wash); outline: 1px solid var(--blue-line); outline-offset: 3px; }
.tree-topic.is-search-target .topic-copy { outline: 2px solid var(--blue); box-shadow: 0 0 20px var(--blue-wash); }
.tree-search { position: relative; z-index: 12; display: flex; align-items: center; gap: 8px; margin: 12px 0; max-width: 620px; }
.tree-search input { flex: 1; min-width: 80px; height: 36px; padding: 0 12px; border: 1px solid var(--line); border-radius: 999px; background: var(--card); color: var(--ink); font-size: 13px; }
.tree-search > text { flex-shrink: 0; color: var(--muted); font-size: 12px; }
.tree-search button { margin: 0; padding: 7px 12px; border: 1px solid var(--line); border-radius: 999px; background: var(--card); color: var(--ink); font-size: 12px; line-height: 20px; }
.tree-search button::after { border: 0; }
.tree-search-results { position: absolute; top: 44px; left: 0; width: min(420px,100%); max-height: 240px; overflow-y: auto; padding: 6px; box-sizing: border-box; border: 1px solid var(--line); border-radius: 12px; background: var(--paper); box-shadow: var(--shadow-sm); }
.tree-search-results button { display: block; width: 100%; border: 0; border-radius: 6px; text-align: left; }
.tree-search-results button:hover { background: var(--blue-wash); }
.tree-search-results > text { display: block; padding: 8px; color: var(--muted); font-size: 12px; }
.tree-custom-links { position: absolute; pointer-events: none; background-repeat: no-repeat; background-size: 100% 100%; }
.page-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 24px; padding-top: 48px; }
.page-title { display: block; margin-top: 10px; font-family: var(--font-display); font-size: var(--type-h1-size); font-weight: var(--type-h1-weight); letter-spacing: var(--type-h1-track); line-height: var(--type-h1-line); }
.page-desc { display: block; margin-top: 12px; color: var(--muted); font-size: var(--type-p1-size); line-height: var(--type-p1-line); letter-spacing: var(--type-p1-track); font-weight: var(--type-p1-weight); }
.tool-button, .zoom-button, .zoom-value, .zoom-fit {
	display: flex; align-items: center; justify-content: center; margin: 0; padding: 0;
	border: 1px solid var(--line); border-radius: var(--r-sm); background: var(--card); color: var(--ink);
	font-family: inherit; font-size: var(--type-cta-size); line-height: var(--type-cta-line); cursor: pointer; transition: background 160ms ease, color 160ms ease; letter-spacing: var(--type-cta-track); font-weight: var(--type-cta-weight);
}
.tool-button::after, .zoom-button::after, .zoom-value::after, .zoom-fit::after { border: none; }
.tool-button { min-width: 36px; height: 36px; }
.tool-label { padding: 0 14px; font-size: var(--type-meta-size); line-height: var(--type-meta-line); letter-spacing: var(--type-meta-track); font-weight: var(--type-meta-weight); }
.tool-button[disabled] { opacity: 0.35; color: var(--muted); cursor: default; }
.tree-viewport {
	position: relative; height: clamp(460px, 68vh, 760px); margin-top: 28px; overflow: hidden;
	border: 1px solid var(--line); border-radius: 20px; background-color: var(--paper);
	background-image: radial-gradient(circle, var(--line-strong) 0.7px, transparent 0.9px); background-size: 24px 24px;
	box-shadow: var(--shadow-sm), var(--edge-highlight); touch-action: none; user-select: none; cursor: grab;
}
.tree-viewport:focus-visible { outline: 2px solid var(--blue); outline-offset: 3px; }
.tree-viewport.is-panning, .tree-viewport.is-moving { cursor: grabbing; }
.canvas-caption { position: absolute; top: 22px; left: 24px; z-index: 2; display: flex; align-items: center; gap: 8px; color: var(--muted); font-size: var(--type-caption-size); pointer-events: none; line-height: var(--type-caption-line); letter-spacing: var(--type-caption-track); font-weight: var(--type-caption-weight); }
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
.root-name { font-size: var(--type-xs-size); letter-spacing: var(--type-xs-track); padding-left: 0.24em; color: var(--muted); line-height: var(--type-xs-line); font-weight: var(--type-xs-weight); }
.tree-topic { position: absolute; left: 0; top: 0; width: 204px; height: 76px; cursor: grab; outline: none; }
.topic-copy { display: flex; flex-direction: column; justify-content: center; gap: 7px; height: 59px; margin: 0 6px; padding: 0 12px; border-radius: 9px; background: var(--paper); transition: background 160ms ease, box-shadow 160ms ease, transform 160ms ease; }
.topic-category { color: var(--faint); font-family: var(--font-mono); font-size: var(--type-meta-size); letter-spacing: var(--type-meta-track); line-height: var(--type-meta-line); font-weight: var(--type-meta-weight); }
.topic-title { display: block; max-width: 100%; overflow: hidden; color: var(--ink); font-size: var(--type-p2-size); font-weight: var(--type-p2-weight); line-height: var(--type-p2-line); text-overflow: ellipsis; white-space: nowrap; letter-spacing: var(--type-p2-track); }
.topic-hook {
	position: absolute; left: 0; top: 50%; width: 10px; height: 10px;
	border: 1px solid var(--blue-line); border-radius: 50%; background: var(--paper);
	transform: translate(-50%, -50%); pointer-events: none;
	transition: background 160ms ease, border-color 160ms ease, box-shadow 160ms ease;
}
.is-left .topic-hook { left: 100%; }
.is-child .topic-hook { border-color: var(--blue); background: var(--blue-wash); }
.has-children .topic-dot { opacity: 1; transform: scale(1.55); }
.tree-topic.is-hook-target .topic-dot { opacity: 1; transform: scale(2); box-shadow: 0 0 0 4px var(--blue-wash); }
.topic-line { position: absolute; left: 0; right: 0; top: 65px; height: 2px; border-radius: 2px; background: var(--blue-line); transition: background 160ms ease; }
.topic-dot { position: absolute; right: -3px; top: -2px; width: 6px; height: 6px; border-radius: 50%; background: var(--blue); opacity: 0.6; transition: opacity 160ms ease, transform 160ms ease, box-shadow 160ms ease; }
.is-left .topic-copy { align-items: flex-end; text-align: right; }
.is-left .topic-dot { right: auto; left: -3px; }
.tree-topic.is-selected .topic-copy, .tree-topic:focus-visible .topic-copy { background: var(--blue-wash); box-shadow: 0 0 0 1px var(--blue-line); }
.tree-topic.is-selected .topic-line, .tree-topic.is-dragging .topic-line { background: var(--blue); }
.tree-topic.is-dragging { z-index: 3; cursor: grabbing; }
.tree-topic.is-dragging .topic-copy { background: var(--card); box-shadow: var(--shadow-md); transform: translateY(-3px); }
.tree-topic.is-settling .topic-copy { box-shadow: var(--shadow-sm); }
.tree-topic.is-hook-target .topic-copy {
	background: var(--blue-wash); box-shadow: 0 0 0 2px var(--blue), var(--shadow-md); transform: translateY(-3px);
}
.canvas-bottom { position: absolute; left: 22px; right: 22px; bottom: 18px; z-index: 5; display: flex; align-items: center; justify-content: space-between; gap: 16px; pointer-events: none; }
.canvas-hint { color: var(--faint); font-size: var(--type-caption-size); line-height: var(--type-caption-line); letter-spacing: var(--type-caption-track); font-weight: var(--type-caption-weight); }
.zoom-tools { display: flex; align-items: center; padding: 4px; border: 1px solid var(--line); border-radius: 10px; background: var(--card); box-shadow: var(--shadow-xs); pointer-events: auto; }
.zoom-button, .zoom-value, .zoom-fit { height: 32px; border: 0; background: transparent; }
.zoom-button { width: 32px; }
.zoom-value { min-width: 48px; font-family: var(--font-mono); font-size: var(--type-p2-size); line-height: var(--type-p2-line); letter-spacing: var(--type-p2-track); font-weight: var(--type-p2-weight); }
.zoom-fit { margin-left: 4px; padding: 0 12px; border-left: 1px solid var(--line); border-radius: 0; color: var(--muted); font-size: var(--type-cta-size); line-height: var(--type-cta-line); letter-spacing: var(--type-cta-track); font-weight: var(--type-cta-weight); }
.tree-footer { display: flex; justify-content: space-between; gap: 12px; margin-top: 14px; color: var(--faint); font-size: var(--type-caption-size); line-height: var(--type-caption-line); letter-spacing: var(--type-caption-track); font-weight: var(--type-caption-weight); }
.save-warning { color: var(--ink); }
.tree-empty { position: absolute; left: 24px; right: 24px; bottom: 100px; display: flex; flex-direction: column; align-items: center; gap: 16px; color: var(--muted); font-size: var(--type-p2-size); text-align: center; line-height: var(--type-p2-line); letter-spacing: var(--type-p2-track); font-weight: var(--type-p2-weight); }
.tree-menu {
	position: fixed; z-index: 80; display: flex; flex-direction: column; gap: 1px;
	width: 220px; max-width: calc(100vw - 16px); max-height: min(70vh, 420px); overflow-y: auto;
	padding: 6px; border: 1px solid var(--line); border-radius: 12px; background: var(--card);
	box-shadow: var(--shadow-md), var(--edge-highlight);
}
.tree-menu-title {
	display: block; padding: 7px 10px 8px; color: var(--muted); font-family: var(--font-mono); font-size: var(--type-meta-size);
	letter-spacing: var(--type-meta-track); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; border-bottom: 1px solid var(--line); line-height: var(--type-meta-line); font-weight: var(--type-meta-weight);
}
.tree-menu-row { display: flex; }
.tree-menu-item {
	display: block; width: 100%; margin: 0; padding: 8px 10px; border: 0; border-radius: 7px;
	background: transparent; color: var(--ink); font-family: inherit; font-size: var(--type-cta-size); line-height: var(--type-cta-line);
	text-align: left; cursor: pointer; letter-spacing: var(--type-cta-track); font-weight: var(--type-cta-weight);
}
.tree-menu-item::after { border: none; }
.tree-menu-item[disabled] { opacity: 0.35; cursor: default; }
.tree-menu-note { display: block; padding: 7px 10px; color: var(--faint); font-size: var(--type-p2-size); line-height: var(--type-p2-line); letter-spacing: var(--type-p2-track); font-weight: var(--type-p2-weight); }
@media (hover: hover) {
	.tool-button:not([disabled]):hover, .zoom-button:hover, .zoom-value:hover, .zoom-fit:hover { background: var(--blue-wash); color: var(--blue); }
	.tree-topic:hover .topic-copy { background: var(--blue-wash); transform: translateY(-2px); }
	.tree-menu-item:not([disabled]):hover { background: var(--blue-wash); color: var(--blue); }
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
	.topic-copy, .topic-line, .topic-hook, .tool-button, .zoom-button, .zoom-value, .zoom-fit { transition: none; }
	.tree-topic:hover .topic-copy, .tree-topic.is-dragging .topic-copy, .tree-topic.is-hook-target .topic-copy { transform: none; }
}
.touch-tree-tools { display: flex; flex-wrap: wrap; gap: 8px; margin: 14px 0; }
.touch-tree-tools button { margin: 0; padding: 9px 12px; min-height: 40px; border: 1px solid var(--line-strong); border-radius: 10px; background: var(--card); color: var(--ink); font-size: 13px; line-height: 1.5; }
.touch-tree-tools button.active { background: var(--blue-wash); color: var(--blue); }
.touch-tree-tools button[disabled] { opacity: .4; }
@media (max-width: 600px) { .canvas-bottom, .tree-footer { flex-wrap: wrap; gap: 12px; } .zoom-tools { flex-wrap: wrap; } .tree-menu { max-width: calc(100vw - 24px); } }
.canvas-style-bar{display:flex;width:fit-content;max-width:100%;gap:4px;margin-top:14px;padding:4px;box-sizing:border-box;border:1px solid var(--line-strong);border-radius:999px;background:var(--card);overflow-x:auto}
.canvas-style-bar button{display:inline-flex;align-items:center;gap:7px;flex-shrink:0;margin:0;padding:8px 13px;border:0;border-radius:999px;background:transparent;color:var(--muted);font-size:12px;line-height:20px;white-space:nowrap}.canvas-style-bar button::after{border:0}.canvas-style-bar button.is-active{background:var(--blue-wash);color:var(--blue)}
.canvas-style-icon{width:15px;height:15px;opacity:.8;border:1px solid currentColor;border-radius:3px}.icon-dots{background:radial-gradient(currentColor .7px,transparent 1px) 1px 1px/5px 5px}.icon-grid,.icon-fine{background-image:linear-gradient(currentColor 1px,transparent 1px),linear-gradient(90deg,currentColor 1px,transparent 1px);background-size:7px 7px}.icon-fine{background-size:4px 4px}
.tree-viewport.canvas-grid{background-image:linear-gradient(var(--line-strong) 1px,transparent 1px),linear-gradient(90deg,var(--line-strong) 1px,transparent 1px);background-size:32px 32px}
.tree-viewport.canvas-fine{background-image:linear-gradient(var(--line-strong) 1px,transparent 1px),linear-gradient(90deg,var(--line-strong) 1px,transparent 1px),linear-gradient(var(--line) 1px,transparent 1px),linear-gradient(90deg,var(--line) 1px,transparent 1px);background-size:40px 40px,40px 40px,8px 8px,8px 8px}
.tree-viewport.canvas-plain{background-image:none}
</style>
