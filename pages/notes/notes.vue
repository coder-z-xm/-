<template>
	<view class="page page-notes" :class="[{ 'theme-dark': isDark }, paletteClass]">
		<app-header active="notes" action="新建笔记" @action="create" />

		<view class="shell">
			<!-- 页头 -->
			<view class="page-head">
				<view class="page-head-copy">
					<text class="eyebrow">Library · {{ pad(filtered.length) }} Entries</text>
					<text class="page-title">笔记仓库</text>
					<text class="page-desc">收集、整理，慢慢长成自己的知识库。</text>
				</view>

				<view class="page-head-side">
					<view class="search" :class="{ 'is-active': searching }">
						<text class="search-icon">⌕</text>
						<input
							class="search-input"
							v-model="keyword"
							:focus="searchFocus"
							confirm-type="search"
							maxlength="60"
							placeholder="搜索标题、正文、标签"
							:placeholder-style="isDark ? 'color: #9a85a8' : 'color: #8c8c8f'"
							@confirm="searchFocus = false"
							@blur="searchFocus = false"
						/>
						<text v-if="searching" class="search-clear" @click="clearSearch">✕</text>
						<text v-else class="search-hint">Search</text>
					</view>
				</view>
			</view>

			<!-- 分类筛选 -->
			<scroll-view scroll-x class="tabs" :show-scrollbar="false">
				<text
					v-for="category in categories"
					:key="category"
					class="tab"
					:class="{ 'is-active': !searching && current === category }"
					@click="selectCategory(category)"
				>
					{{ category }}
				</text>
			</scroll-view>

			<view v-if="storeState.warning || storeState.error" class="local-warning">
				<text>{{ storeState.warning || storeState.error }}</text>
			</view>

			<view
				v-if="storeState.recoveryNotice"
				class="local-warning recovery-note"
				@click="storeState.recoveryNotice = ''"
			>
				<text>{{ storeState.recoveryNotice }}（点击关闭）</text>
			</view>

			<view class="list-head">
				<text class="list-count">
					{{ searching ? '全库搜索 · ' : '' }}{{ filtered.length }} 条笔记
				</text>
				<view class="library-actions">
					<button class="batch-button" :disabled="importing" @click="batchImport">批量导入文件</button>
					<button class="batch-button" @click="showCodeSplitter = !showCodeSplitter">代码分割</button>
					<text class="list-create" @click="create">＋ 新建</text>
				</view>
			</view>
			<view v-if="importing || importResults.length || importError" class="batch-panel" role="status" aria-live="polite">
				<text>{{ importing ? `正在导入 ${importProgress.completed}/${importProgress.total} · ${importProgress.name}` : importSummary }}</text>
				<text class="batch-hint">MD / PDF / PNG / JPG；每个文件单独建立私有笔记，云账号下先保存到本机再排队同步。</text>
				<button v-if="importing" class="batch-button" @click="cancelImport">取消剩余导入</button>
				<text v-if="importError">{{ importError }}</text>
				<scroll-view v-if="importResults.length" scroll-y class="batch-results">
					<view v-for="(result, index) in importResults" :key="index" class="batch-result">
						<text>{{ result.name }} · {{ result.status === 'saved' ? '已保存' : result.status === 'failed' ? result.error : '未导入 / 已取消' }}</text>
						<button v-if="result.status === 'saved'" class="batch-button" @click="detail(result.id)">打开</button>
					</view>
				</scroll-view>
			</view>

			<code-segmenter v-if="showCodeSplitter" />
			<!-- 笔记卡片 -->
			<view class="note-grid" v-if="filtered.length > 0">
				<view class="note-card" v-for="(row, index) in searchRows" :key="row.note.id" @click="detail(row.note.id)" @contextmenu.prevent="requestNoteDelete(row.note)">
					<view class="card-top">
						<search-highlight class="tag" :parts="row.category" />
						<text class="card-index">{{ pad(index + 1) }}</text>
					</view>

					<search-highlight class="card-title" :parts="row.title" />
					<search-highlight class="card-desc" :parts="row.preview.parts" />
					<note-metrics :note="row.note" />
					<text v-if="searching && row.preview.source === 'content'" class="card-time">正文匹配</text>
					<view v-if="row.author.some(part => part.match)" class="card-time">作者：<search-highlight :parts="row.author" /></view>

					<view class="card-foot">
						<search-highlight class="card-tags" :parts="row.tags" />
						<view class="card-foot-side">
							<text class="card-time">{{ formatUpdatedAt(row.note.updatedAt) }}</text>
							<note-actions :note="row.note" compact />
						</view>
					</view>
				</view>
			</view>

			<!-- 空态 -->
			<view class="empty" v-else>
				<text class="empty-mark">◌</text>
				<text class="empty-title">
					{{ searching ? '没有找到匹配的笔记' : '这个分类还没有笔记' }}
				</text>
				<text class="empty-desc">
					{{
						searching
							? '换一个关键词，或清空搜索查看全部笔记。'
							: '换一个分类看看，或者写下第一条。'
					}}
				</text>
				<view v-if="searching" class="btn btn-ghost empty-btn" @click="clearSearch">
					清空搜索
				</view>
				<view v-else class="btn btn-ghost empty-btn" @click="create">新建笔记</view>
			</view>

			<!-- AI 预留入口 -->
			<view class="ai-strip" @click="ai">
				<view class="ai-copy">
					<text class="eyebrow">AI Workspace</text>
					<text class="ai-title">AI 灵感工具</text>
				</view>
				<text class="ai-desc">整理 · 润色 · 思维导图</text>
				<text class="ai-arrow">→</text>
			</view>
		</view>
		<app-footer />
	</view>
