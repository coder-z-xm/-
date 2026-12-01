<template>
	<view class="page page-tree" :class="[{ 'theme-dark': isDark }, paletteClass]">
		<app-header :back="true" />

		<view class="shell">
			<!-- 页头 -->
			<view class="page-head">
				<view class="page-head-copy">
					<text class="eyebrow">Knowledge Tree · {{ pad(notes.length) }} Blocks</text>
					<text class="page-title">知识树</text>
					<text class="page-desc">
						把笔记当作知识块，拖到另一根枝上松手即归位；只读笔记只调整本机视图。
					</text>
				</view>

				<view class="tree-tools">
					<input
						class="branch-input"
						v-model="newCategory"
						placeholder="新枝名称"
						:placeholder-style="isDark ? 'color: #9a85a8' : 'color: #8c8c8f'"
						maxlength="20"
						@confirm="addBranch"
					/>
					<view class="btn btn-ghost branch-add" @click="addBranch">＋ 分叉</view>
					<text class="tree-reset" @click="resetView">重置本机视图</text>
				</view>
			</view>

			<!-- 树 -->
			<view class="tree-board">
				<view class="tree-root">
					<view class="root-seal">知</view>

					<view class="root-copy">
						<text class="root-title">知序 · 知识树</text>
						<text class="root-desc">
							{{ pad(branches.length) }} 根枝 · {{ pad(notes.length) }} 个知识块
						</text>
					</view>
				</view>

				<!-- 连接线：由 H5 DOM 测量后生成 SVG data URI 背景 -->
				<view class="tree-links" :style="linkStyle"></view>

				<view class="tree-branches">
					<view
						v-for="(branch, index) in branches"
						:key="branch.name"
						class="tree-branch"
						:class="{ 'is-drop': dropCategory === branch.name }"
						:data-category="branch.name"
					>
						<view class="branch-head">
							<view class="branch-copy">
								<text class="branch-name">{{ branch.name }}</text>
								<text class="branch-count">{{ pad(branch.notes.length) }} 块</text>
							</view>

							<view class="branch-actions">
								<text class="branch-move" @click.stop="moveBranch(index, -1)">←</text>
								<text class="branch-move" @click.stop="moveBranch(index, 1)">→</text>
								<text class="branch-delete" @click.stop="removeBranch(branch.name)">删除</text>
							</view>
						</view>

						<view class="branch-notes">
							<view
								v-for="note in branch.notes"
								:key="note.id"
								class="tree-note"
								:class="{
									'is-locked': !canEditNote(note),
									'is-dragging': draggingId === note.id
								}"
								@pointerdown="startDrag(note, $event)"
							>
								<view class="note-line">
									<text class="note-grip">⋮⋮</text>
									<text class="tree-note-title">{{ note.title }}</text>
									<text v-if="!canEditNote(note)" class="note-lock">只读</text>
								</view>

								<view v-if="note.tags && note.tags.length" class="note-tags">
									<text
										v-for="tag in note.tags"
										:key="tag"
										class="note-tag"
									>#{{ tag }}</text>
								</view>
							</view>

							<view v-if="!branch.notes.length" class="branch-empty">
								把笔记拖到这里
							</view>
						</view>
					</view>
				</view>
			</view>

			<text class="tree-footnote">
				拖动只改变归位 / 本机视图；笔记正文与分类筛选仍以笔记仓库为准。
			</text>
		</view>

		<!-- 拖拽跟随块 -->
		<view
			v-if="draggingId"
			class="drag-ghost"
			:style="{ left: ghost.x + 'px', top: ghost.y + 'px' }"
		>
			<text class="ghost-title">{{ dragTitle }}</text>
			<text class="ghost-hint">
				{{ dropCategory ? '松手归到「' + dropCategory + '」' : '拖到某根枝上' }}
			</text>
		</view>
	</view>
</template>

<script setup>
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { ensureNotesLoaded, saveNote, visibleNotes as notes } from '../../src/core/notesStore.js'
import { DEFAULT_CATEGORIES } from '../../src/core/categories.js'
import { canEditNote } from '../../src/core/permissions.js'
import { isDark } from '../../src/theme.js'
import { activePaletteId, currentAccent, paletteClass } from '../../src/core/palette.js'
import AppHeader from '../../components/app-header/app-header.vue'

