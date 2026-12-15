<template>
	<view ref="pageEl" class="page prdone-page" :class="[{ 'theme-dark': isDark }, paletteClass]">
		<app-header :back="true" />

		<view class="shell pd-shell">
			<!-- 页首：品牌与统计 -->
			<view class="pd-hero">
				<view class="pd-hero-copy">
					<text class="eyebrow">PRdone Flow · TODO → PRD → MERMAID</text>
					<text class="pd-title">把待办清单，整理成一份<text class="pd-title-accent">排好实现顺序</text>的 PRD。</text>
					<text class="heading-english" lang="en">Small steps make ideas real.</text>
					<text class="pd-desc">管理待办并调整优先级，生成实施清单与 PRD；支持 Mermaid 预览和导出。清单保存在当前账号的本机工作区，生成的 PRD 可保存为笔记并随账号同步。</text>
				</view>

				<view class="pd-stats" role="group" aria-label="待办统计">
					<view class="pd-stat">
						<text class="pd-stat-num">{{ summary.total }}</text>
						<text class="pd-stat-label">全部待办</text>
					</view>
					<view class="pd-stat">
						<text class="pd-stat-num">{{ summary.done }}</text>
						<text class="pd-stat-label">已完成</text>
					</view>
					<view class="pd-stat">
						<text class="pd-stat-num">{{ summary.active }}</text>
						<text class="pd-stat-label">进行中</text>
					</view>
					<view class="pd-stat">
						<text class="pd-stat-num">{{ summary.percent }}%</text>
						<text class="pd-stat-label">完成率</text>
					</view>
					<view class="pd-progress" role="progressbar" :aria-valuenow="summary.percent" aria-valuemin="0" aria-valuemax="100" aria-label="待办完成进度">
						<view class="pd-progress-fill" :style="{ width: summary.percent + '%' }"></view>
					</view>
				</view>
			</view>

			<!-- 三个工作区切换 -->
			<view class="pd-tabs" role="tablist" aria-label="PRdone 工作区">
				<button
					type="button"
					class="pd-tab"
					:class="{ 'is-active': activeTab === 'todo' }"
					role="tab"
					:aria-selected="String(activeTab === 'todo')"
					@click="activeTab = 'todo'"
				>
					<text class="pd-tab-index">01</text>
					<text class="pd-tab-name">待办清单</text>
					<text class="pd-tab-count">{{ summary.total }}</text>
				</button>
				<button
					type="button"
					class="pd-tab"
					:class="{ 'is-active': activeTab === 'prd' }"
					role="tab"
					:aria-selected="String(activeTab === 'prd')"
					@click="activeTab = 'prd'"
				>
					<text class="pd-tab-index">02</text>
					<text class="pd-tab-name">转 PRD</text>
					<text class="pd-tab-count">{{ prdOrder.length }}</text>
				</button>
				<button
					type="button"
					class="pd-tab"
					:class="{ 'is-active': activeTab === 'mermaid' }"
					role="tab"
					:aria-selected="String(activeTab === 'mermaid')"
					@click="activeTab = 'mermaid'"
				>
					<text class="pd-tab-index">03</text>
					<text class="pd-tab-name">Mermaid 工坊</text>
					<text class="pd-tab-count">{{ mermaidLineCount }}</text>
				</button>
			</view>

			<!-- 01 待办清单 -->
			<view v-if="activeTab === 'todo'" class="pd-workspace pd-workspace-todo" role="tabpanel" aria-label="待办清单">
				<view class="pd-card pd-todo-card">
					<view class="pd-card-head">
						<view>
							<text class="eyebrow">TODO LIST</text>
							<text class="pd-card-title">待办清单</text>
						</view>
						<text class="pd-card-meta">{{ summary.active }} 项待完成 / 共 {{ summary.total }} 项</text>
					</view>

					<view class="pd-addbar">
						<input
							v-model="newText"
							class="pd-input pd-add-input"
							:maxlength="MAX_TODO_TEXT"
							placeholder="添加一条待办，例如：梳理需求并确定优先级"
							placeholder-class="pd-placeholder"
							confirm-type="done"
							@confirm="handleAddTodo"
						/>
						<view class="pd-priority-picker" role="group" aria-label="新待办优先级">
							<button
								v-for="item in PRIORITIES"
								:key="item.id"
								type="button"
								class="pd-priority-option"
								:class="['is-' + item.id.toLowerCase(), { 'is-active': newPriority === item.id }]"
								:title="item.hint"
								:aria-pressed="String(newPriority === item.id)"
								@click="newPriority = item.id"
							>{{ item.id }} {{ item.name }}</button>
						</view>
						<button type="button" class="pd-btn pd-btn-primary" @click="handleAddTodo">＋ 添加待办</button>
					</view>

					<view class="pd-filter-row">
						<view class="pd-filters" role="tablist" aria-label="筛选待办">
							<button
								v-for="item in filterTabs"
								:key="item.id"
								type="button"
								class="pd-filter"
								:class="{ 'is-active': filter === item.id }"
								:aria-pressed="String(filter === item.id)"
								@click="filter = item.id"
							>{{ item.name }} · {{ item.count }}</button>
						</view>
						<text class="pd-filter-hint">点击优先级徽标可在 P0–P4 五档中切换</text>
					</view>

					<view v-if="filteredTodos.length" class="pd-todo-list">
						<view
							v-for="item in filteredTodos"
							:key="item.id"
							class="pd-todo-item"
							:class="{ 'is-done': item.done }"
						>
							<button
								type="button"
								class="pd-check"
								:class="{ 'is-checked': item.done }"
								:aria-label="item.done ? '标记为未完成：' + item.text : '标记为已完成：' + item.text"
								:aria-pressed="String(item.done)"
								@click="onToggleTodo(item.id)"
							>
								<text v-if="item.done" class="pd-check-mark">✓</text>
							</button>

							<view v-if="editingId === item.id" class="pd-edit-panel">
								<input v-model="editingText" class="pd-input" :maxlength="MAX_TODO_TEXT" placeholder="修改待办内容" @confirm="saveEdit" />
								<view class="pd-priority-picker" role="group" aria-label="待办优先级"><button v-for="level in PRIORITIES" :key="level.id" class="pd-priority-option" :class="['is-'+level.id.toLowerCase(),{'is-active':editingPriority===level.id}]" @click="editingPriority=level.id">{{ level.id }} {{ level.name }}</button></view>
								<view class="pd-task-dates"><view><text class="pd-label">开始时间（选填）</text><todo-date-input v-model="editingStart" label="任务开始时间" /></view><view><text class="pd-label">完成时间（选填）</text><todo-date-input v-model="editingEnd" label="任务完成时间" /></view></view>
								<view class="pd-task-colors"><text class="pd-label">待办颜色</text><button class="pd-mini-btn" @click="editingColor=''">自动</button><button v-for="color in todoColors" :key="color" class="pd-color-dot" :style="{background:color}" :aria-label="'颜色 '+color" :aria-pressed="String(editingColor===color)" :class="{'is-selected':editingColor===color}" @click="editingColor=color"></button><input v-model="editingColor" class="pd-input pd-color-value" placeholder="#RRGGBB（可留空）" maxlength="7" /></view>
								<view class="pd-edit-actions"><button class="pd-mini-btn pd-mini-primary" @click="saveEdit">保存</button><button class="pd-mini-btn" @click="cancelEdit">取消</button></view>
							</view>

							<template v-else>
								<view class="pd-todo-main" @click="onToggleTodo(item.id)">
									<text class="pd-todo-text" :class="{ 'is-done': item.done }">{{ item.text }}</text>
									<view class="pd-todo-meta">
										<button
											type="button"
											class="pd-badge"
											:class="'is-' + item.priority.toLowerCase()"
											:title="'优先级 ' + item.priority + ' ' + priorityInfo(item.priority).name + '，点击切换'"
											:aria-label="'优先级 ' + item.priority + ' ' + priorityInfo(item.priority).name + '，点击切换'"
											@click.stop="onCyclePriority(item.id)"
										>{{ item.priority }} {{ priorityInfo(item.priority).name }}</button>
										<text class="pd-todo-stage">{{ stageName(item.text) }}</text>
										<text class="pd-todo-status">{{ item.done ? '已完成' : '待实现' }}</text>
