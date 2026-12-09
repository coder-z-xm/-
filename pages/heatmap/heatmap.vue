<template>
	<view class="page page-heatmap" :class="[{ 'theme-dark': isDark }, paletteClass]" @click="hideTip">
		<app-header :back="true" />

		<view class="shell">
			<view class="page-head">
				<text class="eyebrow">Knowledge Heatmap · 知识热力图</text>
				<text class="page-title">知识，长成一片星云。</text>
				<text class="page-desc">
					上方是你过去一年的记录日历，方格越亮代表当天留下的记录越多；下方是知识点气泡图，圆圈越大，关联的笔记越多。点击方格查看当天，点击圆圈查看知识点。
				</text>
			</view>

			<!-- 过去一年记录日历：参考力扣贡献热力图的 53 周 × 7 天方格 -->
			<view class="calendar-card">
				<view class="calendar-head">
					<view class="calendar-title-line">
						<text class="calendar-title">过去一年共记录</text>
						<text class="calendar-total">{{ calendar.total }}</text>
						<text class="calendar-unit">次</text>
					</view>

					<view class="calendar-stats">
						<text class="calendar-stat">
							累计活跃 <text class="calendar-stat-num">{{ calendar.activeDays }}</text> 天
						</text>
						<text class="calendar-stat">
							连续记录 <text class="calendar-stat-num">{{ calendar.currentStreak }}</text> 天
						</text>
						<text class="calendar-stat">
							最长连续 <text class="calendar-stat-num">{{ calendar.longestStreak }}</text> 天
						</text>
					</view>
				</view>

				<view ref="calendarScroll" class="calendar-scroll">
					<view class="calendar-inner">
						<view class="calendar-months">
							<text
								v-for="month in calendar.months"
								:key="month.key"
								class="calendar-month"
								:style="{ left: month.left + '%' }"
							>
								{{ month.label }}
							</text>
						</view>

						<view class="calendar-grid" @mouseleave="hideTip">
							<view v-for="(week, wi) in calendar.weeks" :key="wi" class="calendar-week">
								<view
									v-for="day in week"
									:key="day.date"
									class="calendar-cell"
									:class="[
										'level-' + day.level,
										{
											'is-future': day.isFuture,
											'is-today': day.isToday
										}
									]"
									:data-day="day.date"
									@mouseenter="showDayTip(day)"
									@click.stop="openDay(day)"
								>
									<view v-if="day.isToday" class="calendar-today-ring"></view>
								</view>
							</view>
						</view>
					</view>
				</view>

				<view class="calendar-foot">
				<text class="calendar-hint">过去 53 周 · 每天每篇笔记计一次，仅统计我的笔记</text>

					<view class="calendar-legend">
						<text class="calendar-legend-text">少</text>
						<view class="calendar-legend-cells">
							<view class="calendar-cell level-0"></view>
							<view class="calendar-cell level-1"></view>
							<view class="calendar-cell level-2"></view>
							<view class="calendar-cell level-3"></view>
							<view class="calendar-cell level-4"></view>
						</view>
						<text class="calendar-legend-text">多</text>
					</view>
				</view>
			</view>

			<view class="heatmap-section-head">
				<text class="eyebrow">Knowledge Map · 知识结构</text>
				<text class="heatmap-section-hint">圆圈越大，关联笔记越多</text>
			</view>

			<view class="heatmap-panel">
				<view class="heatmap-toolbar">
					<view class="heatmap-legend">
						<text class="legend-dot"></text>
						<text class="legend-text">{{ ownNotes.length }} 篇笔记 · {{ graph.totalTopics }} 个知识点</text>
					</view>

					<view v-if="nodes.length" class="heatmap-zoom" @click="openZoom">
						<text>＋</text>
					</view>
				</view>

				<view v-if="nodes.length" class="heatmap-stage" :style="stageStyle">
					<view class="heatmap-map">
						<view
							v-for="(node, index) in nodes"
							:key="node.id"
							class="heat-node"
							:class="{
								'is-active': selected === node.id,
								'is-minor': node.weight < 0.68,
								'is-dragging': dragId === node.id
							}"
							:style="nodeStyle(node, index)"
							:data-node-key="'inline-' + node.id"
							@mouseenter="showNodeTip(node, 'inline')"
							@mouseleave="hideTip"
							@click.stop="selectNodeWithTip(node, 'inline')"
						>
							<view class="heat-blob" aria-hidden="true">
								<view class="heat-water is-back"><view class="heat-wave"></view></view>
								<view class="heat-water is-mid"><view class="heat-wave"></view></view>
								<view class="heat-water is-front"><view class="heat-wave"></view></view>
							</view>
							<text class="heat-label">{{ node.label }}</text>
						</view>
					</view>
				</view>

				<view v-else class="heatmap-empty">
					<text class="empty-title">从一篇自己的笔记开始</text>
					<text class="empty-desc">给笔记添加标签或分类，知识点会在这里自动聚合。标题和正文也会匹配常见知识词。</text>
					<text class="empty-action" @click="createNote">写一篇笔记 →</text>
				</view>

				<view v-if="selectedNode" class="heatmap-footer">
					<text class="heatmap-selected">{{ selectedNode.label }}</text>
					<text class="heatmap-meta">
						{{ selectedNode.count }} 条关联笔记 · 热度 {{ selectedNode.heat.toFixed(1) }}
					</text>
				</view>
			</view>

			<text class="heatmap-note">
				大小按关联笔记数计算，靛蓝水位还考虑最近编辑时间。气泡展示热度前 {{ nodes.length }} 个知识点；标签、分类及常见知识词自动聚合，可拖动调整位置。
			</text>
			<text class="heatmap-note activity-note">
				活动历史保存在当前设备，按账号隔离。新编辑会逐日保留；旧笔记仅能补算创建和最后编辑日期。
				{{ activitySnapshot.persistent ? '' : '当前无法持久保存活动历史，记录暂留于本次会话。' }}
			</text>

			<view v-if="selectedNode" class="related-card">
				<view class="related-head">
					<text class="related-title">{{ selectedNode.label }} · 关联笔记</text>
					<text class="related-count">{{ relatedNotes.length }} 篇</text>
				</view>
				<view v-for="note in relatedNotes" :key="note.id" class="related-note" @click="openNote(note.id)" @contextmenu.prevent="requestNoteDelete(note)">
					<view class="related-copy">
						<text class="related-note-title">{{ note.title || '未命名笔记' }}</text>
						<text class="related-summary">{{ note.summary || note.category || '查看笔记' }}</text>
					</view>
					<note-actions :note="note" compact />
					<text class="related-arrow">↗</text>
				</view>
			</view>
		</view>

		<!-- 放大弹层：对齐力扣「全部知识点」弹窗（背景模糊 + 淡入 + 95% 缩放） -->
		<view v-if="zoomOpen" class="zoom-layer" :class="{ 'is-closing': zoomClosing }">
			<view class="zoom-backdrop" @click="closeZoom"></view>
			<view class="zoom-dialog" role="dialog" aria-modal="true" @click.stop>
				<view class="zoom-head">
					<text class="zoom-title">知识点 · {{ nodes.length }} / {{ graph.totalTopics }}</text>
					<view class="zoom-close" aria-label="关闭" @click="closeZoom">×</view>
				</view>

				<view class="zoom-stage">
					<view class="heatmap-map zoom-map">
						<view
							v-for="(node, index) in nodes"
							:key="node.id"
							class="heat-node"
							:class="{
								'is-active': selected === node.id,
								'is-minor': node.weight < 0.68,
								'is-dragging': dragId === node.id
							}"
							:style="nodeStyle(node, index)"
							:data-node-key="'modal-' + node.id"
							@mouseenter="showNodeTip(node, 'modal')"
							@mouseleave="hideTip"
							@click.stop="selectNodeWithTip(node, 'modal')"
						>
							<view class="heat-blob" aria-hidden="true">
								<view class="heat-water is-back"><view class="heat-wave"></view></view>
								<view class="heat-water is-mid"><view class="heat-wave"></view></view>
								<view class="heat-water is-front"><view class="heat-wave"></view></view>
							</view>
							<text class="heat-label">{{ node.label }}</text>
						</view>
					</view>
				</view>
				<view v-if="selectedNode" class="zoom-selection" @click.stop="openRelatedMenu">
					<text>{{ selectedNode.label }} · {{ selectedNode.count }} 篇笔记</text>
					<text>{{ relatedMenuOpen ? '收起选项 ↑' : '查看关联 →' }}</text>
				</view>
				<view v-if="relatedMenuOpen" class="related-menu" @click.stop>
					<view class="related-menu-item" @click.stop="goRelated('notes')">查看笔记仓库</view>
					<view class="related-menu-item" @click.stop="goRelated('tree')">查看知识树</view>
				</view>
			</view>
		</view>

		<!-- 日历格子详情：当天创建的笔记、编辑、点赞等网页活动 -->
		<view v-if="dayOpen" class="zoom-layer" :class="{ 'is-closing': dayClosing }">
			<view class="zoom-backdrop" @click="closeDay"></view>
			<view class="zoom-dialog day-dialog" role="dialog" aria-modal="true" @click.stop>
				<view class="zoom-head">
					<text class="zoom-title">{{ dayDate }} · {{ dayCount }} 条笔记记录</text>
					<view class="zoom-close" aria-label="关闭" @click="closeDay">×</view>
				</view>
				<scroll-view scroll-y class="day-scroll">
					<view v-for="group in dayDetail.groups" :key="group.key" class="day-group">
						<text class="day-group-title">{{ group.title }} · {{ group.items.length }}</text>
						<view
							v-for="item in group.items"
							:key="item.key"
							class="day-item"
							:class="{ 'is-link': item.noteId }"
							@click="openDayNote(item)"
						>
							<text class="day-item-title">{{ item.title }}</text>
							<text class="day-item-meta">{{ item.meta }}</text>
						</view>
					</view>
					<text v-if="!dayDetail.groups.length" class="day-empty">这一天没有可展示的网页活动。</text>
				</scroll-view>
			</view>
		</view>

		<!-- 通用浮层提示：与力扣 Radix Tooltip 同尺寸、同 150ms 出入场 -->
		<view
			v-if="tip"
			ref="tipEl"
			class="hm-tooltip"
			:class="{
				'is-closing': tipClosing,
				'is-below': tip.below,
				'has-arrow': tip.arrow
			}"
			:style="{ left: tip.x + 'px', top: (tip.below ? tip.bottom : tip.top) + 'px' }"
		>
			<text
				v-for="(line, index) in tip.lines"
				:key="index"
				class="hm-tooltip-line"
				:class="{ 'is-sub': index > 0 }"
			>
				{{ line }}
			</text>
			<view v-if="tip.arrow" class="hm-tooltip-arrow"></view>
		</view>
		<app-footer />
	</view>