</template>

<script setup>
import AppFooter from '../../components/app-footer/app-footer.vue'
import { computed, ref, onBeforeUnmount, watch } from 'vue'
import { onHide, onShow } from '@dcloudio/uni-app'
import { ensureNotesLoaded, openNewNote, saveNote, createNoteId, storeState, visibleNotes as notes } from '../../src/core/notesStore.js'
import { requestNoteDelete } from '../../src/core/noteActions.js'
import { ensureUserLoaded, user } from '../../src/core/userStore.js'
import { currentAuthorName } from '../../src/core/permissions.js'
import { pickFiles } from '../../src/core/fileImport.js'
import { importFilesAsNotes } from '../../src/core/batchImport.js'
import { DEFAULT_CATEGORIES } from '../../src/core/categories.js'
import { formatUpdatedAt } from '../../src/core/format.js'
import { consumeSearchFocus, searchNotes, searchTextParts, searchNotePreview } from '../../src/core/search.js'
import { isDark } from '../../src/theme.js'
import { paletteClass } from '../../src/core/palette.js'
import AppHeader from '../../components/app-header/app-header.vue'
import SearchHighlight from '../../components/search-highlight/search-highlight.vue'
import CodeSegmenter from '../../components/code-segmenter/code-segmenter.vue'
import NoteActions from '../../components/note-actions/note-actions.vue'
import NoteMetrics from '../../components/note-metrics/note-metrics.vue'

const current = ref('全部')
const showCodeSplitter = ref(false)
const keyword = ref('')
const searchFocus = ref(false)
const importing = ref(false), importResults = ref([]), importError = ref('')
const importProgress = ref({ completed: 0, total: 0, name: '' })
const importSummary = computed(() => {
	const count = status => importResults.value.filter(result => result.status === status).length
	return `导入结束：${count('saved')} 篇已保存，${count('failed')} 项失败，${count('cancelled')} 项未导入`
})
let importController = null
const importIdentity = () => `${user.cloud}:${user.loggedIn}:${user.id || ''}`
function cancelImport() { importController?.abort() }
onHide(cancelImport)
onBeforeUnmount(cancelImport)
watch(importIdentity, () => { cancelImport(); importResults.value = []; importError.value = '' }, { flush: 'sync' })
async function batchImport() {
	if (importing.value) return
	ensureUserLoaded()
	const identity = importIdentity()
	importing.value = true; importResults.value = []; importError.value = ''
	importController = new AbortController()
	try {
		const files = await pickFiles({ signal: importController.signal })
		if (!files.length || importController.signal.aborted || importIdentity() !== identity) return
		await ensureNotesLoaded()
		if (importController.signal.aborted || importIdentity() !== identity) return
		await importFilesAsNotes(files, {
			save: saveNote, createId: createNoteId, currentIdentity: importIdentity, author: currentAuthorName(), signal: importController.signal,
			onProgress(progress) {
				if (importIdentity() !== identity) return
				importProgress.value = progress; importResults.value = progress.results
			}
		})
	} catch (error) { if (importIdentity() === identity) importError.value = error.message || '导入失败' }
	finally { importing.value = false; importController = null }
}