const ORDER_KEY = 'zhixu-tree-order'
const EXTRA_KEY = 'zhixu-tree-extra'
const PARENT_KEY = 'zhixu-tree-parents'
const HIDDEN_KEY = 'zhixu-tree-hidden'

const newCategory = ref('')
const order = ref(readJson(ORDER_KEY, []))
const extraCategories = ref(readJson(EXTRA_KEY, []))
const parents = ref(readJson(PARENT_KEY, {}))
const hiddenBranches = ref(readJson(HIDDEN_KEY, []))

const draggingId = ref('')
const dragTitle = ref('')
const dropCategory = ref('')
const ghost = reactive({ x: 0, y: 0 })
const linkStyle = ref({})

function readJson(key, fallback) {
	try {
		const raw = uni.getStorageSync(key)
		if (!raw) return fallback
		const value = typeof raw === 'string' ? JSON.parse(raw) : raw

		return value && typeof value === 'object' ? value : fallback
	} catch (error) {
		return fallback
	}
}

function writeJson(key, value) {
	try {
		uni.setStorageSync(key, JSON.stringify(value))
	} catch (error) {
		// 隐私模式写不了，忽略；不影响本次拖拽
	}
}

function pad(value) {
	return value < 10 ? '0' + value : String(value)
}

/**
 * 可编辑笔记以真实分类为准；只读笔记用本机视图覆盖，不改别人的数据。
 */
function treeParentOf(note) {
	if (canEditNote(note)) return note.category || '未分类'

	return parents.value[note.id] || note.category || '未分类'
}

// 笔记分类 + 手动分叉出的空枝，按保存的顺序排列
const branchNames = computed(() => {
	// 空枝可从本机视图删除；有笔记归入时重新显示，避免隐藏内容。
	const names = DEFAULT_CATEGORIES.filter(name => !hiddenBranches.value.includes(name))

	notes.forEach(note => {
		const name = treeParentOf(note)
		if (name && !names.includes(name)) names.push(name)
	})

	extraCategories.value.forEach(name => {
		if (name && !hiddenBranches.value.includes(name) && !names.includes(name)) names.push(name)
	})

	const saved = order.value.filter(name => names.includes(name))
	const rest = names.filter(name => !saved.includes(name))

	return [...saved, ...rest]
})

const branches = computed(() =>
	branchNames.value.map(name => ({
		name,
		notes: notes.filter(note => treeParentOf(note) === name)
	}))
)

function moveBranch(index, delta) {
	const target = index + delta
	if (target < 0 || target >= branchNames.value.length) return

	const list = branchNames.value.slice()
	const current = list[index]
	list[index] = list[target]
	list[target] = current

	order.value = list
	writeJson(ORDER_KEY, list)
	nextTick(measureLinks)
}

function addBranch() {
	const name = String(newCategory.value || '').trim()

	if (!name) {
		uni.showToast({ title: '先填写新枝名称', icon: 'none' })
		return
	}

	if (branchNames.value.includes(name)) {
		uni.showToast({ title: '这枝已经存在', icon: 'none' })
		return
	}

	hiddenBranches.value = hiddenBranches.value.filter(item => item !== name)
	writeJson(HIDDEN_KEY, hiddenBranches.value)
	extraCategories.value = [...new Set([...extraCategories.value, name])]
	order.value = branchNames.value.slice()
	writeJson(EXTRA_KEY, extraCategories.value)
	writeJson(ORDER_KEY, order.value)
	newCategory.value = ''

	uni.showToast({ title: '已分出「' + name + '」枝', icon: 'none' })
	nextTick(measureLinks)
}

function removeBranch(name) {
	const branch = branches.value.find(item => item.name === name)
	if (!branch) return
	if (branch.notes.length) {
		uni.showToast({ title: '请先移走这根枝上的笔记，再删除空枝', icon: 'none' })
		return
	}

	uni.showModal({
		title: '删除空枝',
		content: `删除「${name}」？只移除本机空枝，不会删除笔记；重置本机视图可恢复默认枝。`,
		success(result) {
			if (!result.confirm) return
			// 确认期间可能发生同步或拖动，删除前重新检查。
			if (notes.some(note => treeParentOf(note) === name)) {
				uni.showToast({ title: '这根枝已有笔记，请先移走笔记', icon: 'none' })
				return
			}
			extraCategories.value = extraCategories.value.filter(item => item !== name)
			order.value = order.value.filter(item => item !== name)
			hiddenBranches.value = [...new Set([...hiddenBranches.value, name])]
			writeJson(EXTRA_KEY, extraCategories.value)
			writeJson(ORDER_KEY, order.value)
			writeJson(HIDDEN_KEY, hiddenBranches.value)
			uni.showToast({ title: '已删除空枝', icon: 'none' })
			nextTick(measureLinks)
		}
	})
}