<view class="pd-todo-date-tags"><text v-if="item.startAt">开始 {{ formatTodoDate(item.startAt) }}</text><text v-if="item.completedAt">完成 {{ formatTodoDate(item.completedAt) }}</text><text v-if="!item.startAt && !item.completedAt" class="pd-created-tag">创建 {{ formatTodoDate(item.createdAt) }}</text></view>
									</view>
								</view>

								<view class="pd-todo-actions">
									<button type="button" class="pd-mini-btn" @click="startEdit(item)">编辑</button>
									<button type="button" class="pd-mini-btn pd-mini-danger" @click="removeItem(item.id)">删除</button>
								</view>
							</template>
						</view>
					</view>

					<view v-else class="pd-empty">
						<text class="pd-empty-title">{{ emptyTitle }}</text>
						<text class="pd-empty-sub">{{ emptySub }}</text>
						<button v-if="summary.total === 0" type="button" class="pd-btn pd-btn-ghost" @click="loadSamples">载入示例任务</button>
						<button v-else type="button" class="pd-btn pd-btn-ghost" @click="filter = 'all'">查看全部待办</button>
					</view>

					<view class="pd-todo-foot">
						<text class="pd-foot-text">剩余 {{ summary.active }} 项 · 已完成 {{ summary.done }} 项</text>
						<view class="pd-foot-actions">
							<button type="button" class="pd-mini-btn" @click="loadSamples">载入示例</button>
							<button type="button" class="pd-mini-btn" :class="{ 'is-disabled': summary.done === 0 }" @click="clearCompleted">清除已完成</button>
							<button type="button" class="pd-mini-btn pd-mini-danger" :class="{ 'is-disabled': summary.total === 0 }" @click="confirmClearAll">清空清单</button>
						</view>
					</view>
				</view>

				<view class="pd-side">
					<view class="pd-card pd-overview-card">
						<text class="eyebrow">PROGRESS</text>
						<view class="pd-big-percent">{{ summary.percent }}<text class="pd-big-unit">%</text></view>
						<view class="pd-progress pd-progress-lg">
							<view class="pd-progress-fill" :style="{ width: summary.percent + '%' }"></view>
						</view>
						<text class="pd-overview-text">已完成 {{ summary.done }} / {{ summary.total }} 项，仍有 {{ summary.active }} 项待实现。</text>

						<view v-if="prdOrder.length" class="pd-order-preview">
							<text class="pd-order-title">当前实现顺序</text>
							<view v-for="row in prdOrder.slice(0, 5)" :key="row.id" class="pd-order-row">
								<text class="pd-order-no">{{ pad(row.index) }}</text>
								<text class="pd-order-priority" :class="'is-' + row.priority.toLowerCase()">{{ row.priority }}</text>
								<text class="pd-order-text">{{ row.text }}</text>
							</view>
							<text v-if="prdOrder.length > 5" class="pd-order-more">还有 {{ prdOrder.length - 5 }} 项，生成 PRD 查看完整顺序</text>
						</view>
					</view>

					<view class="pd-card pd-flow-card">
						<text class="eyebrow">NEXT STEP</text>
						<text class="pd-card-title">从这张清单出发</text>
						<text class="pd-card-desc">待办会按「P0 → P1 → P2」与实现阶段自动排序，生成包含需求表、实现顺序和验收清单的 PRD。</text>
						<view class="pd-flow-actions">
							<button type="button" class="pd-btn pd-btn-primary" @click="activeTab = 'prd'">生成 PRD →</button>
							<button type="button" class="pd-btn pd-btn-ghost" @click="generateFromTodosToMermaid">生成 Mermaid 路线图 →</button>
						</view>
					</view>
				</view>
			</view>

			<!-- 02 转 PRD -->
			<view v-if="activeTab === 'prd'" class="pd-workspace pd-workspace-prd" role="tabpanel" aria-label="转 PRD">
				<view class="pd-card pd-prd-config">
					<view class="pd-card-head">
						<view>
							<text class="eyebrow">PRD BUILDER</text>
							<text class="pd-card-title">转 PRD 设置</text>
						</view>
						<text class="pd-card-meta">{{ prdOrder.length }} 项需求</text>
					</view>

					<view class="pd-field">
						<text class="pd-label">PRD 标题</text>
						<input
							v-model="prdTitle"
							class="pd-input"
							:maxlength="120"
							placeholder="PRdone 产品需求文档"
							placeholder-class="pd-placeholder"
							@input="persistPrdMeta"
						/>
					</view>

					<view class="pd-options">
						<view
							class="pd-option"
							role="switch"
							:aria-checked="String(prdOptions.includeMermaid)"
							tabindex="0"
							@click="toggleOption('includeMermaid')"
							@keydown.enter.prevent="toggleOption('includeMermaid')"
							@keydown.space.prevent="toggleOption('includeMermaid')"
						>
							<view class="pd-switch" :class="{ 'is-on': prdOptions.includeMermaid }"><view class="pd-switch-dot"></view></view>
							<view class="pd-option-copy">
								<text class="pd-option-title">附带 Mermaid 实施路线图</text>
								<text class="pd-option-desc">在 PRD 末尾写入 flowchart，可继续在 Mermaid 工坊编辑并导出 PNG。</text>
							</view>
						</view>

						<view
							class="pd-option"
							role="switch"
							:aria-checked="String(prdOptions.pendingOnly)"
							tabindex="0"
							@click="toggleOption('pendingOnly')"
							@keydown.enter.prevent="toggleOption('pendingOnly')"
							@keydown.space.prevent="toggleOption('pendingOnly')"
						>
							<view class="pd-switch" :class="{ 'is-on': prdOptions.pendingOnly }"><view class="pd-switch-dot"></view></view>
							<view class="pd-option-copy">
								<text class="pd-option-title">只包含未完成项</text>
								<text class="pd-option-desc">适合作为下一轮迭代计划；关闭后会把已完成项也列为验收记录。</text>
							</view>
						</view>
					</view>

					<view class="pd-rule-box">
						<text class="pd-rule-title">自动排序规则</text>
						<text class="pd-rule-text">1. 优先级：P0 紧急 → P1 重要 → P2 普通</text>
						<text class="pd-rule-text">2. 同优先级按实现阶段：需求设计 → 开发实现 → 测试验证 → 文档发布</text>
						<text class="pd-rule-text">3. 仍然相同则保持待办清单中的原始顺序</text>
					</view>

					<view class="pd-prd-actions">
						<button type="button" class="pd-btn pd-btn-primary" @click="copyPrd">复制 PRD Markdown</button>
						<button type="button" class="pd-btn pd-btn-ghost" @click="copyPrdTitle">复制标题</button>
						<button type="button" class="pd-btn pd-btn-ghost" @click="downloadPrd">下载 .md</button>
						<button type="button" class="pd-btn pd-btn-primary" :disabled="savingNote" @click="savePrdNote">{{ savingNote ? '保存中…' : '存为私有笔记' }}</button>
						<button type="button" class="pd-btn pd-btn-ghost" @click="openPrdInMermaid">在 Mermaid 中编辑 / 导出 PNG →</button>
					</view>

					<view v-if="!summary.total" class="pd-inline-note">
						<text class="pd-inline-note-text">当前还没有待办，生成的内容为空文档。</text>
						<button type="button" class="pd-mini-btn pd-mini-primary" @click="activeTab = 'todo'">去添加待办</button>
					</view>
				</view>

				<view class="pd-card pd-prd-preview-card">
					<view class="pd-card-head">
						<view>
							<text class="eyebrow">PREVIEW</text>
							<text class="pd-card-title">PRD 预览</text>
						</view>
						<text class="pd-card-meta">Markdown · {{ prdMarkdown.length }} 字符</text>
					</view>
					<view class="pd-prd-scroll">
						<view class="pd-prd-output">
							<text class="pd-prd-text" selectable>{{ prdMarkdown }}</text>
						</view>
					</view>
				</view>
			</view>

			<!-- 03 Mermaid 工坊 -->
			<view v-if="activeTab === 'mermaid'" role="tabpanel" aria-label="Mermaid 工坊">
				<view class="pd-card pd-mermaid-toolbar"><view class="pd-route-sort"><text class="pd-label">待办生成顺序</text><view class="pd-priority-picker"><button class="pd-priority-option" :class="{'is-active':prdOptions.sortBy==='priority'}" @click="changeRouteSort('priority')">按重要程度</button><button class="pd-priority-option" :class="{'is-active':prdOptions.sortBy==='time'}" @click="changeRouteSort('time')">按时间</button></view></view>
					<view class="pd-toolbar-row">
						<view class="pd-template-group">
							<text class="pd-label pd-label-inline">模板</text>
							<button
								v-for="tpl in templateList"
								:key="tpl.id"
								type="button"
								class="pd-chip"
								@click="applyTemplate(tpl)"
							>{{ tpl.name }}</button>
						</view>
						<view class="pd-toolbar-actions">
							<button type="button" class="pd-mini-btn" @click="generateFromTodosToMermaid">从待办生成</button>
							<button type="button" class="pd-mini-btn" @click="copyMermaid">复制代码</button>
							<button type="button" class="pd-mini-btn" @click="copyPrd">复制 PRD</button>
							<button type="button" class="pd-mini-btn" @click="exportSvg">导出 SVG</button>
							<button
								type="button"
								class="pd-btn pd-btn-primary pd-btn-compact"
								:class="{ 'is-disabled': exportingPng }"
								@click="exportPng"
							>{{ exportingPng ? '导出中…' : '导出 PNG（2×）' }}</button>
						</view>
					</view>
					<view class="pd-toolbar-row pd-toolbar-row-sub">
						<view class="pd-bg-group">
							<text class="pd-label pd-label-inline">PNG 背景</text>
							<button
								v-for="bg in backgroundOptions"
								:key="bg.id"
								type="button"
								class="pd-chip"
								:class="{ 'is-active': pngBackground === bg.id }"
								:aria-pressed="String(pngBackground === bg.id)"
								@click="pngBackground = bg.id"
							>{{ bg.name }}</button>
						</view>
						<text class="pd-toolbar-hint">语法高亮实时跟随输入；预览由本地 Mermaid 渲染，无需联网。</text>
					</view>
				</view>

				<view class="pd-workspace-mermaid-grid">
					<view class="pd-card pd-editor-card">
						<view class="pd-card-head">
							<view>
								<text class="eyebrow">MERMAID SOURCE</text>
								<text class="pd-card-title">Mermaid 代码</text>
							</view>
							<text class="pd-card-meta">{{ mermaidLineCount }} 行 · 语法高亮</text>
						</view>

						<mermaid-editor :model-value="mermaidCode" @update:model-value="onMermaidInput" />
						<text class="pd-editor-hint">支持 flowchart / sequenceDiagram / gantt / pie / classDiagram / stateDiagram 等常用图表；输入后自动重新渲染。</text>
					</view>

					<view class="pd-card pd-preview-card">
						<view class="pd-card-head">
							<view>
								<text class="eyebrow">LIVE PREVIEW</text>
								<text class="pd-card-title">实时预览</text>
							</view>
							<text class="pd-card-meta" :class="{ 'is-error': renderStatus === 'error' }">{{ renderStatusText }}</text>
						</view>

						<view class="pd-preview-canvas">
							<view v-if="renderError" class="pd-preview-error">
								<text class="pd-preview-error-title">Mermaid 语法有误</text>
								<text class="pd-preview-error-text" selectable>{{ renderError }}</text>
								<text class="pd-preview-error-hint">检查箭头、括号与 subgraph / end 是否成对，修改后会自动重试。</text>
							</view>
							<template v-else-if="previewSvg">
								<!-- #ifdef H5 -->
								<diagram-viewport :svg="previewSvg" />
								<!-- #endif -->
								<!-- #ifndef H5 -->
								<view class="pd-preview-svg"><rich-text :nodes="previewSvg"></rich-text></view>
								<!-- #endif -->
							</template>
							<text v-else class="pd-preview-state">{{ renderStatus === 'loading' ? '正在渲染…' : '输入 Mermaid 代码后在这里实时预览' }}</text>
						</view>
					</view>
				</view>
			</view>
		</view>

		<app-footer />

		<view v-if="notice" class="pd-toast" role="status" aria-live="polite">
			<text class="pd-toast-text">{{ notice }}</text>
		</view>
	</view>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import AppHeader from '../../components/app-header/app-header.vue'