</template>

<script setup>
import AppFooter from '../../components/app-footer/app-footer.vue'
import { requestNoteDelete } from '../../src/core/noteActions.js'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { onHide, onShow } from '@dcloudio/uni-app'
import { ensureNotesLoaded, openNewNote, visibleNotes as notes } from '../../src/core/notesStore.js'
import { ensureUserLoaded, user } from '../../src/core/userStore.js'
import { buildKnowledgeGraph, knowledgePositions, selectOwnNotes } from '../../src/core/knowledge.js'
import { getActivityNoteIdsForDay, getActivitySnapshot, subscribeActivity } from '../../src/core/activity.js'
import { getWebActivityForDay, subscribeWebActivity } from '../../src/core/webActivity.js'
import { isDark } from '../../src/theme.js'
import { paletteClass } from '../../src/core/palette.js'
import AppHeader from '../../components/app-header/app-header.vue'
import NoteActions from '../../components/note-actions/note-actions.vue'

const WEEK_COUNT = 53
const DAY_GROUPS = [
	{ key: 'created', title: '创建的笔记' },
	{ key: 'updated', title: '编辑 / 更新' },
	{ key: 'like', title: '点赞' },
	{ key: 'favorite', title: '收藏' },
	{ key: 'follow', title: '关注' },
	{ key: 'share', title: '分享' },
	{ key: 'view', title: '浏览' },
	{ key: 'download', title: '下载' }
]

function startOfDay(value) {
	const date = new Date(value)
	date.setHours(0, 0, 0, 0)
	return date
}

function dayKey(value) {
	const date = startOfDay(value)
	const month = String(date.getMonth() + 1).padStart(2, '0')
	const day = String(date.getDate()).padStart(2, '0')
	return `${date.getFullYear()}-${month}-${day}`
}

const ownNotes = computed(() => selectOwnNotes(notes, user))
const graph = computed(() => buildKnowledgeGraph(ownNotes.value))
const nodes = computed(() => graph.value.nodes)
const selected = ref('')
const selectedNode = computed(() => nodes.value.find(node => node.id === selected.value) || null)
const relatedNotes = computed(() => {
	const ids = new Set(selectedNode.value?.noteIds || [])
	return ownNotes.value.filter(note => ids.has(String(note.id)))
		.slice().sort((a, b) => Number(b.updatedAt) - Number(a.updatedAt))
})
const stageStyle = computed(() => nodes.value.length > 24 ? { height: 'clamp(560px, 76vh, 820px)' } : {})
const calendarScroll = ref(null)
const layout = ref({})
const activityRevision = ref(0)
const activitySnapshot = computed(() => {
	activityRevision.value
	return getActivitySnapshot(ownNotes.value, user)
})
const stopActivitySubscription = subscribeActivity(() => { activityRevision.value += 1 })
const webActivityRevision = ref(0)
const stopWebActivitySubscription = subscribeWebActivity(() => { webActivityRevision.value += 1 })
let clusterTimer = null
let activePage = false

const dayOpen = ref(false)
const dayClosing = ref(false)
const dayDate = ref('')
const dayCount = ref(0)
let dayTimer = null
const relatedMenuOpen = ref(false)

const dragId = ref('')
// 拖动方向驱动的液体晃动：只作用于当前拖动气泡的水层
const slosh = ref({ id: '', x: 0, y: 0, rot: 0 })

const tip = ref(null)
const tipEl = ref(null)
const tipClosing = ref(false)
let tipOpenTimer = null
let tipHideTimer = null

const dragState = {
	active: false,
	scope: 'inline',
	stage: null,
	width: 0,
	height: 0,
	originX: 0,
	originY: 0,
	offsetX: 0,
	offsetY: 0,
	startX: 0,
	startY: 0,
	lastTime: 0,
	pointerId: -1,
	moved: false,
	body: null
}
let bubbleBodies = []
let draggedBody = null
let physicsFrame = 0
let settleFrames = 0
let suppressClick = false
let suppressClickTimer = 0

// 「分子间作用力」粗糙参数：中心引力 + 近距离斥力 + 中距离凝聚力
const CENTER_PULL = 0.0022
const ATTRACT_FORCE = 0.02
const ATTRACT_RANGE = 90
const MAX_SPEED = 7

const zoomOpen = ref(false)
const zoomClosing = ref(false)
let zoomTimer = null
let previousHtmlOverflow = ''
let previousBodyOverflow = ''

watch(nodes, next => {
	stopPhysics()
	const defaults = knowledgePositions(next)
	layout.value = Object.fromEntries(next.map(node => [node.id, layout.value[node.id] || defaults[node.id]]))
	if (!next.some(node => node.id === selected.value)) selected.value = next[0]?.id || ''
	if (!next.length && zoomOpen.value) {
		clearTimeout(zoomTimer)
		zoomOpen.value = false
		zoomClosing.value = false
		restorePageScroll()
	}
	hideTip()
	clearTimeout(clusterTimer)
	if (activePage) nextTick(() => { clusterTimer = setTimeout(startCluster, 100) })
}, { immediate: true })

onMounted(() => {
	activePage = true
	// 窄屏上日历横向滚动：默认停在最右侧，先看到最近的时间
	nextTick(() => {
		const element = calendarScroll.value
		const node = element && (element.$el || element)

		if (node && node.scrollWidth > node.clientWidth) {
			node.scrollLeft = node.scrollWidth
		}

		// 首次进入让气泡在中心引力下自然聚成一团
		clearTimeout(clusterTimer)
		clusterTimer = setTimeout(startCluster, 160)
	})

	// #ifdef H5
	if (typeof window !== 'undefined') {
		window.addEventListener('scroll', hideTip, true)
		window.addEventListener('resize', hideTip)
		window.addEventListener('keydown', handleKeydown)
		window.addEventListener('pointerdown', handlePointerDown, { passive: true })
		window.addEventListener('pointermove', handlePointerMove, { passive: true })
		window.addEventListener('pointerup', handlePointerUp)
		window.addEventListener('pointercancel', handlePointerUp)
		window.addEventListener('blur', stopPhysics)
		window.addEventListener('storage', refreshActivity)
	}
	// #endif
})