// 分类改为用户自由填写后，筛选栏要跟着笔记里出现的分类动态增长
const categories = computed(() => {
	const names = [...DEFAULT_CATEGORIES]

	notes.forEach(note => {
		const name = String(note.category || '').trim()
		if (name && !names.includes(name)) names.push(name)
	})

	return ['全部', ...names]
})

onShow(() => {
	ensureNotesLoaded()

	// 从首页搜索框进来时，清空旧关键词并聚焦输入框。
	// tab 切换过程中立即聚焦会被忽略，先置 false，等页面显示后再置 true。
	if (consumeSearchFocus()) {
		keyword.value = ''
		searchFocus.value = false
		setTimeout(() => {
			searchFocus.value = true
		}, 120)
	}
})

const searching = computed(() => keyword.value.trim().length > 0)

const filtered = computed(() => {
	if (searching.value) return searchNotes(notes, keyword.value)

	return current.value === '全部'
		? notes.slice()
		: notes.filter(note => note.category === current.value)
})

const searchRows = computed(() => filtered.value.map(note => ({
	note,
	title: searchTextParts(note.title, keyword.value),
	category: searchTextParts(note.category, keyword.value),
	tags: searchTextParts((note.tags || []).map(tag => '#' + tag).join('　'), keyword.value),
	author: searchTextParts(note.author, keyword.value),
	preview: searching.value ? searchNotePreview(note, keyword.value) : { source: 'summary', parts: [{ text: note.summary || '', match: false }] }
})))

function selectCategory(category) {
	current.value = category
	keyword.value = ''
	searchFocus.value = false
}

function clearSearch() {
	keyword.value = ''
	searchFocus.value = true
}

function pad(value) {
	return value < 10 ? '0' + value : String(value)
}

function create() {
	openNewNote()
}

function detail(id) {
	uni.navigateTo({ url: '/pages/detail/detail?id=' + encodeURIComponent(id) })
}

function ai() {
	uni.showToast({ title: 'AI 功能预留中', icon: 'none' })
}
</script>

<style scoped>
.library-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 16px; }
.batch-button { margin: 0; padding: 5px 10px; font-size: 12px; line-height: 1.7; color: var(--ink); background: var(--card); border: 1px solid var(--line); border-radius: var(--r-sm); }
.batch-panel { display: grid; gap: 10px; padding: 16px; margin: 16px 0; border: 1px solid var(--line); border-radius: var(--r-sm); font-size: 13px; }
.batch-hint { font-size: 12px; color: var(--muted); line-height: 1.7; }
.batch-results { max-height: 240px; }
.batch-result { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 8px 0; overflow-wrap: anywhere; }
/* 页头 */
.page-head {
	display: flex;
	flex-direction: column;
	gap: 28px;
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
	margin-top: 12px;
	color: var(--muted);
	font-size: 14px;
}

.page-head-side {
	width: 100%;
}

/* 搜索框 */
.search {
	display: flex;
	align-items: center;
	gap: 10px;
	padding: 16px 18px;
	background: linear-gradient(180deg, var(--surface-top) 0%, var(--surface-bottom) 100%);
	border: 1px solid var(--surface-border);
	border-radius: var(--r-md);
	box-shadow: var(--shadow-sm), var(--edge-highlight);
	cursor: text;
	transition: border-color 0.2s ease, transform 0.25s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.25s ease;
}

.search.is-active,
.search:focus-within {
	border-color: var(--blue);
}

.search-icon {
	color: var(--blue);
	font-size: 17px;
	line-height: 1;
}

.search-input {
	flex: 1;
	min-width: 0;
	height: 22px;
	padding: 0;
	background: transparent;
	border: 0;
	color: var(--ink);
	font-size: 13px;
	line-height: 22px;
}