import AppFooter from '../../components/app-footer/app-footer.vue'
import { isDark } from '../../src/theme.js'
import { paletteClass } from '../../src/core/palette.js'
import { user, ensureUserLoaded } from '../../src/core/userStore.js'
import { ensureNotesLoaded, saveNote, createNoteId } from '../../src/core/notesStore.js'
import {
	MAX_TODO_TEXT,
	setWorkspaceScope,
	MERMAID_STORAGE_KEY,
	PRD_STORAGE_KEY,
	PRIORITIES,
	addTodo,
	clearDone,
	createSampleTodos,
	cycleTodoPriority,
	priorityInfo,
	readStorageJson,
	readTodosFromStorage,
	removeTodo,
	saveTodosToStorage,
	summarizeTodos,
	toggleTodo,
	updateTodoDetails,
	writeStorageJson
} from '../common/todoStore.js'
import {
	DEFAULT_PRD_TITLE,
	buildPrdMarkdown,
	classifyStage,
	describeOrder,
	suggestPrdFilename,
	todoToMermaid
} from '../common/prd.js'
import MermaidEditor from './mermaid-editor.vue'
import DiagramViewport from '../../components/diagram-viewport/diagram-viewport.vue'
import TodoDateInput from './todo-date-input.vue'
import { formatTodoDate, parseTodoDate } from '../common/todoDetails.js'
import { MERMAID_TEMPLATES } from '../common/mermaidTemplates.js'
import {
	copyText,
	downloadBlob,
	downloadText,
	readMermaidTheme,
	renderMermaidSvg,
	svgToPngBlob
} from '../common/mermaidRender.js'

const pageEl = ref(null)
const savingNote = ref(false)
async function savePrdNote() {
	if (savingNote.value) return
	savingNote.value = true
	const ownerId = user.cloud && user.id ? user.id : 'local'
	const document = { id: createNoteId(), title: prdTitle.value || DEFAULT_PRD_TITLE, content: prdMarkdown.value, category: 'PRdone Flow', tags: ['PRD'], published: false, ownerId, author: user.name || '本机用户', cards: [], attachments: [] }
	try {
		await ensureNotesLoaded()
		if (ownerId !== (user.cloud && user.id ? user.id : 'local')) throw new Error('账号已切换，请重新保存')
		const saved = await saveNote(document)
		if (!saved) throw new Error('笔记未保存，请重试')
		notify(user.cloud ? '已保存私有笔记，后台继续同步' : '已保存到本机笔记仓库')
	} catch (error) { notify(error.message || '保存失败') }
	finally { savingNote.value = false }
}
const templateList = MERMAID_TEMPLATES

const backgroundOptions = [
	{ id: 'theme', name: '跟随主题' },
	{ id: 'white', name: '白色' },
	{ id: 'transparent', name: '透明' }
]

const filterTabs = computed(() => [
	{ id: 'all', name: '全部', count: summary.value.total },
	{ id: 'active', name: '进行中', count: summary.value.active },
	{ id: 'done', name: '已完成', count: summary.value.done }
])

/* ---------------- 通用提示 ---------------- */
const notice = ref('')
let noticeTimer = null

function notify(message, duration = 2600) {
	notice.value = String(message || '')
	if (noticeTimer) clearTimeout(noticeTimer)
	noticeTimer = setTimeout(() => {
		notice.value = ''
		noticeTimer = null
	}, duration)
}

/* ---------------- 待办清单 ---------------- */
const activeTab = ref('todo')
const todos = ref([])
const filter = ref('all')
const newText = ref('')
const newPriority = ref('P2')
const editingId = ref('')
const editingText = ref('')
const editingPriority=ref('P2'),editingStart=ref(''),editingEnd=ref(''),editingColor=ref('')
const todoColors=['#b72f50','#b05b10','#19845f','#167dc0','#6846c7','#a33d9d','#117e87','#6b7280']

const summary = computed(() => summarizeTodos(todos.value))

const filteredTodos = computed(() => {
	if (filter.value === 'active') return todos.value.filter(item => !item.done)
	if (filter.value === 'done') return todos.value.filter(item => item.done)
	return todos.value
})

const emptyTitle = computed(() => {
	if (!summary.value.total) return '还没有待办'
	if (filter.value === 'active') return '没有进行中的待办'
	if (filter.value === 'done') return '还没有已完成的待办'
	return '这里暂时没有待办'
})