onBeforeUnmount(() => {
	activePage = false
	stopActivitySubscription()
	stopWebActivitySubscription()
	clearTimeout(clusterTimer)
	clearTimeout(tipOpenTimer)
	clearTimeout(tipHideTimer)
	clearTimeout(zoomTimer)
	clearTimeout(dayTimer)

	// #ifdef H5
	if (typeof window !== 'undefined') {
		window.removeEventListener('scroll', hideTip, true)
		window.removeEventListener('resize', hideTip)
		window.removeEventListener('keydown', handleKeydown)
		window.removeEventListener('pointerdown', handlePointerDown)
		window.removeEventListener('pointermove', handlePointerMove)
		window.removeEventListener('pointerup', handlePointerUp)
		window.removeEventListener('pointercancel', handlePointerUp)
		window.removeEventListener('blur', stopPhysics)
		window.removeEventListener('storage', refreshActivity)
	}
	// #endif

	clearTimeout(suppressClickTimer)
	stopPhysics()

	if (dayOpen.value) {
		dayOpen.value = false
		dayClosing.value = false
		restorePageScroll()
	}
	if (zoomOpen.value) restorePageScroll()
})

onShow(() => {
	activePage = true
	ensureUserLoaded()
	ensureNotesLoaded()
	refreshActivity()
	clearTimeout(clusterTimer)
	nextTick(() => { clusterTimer = setTimeout(startCluster, 160) })
})

onHide(() => {
	activePage = false
	clearTimeout(clusterTimer)
	stopPhysics()
	hideTip()
	if (dayOpen.value) {
		clearTimeout(dayTimer)
		dayOpen.value = false
		dayClosing.value = false
		restorePageScroll()
	}
	if (zoomOpen.value) {
		clearTimeout(zoomTimer)
		zoomOpen.value = false
		zoomClosing.value = false
		restorePageScroll()
	}
})

function refreshActivity() { activityRevision.value += 1 }
function createNote() { openNewNote() }
function openNote(id) { uni.navigateTo({ url: '/pages/detail/detail?id=' + encodeURIComponent(id) }) }
function openRelatedMenu() {
	relatedMenuOpen.value = !relatedMenuOpen.value
}

function goRelated(target) {
	relatedMenuOpen.value = false
	closeZoom()
	setTimeout(() => {
		if (!activePage) return
		if (target === 'tree') uni.navigateTo({ url: '/pages/tree/tree' })
		else uni.switchTab({ url: '/pages/notes/notes' })
	}, 170)
}

const activityByDay = computed(() => activitySnapshot.value.counts)

// 临时测试数据：最近 30 天固定活动计数，仅用于发布前测试热力图显示。
// 用户已说明发布后会通知删除；届时移除本段以及 calendar 中的 calendarCounts 引用即可。
const TEST_DAY_COUNT = 30
const TEST_ACTIVITY_30D = [3, 2, 1, 0, 2, 4, 1, 0, 3, 2, 1, 0, 2, 3, 0, 1, 4, 2, 0, 1, 3, 0, 2, 1, 0, 3, 2, 1, 0, 2]

const testDays = computed(() => {
	const today = startOfDay(Date.now())
	const days = []
	for (let index = 0; index < TEST_DAY_COUNT; index += 1) {
		const date = new Date(today)
		date.setDate(today.getDate() - index)
		days.push({ key: dayKey(date), count: TEST_ACTIVITY_30D[index] || 0 })
	}
	return days
})

// 测试数据只补空白天，不覆盖真实活动；不写入活动日志。
const calendarCounts = computed(() => {
	const merged = { ...activityByDay.value }
	testDays.value.forEach(day => {
		if (!merged[day.key]) merged[day.key] = day.count
	})
	return merged
})

function levelFor(count) {
	if (count <= 0) return 0
	if (count === 1) return 1
	if (count === 2) return 2
	if (count <= 4) return 3
	return 4
}

const calendar = computed(() => {
	const today = startOfDay(Date.now())
	// 周一为一周的第一天，向前补齐到 53 周前
	const mondayOffset = (today.getDay() + 6) % 7
	const start = new Date(today)
	start.setDate(start.getDate() - mondayOffset - (WEEK_COUNT - 1) * 7)

	const counts = calendarCounts.value
	const weeks = []
	let total = 0
	let activeDays = 0
	let longestStreak = 0
	let running = 0

	for (let w = 0; w < WEEK_COUNT; w += 1) {
		const week = []

		for (let d = 0; d < 7; d += 1) {
			const date = new Date(start)
			date.setDate(start.getDate() + w * 7 + d)

			const isFuture = date.getTime() > today.getTime()
			const key = dayKey(date)
			const count = isFuture ? 0 : counts[key] || 0

			if (!isFuture) {
				total += count
				if (count > 0) {
					activeDays += 1
					running += 1
					longestStreak = Math.max(longestStreak, running)
				} else {
					running = 0
				}
			}

			week.push({
				date: key,
				count,
				level: levelFor(count),
				inRange: !isFuture,
				isFuture,
				isToday: date.getTime() === today.getTime()
			})
		}

		weeks.push(week)
	}

	// 月份标签放在该月第一次出现的那一列上方
	const months = []
	let lastMonthKey = ''

	weeks.forEach((week, index) => {
		const key = week[0].date.slice(0, 7)

		if (key !== lastMonthKey) {
			months.push({
				key,
				label: `${Number(key.slice(5, 7))}月`,
				left: (index / WEEK_COUNT) * 100
			})
			lastMonthKey = key
		}
	})

	// 连续记录：今天还没记录时，从昨天往前算，不因「今天还没开始」直接清零
	const activeSet = new Set()
	weeks.forEach(week => {
		week.forEach(day => {
			if (day.inRange && day.count > 0) activeSet.add(day.date)
		})
	})

	const cursor = new Date(today)
	if (!activeSet.has(dayKey(cursor))) cursor.setDate(cursor.getDate() - 1)

	let currentStreak = 0
	while (activeSet.has(dayKey(cursor))) {
		currentStreak += 1
		cursor.setDate(cursor.getDate() - 1)
	}

	return {
		weeks,
		months,
		total,
		activeDays,
		currentStreak,
		longestStreak
	}
})

/* ---------- 日历格子详情：当天创建的笔记、编辑、点赞等网页活动 ---------- */