.search-clear {
	padding: 0 4px;
	color: var(--faint);
	font-size: 12px;
	line-height: 1;
	cursor: pointer;
}

.search-clear:hover {
	color: var(--ink);
}

.search-hint {
	font-family: var(--font-mono);
	font-size: 9px;
	letter-spacing: 0.12em;
	text-transform: uppercase;
	color: var(--faint);
}

/* 分类筛选 */
.tabs {
	width: 100%;
	margin-top: 30px;
	white-space: nowrap;
}

.tab {
	display: inline-block;
	margin-right: 8px;
	padding: 9px 15px;
	background: linear-gradient(180deg, var(--surface-top) 0%, var(--surface-bottom) 100%);
	border: 1px solid var(--surface-border);
	border-radius: var(--r-sm);
	box-shadow: var(--shadow-xs), var(--edge-highlight);
	color: var(--muted);
	font-size: 12px;
	cursor: pointer;
	transition: background 0.2s ease, border-color 0.2s ease, color 0.2s ease, box-shadow 0.2s ease, transform 0.2s ease;
}

.tab.is-active {
	background: linear-gradient(180deg, var(--fill-top) 0%, var(--fill-bottom) 100%);
	border-color: var(--fill-bottom);
	box-shadow:
		inset 0 1px 0 var(--btn-edge),
		0 1px 2px var(--shadow-color),
		0 8px 18px -10px var(--shadow-color);
	color: var(--onfill);
	font-weight: 500;
}

.theme-dark .tab.is-active {
	background: linear-gradient(69deg, var(--seal-top) 0%, var(--seal-mid) 100%);
	border-color: var(--frame);
	box-shadow:
		inset 0 1px 0 rgba(255, 255, 255, 0.14),
		0 2px 6px rgba(0, 0, 0, 0.4),
		0 10px 22px -12px var(--blue-glow);
	color: #ffffff;
}

/* 列表标题 */
.list-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 16px;
	margin: 26px 0 12px;
}

.list-count {
	font-family: var(--font-mono);
	font-size: 10px;
	letter-spacing: 0.08em;
	color: var(--faint);
}

.local-warning {
	margin-top: 22px;
	padding: 12px 14px;
	border: 1px solid rgba(254, 40, 87, 0.24);
	border-radius: var(--r-sm);
	background: rgba(254, 40, 87, 0.06);
	color: var(--clay);
	font-size: 11px;
	line-height: 1.7;
}

.recovery-note {
	border-color: rgba(0, 125, 254, 0.24);
	background: rgba(0, 125, 254, 0.06);
	color: var(--blue);
}

.list-create {
	color: var(--blue);
	font-size: 12px;
	cursor: pointer;
}

/* 笔记网格 */
.note-grid {
	display: grid;
	grid-template-columns: minmax(0, 1fr);
	gap: 14px;
}

.note-card {
	display: flex;
	flex-direction: column;
	padding: 22px;
	background: linear-gradient(180deg, var(--surface-top) 0%, var(--surface-bottom) 100%);
	border: 1px solid var(--surface-border);
	border-radius: var(--r-md);
	box-shadow: var(--shadow-sm), var(--edge-highlight);
	transform: perspective(1000px) rotateX(0deg) translateY(0);
	transform-style: preserve-3d;
	cursor: pointer;
	transition: border-color 0.2s ease, box-shadow 0.3s ease, transform 0.4s cubic-bezier(0.22, 1, 0.36, 1);
}

.card-top {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
}

.tag {
	display: inline-block;
	padding: 4px 8px;
	background: linear-gradient(180deg, var(--tint-top) 0%, var(--tint-bottom) 100%);
	border-radius: var(--r-sm);
	box-shadow: inset 0 1px 0 var(--surface-highlight);
	color: var(--blue);
	font-size: 10px;
	letter-spacing: 0.04em;
}

.card-index {
	font-family: var(--font-mono);
	font-size: 9px;
	letter-spacing: 0.1em;
	color: var(--faint);
}