const emptySub = computed(() => {
	if (!summary.value.total) return '添加第一条待办，或先载入示例任务体验 PRD 生成。'
	if (filter.value === 'active') return '所有待办都已完成，可以去「转 PRD」生成文档归档了。'
	if (filter.value === 'done') return '完成任意一条待办后会显示在这里。'
	return '切换筛选条件看看其他待办。'
})

function persistTodos() {
	if (!saveTodosToStorage(todos.value)) notify('本地保存失败，请检查浏览器存储空间')
}

function handleAddTodo() {
	const result = addTodo(todos.value, newText.value, { priority: newPriority.value })
	if (result.error) {
		notify(result.error)
		return
	}
	todos.value = result.todos
	newText.value = ''
	persistTodos()
	notify('已添加待办')
}

function onToggleTodo(id) {
	const result = toggleTodo(todos.value, id)
	if (!result.changed) return
	todos.value = result.todos
	persistTodos()
}

function onCyclePriority(id) {
	todos.value = cycleTodoPriority(todos.value, id)
	persistTodos()
}

function startEdit(item) {
	editingId.value = item.id
	editingText.value = item.text
	editingPriority.value=item.priority;editingStart.value=formatTodoDate(item.startAt,true);editingEnd.value=formatTodoDate(item.completedAt,true);editingColor.value=item.color||''
}

function cancelEdit() {
	editingId.value = ''
	editingText.value = ''
}

function saveEdit() {
	const start=parseTodoDate(editingStart.value),end=parseTodoDate(editingEnd.value)
	if(!start.ok||!end.ok){notify(start.error||end.error);return}
	const result = updateTodoDetails(todos.value, editingId.value, {text:editingText.value,priority:editingPriority.value,startAt:start.value,completedAt:end.value,color:editingColor.value})
	if (result.error) {
		notify(result.error)
		return
	}
	if (result.changed) {
		todos.value = result.todos
		persistTodos()
		notify('已更新待办')
	}
	cancelEdit()
}

function removeItem(id) {
	const result = removeTodo(todos.value, id)
	if (result.changed) {
		todos.value = result.todos
		persistTodos()
		notify('已删除待办')
	}
	if (editingId.value === id) cancelEdit()
}

function clearCompleted() {
	if (!summary.value.done) {
		notify('没有已完成的待办')
		return
	}
	uni.showModal({
		title: '清除已完成',
		content: `将移除 ${summary.value.done} 条已完成待办`,
		success: res => {
			if (!res.confirm) return
			const result = clearDone(todos.value)
			todos.value = result.todos
			persistTodos()
			notify(`已清除 ${result.removed} 条已完成待办`)
		}
	})
}

function confirmClearAll() {
	if (!summary.value.total) {
		notify('待办清单已经是空的')
		return
	}
	uni.showModal({
		title: '清空待办清单',
		content: `将删除全部 ${summary.value.total} 条待办，此操作不可撤销。`,
		success: res => {
			if (!res.confirm) return
			todos.value = []
			cancelEdit()
			persistTodos()
			notify('待办清单已清空')
		}
	})
}

function loadSamples() {
	if (todos.value.length) {
		uni.showModal({ title: '载入示例', content: '这会替换当前工作区的待办，是否继续？', success: result => { if (result.confirm) installSamples() } })
		return
	}
	installSamples()
}
function installSamples() {
	todos.value = createSampleTodos()
	cancelEdit()
	filter.value = 'all'
	persistTodos()
	notify('已载入示例待办')
}

function stageName(text) {
	return classifyStage(text).label
}

function pad(value) {
	return value < 10 ? '0' + value : String(value)
}

/* ---------------- 转 PRD ---------------- */
const prdTitle = ref(DEFAULT_PRD_TITLE)
const prdOptions = reactive({ includeMermaid: true, pendingOnly: false, sortBy: 'priority' })

const prdOrderedSource = computed(() =>
	prdOptions.pendingOnly ? todos.value.filter(item => !item.done) : todos.value
)
const prdOrder = computed(() => describeOrder(prdOrderedSource.value, {sortBy:prdOptions.sortBy}))
const prdMermaid = computed(() => todoToMermaid(todos.value, { pendingOnly: prdOptions.pendingOnly, sortBy: prdOptions.sortBy }))
const prdMarkdown = computed(() =>
	buildPrdMarkdown({
		title: prdTitle.value,
		todos: todos.value,
		mermaid: prdMermaid.value,
		options: { includeMermaid: prdOptions.includeMermaid, pendingOnly: prdOptions.pendingOnly, sortBy: prdOptions.sortBy }
	})
)

function persistPrdMeta() {
	writeStorageJson(PRD_STORAGE_KEY, {
		title: prdTitle.value,
		options: {
			includeMermaid: prdOptions.includeMermaid,
			pendingOnly: prdOptions.pendingOnly,
			sortBy: prdOptions.sortBy
		}
	})
}

function toggleOption(key) {
	prdOptions[key] = !prdOptions[key]
	persistPrdMeta()
}

async function copyPrd() {
	const ok = await copyText(prdMarkdown.value)
	notify(ok ? '已复制 PRD Markdown' : '复制失败，请手动选择文本复制')
}

async function copyPrdTitle() {
	const ok = await copyText(prdTitle.value || DEFAULT_PRD_TITLE)
	notify(ok ? '已复制 PRD 标题' : '复制失败，请手动复制标题')
}

function downloadPrd() {
	try { downloadText(prdMarkdown.value, suggestPrdFilename(prdTitle.value)); notify('已下载 PRD Markdown 文件') }
	catch (error) { notify(error.message || '此平台请使用复制或存为笔记') }
}

function openPrdInMermaid() {
	mermaidCode.value = prdMermaid.value
	persistMermaid()
	activeTab.value = 'mermaid'
	notify('已把当前实施路线图载入 Mermaid 工坊')
}

/* ---------------- Mermaid 工坊 ---------------- */
const mermaidCode = ref(MERMAID_TEMPLATES[0].code)
const previewSvg = ref('')
const renderError = ref('')
const renderStatus = ref('idle')
const exportingPng = ref(false)
const pngBackground = ref('theme')

let renderTimer = null
let renderToken = 0
let previewDirty = false

const mermaidLineCount = computed(() => mermaidCode.value.split('\n').length)

const renderStatusText = computed(() => {
	if (renderStatus.value === 'loading') return '渲染中…'
	if (renderStatus.value === 'error') return '语法错误'
	if (renderStatus.value === 'done') return '已渲染'
	return '等待渲染'
})

function persistMermaid() {
	writeStorageJson(MERMAID_STORAGE_KEY, mermaidCode.value)
}

function pageElement() {
	const value = pageEl.value
	return (value && value.$el) || value || null
}

function scheduleRender(immediate = false) {
	if (renderTimer) clearTimeout(renderTimer)
	if (!String(mermaidCode.value).trim()) {
		renderToken += 1
		previewSvg.value = ''
		renderError.value = ''
		renderStatus.value = 'idle'
		return
	}
	renderStatus.value = 'loading'
	renderTimer = setTimeout(() => {
		renderTimer = null
		runRender()
	}, immediate ? 0 : 320)
}

async function runRender() {
	const token = (renderToken += 1)
	const code = mermaidCode.value
	try {
		await nextTick()
		const colors = readMermaidTheme(pageElement())
		const result = await renderMermaidSvg(code, { colors })
		if (token !== renderToken) return
		previewSvg.value = result.svg
		renderError.value = ''
		renderStatus.value = 'done'
	} catch (error) {
		if (token !== renderToken) return
		previewSvg.value = ''
		renderError.value = (error && error.message) || 'Mermaid 渲染失败'
		renderStatus.value = 'error'
	}
}

function onMermaidInput(event) {
	const detailValue = typeof event === 'string' ? event : event && event.detail ? event.detail.value : undefined
	const targetValue = event && event.target ? event.target.value : undefined
	mermaidCode.value = detailValue !== undefined ? detailValue : (targetValue || '')
	persistMermaid()
	scheduleRender()
}

function applyTemplate(template) {
	mermaidCode.value = template.code
	persistMermaid()
	scheduleRender(true)
	notify(`已载入「${template.name}」模板`)
}

function changeRouteSort(mode) { prdOptions.sortBy=mode;persistPrdMeta();generateFromTodosToMermaid() }
function generateFromTodosToMermaid() {
	mermaidCode.value = todoToMermaid(todos.value, { pendingOnly: prdOptions.pendingOnly, sortBy: prdOptions.sortBy })
	persistMermaid()
	activeTab.value = 'mermaid'
	scheduleRender(true)
	notify('已按当前待办生成实施路线图')
}