function dayTime(value) {
	const date = new Date(Number(value))
	if (!Number.isFinite(date.getTime())) return ''
	return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

const dayDetail = computed(() => {
	const date = dayDate.value
	if (!date) return { date: '', groups: [] }

	activityRevision.value
	webActivityRevision.value

	const groups = new Map(DAY_GROUPS.map(group => [group.key, { ...group, items: [] }]))
	const push = (key, item) => {
		const group = groups.get(key)
		if (group) group.items.push(item)
	}

	const created = ownNotes.value.filter(note => Number(note.createdAt) && dayKey(note.createdAt) === date)
	const createdIds = new Set(created.map(note => String(note.id)))
	created.forEach(note => push('created', {
		key: 'created:' + note.id,
		title: note.title || '未命名笔记',
		meta: note.category || '未分类',
		noteId: note.id
	}))

	getActivityNoteIdsForDay(date, ownNotes.value, user)
		.filter(id => !createdIds.has(String(id)))
		.forEach(id => {
			const note = notes.value.find(item => String(item.id) === String(id))
			if (!note) return
			push('updated', {
				key: 'updated:' + note.id,
				title: note.title || '未命名笔记',
				meta: Number(note.updatedAt) && dayKey(note.updatedAt) === date
					? `编辑于 ${dayTime(note.updatedAt)}`
					: note.category || '未分类',
				noteId: note.id
			})
		})

	for (const event of getWebActivityForDay(date, user)) {
		if (!event || ['unlike', 'unfavorite', 'unfollow', 'edit'].includes(event.kind)) continue
		const note = notes.value.find(item => String(item.id) === String(event.targetId))
		push(event.kind, {
			key: event.id,
			title: event.title || note?.title || (event.kind === 'follow' ? '关注的作者' : '笔记'),
			meta: dayTime(event.at) || '当天',
			noteId: event.kind === 'follow' || !note ? '' : event.targetId
		})
	}

	return { date, groups: [...groups.values()].filter(group => group.items.length) }
})

function openDay(day) {
	if (!day?.inRange) return
	hideTip()
	dayDate.value = day.date
	dayCount.value = day.count
	dayClosing.value = false
	clearTimeout(dayTimer)
	dayOpen.value = true
	lockPageScroll()
}

function closeDay() {
	if (!dayOpen.value || dayClosing.value) return
	dayClosing.value = true
	clearTimeout(dayTimer)
	dayTimer = setTimeout(() => {
		dayOpen.value = false
		dayClosing.value = false
		restorePageScroll()
	}, 150)
}

function openDayNote(item) {
	if (!item?.noteId) return
	closeDay()
	openNote(item.noteId)
}

/* ---------- 浮层提示：尺寸与动效对齐力扣 Radix Tooltip ---------- */

function openTip(payload) {
	clearTimeout(tipOpenTimer)
	clearTimeout(tipHideTimer)
	tipOpenTimer = null
	tipHideTimer = null
	tipClosing.value = false
	tip.value = {
		x: payload.x,
		top: payload.top,
		bottom: payload.bottom,
		lines: payload.lines,
		arrow: Boolean(payload.arrow),
		kind: payload.kind || '',
		key: payload.key || '',
		below: false
	}
	nextTick(clampTip)
}

function clampTip() {
	const element = tipEl.value
	if (!element || !tip.value) return

	const node = element.$el || element
	const rect = node.getBoundingClientRect()
	const pad = 8
	const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 0
	const viewportHeight = typeof window !== 'undefined' ? window.innerHeight : 0

	let x = tip.value.x
	if (rect.width) {
		const half = rect.width / 2
		const minX = half + pad
		const maxX = viewportWidth - half - pad
		if (maxX > minX) x = Math.min(Math.max(x, minX), maxX)
	}

	// 上方放不下时翻到下方；下方也放不下就保持上方
	const aboveRoom = tip.value.top - pad
	const belowRoom = viewportHeight - tip.value.bottom - pad
	const below = aboveRoom < rect.height && belowRoom > aboveRoom

	tip.value.below = below
	tip.value.x = x
}

function hideTip() {
	clearTimeout(tipOpenTimer)
	tipOpenTimer = null
	if (!tip.value || tipClosing.value) return

	tipClosing.value = true
	clearTimeout(tipHideTimer)
	tipHideTimer = setTimeout(() => {
		tip.value = null
		tipClosing.value = false
	}, 150)
}

function showDayTip(day) {
	if (!day || !day.inRange || typeof document === 'undefined') return

	// uni-app H5 的合成事件里 currentTarget 没有 DOM 方法，直接按日期取真实节点
	const target = document.querySelector(`.calendar-grid .calendar-cell[data-day="${day.date}"]`)
	if (!target) return

	const rect = target.getBoundingClientRect()
	const payload = {
		x: rect.left + rect.width / 2,
		top: rect.top - 10,
		bottom: rect.bottom + 8,
		lines: [`${day.count}条记录, ${day.date}`],
		kind: 'day',
		key: day.date
	}

	// 已经在同一类提示上时直接更新，避免每次移格都重新等待
	if (tip.value && tip.value.kind === 'day') {
		openTip(payload)
		return
	}

	clearTimeout(tipOpenTimer)
	tipOpenTimer = setTimeout(() => openTip(payload), 100)
}

function showNodeTip(node, scope) {
	if (typeof document === 'undefined' || dragId.value) return

	const target = document.querySelector(`.heat-node[data-node-key="${scope}-${node.id}"]`)
	if (!target) return

	const rect = target.getBoundingClientRect()

	openTip({
		x: rect.left + rect.width / 2,
		top: rect.top - 10,
		bottom: rect.bottom + 8,
		lines: [node.label, `${node.count} 条关联笔记 · 热度 ${node.heat.toFixed(1)}`],
		arrow: true,
		kind: 'node',
		key: node.id
	})
}

/* ---------- 放大弹层：对齐力扣「全部知识点」Dialog ---------- */

function lockPageScroll() {
	// #ifdef H5
	if (typeof document !== 'undefined') {
		previousHtmlOverflow = document.documentElement.style.overflow
		previousBodyOverflow = document.body.style.overflow
		document.documentElement.style.overflow = 'hidden'
		document.body.style.overflow = 'hidden'
	}
	// #endif
}

function restorePageScroll() {
	// #ifdef H5
	if (typeof document !== 'undefined') {
		document.documentElement.style.overflow = previousHtmlOverflow
		document.body.style.overflow = previousBodyOverflow
	}
	// #endif
}

function openZoom() {
	if (!nodes.value.length || zoomOpen.value) return
	clearTimeout(clusterTimer)
	clearTimeout(zoomTimer)
	stopPhysics()
	hideTip()
	relatedMenuOpen.value = false
	zoomClosing.value = false
	zoomOpen.value = true
	lockPageScroll()
}

function closeZoom() {
	if (!zoomOpen.value || zoomClosing.value) return

	stopPhysics()
	hideTip()
	relatedMenuOpen.value = false
	zoomClosing.value = true
	clearTimeout(zoomTimer)
	zoomTimer = setTimeout(() => {
		zoomOpen.value = false
		zoomClosing.value = false
		restorePageScroll()
		if (activePage) clusterTimer = setTimeout(startCluster, 100)
	}, 150)
}

function handleKeydown(event) {
	if (event.key !== 'Escape') return
	if (dragState.active) stopPhysics()

	if (relatedMenuOpen.value) relatedMenuOpen.value = false
	else if (dayOpen.value) closeDay()
	else if (zoomOpen.value) closeZoom()
	else hideTip()
}

/* ---------- 气泡拖动 + 碰撞避让 ---------- */

function createBubbleBodies(info) {
	const elements = [...info.stage.querySelectorAll('.heat-node')]
	const list = []

	elements.forEach(element => {
		const key = element.dataset.nodeKey || ''
		if (!key.startsWith(info.scope + '-')) return

		const id = key.slice(info.scope.length + 1)
		const position = layout.value[id]
		if (!position) return

		const rect = element.getBoundingClientRect()

		list.push({
			id,
			x: (position.x / 100) * info.width,
			y: (position.y / 100) * info.height,
			r: rect.width / 2,
			vx: 0,
			vy: 0
		})
	})

	return list
}

function handlePointerDown(event) {
	if (!activePage || event.isPrimary === false) return
	if (event.button !== undefined && event.button !== 0) return

	const target = event.target
	const element = target && target.closest ? target.closest('.heat-node') : null
	if (!element) return

	const modalStage = element.closest('.zoom-stage')
	const stage = modalStage || element.closest('.heatmap-stage')
	if (!stage) return

	const scope = modalStage ? 'modal' : 'inline'
	const key = element.dataset.nodeKey || ''
	const id = key.slice(scope.length + 1)
	if (!id || !layout.value[id]) return

	stopPhysics()

	const stageRect = stage.getBoundingClientRect()
	const nodeRect = element.getBoundingClientRect()
	const width = stage.clientWidth
	const height = stage.clientHeight
	if (!width || !height) return

	dragState.active = true
	dragState.scope = scope
	dragState.stage = stage
	dragState.width = width
	dragState.height = height
	dragState.originX = stageRect.left + stage.clientLeft
	dragState.originY = stageRect.top + stage.clientTop
	dragState.offsetX = event.clientX - (nodeRect.left + nodeRect.width / 2)
	dragState.offsetY = event.clientY - (nodeRect.top + nodeRect.height / 2)
	dragState.startX = event.clientX
	dragState.startY = event.clientY
	dragState.lastTime = performance.now()
	dragState.pointerId = event.pointerId
	dragState.moved = false

	bubbleBodies = createBubbleBodies({ stage, scope, width, height })
	draggedBody = bubbleBodies.find(body => body.id === id) || null
	if (!draggedBody) {
		stopPhysics()
		return
	}

	draggedBody.vx = 0
	draggedBody.vy = 0
	dragState.body = draggedBody
	dragId.value = id
	slosh.value = { id, x: 0, y: 0, rot: 0 }
	settleFrames = 0
	hideTip()

	try {
		element.setPointerCapture(event.pointerId)
	} catch (error) {
		// 不支持指针捕获时仍依赖 window 上的 pointermove
	}
}

function handlePointerMove(event) {
	if (!dragState.active || event.pointerId !== dragState.pointerId) return

	const body = draggedBody
	if (!body) return

	const moved = Math.hypot(event.clientX - dragState.startX, event.clientY - dragState.startY)
	if (!dragState.moved && moved <= 4) return

	if (!dragState.moved) {
		dragState.moved = true
		physicsFrame = requestAnimationFrame(stepPhysics)
	}

	const stageRect = dragState.stage ? dragState.stage.getBoundingClientRect() : null
	const originX = stageRect ? stageRect.left + dragState.stage.clientLeft : dragState.originX
	const originY = stageRect ? stageRect.top + dragState.stage.clientTop : dragState.originY

	const nextX = Math.min(
		Math.max(event.clientX - originX - dragState.offsetX, body.r),
		dragState.width - body.r
	)
	const nextY = Math.min(
		Math.max(event.clientY - originY - dragState.offsetY, body.r),
		dragState.height - body.r
	)

	const now = performance.now()
	const delta = Math.max(8, now - dragState.lastTime)
	dragState.lastTime = now

	body.vx = Math.max(-28, Math.min(28, ((nextX - body.x) / delta) * 16))
	body.vy = Math.max(-28, Math.min(28, ((nextY - body.y) / delta) * 16))
	body.x = nextX
	body.y = nextY

	// 液体惯性与拖动方向相反：向右拖时水面向左荡，松手后 CSS 过渡回正
	slosh.value = {
		id: body.id,
		x: Math.max(-18, Math.min(18, body.vx * -0.75)),
		y: Math.max(-10, Math.min(10, body.vy * -0.45)),
		rot: Math.max(-16, Math.min(16, body.vx * -0.6))
	}
}

function handlePointerUp(event) {
	if (!dragState.active) return
	if (event.pointerId !== undefined && event.pointerId !== dragState.pointerId) return
	if (event.type === 'pointercancel') {
		stopPhysics()
		return
	}

	const moved = dragState.moved

	dragState.active = false
	dragState.body = null
	dragId.value = ''
	slosh.value = { id: '', x: 0, y: 0, rot: 0 }

	if (!moved) {
		stopPhysics()
		return
	}

	// 松手后停在落点，不再带着惯性继续滑
	if (draggedBody) {
		draggedBody.vx = 0
		draggedBody.vy = 0
	}

	// 拖动结束后浏览器仍可能补发 click，短暂屏蔽一次，避免误选中
	suppressClick = true
	clearTimeout(suppressClickTimer)
	suppressClickTimer = setTimeout(() => {
		suppressClick = false
	}, 350)

	draggedBody = null
	settleFrames = 0
}

function stepPhysics() {
	physicsFrame = 0
	if (!bubbleBodies.length || !dragState.width || !dragState.height) return

	const width = dragState.width
	const height = dragState.height
	const centerX = width / 2
	const centerY = height / 2

	// 1) 中心引力：把气泡往舞台中心拉，避免散成一圈
	bubbleBodies.forEach(body => {
		if (body === draggedBody) return

		body.vx += (centerX - body.x) * CENTER_PULL
		body.vy += (centerY - body.y) * CENTER_PULL
	})

	// 2) 分子间凝聚力：不重叠时，中距离的邻居互相吸引
	for (let i = 0; i < bubbleBodies.length; i += 1) {
		for (let j = i + 1; j < bubbleBodies.length; j += 1) {
			const a = bubbleBodies[i]
			const b = bubbleBodies[j]
			const dx = b.x - a.x
			const dy = b.y - a.y
			const distance = Math.hypot(dx, dy)
			const gap = distance - (a.r + b.r)

			if (gap <= 0 || gap >= ATTRACT_RANGE || distance < 0.001) continue

			const nx = dx / distance
			const ny = dy / distance
			const force = ATTRACT_FORCE * (1 - gap / ATTRACT_RANGE)

			if (a !== draggedBody) {
				a.vx += nx * force
				a.vy += ny * force
			}
			if (b !== draggedBody) {
				b.vx -= nx * force
				b.vy -= ny * force
			}
		}
	}

	// 3) 阻尼积分；近距离的斥力交给下面的碰撞迭代
	bubbleBodies.forEach(body => {
		if (body === draggedBody) return

		const speed = Math.hypot(body.vx, body.vy)
		if (speed > MAX_SPEED) {
			body.vx = (body.vx / speed) * MAX_SPEED
			body.vy = (body.vy / speed) * MAX_SPEED
		}

		body.x += body.vx
		body.y += body.vy
		body.vx *= 0.86
		body.vy *= 0.86

		if (Math.abs(body.vx) < 0.01) body.vx = 0
		if (Math.abs(body.vy) < 0.01) body.vy = 0
	})

	// 多次迭代处理连锁挤压
	for (let iteration = 0; iteration < 3; iteration += 1) {
		for (let i = 0; i < bubbleBodies.length; i += 1) {
			for (let j = i + 1; j < bubbleBodies.length; j += 1) {
				const a = bubbleBodies[i]
				const b = bubbleBodies[j]
				let dx = b.x - a.x
				let dy = b.y - a.y
				let distance = Math.hypot(dx, dy)
				const minimum = a.r + b.r + 2

				if (distance >= minimum) continue
				if (distance < 0.001) {
					dx = 0.01
					dy = 0
					distance = 0.01
				}

				const nx = dx / distance
				const ny = dy / distance
				const overlap = minimum - distance

				if (a === draggedBody) {
					b.x += nx * overlap
					b.y += ny * overlap
					b.vx += nx * overlap * 0.18
					b.vy += ny * overlap * 0.18
				} else if (b === draggedBody) {
					a.x -= nx * overlap
					a.y -= ny * overlap
					a.vx -= nx * overlap * 0.18
					a.vy -= ny * overlap * 0.18
				} else {
					const push = overlap / 2
					a.x -= nx * push
					a.y -= ny * push
					b.x += nx * push
					b.y += ny * push
					a.vx -= nx * push * 0.1
					a.vy -= ny * push * 0.1
					b.vx += nx * push * 0.1
					b.vy += ny * push * 0.1
				}
			}
		}
	}

	bubbleBodies.forEach(body => {
		if (body.x < body.r) {
			body.x = body.r
			body.vx = Math.abs(body.vx) * 0.25
		} else if (body.x > width - body.r) {
			body.x = width - body.r
			body.vx = -Math.abs(body.vx) * 0.25
		}

		if (body.y < body.r) {
			body.y = body.r
			body.vy = Math.abs(body.vy) * 0.25
		} else if (body.y > height - body.r) {
			body.y = height - body.r
			body.vy = -Math.abs(body.vy) * 0.25
		}
	})

	const next = {}
	bubbleBodies.forEach(body => {
		next[body.id] = {
			x: (body.x / width) * 100,
			y: (body.y / height) * 100
		}
	})
	layout.value = next

	if (!draggedBody) {
		settleFrames += 1
		const maxSpeed = bubbleBodies.reduce(
			(max, body) => Math.max(max, Math.abs(body.vx), Math.abs(body.vy)),
			0
		)

		if ((maxSpeed < 0.05 && settleFrames > 10) || settleFrames > 320) {
			stopPhysics()
			return
		}
	}

	physicsFrame = requestAnimationFrame(stepPhysics)
}

function stopPhysics() {
	if (physicsFrame) {
		cancelAnimationFrame(physicsFrame)
		physicsFrame = 0
	}

	bubbleBodies = []
	draggedBody = null
	dragState.active = false
	dragState.body = null
	dragState.stage = null
	dragId.value = ''
	slosh.value = { id: '', x: 0, y: 0, rot: 0 }
	settleFrames = 0
}

/** 首屏 / 返回时让散点气泡在中心引力下自然聚成一团 */
function startCluster() {
	if (!activePage || zoomOpen.value || typeof document === 'undefined') return
	if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return

	const stage = document.querySelector('.heatmap-stage')
	if (!stage) return

	const width = stage.clientWidth
	const height = stage.clientHeight
	if (!width || !height) return

	stopPhysics()

	dragState.scope = 'inline'
	dragState.stage = stage
	dragState.width = width
	dragState.height = height
	bubbleBodies = createBubbleBodies({ stage, scope: 'inline', width, height })
	if (!bubbleBodies.length) return

	settleFrames = 0
	if (!physicsFrame) physicsFrame = requestAnimationFrame(stepPhysics)
}

function selectNode(node) {
	selected.value = node.id
}

function selectNodeWithTip(node, scope) {
	if (suppressClick) {
		suppressClick = false
		return
	}

	selectNode(node)
	showNodeTip(node, scope)
}

function nodeStyle(node, index) {
	const position = layout.value[node.id] || node

	// 低热度贴底留一层水；前层水体约 8%–68%，后两层波峰会更高
	const normalized = Math.min(1, Math.max(0, node.heatRatio))
	const fill = Math.round(8 + normalized * 60)

	return {
		left: position.x + '%',
		top: position.y + '%',
		zIndex:
			dragId.value === node.id
				? 1000
				: selected.value === node.id
					? 99
					: index + 1,
		'--w': node.weight,
		'--density': Math.min(1, Math.sqrt(24 / Math.max(1, nodes.value.length))),
		'--waterline': `${100 - fill}%`,
		// 层间距随水量增大，并保留较大的最小值，确保三层色带始终可见
		'--back-offset': `${-Math.max(6, fill * 0.3).toFixed(2)}%`,
		'--mid-offset': `${-Math.max(3, fill * 0.15).toFixed(2)}%`,
		'--slosh-x': `${slosh.value.id === node.id ? slosh.value.x : 0}px`,
		'--slosh-y': `${slosh.value.id === node.id ? slosh.value.y : 0}px`,
		'--slosh-rot': `${slosh.value.id === node.id ? slosh.value.rot : 0}deg`
	}
}
</script>

<style scoped>
.page-heatmap {
	/* 靛蓝皮肤：保留深色仪表盘结构，绿色系整体换成蓝紫 */
	--hm-surface: #171326;
	--hm-surface-raised: #1f1933;
	--hm-surface-deep: #120f1d;
	--hm-ink: #f5f1ff;
	--hm-ink-soft: rgba(245, 241, 255, 0.78);
	--hm-ink-muted: #aaa3ba;
	--hm-ink-faint: #8f88a3;
	--hm-ink-strong: #e4dff0;
	--hm-sub: #b6b0c4;
	--hm-accent: #6b57ff;
	--hm-accent-bright: #b3a8ff;
	--hm-water: #b3a8ff;
	--hm-water-ink: #241c4a;
	--hm-wash: rgba(107, 87, 255, 0.24);
	--hm-line: rgba(179, 168, 255, 0.16);
	--hm-line-strong: rgba(179, 168, 255, 0.26);
	--hm-line-soft: rgba(179, 168, 255, 0.10);
	--hm-cell-empty: rgba(179, 168, 255, 0.14);
	--hm-level-1: #2a2448;
	--hm-level-2: #4b3f9e;
	--hm-level-3: #6b57ff;
	--hm-level-4: #b3a8ff;
	--heat-wave-mask: url("data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20viewBox='0%200%2080%2024'%20preserveAspectRatio='none'%3E%3Cpath%20d='M0%2012%20C%2020%200,%2020%2024,%2040%2012%20C%2060%200,%2060%2024,%2080%2012%20L80%2024%20L0%2024%20Z'%20fill='%23fff'/%3E%3C/svg%3E");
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
	max-width: 680px;
	margin-top: 12px;
	color: var(--muted);
	font-size: 14px;
	line-height: 1.8;
}

/* 过去一年记录日历：深色靛蓝卡片 + 力扣式靛蓝方格 */
.calendar-card {
	margin-top: 12px;
	padding: 20px 22px 16px;
	background: var(--hm-surface);
	border: 1px solid var(--hm-line);
	border-radius: 20px;
	box-shadow:
		0 1px 2px rgba(0, 0, 0, 0.4),
		0 28px 70px -44px rgba(0, 0, 0, 0.8),
		inset 0 1px 0 var(--hm-line);
}

.calendar-head {
	display: flex;
	align-items: flex-end;
	justify-content: space-between;
	flex-wrap: wrap;
	gap: 10px 24px;
}

.calendar-title-line {
	display: flex;
	align-items: baseline;
	gap: 7px;
}

.calendar-title {
	color: var(--hm-ink-soft);
	font-size: 15px;
	line-height: 1.2;
}

.calendar-total {
	color: var(--hm-ink);
	font-family: var(--font-display);
	font-size: 28px;
	font-weight: 600;
	line-height: 1;
	letter-spacing: -0.02em;
}

.calendar-unit {
	color: rgba(245, 241, 255, 0.58);
	font-size: 12px;
}


.calendar-stats {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 6px 18px;
	color: var(--hm-ink-muted);
	font-size: 11px;
	line-height: 1.4;
}

.calendar-stat-num {
	color: var(--hm-accent-bright);
	font-family: var(--font-mono);
	font-weight: 600;
}

.calendar-scroll {
	margin-top: 18px;
	padding: 2px 0 6px;
	overflow-x: auto;
	overflow-y: hidden;
	scrollbar-width: none;
}

.calendar-scroll::-webkit-scrollbar {
	display: none;
}

.calendar-inner {
	min-width: 660px;
}

.calendar-months {
	position: relative;
	height: 16px;
	margin-bottom: 6px;
}

.calendar-month {
	position: absolute;
	top: 0;
	color: var(--hm-ink-muted);
	font-family: var(--font-mono);
	font-size: 9px;
	line-height: 1;
	letter-spacing: 0.04em;
	white-space: nowrap;
}

.calendar-grid {
	display: flex;
	gap: 3px;
}

.calendar-week {
	display: flex;
	flex: 1;
	flex-direction: column;
	gap: 3px;
}

.calendar-cell {
	position: relative;
	width: 100%;
	aspect-ratio: 1 / 1;
	background: var(--hm-cell-empty);
	border-radius: 2px;
	cursor: pointer;
}

.calendar-cell.level-1 {
	background: var(--hm-level-1);
}

.calendar-cell.level-2 {
	background: var(--hm-level-2);
}

.calendar-cell.level-3 {
	background: var(--hm-level-3);
}

.calendar-cell.level-4 {
	background: var(--hm-level-4);
}

.calendar-cell.is-future {
	background: transparent;
}

.calendar-cell.is-today .calendar-today-ring {
	position: absolute;
	inset: -2px;
	border: 1px solid rgba(179, 168, 255, 0.70);
	border-radius: 3px;
	pointer-events: none;
}

.calendar-foot {
	display: flex;
	align-items: center;
	justify-content: space-between;
	flex-wrap: wrap;
	gap: 8px 16px;
	padding-top: 14px;
}

.calendar-hint {
	color: var(--hm-ink-muted);
	font-family: var(--font-mono);
	font-size: 9px;
	line-height: 1.4;
	letter-spacing: 0.06em;
}

.calendar-legend {
	display: flex;
	align-items: center;
	gap: 6px;
	flex: none;
}

.calendar-legend-text {
	color: var(--hm-ink-faint);
	font-size: 9px;
	line-height: 1;
}

.calendar-legend-cells {
	display: flex;
	gap: 3px;
}

.calendar-legend-cells .calendar-cell {
	width: 10px;
	height: 10px;
	flex: none;
	aspect-ratio: auto;
}

/* 力扣同款浮层：12px / 深色靛蓝 / 8px 圆角 / 150ms 淡入 + 95% 缩放 + 4px 位移 */
.hm-tooltip {
	position: fixed;
	z-index: 2100;
	display: flex;
	flex-direction: column;
	gap: 2px;
	max-width: 300px;
	padding: 6px 12px;
	background: var(--hm-surface-raised);
	border: 1px solid var(--hm-line-strong);
	border-radius: 8px;
	box-shadow:
		0 1px 3px rgba(0, 0, 0, 0.1),
		0 1px 2px -1px rgba(0, 0, 0, 0.1);
	color: var(--hm-ink);
	font-size: 12px;
	line-height: 16px;
	white-space: nowrap;
	pointer-events: none;
	transform: translate(-50%, -100%);
	animation: tip-in-above 0.15s ease-out;
}

.hm-tooltip.is-below {
	transform: translate(-50%, 0);
	animation-name: tip-in-below;
}

.hm-tooltip.is-closing {
	animation: tip-out-above 0.15s ease-in forwards;
}

.hm-tooltip.is-closing.is-below {
	animation-name: tip-out-below;
}

.hm-tooltip-line {
	display: block;
}

.hm-tooltip.has-arrow .hm-tooltip-line:first-child {
	font-size: 14px;
	font-weight: 600;
	line-height: 20px;
}

.hm-tooltip-line.is-sub {
	color: var(--hm-sub);
	font-size: 11px;
	line-height: 15px;
}

.hm-tooltip-arrow {
	position: absolute;
	left: 50%;
	bottom: -5px;
	width: 10px;
	height: 10px;
	margin-left: -5px;
	background: var(--hm-surface-raised);
	border-right: 1px solid var(--hm-line-strong);
	border-bottom: 1px solid var(--hm-line-strong);
	transform: rotate(45deg);
}

.hm-tooltip.is-below .hm-tooltip-arrow {
	top: -5px;
	bottom: auto;
	transform: rotate(225deg);
}

@keyframes tip-in-above {
	from {
		opacity: 0;
		transform: translate(-50%, calc(-100% + 4px)) scale(0.95);
	}
	to {
		opacity: 1;
		transform: translate(-50%, -100%) scale(1);
	}
}

@keyframes tip-in-below {
	from {
		opacity: 0;
		transform: translate(-50%, 4px) scale(0.95);
	}
	to {
		opacity: 1;
		transform: translate(-50%, 0) scale(1);
	}
}

@keyframes tip-out-above {
	from {
		opacity: 1;
		transform: translate(-50%, -100%) scale(1);
	}
	to {
		opacity: 0;
		transform: translate(-50%, -100%) scale(0.95);
	}
}

@keyframes tip-out-below {
	from {
		opacity: 1;
		transform: translate(-50%, 0) scale(1);
	}
	to {
		opacity: 0;
		transform: translate(-50%, 0) scale(0.95);
	}
}

/* 放大弹层：80% 暗底 + 模糊，150ms 背景淡入，200ms 弹层淡入 + 95% 放大 */
.zoom-layer {
	position: fixed;
	inset: 0;
	z-index: 2000;
	display: flex;
	align-items: center;
	justify-content: center;
}

.zoom-backdrop {
	position: absolute;
	inset: 0;
	background: rgba(10, 7, 20, 0.82);
	-webkit-backdrop-filter: blur(4px);
	backdrop-filter: blur(4px);
	animation: zoom-fade-in 0.15s ease-out;
}

.zoom-layer.is-closing .zoom-backdrop {
	animation: zoom-fade-out 0.15s ease-in forwards;
}

.zoom-dialog {
	position: relative;
	display: flex;
	flex-direction: column;
	width: min(960px, calc(100vw - 32px));
	height: min(680px, 88vh);
	overflow: hidden;
	background: var(--hm-surface);
	border: 1px solid var(--hm-line);
	border-radius: 12px;
	box-shadow: 0 24px 80px rgba(0, 0, 0, 0.5);
	animation: zoom-dialog-in 0.2s cubic-bezier(0.22, 1, 0.36, 1);
}

.zoom-layer.is-closing .zoom-dialog {
	animation: zoom-dialog-out 0.15s ease-in forwards;
}

.zoom-head {
	display: flex;
	align-items: center;
	justify-content: flex-end;
	gap: 10px;
	flex: none;
	padding: 12px 12px 0;
}

.zoom-title {
	color: var(--hm-sub);
	font-size: 12px;
	line-height: 1;
}

.zoom-close {
	display: flex;
	align-items: center;
	justify-content: center;
	width: 28px;
	height: 28px;
	border-radius: 6px;
	color: var(--hm-ink-strong);
	font-size: 20px;
	line-height: 1;
	cursor: pointer;
	transition: background-color 0.15s ease;
}

.zoom-stage {
	position: relative;
	flex: 1;
	min-height: 0;
	margin: 4px 12px 12px;
	overflow: hidden;
}

.zoom-map {
	position: absolute;
	inset: 0;
}

.zoom-map .heat-node {
	--size: calc(clamp(48px, 7.2vw, 126px) * var(--w) * var(--density, 1));
}

.zoom-map .heat-label {
	font-size: clamp(9px, 1.1vw, 13px);
}

.day-dialog {
	width: min(640px, calc(100vw - 32px));
	height: min(600px, 84vh);
}

.day-scroll {
	flex: 1;
	min-height: 0;
	padding: 6px 20px 20px;
	box-sizing: border-box;
}

.day-group {
	padding: 12px 0;
	border-bottom: 1px solid var(--hm-line);
}

.day-group:last-child {
	border-bottom: 0;
}

.day-group-title {
	display: block;
	margin-bottom: 6px;
	color: var(--hm-accent-bright);
	font-family: var(--font-mono);
	font-size: 10px;
	letter-spacing: 0.08em;
	line-height: 1.5;
}

.day-item {
	display: flex;
	flex-direction: column;
	gap: 3px;
	padding: 8px 10px;
	border-radius: 8px;
}

.day-item.is-link {
	cursor: pointer;
}

.day-item.is-link:hover {
	background: var(--hm-wash);
}

.day-item-title {
	color: var(--hm-ink);
	font-size: 13px;
	line-height: 1.5;
	overflow-wrap: anywhere;
}

.day-item-meta {
	color: var(--hm-ink-muted);
	font-family: var(--font-mono);
	font-size: 10px;
	line-height: 1.5;
}

.day-empty {
	display: block;
	padding: 40px 10px;
	color: var(--hm-ink-muted);
	font-size: 12px;
	line-height: 1.8;
	text-align: center;
}

@keyframes zoom-fade-in {
	from {
		opacity: 0;
	}
	to {
		opacity: 1;
	}
}

@keyframes zoom-fade-out {
	from {
		opacity: 1;
	}
	to {
		opacity: 0;
	}
}

@keyframes zoom-dialog-in {
	from {
		opacity: 0;
		transform: scale(0.95);
	}
	to {
		opacity: 1;
		transform: scale(1);
	}
}

@keyframes zoom-dialog-out {
	from {
		opacity: 1;
		transform: scale(1);
	}
	to {
		opacity: 0;
		transform: scale(0.95);
	}
}

.heatmap-section-head {
	display: flex;
	align-items: baseline;
	justify-content: space-between;
	flex-wrap: wrap;
	gap: 6px 16px;
	margin-top: 34px;
	padding: 0 2px;
}

.heatmap-section-hint {
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: 9px;
	letter-spacing: 0.06em;
}

/* 深色知识气泡面板 */
.heatmap-panel {
	position: relative;
	margin-top: 12px;
	padding: 18px;
	background: var(--hm-surface);
	border: 1px solid var(--hm-line);
	border-radius: 26px;
	box-shadow:
		0 1px 2px rgba(0, 0, 0, 0.4),
		0 28px 70px -40px rgba(0, 0, 0, 0.8),
		inset 0 1px 0 var(--hm-line);
}

.heatmap-toolbar {
	display: flex;
	align-items: center;
	justify-content: space-between;
	padding: 2px 4px 14px;
}

.heatmap-legend {
	display: flex;
	align-items: center;
	gap: 9px;
}

.legend-dot {
	width: 8px;
	height: 8px;
	border: 1px solid var(--hm-line-strong);
	border-radius: 50%;
	background: linear-gradient(
		to bottom,
		var(--hm-line) 0%,
		var(--hm-line) 55%,
		var(--hm-water) 55%,
		var(--hm-water) 100%
	);
}

.legend-text {
	color: var(--hm-ink-muted);
	font-family: var(--font-mono);
	font-size: 9px;
	letter-spacing: 0.12em;
	text-transform: uppercase;
}

.heatmap-zoom {
	display: flex;
	align-items: center;
	justify-content: center;
	width: 38px;
	height: 38px;
	background: rgba(179, 168, 255, 0.04);
	border: 1px solid var(--hm-line-strong);
	border-radius: 10px;
	color: var(--hm-ink-strong);
	font-family: var(--font-mono);
	font-size: 18px;
	line-height: 1;
	cursor: pointer;
	transition: background-color 0.2s ease, border-color 0.2s ease;
}

.heatmap-stage {
	position: relative;
	height: clamp(440px, 64vh, 680px);
	overflow: hidden;
	background: var(--hm-surface-deep);
	border: 1px solid var(--hm-line-soft);
	border-radius: 18px;
}

.heatmap-map {
	position: absolute;
	inset: 0;
	transform-origin: 50% 50%;
	transition: transform 0.6s cubic-bezier(0.22, 1, 0.36, 1);
}

.heat-node {
	--size: calc(clamp(42px, 7vw, 112px) * var(--w) * var(--density, 1));
	position: absolute;
	display: flex;
	align-items: center;
	justify-content: center;
	width: var(--size);
	height: var(--size);
	margin-top: calc(var(--size) * -0.5);
	margin-left: calc(var(--size) * -0.5);
	cursor: grab;
	touch-action: none;
	user-select: none;
	-webkit-user-select: none;
	-webkit-tap-highlight-color: transparent;
}

.heat-node:active,
.heat-node.is-dragging {
	cursor: grabbing;
}

.heat-node.is-dragging .heat-blob {
	box-shadow: 0 24px 48px -22px rgba(0, 0, 0, 0.9);
}

.heat-blob {
	position: absolute;
	inset: 0;
	overflow: hidden;
	border-radius: 50%;
	background: var(--hm-line);
	isolation: isolate;
	--wave-1: #3b2aa8;
	--wave-2: #7a68ff;
	--wave-3: #e4e0ff;
}

/* 三层不同颜色的纯色水体：每层用 SVG 遮罩切成平滑波峰，像参考图一样叠加 */
.heat-water {
	--layer-offset: 0%;
	position: absolute;
	left: -25%;
	top: calc(var(--waterline, 62%) + 13% + var(--layer-offset));
	width: 150%;
	height: 160%;
	background-color: var(--wave-3);
	transform: translate3d(var(--slosh-x, 0px), var(--slosh-y, 0px), 0) rotate(var(--slosh-rot, 0deg));
	transform-origin: 50% 35%;
	transition: transform 0.55s cubic-bezier(0.22, 1, 0.36, 1);
	will-change: transform;
	pointer-events: none;
}

.heat-water.is-mid {
	--layer-offset: var(--mid-offset, -6%);
	background-color: var(--wave-2);
	transform: translate3d(calc(var(--slosh-x, 0px) * 1.15), calc(var(--slosh-y, 0px) * 1.15), 0) rotate(calc(var(--slosh-rot, 0deg) * 1.15));
}

.heat-water.is-back {
	--layer-offset: var(--back-offset, -12%);
	background-color: var(--wave-1);
	transform: translate3d(calc(var(--slosh-x, 0px) * 1.3), calc(var(--slosh-y, 0px) * 1.3), 0) rotate(calc(var(--slosh-rot, 0deg) * 1.3));
}

.heat-node.is-dragging .heat-water {
	transition-duration: 0.12s;
}

/* 顶面波带：遮罩横向滑动，波峰/波谷连续滚动；下方实色与水体无缝衔接 */
.heat-wave {
	--wave-width: calc(var(--size, 100px) * 1);
	position: absolute;
	left: 0;
	right: 0;
	top: calc(var(--size, 100px) * -0.26);
	height: calc(var(--size, 100px) * 0.26);
	background-color: inherit;
	-webkit-mask-image: var(--heat-wave-mask);
	-webkit-mask-repeat: repeat-x;
	-webkit-mask-size: var(--wave-width) 100%;
	-webkit-mask-position: 0 0;
	mask-image: var(--heat-wave-mask);
	mask-repeat: repeat-x;
	mask-size: var(--wave-width) 100%;
	mask-position: 0 0;
	animation: heat-wave-slide 2.6s linear infinite;
	animation-play-state: paused;
	pointer-events: none;
}

.heat-node.is-dragging .heat-wave {
	animation-play-state: running;
}

.heat-water.is-mid .heat-wave {
	--wave-width: calc(var(--size, 100px) * 0.95);
	animation-duration: 3.2s;
	animation-direction: reverse;
	animation-delay: -1.2s;
}

.heat-water.is-back .heat-wave {
	--wave-width: calc(var(--size, 100px) * 1.1);
	animation-duration: 4s;
	animation-delay: -2.4s;
}

@keyframes heat-wave-slide {
	from {
		-webkit-mask-position: 0 0;
		mask-position: 0 0;
	}
	to {
		-webkit-mask-position: calc(var(--wave-width) * -1) 0;
		mask-position: calc(var(--wave-width) * -1) 0;
	}
}

@media (prefers-reduced-motion: reduce) {
	.heat-water {
		transition: none;
	}

	.heat-wave {
		animation: none;
	}
}

.heat-label {
	position: relative;
	z-index: 2;
	padding: 3px 8px;
	background: rgba(16, 12, 28, 0.78);
	border-radius: 999px;
	box-shadow: 0 2px 8px rgba(0, 0, 0, 0.28);
	color: var(--hm-ink);
	font-family: var(--font-sans);
	font-size: clamp(9px, 1.1vw, 13px);
	font-weight: 600;
	line-height: 1.3;
	text-align: center;
	white-space: nowrap;
	max-width: 88%;
	box-sizing: border-box;
	overflow: hidden;
	text-overflow: ellipsis;
	pointer-events: none;
}

.heat-node.is-active {
	z-index: 99;
}

.heat-node.is-active .heat-blob {
	--wave-1: #1f1670;
	--wave-2: #4b3cc6;
	--wave-3: #6b57ff;
	box-shadow: inset 0 0 0 2px var(--hm-accent-bright);
}

.heat-node.is-active .heat-label {
	background: rgba(12, 8, 24, 0.82);
	color: var(--hm-ink);
	font-weight: 700;
}

.heatmap-footer {
	display: flex;
	align-items: baseline;
	justify-content: space-between;
	gap: 16px;
	padding: 16px 6px 4px;
}

.heatmap-selected {
	color: var(--hm-water);
	font-family: var(--font-display);
	font-size: 18px;
	font-weight: 600;
	letter-spacing: 0.02em;
}

.heatmap-meta {
	color: var(--hm-ink-faint);
	font-family: var(--font-mono);
	font-size: 9px;
	letter-spacing: 0.06em;
	text-align: right;
}

.heatmap-note {
	display: block;
	margin-top: 14px;
	color: var(--faint);
	font-size: 10px;
	line-height: 1.7;
	text-align: center;
}

.activity-note {
	margin-top: 5px;
}

.heatmap-empty {
	display: flex;
	min-height: 240px;
	padding: 32px 24px;
	flex-direction: column;
	align-items: center;
	justify-content: center;
	gap: 12px;
	text-align: center;
}

.empty-title {
	color: var(--hm-ink-strong);
	font-size: 18px;
}

.empty-desc {
	max-width: 360px;
	color: var(--hm-sub);
	font-size: 12px;
	line-height: 1.8;
}

.empty-action {
	margin-top: 8px;
	padding: 10px 16px;
	border-radius: 8px;
	background: var(--hm-wash);
	color: var(--hm-accent-bright);
	font-size: 12px;
	cursor: pointer;
}

.related-card {
	margin-top: 24px;
	padding: 20px 24px 8px;
	border: 1px solid var(--line);
	border-radius: 18px;
	background: var(--card);
	scroll-margin-top: 100px;
}

.related-head,
.related-note,
.zoom-selection {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 16px;
}

.related-head {
	padding-bottom: 12px;
}

.related-title {
	color: var(--ink);
	font-size: 15px;
	font-weight: 600;
}

.related-count,
.related-summary {
	color: var(--muted);
	font-size: 11px;
}

.related-note {
	padding: 15px 0;
	border-top: 1px solid var(--line);
	cursor: pointer;
}

.related-copy {
	min-width: 0;
	display: flex;
	flex-direction: column;
	gap: 6px;
}

.related-note-title,
.related-summary {
	display: block;
	white-space: nowrap;
	text-overflow: ellipsis;
	overflow: hidden;
}

.related-note-title {
	color: var(--ink);
	font-size: 13px;
}

.related-arrow {
	color: var(--muted);
	font-size: 16px;
}

.zoom-selection {
	flex: none;
	padding: 14px 20px;
	border-top: 1px solid var(--hm-line);
	color: var(--hm-accent-bright);
	font-size: 12px;
	cursor: pointer;
}

.related-menu {
	position: absolute;
	right: 16px;
	bottom: 64px;
	z-index: 5;
	display: flex;
	flex-direction: column;
	min-width: 160px;
	padding: 6px;
	background: var(--hm-surface-raised);
	border: 1px solid var(--hm-line-strong);
	border-radius: 10px;
	box-shadow: 0 16px 36px rgba(0, 0, 0, 0.45);
}

.related-menu-item {
	padding: 10px 12px;
	border-radius: 6px;
	color: var(--hm-ink);
	font-size: 12px;
	line-height: 1.4;
	cursor: pointer;
}

.related-menu-item:hover {
	background: var(--hm-wash);
}

@media (hover: hover) {
	.heatmap-zoom:hover {
		background: var(--hm-line);
		border-color: rgba(179, 168, 255, 0.30);
	}

	.zoom-close:hover {
		background: var(--hm-line);
	}
}

@media (max-width: 899px) {
	.calendar-inner {
		min-width: 620px;
	}
}

@media (max-width: 600px) {
	.calendar-card {
		padding: 16px 14px 14px;
		border-radius: 18px;
	}

	.calendar-total {
		font-size: 24px;
	}

	.calendar-stats {
		font-size: 10px;
		gap: 4px 14px;
	}

	.calendar-inner {
		min-width: 580px;
	}

	.heatmap-panel {
		padding: 12px;
		border-radius: 20px;
	}

	.heatmap-stage {
		height: 480px;
	}

	.heat-node {
		--size: calc(clamp(38px, 11vw, 82px) * var(--w) * var(--density, 1));
	}

	.heat-label {
		font-size: 8px;
	}

	.heatmap-footer {
		flex-direction: column;
		gap: 4px;
	}

	.heatmap-meta {
		text-align: left;
	}

	.zoom-dialog {
		width: calc(100vw - 20px);
		height: min(640px, 86vh);
		border-radius: 10px;
	}

	.zoom-head {
		padding: 8px 8px 0;
	}

	.zoom-stage {
		margin: 2px 6px 8px;
	}
}
</style>