.card-title {
	display: block;
	margin-top: 18px;
	font-family: var(--font-display);
	font-size: 21px;
	font-weight: 600;
	line-height: 1.35;
	letter-spacing: -0.02em;
}

.card-desc {
	display: block;
	margin-top: 10px;
	color: var(--muted);
	font-size: 12px;
	line-height: 1.85;
}

.card-foot {
	display: flex;
	align-items: center;
	justify-content: space-between;
	flex-wrap: wrap;
	gap: 8px 16px;
	margin-top: 20px;
	padding-top: 14px;
	border-top: 1px solid var(--line);
}

.card-tags {
	font-family: var(--font-mono);
	font-size: 9px;
	letter-spacing: 0.06em;
	color: var(--blue);
}

.card-time {
	flex-shrink: 0;
	font-family: var(--font-mono);
	font-size: 9px;
	color: var(--faint);
}

.card-foot-side {
	display: flex;
	align-items: center;
	flex-shrink: 0;
	gap: 10px;
}

/* 空态 */
.empty {
	display: flex;
	flex-direction: column;
	align-items: center;
	padding: 64px 20px;
	background: linear-gradient(180deg, var(--panel-top) 0%, var(--panel-bottom) 100%);
	border: 1px dashed var(--line-strong);
	border-radius: var(--r-md);
	box-shadow: var(--shadow-xs), var(--edge-highlight);
	text-align: center;
}

.empty-mark {
	color: var(--faint);
	font-family: var(--font-display);
	font-size: 30px;
	line-height: 1;
}

.empty-title {
	margin-top: 16px;
	font-size: 15px;
	font-weight: 600;
}

.empty-desc {
	margin-top: 8px;
	color: var(--muted);
	font-size: 12px;
}

.empty-btn {
	margin-top: 22px;
}

/* AI 预留条 */
.ai-strip {
	display: flex;
	align-items: center;
	gap: 18px;
	margin-top: 34px;
	padding: 20px 22px;
	background-color: var(--blue-wash);
	background-image:
		radial-gradient(110% 160% at 100% 0%, var(--surface-highlight), rgba(255, 255, 255, 0) 55%),
		linear-gradient(160deg, var(--tint-top) 0%, var(--tint-bottom) 100%);
	border: 1px solid var(--surface-border);
	border-radius: var(--r-md);
	box-shadow: var(--shadow-sm), var(--edge-highlight);
	cursor: pointer;
	transition: border-color 0.2s ease, transform 0.25s ease, box-shadow 0.25s ease;
}

.ai-copy {
	display: flex;
	flex-direction: column;
	gap: 6px;
	flex-shrink: 0;
}

.ai-title {
	color: var(--blue);
	font-size: 14px;
	font-weight: 600;
	letter-spacing: 0.02em;
}

.ai-desc {
	flex: 1;
	color: var(--muted);
	font-size: 11px;
}

.ai-arrow {
	color: var(--blue);
	font-family: var(--font-mono);
	font-size: 13px;
}

@media (hover: hover) {
	.search:hover {
		border-color: var(--line-strong);
		transform: translateY(-2px);
		box-shadow: var(--shadow-md), var(--edge-highlight);
	}

	.tab:hover:not(.is-active) {
		border-color: var(--line-strong);
		transform: translateY(-1px);
		box-shadow: var(--shadow-sm), var(--edge-highlight);
		color: var(--ink);
	}

	.note-card:hover {
		border-color: var(--line-strong);
		transform: perspective(1000px) rotateX(0.8deg) translateY(-5px);
		box-shadow: var(--shadow-md), var(--edge-highlight);
	}

	.ai-strip:hover {
		border-color: var(--blue-line);
		transform: translateY(-2px);
		box-shadow: var(--shadow-md), var(--edge-highlight);
	}
}

@media (min-width: 900px) {
	.page-head {
		flex-direction: row;
		align-items: flex-end;
		justify-content: space-between;
		gap: 48px;
		padding-top: 64px;
	}

	.page-head-copy {
		flex: 1;
		min-width: 0;
	}

	.page-head-side {
		width: 340px;
		flex: 0 0 340px;
	}

	.note-grid {
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 16px;
	}

	.note-card {
		padding: 26px;
	}
}
</style>