async function copyMermaid() {
	const ok = await copyText(mermaidCode.value)
	notify(ok ? '已复制 Mermaid 代码' : '复制失败，请手动选择代码复制')
}

function fileStamp() {
	const date = new Date()
	const two = value => String(value).padStart(2, '0')
	return `${date.getFullYear()}${two(date.getMonth() + 1)}${two(date.getDate())}-${two(date.getHours())}${two(date.getMinutes())}`
}

function exportSvg() {
	if (!previewSvg.value || renderError.value) {
		notify('请先等待流程图正确渲染')
		return
	}
	downloadBlob(
		new Blob([previewSvg.value], { type: 'image/svg+xml;charset=utf-8' }),
		`prdone-mermaid-${fileStamp()}.svg`
	)
	notify('已导出 SVG')
}

async function exportPng() {
	if (exportingPng.value) return
	exportingPng.value = true
	try {
		if (renderTimer) {
			clearTimeout(renderTimer)
			renderTimer = null
		}
		await nextTick()
		const colors = readMermaidTheme(pageElement())
		const result = await renderMermaidSvg(mermaidCode.value, { colors })
		renderToken += 1
		previewSvg.value = result.svg
		renderError.value = ''
		renderStatus.value = 'done'

		const background =
			pngBackground.value === 'transparent'
				? null
				: pngBackground.value === 'white'
					? '#ffffff'
					: colors.paper
		const png = await svgToPngBlob(result.svg, { scale: 2, background })
		downloadBlob(png.blob, `prdone-mermaid-${fileStamp()}.png`)
		notify(`已导出 PNG（${png.width}×${png.height}）`)
	} catch (error) {
		notify((error && error.message) || '导出 PNG 失败')
	} finally {
		exportingPng.value = false
	}
}

/* ---------------- 生命周期与主题联动 ---------------- */
function loadInitialState() {
	setWorkspaceScope(user.cloud ? user.id : '')
	prdTitle.value = DEFAULT_PRD_TITLE
	prdOptions.includeMermaid = true; prdOptions.pendingOnly = false; prdOptions.sortBy = 'priority'
	cancelEdit()
	const loadedTodos = readTodosFromStorage()
	if (loadedTodos.stored) {
		todos.value = loadedTodos.todos
	} else {
		todos.value = createSampleTodos()
		saveTodosToStorage(todos.value)
	}

	const prdMeta = readStorageJson(PRD_STORAGE_KEY, null)
	if (prdMeta && typeof prdMeta === 'object') {
		if (typeof prdMeta.title === 'string' && prdMeta.title.trim()) prdTitle.value = prdMeta.title.slice(0, 120)
		if (prdMeta.options && typeof prdMeta.options === 'object') {
			if (typeof prdMeta.options.includeMermaid === 'boolean') prdOptions.includeMermaid = prdMeta.options.includeMermaid
			if (typeof prdMeta.options.pendingOnly === 'boolean') prdOptions.pendingOnly = prdMeta.options.pendingOnly
			if (['time','priority'].includes(prdMeta.options.sortBy)) prdOptions.sortBy = prdMeta.options.sortBy
		}
	}

	const savedMermaid = readStorageJson(MERMAID_STORAGE_KEY, null)
	if (typeof savedMermaid === 'string' && savedMermaid.trim()) {
		mermaidCode.value = savedMermaid
	} else {
		mermaidCode.value = todoToMermaid(todos.value, { pendingOnly: prdOptions.pendingOnly, sortBy: prdOptions.sortBy })
	}
}

watch([isDark, paletteClass], () => {
	if (activeTab.value === 'mermaid') scheduleRender(true)
	else previewDirty = true
})

watch(activeTab, tab => {
	if (tab !== 'mermaid') return
	previewDirty = false
	scheduleRender(true)
})

onMounted(() => {
	ensureUserLoaded()
	loadInitialState()
	if (activeTab.value === 'mermaid') scheduleRender(true)
})
watch(() => user.cloud ? user.id : '', () => { loadInitialState(); renderToken += 1; previewSvg.value = ''; if (activeTab.value === 'mermaid') scheduleRender(true) })

onBeforeUnmount(() => {
	renderToken += 1
	if (renderTimer) clearTimeout(renderTimer)
	if (noticeTimer) clearTimeout(noticeTimer)
})
</script>

<style scoped>
.prdone-page {
	--pd-syn-keyword: var(--blue);
	--pd-syn-string: #198754;
	--pd-syn-label: #0d7a68;
	--pd-syn-arrow: #c2410c;
	--pd-syn-number: #b45309;
	--pd-syn-comment: var(--faint);
	--pd-syn-directive: #7c3aed;
	--pd-syn-shape: #0369a1;
	--pd-syn-punctuation: var(--muted);
	--pd-syn-diagram: var(--blue);
	padding-bottom: 72px;
}

.prdone-page.theme-dark {
	--pd-syn-string: #86efac;
	--pd-syn-label: #5eead4;
	--pd-syn-arrow: #fdba74;
	--pd-syn-number: #fcd34d;
	--pd-syn-directive: #d8b4fe;
	--pd-syn-shape: #93c5fd;
}

.pd-shell {
	padding-top: 28px;
}

/* ---------- 页首 ---------- */
.pd-hero {
	display: flex;
	flex-wrap: wrap;
	align-items: flex-end;
	justify-content: space-between;
	gap: 28px;
	padding: 10px 0 26px;
}

.pd-hero-copy {
	flex: 1 1 520px;
	min-width: 0;
	max-width: 720px;
}

.pd-title {
	display: block;
	margin-top: 14px;
	font-family: var(--font-display);
	font-size: clamp(30px, 4vw, 46px);
	font-weight: 600;
	line-height: 1.18;
	letter-spacing: -0.03em;
	color: var(--ink);
}

.pd-title-accent {
	color: var(--blue);
}

.pd-desc {
	display: block;
	max-width: 640px;
	margin-top: 16px;
	color: var(--muted);
	font-size: 14px;
	line-height: 1.85;
}

.pd-stats {
	display: grid;
	grid-template-columns: repeat(4, minmax(64px, 1fr));
	gap: 0 8px;
	align-self: flex-end;
	width: min(420px, 100%);
	padding: 16px 18px 14px;
	box-sizing: border-box;
	border: 1px solid var(--line);
	border-radius: var(--r-md);
	background: var(--card);
	box-shadow: var(--shadow-sm);
}

.pd-stat {
	display: flex;
	flex-direction: column;
	gap: 5px;
	min-width: 0;
}

.pd-stat-num {
	font-family: var(--font-display);
	font-size: 26px;
	font-weight: 600;
	line-height: 1;
	letter-spacing: -0.02em;
	color: var(--ink);
	font-variant-numeric: tabular-nums;
}

.pd-stat-label {
	font-family: var(--font-mono);
	font-size: 9px;
	letter-spacing: 0.1em;
	color: var(--faint);
	white-space: nowrap;
}

.pd-progress {
	grid-column: 1 / -1;
	height: 5px;
	margin-top: 14px;
	border-radius: 999px;
	background: var(--line);
	overflow: hidden;
}

.pd-progress-lg {
	grid-column: auto;
	height: 7px;
	margin-top: 16px;
}

.pd-progress-fill {
	height: 100%;
	border-radius: inherit;
	background: linear-gradient(90deg, var(--blue), var(--blue-bright));
	transition: width 0.35s cubic-bezier(0.22, 1, 0.36, 1);
}

/* ---------- 标签页 ---------- */
.pd-tabs {
	display: flex;
	flex-wrap: wrap;
	gap: 8px;
	margin: 6px 0 20px;
}

.pd-tab {
	appearance: none;
	display: inline-flex;
	align-items: center;
	gap: 10px;
	min-height: 44px;
	margin: 0;
	padding: 0 14px;
	border: 1px solid var(--line);
	border-radius: 999px;
	outline: 0;
	background: var(--card);
	color: var(--muted);
	cursor: pointer;
	transition: color 0.2s ease, border-color 0.2s ease, background 0.2s ease, box-shadow 0.2s ease;
}

.pd-tab::after {
	border: 0;
}