function resetView() {
	parents.value = {}
	order.value = []
	extraCategories.value = []
	hiddenBranches.value = []
	writeJson(PARENT_KEY, {})
	writeJson(ORDER_KEY, [])
	writeJson(EXTRA_KEY, [])
	writeJson(HIDDEN_KEY, [])

	uni.showToast({ title: '已重置本机视图（改过的分类保留）', icon: 'none' })
	nextTick(measureLinks)
}

/* ── 拖拽：pointerdown → 跟手 → 松手归位 ── */

function startDrag(note, event) {
	if (!note || !event) return

	// #ifdef H5
	draggingId.value = note.id
	dragTitle.value = note.title
	dropCategory.value = ''
	ghost.x = event.clientX
	ghost.y = event.clientY

	window.addEventListener('pointermove', onDragMove)
	window.addEventListener('pointerup', onDragEnd)
	window.addEventListener('pointercancel', onDragEnd)
	// #endif
}

function onDragMove(event) {
	ghost.x = event.clientX
	ghost.y = event.clientY

	// #ifdef H5
	const hit = document.elementFromPoint(event.clientX, event.clientY)
	const branch = hit && hit.closest ? hit.closest('.tree-branch') : null

	dropCategory.value = branch ? branch.getAttribute('data-category') || '' : ''
	// #endif
}

function onDragEnd() {
	const note = notes.find(item => item.id === draggingId.value)
	const target = dropCategory.value

	cleanupDrag()

	if (note && target) moveNote(note, target)
}

function cleanupDrag() {
	// #ifdef H5
	window.removeEventListener('pointermove', onDragMove)
	window.removeEventListener('pointerup', onDragEnd)
	window.removeEventListener('pointercancel', onDragEnd)
	// #endif

	draggingId.value = ''
	dragTitle.value = ''
	dropCategory.value = ''
}

function moveNote(note, category) {
	if (treeParentOf(note) === category) return

	if (canEditNote(note)) {
		saveNote({
			id: note.id,
			title: note.title,
			content: note.content,
			category,
			tags: [...note.tags],
			attachments: note.attachments.map(item => ({ ...item })),
			published: note.published,
			author: note.author,
			ownerId: note.ownerId,
			color: note.color,
			createdAt: note.createdAt,
			updatedAt: Date.now()
		})
			.then(() => {
				uni.showToast({ title: '已归到「' + category + '」', icon: 'none' })
			})
			.catch(() => {
				uni.showToast({ title: '没有编辑权限', icon: 'none' })
			})
			.finally(() => nextTick(measureLinks))
		return
	}

	const next = { ...parents.value }

	// 拖回原分类 = 清掉本机覆盖
	if ((note.category || '未分类') === category) delete next[note.id]
	else next[note.id] = category

	parents.value = next
	writeJson(PARENT_KEY, next)

	uni.showToast({ title: '只读笔记：已调整本机视图', icon: 'none' })
	nextTick(measureLinks)
}

/* ── 连接线：H5 下测量根节点与各枝位置，生成 SVG data URI ── */

function measureLinks() {
	// #ifdef H5
	if (typeof document === 'undefined') return

	const board = document.querySelector('.page-tree .tree-board')
	const root = document.querySelector('.page-tree .tree-root')
	const nodes = [...document.querySelectorAll('.page-tree .tree-branch')]

	if (!board || !root || !nodes.length) {
		linkStyle.value = {}
		return
	}

	const boardRect = board.getBoundingClientRect()
	const rootRect = root.getBoundingClientRect()
	const startX = rootRect.left + rootRect.width / 2 - boardRect.left
	const startY = rootRect.bottom - boardRect.top
	const accent = currentAccent(isDark.value)

	const paths = nodes
		.map(node => {
			const rect = node.getBoundingClientRect()
			const endX = rect.left + rect.width / 2 - boardRect.left
			const endY = rect.top - boardRect.top
			const midY = startY + (endY - startY) * 0.55

			return `<path d="M${startX} ${startY} C ${startX} ${midY}, ${endX} ${midY}, ${endX} ${endY}" fill="none" stroke="${accent}" stroke-opacity="0.3" stroke-width="1.5"/>`
		})
		.join('')

	const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(boardRect.width)}" height="${Math.ceil(boardRect.height)}">${paths}</svg>`

	linkStyle.value = {
		backgroundImage: `url("data:image/svg+xml,${encodeURIComponent(svg)}")`,
		backgroundRepeat: 'no-repeat',
		backgroundSize: `${boardRect.width}px ${boardRect.height}px`
	}
	// #endif
}