.pd-tab.is-active {
	color: var(--ink);
	border-color: var(--blue);
	background: var(--blue-wash);
	box-shadow: inset 0 0 0 1px var(--blue-line);
}

.pd-tab-index {
	font-family: var(--font-mono);
	font-size: 9px;
	letter-spacing: 0.08em;
	color: var(--faint);
}

.pd-tab.is-active .pd-tab-index {
	color: var(--blue);
}

.pd-tab-name {
	font-size: 14px;
	font-weight: 500;
}

.pd-tab-count {
	min-width: 22px;
	padding: 2px 7px;
	box-sizing: border-box;
	border-radius: 999px;
	background: var(--line);
	color: var(--muted);
	font-family: var(--font-mono);
	font-size: 10px;
	text-align: center;
}

.pd-tab.is-active .pd-tab-count {
	background: var(--blue);
	color: #fff;
}

/* ---------- 卡片与网格 ---------- */
.pd-workspace {
	display: grid;
	gap: 18px;
	align-items: start;
}

.pd-workspace-todo,
.pd-workspace-prd {
	grid-template-columns: minmax(0, 1.55fr) minmax(280px, 1fr);
}

.pd-side {
	display: flex;
	flex-direction: column;
	gap: 18px;
	min-width: 0;
}

.pd-card {
	min-width: 0;
	padding: 22px;
	box-sizing: border-box;
	border: 1px solid var(--line);
	border-radius: var(--r-md);
	background: var(--card);
	box-shadow: var(--shadow-sm);
}

.pd-card-head {
	display: flex;
	align-items: flex-end;
	justify-content: space-between;
	gap: 16px;
	margin-bottom: 16px;
}

.pd-card-title {
	display: block;
	margin-top: 6px;
	font-family: var(--font-display);
	font-size: 21px;
	font-weight: 600;
	line-height: 1.25;
	letter-spacing: -0.02em;
	color: var(--ink);
}

.pd-card-meta {
	flex-shrink: 0;
	font-family: var(--font-mono);
	font-size: 9px;
	letter-spacing: 0.08em;
	color: var(--faint);
	white-space: nowrap;
}

.pd-card-meta.is-error {
	color: var(--coral);
}

.pd-card-desc {
	display: block;
	margin-top: 10px;
	color: var(--muted);
	font-size: 12px;
	line-height: 1.75;
}

/* ---------- 表单与按钮 ---------- */
.pd-input {
	width: 100%;
	height: 44px;
	min-height: 44px;
	padding: 0 14px;
	box-sizing: border-box;
	border: 1px solid var(--line-strong);
	border-radius: var(--r-sm);
	outline: 0;
	background: var(--paper);
	color: var(--ink);
	font-family: inherit;
	font-size: 14px;
	line-height: 42px;
	transition: border-color 0.2s ease, box-shadow 0.2s ease;
}

.pd-input:focus-within,
.pd-input:focus {
	border-color: var(--blue);
	box-shadow: 0 0 0 3px var(--blue-wash);
}

.pd-input :deep(.uni-input-placeholder),
.pd-placeholder {
	color: var(--faint);
}

.pd-label {
	display: block;
	margin-bottom: 7px;
	font-family: var(--font-mono);
	font-size: 9px;
	letter-spacing: 0.12em;
	text-transform: uppercase;
	color: var(--faint);
}

.pd-label-inline {
	display: inline-block;
	margin: 0 2px 0 0;
}

.pd-btn {
	appearance: none;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	min-height: 42px;
	margin: 0;
	padding: 0 16px;
	box-sizing: border-box;
	border: 1px solid transparent;
	border-radius: var(--r-sm);
	outline: 0;
	font-family: inherit;
	font-size: 13px;
	font-weight: 500;
	line-height: 1.2;
	white-space: nowrap;
	cursor: pointer;
	transition: background 0.2s ease, border-color 0.2s ease, color 0.2s ease, transform 0.2s ease, box-shadow 0.2s ease;
}

.pd-btn::after {
	border: 0;
}

.pd-btn-primary {
	background: linear-gradient(180deg, var(--fill-top) 0%, var(--fill-bottom) 100%);
	color: var(--onfill);
	box-shadow:
		inset 0 1px 0 var(--btn-edge),
		0 1px 2px var(--shadow-color),
		0 10px 22px -14px var(--shadow-color);
}

.pd-btn-ghost {
	border-color: var(--line-strong);
	background: var(--paper);
	color: var(--ink);
}

.pd-btn-compact {
	min-height: 34px;
	padding: 0 13px;
	font-size: 12px;
}

.pd-btn.is-disabled {
	opacity: 0.55;
	pointer-events: none;
}

.pd-mini-btn {
	appearance: none;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	min-height: 30px;
	margin: 0;
	padding: 0 10px;
	box-sizing: border-box;
	border: 1px solid var(--line);
	border-radius: var(--r-sm);
	outline: 0;
	background: transparent;
	color: var(--muted);
	font-family: inherit;
	font-size: 12px;
	line-height: 1.2;
	white-space: nowrap;
	cursor: pointer;
	transition: color 0.2s ease, border-color 0.2s ease, background 0.2s ease;
}

.pd-mini-btn::after {
	border: 0;
}

.pd-mini-primary {
	border-color: var(--blue-line);
	background: var(--blue-wash);
	color: var(--blue);
}

.pd-mini-danger {
	color: var(--muted);
}

.pd-mini-btn.is-disabled {
	opacity: 0.42;
}

.pd-chip {
	appearance: none;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	min-height: 32px;
	margin: 0;
	padding: 0 12px;
	box-sizing: border-box;
	border: 1px solid var(--line);
	border-radius: 999px;
	outline: 0;
	background: transparent;
	color: var(--muted);
	font-family: inherit;
	font-size: 12px;
	line-height: 1.2;
	white-space: nowrap;
	cursor: pointer;
	transition: color 0.2s ease, border-color 0.2s ease, background 0.2s ease;
}

.pd-chip::after {
	border: 0;
}

.pd-chip.is-active {
	border-color: var(--blue-line);
	background: var(--blue-wash);
	color: var(--blue);
}

/* ---------- 待办清单 ---------- */
.pd-addbar {
	display: flex;
	flex-wrap: wrap;
	align-items: stretch;
	gap: 10px;
}

.pd-add-input {
	flex: 1 1 240px;
	width: auto;
	min-width: 0;
}

.pd-priority-picker {
	display: inline-flex;
	align-items: center;
	gap: 2px;
	padding: 3px;
	box-sizing: border-box;
	border: 1px solid var(--line);
	border-radius: var(--r-sm);
	background: var(--paper);
}

.pd-priority-option {
	appearance: none;
	min-height: 36px;
	margin: 0;
	padding: 0 9px;
	border: 0;
	border-radius: 3px;
	outline: 0;
	background: transparent;
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: 10px;
	white-space: nowrap;
	cursor: pointer;
	transition: color 0.2s ease, background 0.2s ease;
}

.pd-priority-option.is-active {
	background: var(--blue-wash);
	color: var(--blue);
}

.pd-priority-option.is-p0.is-active {
	background: color-mix(in srgb, var(--coral) 12%, transparent);
	color: var(--coral);
}

.pd-filter-row {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 10px;
	margin-top: 16px;
	padding-bottom: 12px;
	border-bottom: 1px solid var(--line);
}

.pd-filters {
	display: flex;
	flex-wrap: wrap;
	gap: 6px;
}

.pd-filter {
	appearance: none;
	min-height: 30px;
	margin: 0;
	padding: 0 10px;
	border: 1px solid transparent;
	border-radius: var(--r-sm);
	outline: 0;
	background: transparent;
	color: var(--muted);
	font-family: inherit;
	font-size: 12px;
	cursor: pointer;
	transition: color 0.2s ease, background 0.2s ease, border-color 0.2s ease;
}

.pd-filter.is-active {
	border-color: var(--line);
	background: var(--paper);
	color: var(--ink);
}

.pd-filter-hint {
	font-family: var(--font-mono);
	font-size: 9px;
	letter-spacing: 0.04em;
	color: var(--faint);
}

.pd-todo-list {
	display: flex;
	flex-direction: column;
	gap: 8px;
	margin-top: 14px;
}

.pd-todo-item {
	display: flex;
	align-items: flex-start;
	gap: 12px;
	padding: 12px;
	box-sizing: border-box;
	border: 1px solid var(--line);
	border-radius: var(--r-sm);
	background: var(--paper);
	transition: border-color 0.2s ease, background 0.2s ease;
}

.pd-todo-item.is-done {
	background: transparent;
}

.pd-check {
	appearance: none;
	flex: 0 0 22px;
	display: flex;
	align-items: center;
	justify-content: center;
	width: 22px;
	height: 22px;
	min-height: 22px;
	margin: 1px 0 0;
	padding: 0;
	border: 1.5px solid var(--line-strong);
	border-radius: 6px;
	outline: 0;
	background: transparent;
	color: #fff;
	line-height: 1;
	cursor: pointer;
	transition: background 0.2s ease, border-color 0.2s ease;
}

.pd-check::after {
	border: 0;
}

.pd-check.is-checked {
	border-color: var(--blue);
	background: var(--blue);
}

.pd-check-mark {
	font-size: 12px;
	line-height: 1;
	color: #fff;
}

.pd-todo-main {
	flex: 1;
	min-width: 0;
	cursor: pointer;
}

.pd-todo-text {
	display: block;
	font-size: 14px;
	line-height: 1.55;
	color: var(--ink);
	overflow-wrap: anywhere;
}

.pd-todo-text.is-done {
	color: var(--faint);
	text-decoration: line-through;
}

.pd-todo-meta {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px;
	margin-top: 7px;
}

.pd-badge {
	appearance: none;
	display: inline-flex;
	align-items: center;
	min-height: 22px;
	margin: 0;
	padding: 0 8px;
	border: 1px solid var(--line);
	border-radius: 999px;
	outline: 0;
	background: var(--paper);
	color: var(--muted);
	font-family: var(--font-mono);
	font-size: 9px;
	letter-spacing: 0.04em;
	line-height: 1;
	white-space: nowrap;
	cursor: pointer;
	transition: border-color 0.2s ease, background 0.2s ease;
}

.pd-badge::after {
	border: 0;
}

.pd-badge.is-p0 {
	border-color: color-mix(in srgb, var(--coral) 35%, transparent);
	background: color-mix(in srgb, var(--coral) 10%, transparent);
	color: var(--coral);
}

.pd-badge.is-p1 {
	border-color: var(--blue-line);
	background: var(--blue-wash);
	color: var(--blue);
}

.pd-badge.is-p2 {
	color: var(--muted);
}

.pd-todo-stage,
.pd-todo-status {
	font-family: var(--font-mono);
	font-size: 9px;
	letter-spacing: 0.05em;
	color: var(--faint);
	white-space: nowrap;
}

.pd-todo-actions {
	display: flex;
	flex-shrink: 0;
	gap: 6px;
}

.pd-edit-row {
	flex: 1;
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px;
	min-width: 0;
}

.pd-edit-input {
	flex: 1 1 180px;
	width: auto;
	height: 36px;
	min-height: 36px;
	line-height: 34px;
	font-size: 13px;
}

.pd-empty {
	display: flex;
	flex-direction: column;
	align-items: center;
	gap: 8px;
	margin-top: 14px;
	padding: 44px 16px;
	border: 1px dashed var(--line-strong);
	border-radius: var(--r-md);
	background: var(--paper);
	text-align: center;
}

.pd-empty-title {
	font-family: var(--font-display);
	font-size: 17px;
	font-weight: 600;
	color: var(--ink);
}

.pd-empty-sub {
	font-size: 12px;
	line-height: 1.7;
	color: var(--muted);
}

.pd-empty .pd-btn {
	margin-top: 8px;
}

.pd-todo-foot {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 10px;
	margin-top: 16px;
	padding-top: 14px;
	border-top: 1px solid var(--line);
}

.pd-foot-text {
	font-family: var(--font-mono);
	font-size: 9px;
	letter-spacing: 0.06em;
	color: var(--muted);
}

.pd-foot-actions {
	display: flex;
	flex-wrap: wrap;
	gap: 8px;
}

/* ---------- 侧栏卡片 ---------- */
.pd-big-percent {
	margin-top: 10px;
	font-family: var(--font-display);
	font-size: 54px;
	font-weight: 600;
	line-height: 1;
	letter-spacing: -0.04em;
	color: var(--ink);
}

.pd-big-unit {
	margin-left: 2px;
	font-size: 22px;
	color: var(--faint);
}

.pd-overview-text {
	display: block;
	margin-top: 12px;
	font-size: 12px;
	line-height: 1.7;
	color: var(--muted);
}

.pd-order-preview {
	margin-top: 16px;
	padding-top: 14px;
	border-top: 1px solid var(--line);
}

.pd-order-title {
	display: block;
	margin-bottom: 8px;
	font-family: var(--font-mono);
	font-size: 9px;
	letter-spacing: 0.1em;
	text-transform: uppercase;
	color: var(--faint);
}

.pd-order-row {
	display: flex;
	align-items: baseline;
	gap: 8px;
	padding: 6px 0;
	border-bottom: 1px solid var(--line);
}

.pd-order-row:last-of-type {
	border-bottom: 0;
}

.pd-order-no {
	flex-shrink: 0;
	font-family: var(--font-mono);
	font-size: 9px;
	color: var(--faint);
}

.pd-order-priority {
	flex-shrink: 0;
	font-family: var(--font-mono);
	font-size: 9px;
	color: var(--blue);
}

.pd-order-priority.is-p0 {
	color: var(--coral);
}

.pd-order-text {
	flex: 1;
	min-width: 0;
	overflow: hidden;
	white-space: nowrap;
	text-overflow: ellipsis;
	font-size: 12px;
	color: var(--ink-2);
}

.pd-order-more {
	display: block;
	margin-top: 8px;
	font-size: 11px;
	color: var(--faint);
}

.pd-flow-actions {
	display: flex;
	flex-wrap: wrap;
	gap: 10px;
	margin-top: 16px;
}

/* ---------- 转 PRD ---------- */
.pd-field {
	margin-bottom: 16px;
}

.pd-options {
	display: flex;
	flex-direction: column;
	gap: 10px;
}

.pd-option {
	display: flex;
	align-items: flex-start;
	gap: 12px;
	padding: 12px;
	box-sizing: border-box;
	border: 1px solid var(--line);
	border-radius: var(--r-sm);
	background: var(--paper);
	cursor: pointer;
	outline: 0;
}

.pd-option:focus-visible {
	border-color: var(--blue);
	box-shadow: 0 0 0 3px var(--blue-wash);
}

.pd-switch {
	position: relative;
	flex: 0 0 36px;
	width: 36px;
	height: 20px;
	margin-top: 1px;
	border-radius: 999px;
	background: var(--line-strong);
	transition: background 0.2s ease;
}

.pd-switch.is-on {
	background: var(--blue);
}

.pd-switch-dot {
	position: absolute;
	top: 2px;
	left: 2px;
	width: 16px;
	height: 16px;
	border-radius: 50%;
	background: #fff;
	box-shadow: 0 1px 2px rgba(0, 0, 0, 0.25);
	transition: transform 0.2s ease;
}

.pd-switch.is-on .pd-switch-dot {
	transform: translateX(16px);
}

.pd-option-copy {
	flex: 1;
	min-width: 0;
}

.pd-option-title {
	display: block;
	font-size: 13px;
	font-weight: 500;
	color: var(--ink);
}

.pd-option-desc {
	display: block;
	margin-top: 4px;
	font-size: 11px;
	line-height: 1.6;
	color: var(--muted);
}

.pd-rule-box {
	display: flex;
	flex-direction: column;
	gap: 4px;
	margin-top: 16px;
	padding: 12px 14px;
	border-left: 2px solid var(--blue);
	border-radius: 0 var(--r-sm) var(--r-sm) 0;
	background: var(--blue-wash);
}

.pd-rule-title {
	font-family: var(--font-mono);
	font-size: 9px;
	letter-spacing: 0.1em;
	color: var(--blue);
}

.pd-rule-text {
	font-size: 11.5px;
	line-height: 1.65;
	color: var(--ink-2);
}

.pd-prd-actions {
	display: flex;
	flex-wrap: wrap;
	gap: 10px;
	margin-top: 18px;
}

.pd-inline-note {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 10px;
	margin-top: 14px;
	padding: 10px 12px;
	border: 1px dashed var(--line-strong);
	border-radius: var(--r-sm);
}

.pd-inline-note-text {
	font-size: 12px;
	color: var(--muted);
}