function handleResize() {
	measureLinks()
}

onMounted(() => {
	// #ifdef H5
	window.addEventListener('resize', handleResize)
	// #endif
})

onUnmounted(() => {
	cleanupDrag()

	// #ifdef H5
	window.removeEventListener('resize', handleResize)
	// #endif
})

onShow(async () => {
	await ensureNotesLoaded()
	await nextTick()
	measureLinks()
})

watch(branches, () => nextTick(measureLinks))
watch([isDark, activePaletteId], () => nextTick(measureLinks))
</script>

<style scoped>
.page-head {
	display: flex;
	flex-direction: column;
	gap: 24px;
	padding: 48px 0 0;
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

/* 工具条 */
.tree-tools {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 10px;
}

.branch-input {
	width: 180px;
	height: 38px;
	padding: 0 12px;
	background: var(--card);
	border: 1px solid var(--line-strong);
	border-radius: var(--r-sm);
	box-shadow: var(--shadow-xs), var(--edge-highlight);
	color: var(--ink);
	font-size: 12px;
}

.branch-add {
	min-height: 38px;
	padding: 0 14px;
	font-size: 12px;
}

.tree-reset {
	margin-left: auto;
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: 9px;
	letter-spacing: 0.06em;
	cursor: pointer;
	transition: color 0.2s ease;
}

/* 树 */
.tree-board {
	position: relative;
	margin-top: 40px;
	padding-bottom: 8px;
}

.tree-root {
	position: relative;
	z-index: 2;
	display: flex;
	align-items: center;
	gap: 14px;
	width: fit-content;
	max-width: 100%;
	margin: 0 auto;
	padding: 18px 24px;
	background: linear-gradient(180deg, var(--surface-top) 0%, var(--surface-bottom) 100%);
	border: 1px solid var(--surface-border);
	border-radius: var(--r-md);
	box-shadow: var(--shadow-md), var(--edge-highlight);
}

.root-seal {
	display: flex;
	align-items: center;
	justify-content: center;
	width: 44px;
	height: 44px;
	background: linear-gradient(155deg, var(--seal-top) 0%, var(--seal-mid) 55%, var(--seal-bottom) 100%);
	border-radius: var(--r-sm);
	box-shadow:
		inset 0 1px 0 rgba(255, 255, 255, 0.3),
		0 10px 20px -12px var(--blue-glow);
	color: var(--on-dark);
	font-family: var(--font-display);
	font-size: 20px;
	line-height: 1;
}

.root-copy {
	display: flex;
	flex-direction: column;
	gap: 4px;
}

.root-title {
	font-family: var(--font-display);
	font-size: 18px;
	font-weight: 600;
	letter-spacing: -0.01em;
}

.root-desc {
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: 9px;
	letter-spacing: 0.08em;
}

/* 连接线层：只画背景，不拦截鼠标 */
.tree-links {
	position: absolute;
	inset: 0;
	z-index: 0;
	pointer-events: none;
}

.tree-branches {
	position: relative;
	z-index: 1;
	display: grid;
	grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
	gap: 18px;
	margin-top: 64px;
}

.tree-branch {
	display: flex;
	flex-direction: column;
	padding: 16px;
	background: linear-gradient(180deg, var(--surface-top) 0%, var(--surface-bottom) 100%);
	border: 1px solid var(--surface-border);
	border-radius: var(--r-md);
	box-shadow: var(--shadow-sm), var(--edge-highlight);
	transition: border-color 0.2s ease, box-shadow 0.2s ease, transform 0.2s ease;
}

.tree-branch.is-drop {
	border-color: var(--blue-line);
	box-shadow: var(--shadow-md), 0 0 0 1px var(--frame);
	transform: translateY(-2px);
}

.branch-delete {
	padding: 4px 6px;
	color: var(--muted);
	font-size: 11px;
	cursor: pointer;
}

.branch-delete:hover {
	color: var(--ink);
	text-decoration: underline;
}

.branch-head {
	display: flex;
	align-items: flex-start;
	justify-content: space-between;
	gap: 12px;
	padding-bottom: 12px;
	border-bottom: 1px solid var(--line);
}

.branch-copy {
	display: flex;
	flex-direction: column;
	gap: 4px;
	min-width: 0;
}

.branch-name {
	font-size: 14px;
	font-weight: 600;
	letter-spacing: 0.02em;
}

.branch-count {
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: 9px;
	letter-spacing: 0.08em;
}

.branch-actions {
	display: flex;
	gap: 6px;
	flex-shrink: 0;
}

.branch-move {
	display: flex;
	align-items: center;
	justify-content: center;
	width: 26px;
	height: 26px;
	border: 1px solid var(--line);
	border-radius: var(--r-sm);
	color: var(--muted);
	font-family: var(--font-mono);
	font-size: 11px;
	cursor: pointer;
	transition: border-color 0.2s ease, color 0.2s ease;
}

.branch-notes {
	display: flex;
	flex-direction: column;
	gap: 8px;
	padding-top: 12px;
}

.tree-note {
	display: flex;
	flex-direction: column;
	gap: 6px;
	padding: 10px 12px;
	background: var(--card);
	border: 1px solid var(--line);
	border-radius: var(--r-sm);
	box-shadow: var(--shadow-xs);
	cursor: grab;
	touch-action: none;
	user-select: none;
	transition: transform 0.2s ease, box-shadow 0.2s ease, opacity 0.2s ease;
}

.tree-note.is-locked {
	cursor: grab;
}

.tree-note.is-dragging {
	opacity: 0.35;
}

.note-line {
	display: flex;
	align-items: center;
	gap: 8px;
}

.note-grip {
	flex-shrink: 0;
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: 10px;
	letter-spacing: -0.1em;
}

.tree-note-title {
	flex: 1;
	min-width: 0;
	overflow: hidden;
	font-size: 12px;
	font-weight: 500;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.note-lock {
	flex-shrink: 0;
	padding: 2px 6px;
	background: var(--blue-wash);
	border-radius: var(--r-sm);
	color: var(--blue);
	font-family: var(--font-mono);
	font-size: 8px;
	letter-spacing: 0.04em;
}

.note-tags {
	display: flex;
	flex-wrap: wrap;
	gap: 6px;
	padding-left: 20px;
}

.note-tag {
	color: var(--blue);
	font-family: var(--font-mono);
	font-size: 9px;
	letter-spacing: 0.04em;
}

.branch-empty {
	padding: 18px 10px;
	border: 1px dashed var(--line-strong);
	border-radius: var(--r-sm);
	color: var(--faint);
	font-size: 11px;
	text-align: center;
}

.tree-footnote {
	display: block;
	margin-top: 22px;
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: 9px;
	line-height: 1.8;
	letter-spacing: 0.03em;
}

/* 拖拽跟随块 */
.drag-ghost {
	position: fixed;
	z-index: 99;
	display: flex;
	flex-direction: column;
	gap: 3px;
	max-width: 240px;
	padding: 10px 14px;
	background: var(--card);
	border: 1px solid var(--blue-line);
	border-radius: var(--r-sm);
	box-shadow: var(--shadow-md);
	transform: translate(-50%, -120%) rotate(-1.5deg);
	pointer-events: none;
}

.ghost-title {
	overflow: hidden;
	font-size: 12px;
	font-weight: 500;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.ghost-hint {
	color: var(--blue);
	font-family: var(--font-mono);
	font-size: 9px;
	letter-spacing: 0.04em;
}

@media (hover: hover) {
	.branch-move:hover {
		border-color: var(--line-strong);
		color: var(--ink);
	}

	.tree-note:hover {
		box-shadow: var(--shadow-sm);
		transform: translateY(-1px);
	}

	.tree-reset:hover {
		color: var(--blue);
	}
}

@media (min-width: 900px) {
	.page-head {
		flex-direction: row;
		align-items: flex-end;
		justify-content: space-between;
		gap: 40px;
		padding-top: 64px;
	}

	.page-head-copy {
		flex: 1;
		min-width: 0;
	}

	.tree-tools {
		flex: 0 0 auto;
		justify-content: flex-end;
	}
}
</style>