.pd-prd-scroll {
	max-height: 660px;
	overflow-y: auto;
	border: 1px solid var(--line);
	border-radius: var(--r-sm);
	background: var(--paper);
}

.pd-prd-output {
	padding: 18px 18px 22px;
}

.pd-prd-text {
	display: block;
	white-space: pre-wrap;
	word-break: break-word;
	overflow-wrap: anywhere;
	font-family: var(--font-code);
	font-size: 12.5px;
	line-height: 1.75;
	color: var(--ink-2);
}

/* ---------- Mermaid 工坊 ---------- */
.pd-mermaid-toolbar {
	display: flex;
	flex-direction: column;
	gap: 12px;
	padding: 16px 20px;
}

.pd-toolbar-row {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
}

.pd-toolbar-row-sub {
	padding-top: 10px;
	border-top: 1px solid var(--line);
}

.pd-template-group,
.pd-toolbar-actions,
.pd-bg-group {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px;
}

.pd-toolbar-hint {
	font-size: 11px;
	line-height: 1.5;
	color: var(--faint);
}

.pd-workspace-mermaid-grid {
	display: grid;
	grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
	gap: 18px;
	align-items: start;
	margin-top: 18px;
}

.pd-editor-hint {
	display: block;
	margin-top: 12px;
	font-size: 11px;
	line-height: 1.65;
	color: var(--faint);
}

.pd-preview-canvas {
	display: flex;
	flex-direction: column;
	align-items: stretch;
	justify-content: flex-start;
	min-height: 360px;
	max-height: 640px;
	padding: 16px;
	box-sizing: border-box;
	overflow: auto;
	border: 1px solid var(--line);
	border-radius: var(--r-md);
	background: var(--paper);
}

.pd-preview-state {
	margin: auto;
	font-size: 13px;
	color: var(--faint);
}

.pd-preview-svg {
	display: flex;
	flex: 1 0 auto;
	align-items: center;
	justify-content: center;
	width: 100%;
	min-height: 326px;
}

.pd-preview-svg :deep(svg) {
	display: block;
	max-width: 100%;
	height: auto;
	margin: 0 auto;
}

.pd-preview-error {
	display: flex;
	flex-direction: column;
	gap: 8px;
	width: 100%;
	margin: auto 0;
	padding: 14px 16px;
	box-sizing: border-box;
	border: 1px solid color-mix(in srgb, var(--coral) 35%, transparent);
	border-radius: var(--r-sm);
	background: color-mix(in srgb, var(--coral) 8%, transparent);
	text-align: left;
}

.pd-preview-error-title {
	font-family: var(--font-display);
	font-size: 15px;
	font-weight: 600;
	color: var(--coral);
}

.pd-preview-error-text {
	font-family: var(--font-code);
	font-size: 12px;
	line-height: 1.65;
	color: var(--ink);
	overflow-wrap: anywhere;
}

.pd-preview-error-hint {
	font-size: 11px;
	line-height: 1.6;
	color: var(--muted);
}

/* ---------- 提示条 ---------- */
.pd-toast {
	position: fixed;
	left: 50%;
	bottom: 28px;
	z-index: 60;
	max-width: min(520px, calc(100vw - 32px));
	padding: 10px 16px;
	box-sizing: border-box;
	border-radius: 999px;
	background: var(--fill);
	color: var(--onfill);
	box-shadow: var(--shadow-md);
	transform: translateX(-50%);
}

.pd-toast-text {
	font-size: 12px;
	line-height: 1.5;
	white-space: nowrap;
	overflow: hidden;
	text-overflow: ellipsis;
	display: block;
	max-width: 100%;
}

/* ---------- 交互增强 ---------- */
@media (hover: hover) {
	.pd-btn-primary:hover {
		transform: translateY(-1px);
		filter: brightness(1.06);
	}

	.pd-btn-ghost:hover,
	.pd-mini-btn:hover,
	.pd-chip:hover {
		border-color: var(--line-strong);
		background: var(--hover);
		color: var(--ink);
	}

	.pd-mini-primary:hover,
	.pd-chip.is-active:hover {
		border-color: var(--blue);
		background: var(--blue-wash);
		color: var(--blue);
	}

	.pd-mini-danger:hover {
		border-color: color-mix(in srgb, var(--coral) 45%, transparent);
		color: var(--coral);
	}

	.pd-tab:hover {
		border-color: var(--line-strong);
		color: var(--ink);
	}

	.pd-todo-item:hover {
		border-color: var(--line-strong);
	}

	.pd-badge:hover {
		border-color: var(--blue);
	}
}

.prdone-page :is(button, [role="tab"], [role="switch"]):focus-visible {
	outline: 2px solid var(--blue);
	outline-offset: 2px;
}

@media (prefers-reduced-motion: reduce) {
	.pd-tab,
	.pd-btn,
	.pd-mini-btn,
	.pd-chip,
	.pd-progress-fill,
	.pd-switch,
	.pd-switch-dot,
	.pd-input,
	.pd-check {
		transition: none;
	}
}

/* ---------- 响应式 ---------- */
@media (max-width: 899px) {
	.pd-shell {
		padding-top: 18px;
	}

	.pd-hero {
		gap: 20px;
		padding-bottom: 18px;
	}

	.pd-stats {
		align-self: stretch;
		width: 100%;
	}

	.pd-workspace-todo,
	.pd-workspace-prd,
	.pd-workspace-mermaid-grid {
		grid-template-columns: minmax(0, 1fr);
	}

	.pd-card {
		padding: 16px;
	}

	.pd-card-head {
		flex-wrap: wrap;
		align-items: flex-start;
		gap: 6px;
	}

	.pd-todo-item {
		flex-wrap: wrap;
	}

	.pd-todo-actions {
		width: 100%;
		justify-content: flex-end;
		padding-left: 34px;
	}

	.pd-edit-row {
		flex-basis: calc(100% - 34px);
	}

	.pd-editor,
	.pd-preview-canvas {
		min-height: 300px;
	}


	.pd-mermaid-toolbar {
		padding: 14px 16px;
	}
}
.pd-priority-picker { display: inline-flex; align-items: center; gap: 4px; padding: 4px; border: 1px solid var(--line-strong); border-radius: 999px; background: var(--home-canvas, var(--paper)); }
.pd-priority-option { border: 0; border-radius: 999px; min-height: 36px; padding: 8px 14px; line-height: 20px; margin: 0; }
.pd-priority-option::after { border: 0; }
.pd-priority-option.is-active { border-radius: 999px; }
@media (max-width: 380px) { .pd-priority-option { padding-inline: 10px; } }

.pd-edit-panel { display: flex; flex: 1; flex-direction: column; gap: 12px; min-width: 0; }
.pd-task-dates { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 12px; }
.pd-task-colors { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.pd-color-dot { flex: 0 0 24px; width: 24px; height: 24px; min-height: 0; padding: 0; margin: 0; border: 1px solid #ffffff55; border-radius: 50%; }
.pd-color-dot::after { border: 0; }
.pd-color-dot.is-selected { outline: 2px solid var(--ink); outline-offset: 2px; }
.pd-color-value { max-width: 170px; }
.pd-edit-actions { display: flex; justify-content: flex-end; gap: 8px; }
.pd-todo-date-tags { display: flex; flex-wrap: wrap; gap: 5px 12px; width: 100%; color: var(--muted); font-size: 11px; line-height: 18px; }
.pd-created-tag { opacity: .65; }
.pd-todo-item.has-custom-color { border-left: 3px solid var(--todo-color); }
.pd-todo-item.has-custom-color .pd-todo-text { color: var(--todo-color); }
.pd-route-sort { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; margin-bottom: 14px; }
.pd-priority-picker { max-width: 100%; flex-wrap: wrap; }
.pd-priority-option.is-p3.is-active, .pd-badge.is-p3 { color: #199a8a; background: #199a8a22; }
.pd-priority-option.is-p4.is-active, .pd-badge.is-p4 { color: #8a849b; background: #8a849b22; }
.pd-add-row { display: flex; flex-wrap: wrap; }
.pd-add-row > .pd-input { flex: 1 1 240px; }
@media(max-width:600px){.pd-task-dates { grid-template-columns: minmax(0,1fr); }}
.pd-mermaid-toolbar .pd-label{font-size:12px;line-height:20px}
.pd-mermaid-toolbar .pd-priority-option,.pd-mermaid-toolbar .pd-chip{font-size:14px;line-height:22px}
</style>
