<template>
	<view class="page page-editor" :class="[{ 'theme-dark': isDark }, paletteClass]" @click="sidebarMenu = null; notePanel = ''">
		<app-header :back="true" action="保存" :status="saveStatusText" @action="saveNow" />



		<view class="shell editor-shell">
			<!-- 页头 -->


			<view class="editor-workspace">
			<scroll-view class="editor-sidebar" scroll-y>
<view class="editor-sidebar-intro"><view class="page-head">
				<text class="eyebrow" lang="en">Writer · Draft</text>
				<text class="page-title">{{ isNewNote ? '写一条笔记' : '编辑笔记' }}</text>
				<text class="title-english" lang="en">Write it. Let it grow.</text>
				<text class="page-desc">先记下来，之后再慢慢整理。</text>
			</view><button class="sidebar-guide" :disabled="!loaded || openingGuide" @click="openStarterGuide">从零开始这份笔记 ↗</button></view>

<view>
				<view class="sidebar-head"><text>我的笔记</text><button class="edit-tool" @click="switchNote()">＋ 新建</button></view>
				<button v-for="item in editableNotes" :key="item.id" class="sidebar-note" :class="{ 'is-current': item.id === currentId }" @click="switchNote(item.id)" @contextmenu.prevent.stop="openSidebarMenu(item, $event)" @longpress="openSidebarMenu(item, $event)"><text>{{ item.title || '未命名笔记' }}</text><text class="sidebar-category">{{ item.category }}</text></button>
			</view>

</scroll-view>
			<view class="editor-main"><view class="editor-toolbar-head">
			<view class="editor-toolbar-capsule">
				<scroll-view scroll-x class="editor-toolbar-scroll" :show-scrollbar="false">
					<view class="editor-format-row" role="toolbar" aria-label="笔记格式工具">
<button v-for="tool in [{id:'category',icon:'category',label:'分类'},{id:'tags',icon:'tag',label:'标签'},{id:'files',icon:'attachment',label:'本机附件'},{id:'cloud',icon:'cloud',label:'云端附件'}]" :key="tool.id" class="editor-format-button" :class="{'is-on':notePanel===tool.id}" :title="tool.label" :aria-label="tool.label" :aria-expanded="String(notePanel===tool.id)" aria-controls="editor-note-panel" :disabled="!loaded" @mousedown.prevent @click.stop="toggleNotePanel(tool.id)"><editor-tool-icon :name="tool.icon" /></button><view class="editor-tool-divider" aria-hidden="true"></view>

						<button class="editor-format-button" title="撤销" aria-label="撤销" :disabled="!canUndo" @mousedown.prevent @click="undoEdit"><editor-tool-icon name="undo" /></button>
						<button class="editor-format-button" title="重做" aria-label="重做" :disabled="!canRedo" @mousedown.prevent @click="redoEdit"><editor-tool-icon name="redo" /></button>
						<view class="editor-tool-divider" aria-hidden="true"></view>
						<picker :range="headingNames" :disabled="!loaded || previewMarkdown" @change="formatBody('heading', headingValues[Number($event.detail.value)])"><view class="editor-format-button toolbar-pick" title="段落 / 标题" aria-label="段落 / 标题"><editor-tool-icon name="heading" /><text>▾</text></view></picker>
						<button v-for="tool in formatTools" :key="tool.command" class="editor-format-button" :title="tool.label" :disabled="!loaded || previewMarkdown" :aria-label="tool.label" @mousedown.prevent @click="formatBody(tool.command)"><editor-tool-icon :name="tool.command" /></button>
						<picker :range="textColorNames" :disabled="!loaded || previewMarkdown" @change="formatBody('color', textColors[Number($event.detail.value)])"><view class="editor-format-button toolbar-pick" title="文字颜色" aria-label="文字颜色"><editor-tool-icon name="color" /><text>▾</text></view></picker>
						<view class="editor-tool-divider" aria-hidden="true"></view>
						<picker :range="cardNames" :disabled="!loaded" @change="addSelectedCard"><view class="editor-format-button toolbar-pick" title="插入公式" aria-label="插入公式"><editor-tool-icon name="formula" /><text>▾</text></view></picker>
						<button class="editor-format-button" title="插入字符" aria-label="插入字符" :disabled="!loaded" @mousedown.prevent @click="symbolsOpen = true"><editor-tool-icon name="symbols" /></button>
						<button class="editor-format-button" title="预览 Markdown / 继续编辑" aria-label="预览 Markdown / 继续编辑" :class="{ 'is-on': previewMarkdown }" :aria-pressed="String(previewMarkdown)" @mousedown.prevent @click="previewMarkdown = !previewMarkdown"><editor-tool-icon name="preview" /></button>
						<button class="editor-format-button" title="Markdown 源码 / 排版编辑" aria-label="Markdown 源码 / 排版编辑" :class="{ 'is-on': sourceMode }" :aria-pressed="String(sourceMode)" @mousedown.prevent @click="sourceMode = !sourceMode; previewMarkdown = false"><editor-tool-icon name="source" /></button>
						<view class="editor-tool-divider" aria-hidden="true"></view>
						<button class="editor-format-button" title="导出 Markdown" aria-label="导出 Markdown" :disabled="!loaded" @mousedown.prevent @click="exportDraft(false)"><editor-tool-icon name="markdown" /></button>
						<button class="editor-format-button" title="打印 / PDF" aria-label="打印 / PDF" :disabled="!loaded" @mousedown.prevent @click="exportDraft(true)"><editor-tool-icon name="print" /></button>
					</view>
				</scroll-view>
			</view>
		</view>
<view v-show="!!notePanel" id="editor-note-panel" ref="notePanelElement" class="editor-note-popover" role="dialog" tabindex="-1" :aria-label="notePanelTitles[notePanel]" @click.stop @keydown.esc.stop="notePanel=''">
<view class="note-panel-head"><text>{{notePanelTitles[notePanel]}}</text><button aria-label="关闭笔记设置" @click="notePanel=''">×</button></view>
<view v-show="notePanel==='category'"><view class="field half">
						<text class="label">分类 / Category</text>
						<input
							class="input"
							v-model="category"
							:disabled="!loaded"
							placeholder="自己填写，例如：学习方法、灵感"
							placeholder-style="color: var(--faint)"
							maxlength="20"
							@blur="flushSave"
						/>
					</view><text class="attach-hint">分类最多 20 字，用一个简短名称整理这篇笔记。</text></view>
<view v-show="notePanel==='tags'"><view class="field half">
						<text class="label">标签 / Tags</text>
						<input
							class="input"
							v-model="tagsText"
							:disabled="!loaded"
							placeholder="用逗号分隔，例如：灵感, 阅读"
							placeholder-style="color: var(--faint)"
							maxlength="40"
							@blur="flushSave"
						/>
					</view><text class="attach-hint">多个标签用逗号分隔，总长度最多 40 字。</text></view>
<view v-show="notePanel==='files'"><view class="field field-attach">
					<view class="label-row">
						<text class="label">附件 / Files</text>
						<text class="attach-add" @click="importFile">
							{{ importing ? '导入中…' : '＋ 导入文件' }}
						</text>
					</view>

					<text class="attach-hint">{{ fileLimitText }}</text>

					<view v-if="attachments.length" class="attach-list">
						<view
							v-for="file in attachments"
							:key="file.id"
							class="attach-item"
							@click="openAttachment(file)"
						>
							<image
								v-if="file.kind === 'image'"
								class="attach-thumb"
								:src="file.dataUrl"
								mode="aspectFill"
							/>
							<view v-else class="attach-icon">
								{{ file.kind === 'pdf' ? 'PDF' : 'FILE' }}
							</view>

							<view class="attach-copy">
								<text class="attach-name">{{ file.name }}</text>
								<text class="attach-meta">
									{{ formatFileSize(file.size) }} ·
									{{ file.kind === 'pdf' ? 'PDF' : '图片' }}
								</text>
							</view>

							<text class="attach-remove" @click.stop="removeAttachment(file.id)">移除本机</text>
						</view>
					</view>
				</view></view>
<view v-show="notePanel==='cloud'"><view class="editor-cloud-settings"><note-attachments compact v-if="loaded" ref="cloudAttachmentsPanel" :note="attachmentNote" :local-files="attachments" :editable="!denied" @uploaded="rememberUploadedAttachment" @removed="forgetCloudAttachment" /></view></view>
</view>
<scroll-view class="editor-writing-scroll" scroll-y @scroll="sidebarMenu = null">
			<!-- 表单 -->
			<view class="sheet">
				<view class="field">
					<input
						class="input input-title"
						aria-label="笔记标题"
						v-model="title"
						:disabled="!loaded"
						placeholder="给这条笔记起个标题"
						placeholder-style="color: var(--faint)"
						maxlength="60"
						@blur="flushSave"
					/>
				</view>

				<view class="field field-body">

					<note-document v-if="previewMarkdown" :content="content" :cards="cards" @update-card="updateCardById" />
					<note-body-editor ref="bodyEditor" v-else-if="!sourceMode" v-model="content" :cards="cards" :disabled="!loaded" @cursor="rememberCursor" @blur="flushSave" @update-card="updateCardById" @remove-card="removeCardById" @place-card="placeCard" @undo="undoEdit" @redo="redoEdit" />
					<textarea
						v-else
						aria-label="笔记正文源码"
						class="textarea"
						v-model="content"
						:disabled="!loaded"
						placeholder="记录此刻的想法…"
						placeholder-style="color: var(--faint)"
						:maxlength="-1"
						@input="rememberCursor"
						@select="rememberSourceSelection"
						@blur="bodyBlur"
					/>
					<text class="counter writing-counter">{{ visibleLength }} 字{{ cards.length ? ' · ' + cards.length + ' 个公式' : '' }}</text>
				</view>


			</view>

			<!-- 保存 -->
			<view class="save-row">
				<view class="editor-save-actions"><view class="btn btn-primary" @click="saveNow">保存笔记</view><view class="publish-row"><text class="publish-title">公开分享</text><switch :checked="published" :disabled="!loaded" :color="switchColor" @change="published = $event.detail.value" /></view></view>
				<text class="save-note">
					{{
						user.cloud
							? '内容先保存到本机（IndexedDB），再在后台同步到云端；断网时保留待同步队列。'
							: '内容会自动保存在本机浏览器（IndexedDB）。清除站点数据会丢失，登录云端后可同步。'
					}}
				</text>
				<text v-if="storeState.warning || storeState.error" class="save-warning">{{
					storeState.warning || storeState.error
				}}</text>
				<text
					v-if="storeState.recoveryNotice"
					class="save-recovered"
					@click="storeState.recoveryNotice = ''"
				>{{ storeState.recoveryNotice }}（点击关闭）</text>
			</view>
			<view class="editor-review-row"><view><text class="editor-review-title">加入复习</text><text class="editor-review-desc">按照间隔复习节奏提醒，在首页查看曲线与复习顺序。</text><text v-if="reviewEnabled" class="editor-review-desc">下次复习：{{ nextReviewText }}</text></view><switch :checked="reviewEnabled" :disabled="!loaded || reviewBusy" :color="switchColor" @change="changeReview($event.detail.value)" /></view>
			</scroll-view></view>
			</view>
		</view>
		<view v-if="sidebarMenu" class="sidebar-context" :style="{left:sidebarMenu.x+'px',top:sidebarMenu.y+'px'}" role="menu" @click.stop><button v-for="action in sidebarActions" :key="action.id" role="menuitem" :class="{danger:action.id==='delete'}" @click="runSidebarAction(action.id)">{{ action.label }}</button></view>
		<symbol-picker v-if="symbolsOpen" @close="symbolsOpen = false" @insert="insertSymbol" />
		<app-footer />
	</view>
</template>

<script setup>
import AppFooter from '../../components/app-footer/app-footer.vue'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { onHide, onLoad, onShow, onUnload } from '@dcloudio/uni-app'
import { isDark } from '../../src/theme.js'
import { requestNoteDelete } from '../../src/core/noteActions.js'
import { systemShare } from '../../src/core/qrshare.js'
import { copyNoteLink } from '../../src/core/share.js'
import { currentAccent, paletteClass } from '../../src/core/palette.js'
import AppHeader from '../../components/app-header/app-header.vue'
import NoteBodyEditor from '../../components/note-body-editor/note-body-editor.vue'
import EditorToolIcon from '../../components/editor-tool-icon/editor-tool-icon.vue'
import SymbolPicker from '../../components/symbol-picker/symbol-picker.vue'
import { insertCharacter } from '../../src/core/symbols.js'
import NoteDocument from '../../components/note-document/note-document.vue'
import { insertCardReference, removeCardReference, mergeImportedDocument, editorDocumentBlocks } from '../../src/core/noteDocument.js'
import NoteAttachments from '../../components/note-attachments/note-attachments.vue'
import { linkCloudAttachment, unlinkCloudAttachment } from '../../src/core/attachmentLinks.js'
import { createEditHistory } from '../../src/core/editHistory.js'
import { extractFormulaCardsFromMarkdown, exportNoteMarkdown, printNotes } from '../../src/core/export.js'
import { createFormulaCard, decodeFormulaCard, formulaTemplates, getFormulaTemplate, normalizeFormulaCards } from '../../src/core/formulaCards.js'
import { formatMarkdownSelection } from '../../src/core/textColor.js'
import { ensureNotesLoaded, visibleNotes, getNoteById, saveNote, createNoteId, storeState } from '../../src/core/notesStore.js'
import { ensureUserLoaded, user } from '../../src/core/userStore.js'
import { canEditNote, currentAuthorName } from '../../src/core/permissions.js'
import { starterNote } from '../../src/data/starterNote.js'
import { bindEditorSaveShortcut } from '../../src/core/editorShortcuts.js'
import { refreshReviews, reviewState, toggleNoteReview } from '../../src/core/reviewStore.js'
import { writeDraft } from '../../src/core/draft.js'
import {
	pickFile,
	validateFile,
	prepareFileForImport,
	readFileAsText,
	readFileAsDataURL,
	formatFileSize,
	createAttachmentId,
	openAttachment,
	MAX_FILE_SIZE,
	MAX_TOTAL_SIZE,
	MAX_MARKDOWN_SIZE
} from '../../src/core/fileImport.js'
import { formatSavedAgo, parseTags, tagsToText } from '../../src/core/format.js'

// 防抖：停止输入 600ms 后写 IDB。关闭页面时另有 pagehide 同步兜底，不等这个定时器。
const SAVE_DELAY = 600

const bodyEditor = ref(null)
const sidebarMenu = ref(null)
const notePanel=ref(''), notePanelElement=ref(null)
const notePanelTitles={category:'分类',tags:'标签',files:'本机附件',cloud:'云端附件'}
async function toggleNotePanel(name){notePanel.value=notePanel.value===name?'':name;await nextTick();const element=notePanelElement.value?.$el||notePanelElement.value;element?.focus?.()}
const openingGuide = ref(false)
async function openStarterGuide() {
	if (!loaded.value || openingGuide.value || !verifyEditorIdentity()) return
	openingGuide.value = true
	try {
		await flushSave()
		if (disposed || dirty.value || status.value === 'error' || !verifyEditorIdentity()) return
		const existing = editableNotes.value.find(note => note.title === starterNote.title && note.tags?.includes('入门'))
		const note = existing || await saveNote({ ...starterNote, id: createNoteId(), author: currentAuthorName(), published: false, attachments: [], cards: [] })
		if (note && !disposed && verifyEditorIdentity()) uni.redirectTo({ url: '/pages/editor/editor?id=' + encodeURIComponent(note.id) })
	} catch (error) {
		uni.showToast({ title: error?.message || '无法打开笔记指南，请重试', icon: 'none' })
	} finally { openingGuide.value = false }
}

const sidebarActions=[{id:'open',label:'打开详情'},{id:'send',label:'发送 / 分享'},{id:'link',label:'复制笔记链接'},{id:'markdown',label:'导出 Markdown'},{id:'print',label:'打印 / PDF'},{id:'delete',label:'删除笔记'}]
function openSidebarMenu(note,event) {
 const point=event.changedTouches?.[0] || event.touches?.[0] || event
 let width=1024,height=768
 try { const info=uni.getWindowInfo ? uni.getWindowInfo() : uni.getSystemInfoSync();width=info.windowWidth;height=info.windowHeight } catch {}
 sidebarMenu.value={id:note.id,x:Math.max(8,Math.min(Number(point.clientX||point.pageX)||40,width-216)),y:Math.max(8,Math.min(Number(point.clientY||point.pageY)||120,height-270))}
}
async function runSidebarAction(action) {
 const id=sidebarMenu.value?.id; sidebarMenu.value=null
 if(!id)return
 if(id===currentId.value) { await flushSave(); if(dirty.value||status.value==='error')return }
 const note=getNoteById(id);if(!note||!canEditNote(note))return
 if(action==='open')uni.navigateTo({url:'/pages/detail/detail?id='+encodeURIComponent(id)})
 else if(action==='send'){ const result=await systemShare(note);if(!result.ok&&result.reason!=='cancelled')uni.navigateTo({url:'/pages/qrcode/qrcode?id='+encodeURIComponent(id)}) }
 else if(action==='link')await copyNoteLink(id)
 else if(action==='markdown')exportNoteMarkdown(note)
 else if(action==='print')printNotes([note])
 else if(action==='delete'&&await requestNoteDelete(note)&&id===currentId.value){dirty.value=false;loaded.value=false;finalize();uni.redirectTo({url:'/pages/editor/editor?new=1'})}
}

const headingNames = ['正文', '一级标题', '二级标题', '三级标题']
const headingValues = ['p', 'h1', 'h2', 'h3']
const textColorNames = ['蓝色', '紫色', '绿色', '红色', '橙色', '灰色']
const textColors = ['#087cfa', '#8b46f6', '#009653', '#df365d', '#bc6700', '#777777']
const formatTools = [{command:'bold',label:'加粗'}, {command:'italic',label:'斜体'}, {command:'underline',label:'下划线'}, {command:'strikeThrough',label:'删除线'}, {command:'highlight',label:'高亮'}, {command:'unordered',label:'无序列表'}, {command:'ordered',label:'有序列表'}, {command:'quote',label:'引用'}, {command:'code',label:'代码'}, {command:'table',label:'表格'}, {command:'rule',label:'分隔线'}, {command:'indent',label:'缩进'}, {command:'outdent',label:'减少缩进'}]
const editableNotes = computed(() => visibleNotes.filter(canEditNote))
let sourceSelection = null
function rememberSourceSelection(event) { sourceSelection = event.detail }
function exportDraft(pdf) {
	const snapshot = buildSnapshot()
	const result = pdf ? printNotes([snapshot]) : exportNoteMarkdown(snapshot)
	if (!result?.ok) uni.showToast({ title: '当前平台请在笔记详情复制或分享内容；PDF 请使用浏览器打印', icon: 'none' })
}
function formatBody(command, value) {
	if (!loaded.value || previewMarkdown.value) return
	if (!sourceMode.value) { bodyEditor.value?.format(command, value); return }
	const cursor = Number.isFinite(bodyCursor) ? bodyCursor : content.value.length
	const result = formatMarkdownSelection(content.value, sourceSelection?.selectionStart ?? cursor, sourceSelection?.selectionEnd ?? cursor, command, value)
	content.value = result.content; bodyCursor = result.cursor; sourceSelection = null
}
async function switchNote(id) {
	await flushSave()
	if (dirty.value || status.value === 'error') { uni.showToast({ title: '请先保存当前修改后再切换', icon: 'none' }); return }
	uni.redirectTo({ url: '/pages/editor/editor?' + (id ? 'id=' + encodeURIComponent(id) : 'new=1') })
}
const title = ref('')
const content = ref('')
const category = ref('')
const tagsText = ref('')
const published = ref(false)
const attachments = ref([])
const cards = ref([])
const previewMarkdown = ref(false)
const sourceMode = ref(false), symbolsOpen = ref(false)
const visibleLength = computed(() => editorDocumentBlocks(content.value, cards.value).filter(block => block.kind === 'text').reduce((sum, block) => sum + block.text.length, 0))
let bodyCursor = null
const cardOptions = formulaTemplates()
const cardNames = cardOptions.map(item => `${item.category} · ${item.name}`)
let editHistory = null
const historyTick = ref(0)
const canUndo = computed(() => { historyTick.value; return Boolean(editHistory?.canUndo) })
const canRedo = computed(() => { historyTick.value; return Boolean(editHistory?.canRedo) })
const importing = ref(false)

const fileLimitText = `支持 PDF / MD / PNG / JPG；附件 ≤ ${formatFileSize(
	MAX_FILE_SIZE
)}/个、${formatFileSize(MAX_TOTAL_SIZE)} 总计；MD 正文 ≤ ${formatFileSize(MAX_MARKDOWN_SIZE)}`

const loaded = ref(false)
const isNewNote = ref(true)
const dirty = ref(false)
const status = ref('idle') // idle | unsaved | saving | saved | error
const lastSavedAt = ref(0)
const now = ref(Date.now())
const currentId = ref('')
const reviewBusy = ref(false)
const reviewEnabled = computed(() => Boolean(reviewState.entries[currentId.value]?.enabled))
const nextReviewText = computed(() => {
	const value = reviewState.entries[currentId.value]?.nextAt
	return value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : ''
})
async function changeReview(enabled) {
	if (reviewBusy.value || !loaded.value || disposed || denied || !verifyEditorIdentity()) return
	reviewBusy.value = true
	try {
		await flushSave()
		if (disposed || denied || !verifyEditorIdentity()) return
		const note = getNoteById(currentId.value)
		if (!note || dirty.value || status.value === 'error') { uni.showToast({ title: '请先保存笔记，再加入复习', icon: 'none' }); return }
		if (toggleNoteReview(note, enabled).ok) uni.showToast({ title: enabled ? '已加入复习，下次时间已安排' : '已暂停复习提醒', icon: 'none' })
	} finally { reviewBusy.value = false }
}
const cloudAttachmentsPanel = ref(null)
const attachmentNote = computed(() => getNoteById(currentId.value) || { id: currentId.value, ownerId: currentOwnerId, cloudVersion: 0, published: published.value })
const baseRevision = ref(0)

let currentAuthor = '我'
let currentOwnerId = 'local'
let currentColor = ''
let currentCreatedAt = 0
let denied = false
let editorIdentity = ''

function currentEditorIdentity() {
	return `${user.cloud ? 'cloud' : 'local'}:${user.loggedIn ? user.id || '' : 'guest'}`
}

function verifyEditorIdentity() {
	if (!editorIdentity || editorIdentity === currentEditorIdentity() || denied) return true
	persistDraft()
	denyEdit('账号已切换，草稿已保留，请重新打开笔记')
	return false
}

let hydrating = false
let disposed = false
let finalized = false
let editVersion = 0
let saveToken = 0
let saveTimer = null
let retryTimer = null
let tickTimer = null
let domBound = false
let editorActive = true, stopSaveShortcut
let importController = null

const saveStatusText = computed(() => {
	if (!loaded.value) return '载入中…'
	if (status.value === 'saving') return '保存中…'
	if (status.value === 'error') return '保存失败，重试中'
	if (status.value === 'unsaved') return '未保存'
	if (status.value === 'saved' && lastSavedAt.value) {
		return formatSavedAgo(lastSavedAt.value, now.value)
	}
	if (storeState.storage === 'localstorage') return '仅存本机 · 兼容模式'
	if (user.cloud) return '已存本机 · 云端后台同步'
	return '仅存本机'
})

// 公开分享开关跟随当前换肤强调色
const switchColor = computed(() => currentAccent(isDark.value))

// 页面级生命周期：打开、显示、隐藏、卸载
onLoad(async options => {
	const requestedId = options && options.id ? safeDecode(options.id) : ''
	const forcedNew = options && (options.new === '1' || options.new === 'true')

	currentId.value = requestedId || createNoteId()
	isNewNote.value = true

	ensureUserLoaded()
	editorIdentity = currentEditorIdentity()
	await ensureNotesLoaded()
	if (disposed || !verifyEditorIdentity()) return

	const loadedNote = getNoteById(currentId.value)

	// 直接打开别人的笔记编辑 URL（包括 id + new=1）时，挡回只读详情页
	if (loadedNote && !canEditNote(loadedNote)) {
		denyEdit()
		return
	}

	const existing = forcedNew ? null : loadedNote

	// 先屏蔽 watcher，避免填充表单时触发一次“用户修改”
	hydrating = true

	if (existing) {
		isNewNote.value = false
		title.value = existing.title
		content.value = existing.content
		category.value = existing.category
		tagsText.value = tagsToText(existing.tags)
		published.value = existing.published
		attachments.value = Array.isArray(existing.attachments)
			? existing.attachments.map(item => ({ ...item }))
			: []
		cards.value = normalizeFormulaCards(existing.cards)
		currentAuthor = existing.author
		currentOwnerId = existing.ownerId
		currentColor = existing.color
		currentCreatedAt = existing.createdAt
		baseRevision.value = existing.revision
		lastSavedAt.value = existing.savedAt || existing.updatedAt
		status.value = 'saved'
	} else {
		title.value = ''
		content.value = ''
		category.value = ''
		tagsText.value = ''
		published.value = false
		attachments.value = []
		cards.value = []
		currentAuthor = currentAuthorName()
		currentOwnerId = user.cloud && user.id ? user.id : 'local'
		currentColor = ''
		currentCreatedAt = Date.now()
		baseRevision.value = 0
		lastSavedAt.value = 0
		status.value = 'idle'
	}
	const incomingCard = decodeFormulaCard(options?.card)
	if (incomingCard && cards.value.length < 20) {
		cards.value = [...cards.value, incomingCard]
		const placed = insertCardReference(content.value, incomingCard)
		content.value = placed.content
		if (!title.value) title.value = getFormulaTemplate(incomingCard)?.name || '交互知识笔记'
	}

	await nextTick()
	hydrating = false
	loaded.value = true
	editHistory = createEditHistory(formState())
	historyTick.value += 1
	if (incomingCard) markDirty()

	// 直接打开 /pages/editor/editor 时没有 id，把生成的 id 补进地址栏，
	// 这样刷新后仍然打开同一条笔记，而不是又新建一条。
	syncEditorUrl(currentId.value)
	bindDomEvents()
	startTicker()
})

onShow(() => {
	editorActive = true
	// 从其他页面返回时确保数据层已经就绪；若期间退出登录，重新校验编辑权
	ensureNotesLoaded()
	ensureUserLoaded()
	if (loaded.value && !verifyEditorIdentity()) return
	refreshReviews()

	if (loaded.value && currentId.value) {
		const note = getNoteById(currentId.value)
		if (note && !canEditNote(note)) denyEdit()
	}
})

// 切后台 / 切标签页 / 跳转离开：先同步写草稿，再尽力提交 IDB
onHide(() => {
	editorActive = false
	importController?.abort()
	persistDraft()
	flushSave()
})

// 页面销毁：写草稿 + 触发一次异步提交；真正兜底的是 localStorage
onUnload(finalize)

onBeforeUnmount(finalize)

// 表单变化 → 标记 dirty → 600ms 后写 IDB
watch([title, content, category, tagsText, published, cards], () => {
	if (hydrating || !loaded.value || disposed || denied) return
	editHistory?.push(formState())
	historyTick.value += 1
	markDirty()
})

watch(() => [user.cloud, user.loggedIn, user.id], () => {
	if (loaded.value) verifyEditorIdentity()
}, { flush: 'sync' })

function formState() {
	return { title: title.value, content: content.value, category: category.value, tagsText: tagsText.value, published: published.value, cards: normalizeFormulaCards(cards.value) }
}
async function restoreEdit(snapshot) {
	if (!snapshot || !loaded.value) return
	hydrating = true
	title.value = snapshot.title; content.value = snapshot.content
	category.value = snapshot.category; tagsText.value = snapshot.tagsText
	published.value = snapshot.published; cards.value = normalizeFormulaCards(snapshot.cards)
	await nextTick()
	hydrating = false
	historyTick.value += 1
	markDirty()
}
function undoEdit() { if (editHistory?.canUndo) restoreEdit(editHistory.undo()) }
function redoEdit() { if (editHistory?.canRedo) restoreEdit(editHistory.redo()) }
function addSelectedCard(event) {
	if (!loaded.value || cards.value.length >= 20) return uni.showToast({ title: '每篇笔记最多 20 张卡片', icon: 'none' })
	const template = cardOptions[Number(event.detail.value)]
	if (template) {
		const card = createFormulaCard(template.id)
		if (!placeCard(card)) return
		cards.value = [...cards.value, card]
		if (!title.value.trim()) title.value = template.name.slice(0, 60)
	}
}
function insertSymbol(character) {
	if (!loaded.value) return
	const inserted = insertCharacter(content.value, character, bodyCursor)
	content.value = inserted.content; bodyCursor = inserted.cursor
}
function rememberCursor(event) {
	const cursor = event?.detail?.cursor
	if (Number.isFinite(cursor) && cursor >= 0) bodyCursor = cursor
}
function bodyBlur(event) { rememberCursor(event); flushSave() }
function placeCard(card) {
	try {
		const placed = insertCardReference(content.value, card, bodyCursor)
		content.value = placed.content; bodyCursor = placed.cursor
		return true
	} catch (error) { uni.showToast({ title: error.message, icon: 'none' }); return false }
}
function updateCardById(card) { cards.value = cards.value.map(item => item.id === card.id ? card : item) }
function removeCardById(id) {
	content.value = removeCardReference(content.value, id)
	cards.value = cards.value.filter(card => card.id !== id)
	bodyCursor = null
}

function markDirty() {
	if (denied || !verifyEditorIdentity()) return
	editVersion += 1
	dirty.value = true
	status.value = 'unsaved'
	scheduleSave()
}

function scheduleSave() {
	if (saveTimer) clearTimeout(saveTimer)
	saveTimer = setTimeout(() => {
		flushSave()
	}, SAVE_DELAY)
}

function buildSnapshot() {
	const existing=getNoteById(currentId.value)
	return {
		id: currentId.value,
		title: title.value,
		content: content.value,
		category: category.value,
		tags: parseTags(tagsText.value),
		// IDB 不能克隆 Vue 响应式 Proxy，保存/草稿前转成普通数组
		attachments: attachments.value.map(item => ({ ...item })),
		cards: normalizeFormulaCards(cards.value),
		published: published.value,
		...(existing?.visibility===undefined?{}:{visibility:published.value===existing.published?existing.visibility:published.value?'public':'private',visibilityIds:published.value===existing.published?existing.visibilityIds||[]:[]}),
		author: currentAuthor,
		ownerId: currentOwnerId,
		color: currentColor,
		createdAt: currentCreatedAt,
		// 内容快照时间：恢复对账时用它判断草稿和 IDB 谁更新
		updatedAt: Date.now()
	}
}

async function flushSave() {
	if (saveTimer) {
		clearTimeout(saveTimer)
		saveTimer = null
	}

	if (!loaded.value || disposed || !dirty.value || denied || !verifyEditorIdentity()) return

	const version = editVersion
	const token = ++saveToken
	const snapshot = buildSnapshot()

	// 没有文字也没有附件才不建条目；保留 dirty，等用户继续输入
	if (
		!snapshot.title.trim() &&
		!snapshot.content.trim() &&
		(!Array.isArray(snapshot.attachments) || snapshot.attachments.length === 0)
		&& !snapshot.cards.length
	) {
		return
	}

	status.value = 'saving'

	try {
		const saved = await saveNote(snapshot)
		if (disposed) return
		if (!saved) {
			status.value = 'unsaved'
			return
		}

		// 有更新的 flush 在排队时，让更新的那次负责更新 UI
		if (token !== saveToken) return

		currentId.value = saved.id
		currentOwnerId = saved.ownerId
		currentAuthor = saved.author
		baseRevision.value = saved.revision
		lastSavedAt.value = saved.savedAt || saved.updatedAt
		currentColor = saved.color
		currentCreatedAt = saved.createdAt

		if (version === editVersion) {
			dirty.value = false
			status.value = 'saved'
		} else {
			// 保存期间又输入了，继续等下一轮防抖
			status.value = 'unsaved'
			scheduleSave()
		}

		syncEditorUrl(saved.id)
	} catch (error) {
		console.warn('[editor] 保存失败', error)
		if (token !== saveToken) return

		status.value = 'error'
		if (retryTimer) clearTimeout(retryTimer)
		retryTimer = setTimeout(() => {
			if (!disposed && dirty.value) flushSave()
		}, 2000)
	}
}

async function importFile() {
	if (!loaded.value || importing.value) return

	importing.value = true
	importController = typeof AbortController === 'function' ? new AbortController() : null

	try {
		const file = await pickFile({ signal: importController?.signal })
		if (!file || !verifyEditorIdentity() || disposed) return

		const existingTotal = attachments.value.reduce(
			(sum, item) => sum + (Number(item.size) || 0),
			0
		)
		const prepared = await prepareFileForImport(file, existingTotal, { signal: importController?.signal })
		if (!verifyEditorIdentity() || disposed) return

		if (!prepared.ok) {
			if (prepared.reason !== 'cancelled') uni.showToast({ title: prepared.error, icon: 'none' })
			return
		}

		if (prepared.kind === 'markdown') {
			const text = prepared.text
			const imported = extractFormulaCardsFromMarkdown(text)

			if (!text.trim()) {
				uni.showToast({ title: 'Markdown 文件是空的', icon: 'none' })
				return
			}

			if (!title.value.trim()) {
				title.value = file.name.replace(/\.md$/i, '')
			}

			const merged = mergeImportedDocument({ content: content.value, cards: cards.value }, imported)
			content.value = merged.content
			cards.value = merged.cards
		} else {
			attachments.value = [...attachments.value, prepared.attachment]
		}

		// 附件不在 watch 数组里，手动标脏；随后立刻落库，避免关闭时草稿过大
		markDirty()
		await flushSave()
		uni.showToast({ title: file.name + ' 已导入', icon: 'none' })
	} catch (error) {
		console.warn('[editor] 文件导入失败', error)
		uni.showToast({ title: error?.message || '文件导入失败', icon: 'none' })
	} finally {
		importing.value = false
		importController = null
	}
}

async function removeAttachment(id) {
	if (!verifyEditorIdentity() || denied) return
	if (cloudAttachmentsPanel.value && !await cloudAttachmentsPanel.value.releaseLocalFile(id)) {
		uni.showToast({ title: '请先完成或取消这项上传，再移除本机文件', icon: 'none' })
		return
	}
	if (!verifyEditorIdentity() || denied) return
	attachments.value = attachments.value.filter(file => file.id !== id)
	markDirty()
	flushSave()
}

function rememberUploadedAttachment({ localId, file }) {
	if (denied || !verifyEditorIdentity()) return
	attachments.value = linkCloudAttachment(attachments.value, localId, file)
	markDirty()
	flushSave()
}
function forgetCloudAttachment({ id }) {
	if (denied || !verifyEditorIdentity()) return
	attachments.value = unlinkCloudAttachment(attachments.value, id)
	markDirty()
	flushSave()
}

function saveNow() {
	if (!loaded.value || denied || !verifyEditorIdentity()) return

	if (!title.value.trim() && !content.value.trim() && !attachments.value.length && !cards.value.length) {
		uni.showToast({ title: '先写点什么或导入文件再保存', icon: 'none' })
		return
	}

	if (!dirty.value) {
		uni.showToast({ title: '内容已保存', icon: 'none' })
		return
	}

	flushSave()
}

/**
 * 同步写 localStorage 草稿。
 * 只在页面要离开时调用；IDB 是异步的，关闭钩子里等不到它完成。
 */
function persistDraft() {
	if (!loaded.value || !dirty.value || !currentId.value) return

	writeDraft({
		id: currentId.value,
		title: title.value,
		content: content.value,
		category: category.value,
		tags: parseTags(tagsText.value),
		// IDB 不能克隆 Vue 响应式 Proxy，保存/草稿前转成普通数组
		attachments: attachments.value.map(item => ({ ...item })),
		cards: normalizeFormulaCards(cards.value),
		published: published.value,
		author: currentAuthor,
		ownerId: currentOwnerId,
		color: currentColor,
		createdAt: currentCreatedAt,
		updatedAt: Date.now(),
		baseRevision: baseRevision.value,
		dirty: true
	})
}

function bindDomEvents() {
	if (domBound || typeof window === 'undefined') return
	domBound = true
	stopSaveShortcut=bindEditorSaveShortcut(window,{isActive:()=>editorActive&&loaded.value&&!disposed&&!denied&&(typeof document==='undefined'||!document.hidden),save:saveNow})

	window.addEventListener('pagehide', handlePageHide)
	window.addEventListener('beforeunload', handlePageHide)

	if (typeof document !== 'undefined') {
		document.addEventListener('visibilitychange', handleVisibilityChange)
	}
}

function unbindDomEvents() {
	if (!domBound || typeof window === 'undefined') return
	domBound = false
	stopSaveShortcut?.();stopSaveShortcut=undefined

	window.removeEventListener('pagehide', handlePageHide)
	window.removeEventListener('beforeunload', handlePageHide)

	if (typeof document !== 'undefined') {
		document.removeEventListener('visibilitychange', handleVisibilityChange)
	}
}

function handlePageHide() {
	persistDraft()
	flushSave()
}

function handleVisibilityChange() {
	if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
		persistDraft()
		flushSave()
	}
}

function startTicker() {
	if (tickTimer) clearInterval(tickTimer)
	tickTimer = setInterval(() => {
		now.value = Date.now()
	}, 1000)
}

function finalize() {
	if (finalized) return
	finalized = true
	importController?.abort()

	// 先写草稿并启动保存，再把 disposed 置 true；
	// 已经发出的 IDB 事务仍会完成，只是不再更新已卸载页面的 UI。
	persistDraft()
	flushSave()
	unbindDomEvents()

	if (saveTimer) clearTimeout(saveTimer)
	if (retryTimer) clearTimeout(retryTimer)
	if (tickTimer) clearInterval(tickTimer)

	saveTimer = null
	retryTimer = null
	tickTimer = null
	disposed = true
}

/**
 * 把 id 补进地址栏。
 * 兼容 HBuilderX H5 的 hash 路由（#/pages/editor/editor?id=...）和 history 路由。
 */
function denyEdit(message = '这是别人的笔记，只能查看') {
	if (denied) return
	denied = true

	uni.showToast({ title: message, icon: 'none' })

	setTimeout(() => {
		const url = '/pages/detail/detail?id=' + encodeURIComponent(currentId.value)

		try {
			if (typeof uni !== 'undefined' && typeof uni.redirectTo === 'function') {
				uni.redirectTo({ url })
				return
			}
		} catch (error) {
			// 继续走 navigateBack
		}

		if (typeof uni !== 'undefined' && typeof uni.navigateBack === 'function') {
			uni.navigateBack()
		}
	}, 500)
}

function safeDecode(value) {
	try {
		return decodeURIComponent(value)
	} catch (error) {
		return value
	}
}

function syncEditorUrl(id) {
	if (!id || typeof window === 'undefined') return

	try {
		const href = window.location.href
		const hashIndex = href.indexOf('#')

		if (hashIndex >= 0) {
			const before = href.slice(0, hashIndex)
			const hash = href.slice(hashIndex + 1)
			const [path, query = ''] = hash.split('?')
			const params = new URLSearchParams(query)

			if (params.get('id') === id && !params.has('new')) return

			params.set('id', id)
			params.delete('new')
			window.history.replaceState(window.history.state, '', `${before}#${path}?${params.toString()}`)
			return
		}

		const url = new URL(href)
		if (url.searchParams.get('id') === id && !url.searchParams.has('new')) return

		url.searchParams.set('id', id)
		url.searchParams.delete('new')
		window.history.replaceState(window.history.state, '', url.toString())
	} catch (error) {
		console.warn('[editor] 更新地址栏失败', error)
	}
}
</script>

<style scoped>
.edit-tools { display: flex; flex-wrap: wrap; gap: 8px; padding: 16px 0; }
.edit-tool { margin: 0; padding: 8px 12px; border: 1px solid var(--line); border-radius: var(--r-sm); background: var(--card); color: var(--ink); font-size: var(--type-p2-size); line-height: var(--type-p2-line); letter-spacing: var(--type-p2-track); font-weight: var(--type-p2-weight); }
.edit-tool[disabled] { opacity: .4; }
.note-card-list { display: grid; gap: 20px; }
.note-card-item { min-width: 0; }
.card-remove { margin-top: 8px; color: var(--muted); }
/* 页头 */
.page-head {
	padding: 48px 0 28px;
}

.page-title {
	display: block;
	margin-top: 10px;
	font-family: var(--font-display);
	font-size: var(--type-h1-size);
	font-weight: var(--type-h1-weight);
	line-height: var(--type-h1-line);
	letter-spacing: var(--type-h1-track);
}

.page-desc {
	display: block;
	margin-top: 12px;
	color: var(--muted);
	font-size: var(--type-p1-size);
	line-height: var(--type-p1-line);
	letter-spacing: var(--type-p1-track);
	font-weight: var(--type-p1-weight);
}

/* 表单纸面 */
.sheet {
	position: relative;
	overflow: hidden;
	padding: 0 24px;
	background: linear-gradient(180deg, var(--surface-top) 0%, var(--surface-bottom) 100%);
	border: 1px solid var(--surface-border);
	border-radius: var(--r-lg);
	box-shadow: var(--shadow-md), var(--edge-highlight);
}

.sheet::before {
	content: "";
	position: absolute;
	top: -110px;
	right: -70px;
	width: 300px;
	height: 300px;
	border-radius: 50%;
	background: radial-gradient(circle, var(--orb), rgba(0, 0, 0, 0) 66%);
	pointer-events: none;
}

.field {
	padding: 22px 0;
	border-bottom: 1px solid var(--line);
}

.field:last-child {
	border-bottom: 0;
}

.field-row {
	display: flex;
	flex-direction: column;
}

.label {
	display: block;
	font-family: var(--font-mono);
	font-size: var(--type-meta-size);
	letter-spacing: var(--type-meta-track);
	text-transform: uppercase;
	color: var(--faint);
	line-height: var(--type-meta-line);
	font-weight: var(--type-meta-weight);
}

.label-row {
	display: flex;
	align-items: baseline;
	justify-content: space-between;
	gap: 16px;
}

.counter {
	font-family: var(--font-mono);
	font-size: var(--type-meta-size);
	letter-spacing: var(--type-meta-track);
	color: var(--faint);
	line-height: var(--type-meta-line);
	font-weight: var(--type-meta-weight);
}

.input {
	width: 100%;
	height: 34px;
	margin-top: 8px;
	padding: 0;
	background: transparent;
	border: 0;
	color: var(--ink);
	font-size: 14px;
	line-height: 34px;
}

.input-title {
	height: 46px;
	font-family: var(--font-display);
	font-size: 24px;
	font-weight: 600;
	line-height: 46px;
}

.picker {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
	height: 34px;
	margin-top: 8px;
	cursor: pointer;
}

.picker-value {
	color: var(--ink);
	font-size: var(--type-cta-size);
	line-height: var(--type-cta-line);
	letter-spacing: var(--type-cta-track);
	font-weight: var(--type-cta-weight);
}

.picker-arrow {
	color: var(--faint);
	font-size: 14px;
}

.textarea {
	width: 100%;
	height: 240px;
	margin-top: 12px;
	padding: 0;
	background: transparent;
	border: 0;
	color: var(--ink);
	font-size: 14px;
	line-height: 1.95;
}

/* 发布开关 */
.publish-row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 20px;
	padding: 22px 0;
}

.publish-copy {
	display: flex;
	flex-direction: column;
	gap: 5px;
	min-width: 0;
}

.publish-title {
	font-size: var(--type-h5-size);
	font-weight: var(--type-h5-weight);
	line-height: var(--type-h5-line);
	letter-spacing: var(--type-h5-track);
}

.publish-desc {
	color: var(--muted);
	font-size: var(--type-p2-size);
	line-height: var(--type-p2-line);
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

.publish-row switch {
	transform: scale(0.8);
	transform-origin: right center;
}

/* 保存区 */
.save-row {
	max-width: 520px;
	margin: 28px auto 0;
	text-align: center;
}

.save-row .btn {
	min-height: 50px;
}

.save-note {
	display: block;
	margin-top: 14px;
	color: var(--faint);
	font-size: var(--type-p2-size);
	line-height: var(--type-p2-line);
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

.save-warning {
	display: block;
	margin-top: 10px;
	color: var(--clay);
	font-size: var(--type-caption-size);
	line-height: var(--type-caption-line);
	letter-spacing: var(--type-caption-track);
	font-weight: var(--type-caption-weight);
}

.save-recovered {
	display: block;
	margin-top: 10px;
	color: var(--blue);
	font-size: var(--type-p2-size);
	line-height: var(--type-p2-line);
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

/* 附件 */
.attach-add {
	color: var(--blue);
	font-size: var(--type-p2-size);
	cursor: pointer;
	line-height: var(--type-p2-line);
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

.attach-hint {
	display: block;
	margin-top: 8px;
	color: var(--faint);
	font-size: var(--type-caption-size);
	line-height: var(--type-caption-line);
	letter-spacing: var(--type-caption-track);
	font-weight: var(--type-caption-weight);
}

.attach-list {
	display: flex;
	flex-direction: column;
	gap: 8px;
	margin-top: 14px;
}

.attach-item {
	display: flex;
	align-items: center;
	gap: 10px;
	padding: 10px;
	border: 1px solid var(--line);
	border-radius: var(--r-sm);
	cursor: pointer;
	transition: background-color 0.2s ease, border-color 0.2s ease;
}

.attach-thumb {
	width: 44px;
	height: 44px;
	flex-shrink: 0;
	border-radius: var(--r-sm);
}

.attach-icon {
	display: flex;
	align-items: center;
	justify-content: center;
	width: 44px;
	height: 44px;
	flex-shrink: 0;
	background: var(--blue-wash);
	border-radius: var(--r-sm);
	color: var(--blue);
	font-family: var(--font-mono);
	font-size: var(--type-p2-size);
	line-height: var(--type-p2-line);
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

.attach-copy {
	display: flex;
	flex-direction: column;
	gap: 3px;
	flex: 1;
	min-width: 0;
}

.attach-name {
	overflow: hidden;
	font-size: var(--type-h5-size);
	text-overflow: ellipsis;
	white-space: nowrap;
	line-height: var(--type-h5-line);
	letter-spacing: var(--type-h5-track);
	font-weight: var(--type-h5-weight);
}

.attach-meta {
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: var(--type-meta-size);
	line-height: var(--type-meta-line);
	letter-spacing: var(--type-meta-track);
	font-weight: var(--type-meta-weight);
}

.attach-remove {
	flex-shrink: 0;
	color: var(--clay);
	font-size: var(--type-p2-size);
	cursor: pointer;
	line-height: var(--type-p2-line);
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

@media (hover: hover) {
	.attach-item:hover {
		background: var(--hover);
		border-color: var(--line-strong);
	}
}

@media (min-width: 900px) {
	.page-head {
		padding-top: 64px;
	}

	.sheet {
		max-width: 780px;
		margin: 0 auto;
		padding: 0 32px;
	}

	.field-row {
		flex-direction: row;
		gap: 36px;
	}

	.field-row .half {
		flex: 1;
		min-width: 0;
	}

	.field-row .half + .half {
		border-bottom: 1px solid var(--line);
	}
}
/* Workspace layout changes UI density only; body fonts remain independent. */
.editor-shell { max-width: 1680px; width: calc(100% - 48px); }
.editor-workspace { display: grid; grid-template-columns: 240px minmax(0,1fr); gap: 24px; align-items: start; }
.editor-main { min-width: 0; }
.editor-sidebar { position: sticky; top: 106px; border: 1px solid var(--line); border-radius: var(--r-lg); padding: 14px; max-height: calc(100vh - 130px); overflow-y: auto; background: #fff; }
.theme-dark .editor-sidebar, .theme-dark .sheet { background: #000; }
.sheet { background: #fff; overflow: visible; max-width: none; width: 100%; box-sizing: border-box; }
.sheet::before { display: none; }
.sidebar-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 12px; }
.sidebar-note { display: flex; flex-direction: column; align-items: flex-start; text-align: left; padding: 12px; margin: 4px 0; background: transparent; color: var(--ink); line-height: 1.5; font-size: 13px; border-radius: 8px; overflow-wrap: anywhere; }
.sidebar-note::after { border: 0; }
.sidebar-note.is-current { background: var(--blue-wash); }
.sidebar-category { display: block; color: var(--muted); font-size: 12px; margin-top: 4px; }
.sidebar-note > text:first-child { color: var(--ink); font-size: 14px; font-weight: 600; line-height: 21px; }
.sidebar-note .sidebar-category { display: inline-block; width: fit-content; max-width: 100%; box-sizing: border-box; padding: 1px 7px; margin-top: 6px; border: 1px solid var(--line); border-radius: 999px; color: var(--muted); font-size: 11px; font-weight: 400; line-height: 18px; }
.sidebar-head > text { display:flex;align-items:center;gap:9px;font:500 21px/30px var(--font-display);letter-spacing:-.03em; }
.sidebar-head > text::before{content:'';width:3px;height:17px;border-radius:2px;background:linear-gradient(var(--hero-bands-b),var(--hero-bands-c))}
.edit-tools { position: sticky; top: 94px; z-index: 8; background: #fff; border-bottom: 1px solid var(--line); }
.theme-dark .edit-tools { background: #000; }
.field-body { min-height: 560px; }
@media (max-width: 900px) { .editor-shell { width: calc(100% - 32px); } .editor-workspace { grid-template-columns: minmax(0,1fr); } .editor-sidebar { position: static; max-height: 170px; } .edit-tools { position: static; } }
@media (max-width: 520px) { .editor-shell { width: calc(100% - 24px); } .sheet { padding: 0 16px; } .edit-tool { padding: 8px; min-height: 36px; } .field-body { min-height: 420px; } }

/* Metadata occupies the space beside the introduction, leaving one writing canvas. */
.editor-intro { display: grid; grid-template-columns: minmax(0, 1fr) minmax(360px, .95fr); gap: 40px; align-items: start; margin-bottom: 28px; }
.editor-intro .page-head { margin-bottom: 0; min-width: 0; }
.editor-note-settings { position: relative; min-width: 0; max-height: 328px; overflow-y: auto; padding: 0 20px; border: 1px solid var(--line-strong); border-radius: var(--r-lg); background: #fff; }
.theme-dark .editor-note-settings { background: #000; }
.editor-note-settings .field-row { flex-direction: row; gap: 20px; }
.editor-note-settings .half { flex: 1; min-width: 0; }
.editor-note-settings .field { padding: 12px 0; }
.editor-note-settings .attach-list { max-height: 156px; overflow-y: auto; }
.editor-note-settings .attach-hint { margin-top: 6px; }
.editor-note-settings .publish-row { padding: 12px 0; }
.editor-note-settings .publish-title { font-size: 14px; line-height: 22px; }
.editor-note-settings .publish-desc { font-size: 12px; line-height: 18px; }
.field-body { position: relative; padding-top: 12px; }
.writing-counter { display: block; text-align: right; margin-top: 18px; }
@media (max-width: 1050px) { .editor-intro { grid-template-columns: minmax(0, 1fr); gap: 20px; } .editor-note-settings { max-height: none; overflow: visible; } }
@media (max-width: 520px) { .editor-note-settings { padding: 0 14px; } .editor-note-settings .field-row { flex-direction: column; gap: 0; } }

/* Topmost formatting capsule. Every icon keeps a title and accessible label. */
.editor-toolbar-head { position: sticky; top: calc(68px + var(--status-bar-height, 0px) + env(safe-area-inset-top, 0px)); z-index: 25; box-sizing: border-box; width: 100%; padding: 6px 12px; background: #fff; }
.theme-dark .editor-toolbar-head { background: #000; }
.editor-toolbar-capsule { max-width: 1680px; margin: 0 auto; padding: 4px 8px; border: 1px solid var(--line-strong); border-radius: 999px; overflow: hidden; }
.editor-toolbar-scroll { width: 100%; height: 38px; white-space: nowrap; }
.editor-format-row { display: flex; align-items: center; gap: 4px; width: max-content; min-width: 100%; height: 38px; }
.editor-format-row > picker { flex-shrink: 0; }
.editor-format-button { display: inline-flex; align-items: center; justify-content: center; flex: 0 0 auto; width: 36px; height: 36px; min-height: 36px; padding: 0; margin: 0; color: var(--ink); background: transparent; border: 0; border-radius: 999px; line-height: 24px; }
.editor-format-button::after { border: 0; }
.editor-format-button[disabled] { opacity: .3; }
.editor-format-button.is-on { background: var(--blue-wash); color: var(--blue); }
.editor-format-button:focus-visible { outline: 2px solid var(--blue); outline-offset: -2px; }
.editor-format-button.toolbar-pick { width: 48px; gap: 3px; }
.toolbar-pick > text { font-size: 10px; line-height: 1; }
.editor-tool-divider { flex: 0 0 1px; height: 22px; margin: 0 6px; background: var(--line); }
@media (hover: hover) { .editor-format-button:not([disabled]):hover { background: var(--blue-wash); } }
@media (max-width: 899px) { .editor-toolbar-head { top: calc(60px + var(--status-bar-height, 0px) + env(safe-area-inset-top, 0px)); } }

/* Four metadata cells and two independent native scroll panes. */
.editor-intro { grid-template-columns: minmax(0, .9fr) minmax(420px, 1fr); gap: 24px; margin-bottom: 16px; }
.editor-intro .page-head { padding: 20px 0 10px; }
.editor-note-settings { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); max-height: none; overflow: hidden; padding: 0 12px; }
.editor-note-settings .field-row { flex-direction: column; gap: 8px; padding: 12px; border-right: 1px solid var(--line); border-bottom: 1px solid var(--line); }
.editor-note-settings .field-row .half, .editor-note-settings .field-row .half + .half { flex: none; padding: 0; border: 0; }
.editor-note-settings .field-attach { min-width: 0; padding: 12px; border-bottom: 1px solid var(--line); }
.editor-note-settings .field-attach .label-row { flex-wrap: wrap; gap: 8px; }
.editor-cloud-settings { min-width: 0; padding: 12px; border-right: 1px solid var(--line); }
.editor-cloud-settings :deep(.note-attachments) { margin: 0; padding: 0; border-top: 0; }
.editor-note-settings .publish-row { min-width: 0; padding: 12px; align-items: center; }
.editor-workspace { height: clamp(400px, calc(100svh - 330px), 780px); min-height: 0; gap: 16px; align-items: stretch; }
.editor-sidebar, .editor-main { box-sizing: border-box; height: 100%; min-height: 0; max-height: none; overflow: hidden; overscroll-behavior-y: contain; }
.editor-sidebar { position: relative; top: auto; padding: 12px; }
.editor-workspace :deep(.uni-scroll-view) { overscroll-behavior-y: contain; }
.sidebar-head { margin-bottom: 8px; }
.sidebar-note { padding: 8px 10px; margin: 2px 0; }
.editor-main .sheet > .field:first-child { padding: 14px 0; }
@media (max-width: 1050px) { .editor-intro { grid-template-columns: minmax(0, 1fr); gap: 12px; } }
@media (max-width: 900px) { .editor-workspace { height: clamp(560px, 75svh, 900px); grid-template-rows: 140px minmax(0, 1fr); } .editor-sidebar { height: 100%; max-height: none; } }
@media (max-width: 520px) { .editor-note-settings { padding: 0; } .editor-note-settings .field-row { gap: 6px; } }

/* IDE layout: all decoration and note properties stay in the left dock. */
.editor-workspace { grid-template-columns: 300px minmax(0,1fr); height: calc(100svh - 96px); min-height: 440px; max-height: none; margin-top: 12px; }
.editor-sidebar-intro .page-head { padding: 0 4px 12px; }
.editor-sidebar-intro .eyebrow { font-size: 10px; line-height: 16px; }
.editor-sidebar-intro .page-title { position:relative;margin-top:6px;padding-bottom:12px;font-family:var(--font-display);font-size:27px;font-weight:500;line-height:37px;letter-spacing:-.04em; }
.editor-sidebar-intro .page-title::after{content:'';position:absolute;left:0;bottom:0;width:38px;height:2px;background:linear-gradient(90deg,var(--hero-bands-b),var(--hero-bands-c));border-radius:2px}
.editor-sidebar-intro .title-english { margin-top: 4px; font-size: 12px; line-height: 18px; letter-spacing: 0; white-space: normal; }
.editor-sidebar-intro .page-desc { margin-top: 6px; font-size: 12px; line-height: 18px; }
.sidebar-guide { margin: 0 4px 12px; padding: 0; color: var(--blue); background: transparent; border: 0; text-align: left; font-size: 12px; line-height: 22px; }
.sidebar-guide::after { border: 0; }
.sidebar-tabs { display: flex; gap: 4px; padding: 3px; margin-bottom: 12px; border: 1px solid var(--line); border-radius: 999px; }
.sidebar-tabs button { flex: 1; margin: 0; padding: 6px 12px; font-size: 12px; line-height: 20px; background: transparent; color: var(--muted); border: 0; border-radius: 999px; }
.sidebar-tabs button::after { border: 0; }
.sidebar-tabs button.active { color: var(--ink); background: var(--blue-wash); }
.editor-sidebar .editor-note-settings { display: grid; grid-template-columns: minmax(0,1fr); gap: 14px; margin-top: 4px; padding: 0; background: transparent; border: 0; overflow: visible; }
.editor-sidebar .editor-note-settings .field-row,.editor-sidebar .editor-note-settings .field-attach,.editor-sidebar .editor-cloud-settings,.editor-sidebar .editor-note-settings .publish-row { border: 0; padding: 12px 4px; border-bottom: 1px solid var(--line); }
.editor-sidebar .editor-cloud-settings :deep(.na-eyebrow) { display: none; }
.editor-main { display: flex; flex-direction: column; overflow: hidden; }
.editor-main .editor-toolbar-head { position: relative; top: auto; flex: 0 0 auto; padding: 0 0 10px; }
.editor-writing-scroll { flex: 1; height: 0; min-height: 0; width: 100%; }
.sidebar-context { position: fixed; z-index: 90; width: 200px; padding: 6px; border: 1px solid var(--line-strong); border-radius: 12px; background: #fff; box-shadow: 0 12px 36px #0003; }
.theme-dark .sidebar-context { background: #000; }
.sidebar-context button { display: block; width: 100%; padding: 8px 12px; margin: 0; border: 0; border-radius: 6px; text-align: left; background: transparent; color: var(--ink); font-size: 13px; line-height: 20px; }
.sidebar-context button::after { border: 0; }
.sidebar-context button:hover { background: var(--blue-wash); }
.sidebar-context button.danger { color: var(--clay); }
@media (max-width:900px) { .editor-workspace { grid-template-columns: minmax(0,1fr); grid-template-rows: 220px minmax(0,1fr); height: max(680px, calc(100svh - 88px)); } }
.editor-main{position:relative}
.editor-note-popover{position:absolute;z-index:40;top:56px;left:0;width:min(440px,100%);max-height:min(60vh,520px);overflow-y:auto;padding:18px;box-sizing:border-box;border:1px solid var(--line-strong);border-radius:16px;background:#fff;box-shadow:var(--shadow-md);outline:none}
.theme-dark .editor-note-popover{background:#000}
.note-panel-head{display:flex;align-items:center;justify-content:space-between;font-size:14px;font-weight:600}
.note-panel-head button{margin:0;padding:0;width:30px;height:30px;border:0;border-radius:999px;background:var(--blue-wash);color:var(--ink);font-size:20px;line-height:30px}
.note-panel-head button::after{border:0}
.editor-note-popover .field,.editor-note-popover .editor-cloud-settings{border:0;padding:12px 0}
.editor-note-popover .label-row{flex-wrap:wrap;gap:8px}
.editor-note-popover .editor-cloud-settings :deep(.note-attachments){margin:0;padding:0;border:0}
.editor-save-actions{display:flex;justify-content:center;align-items:center;gap:24px;flex-wrap:wrap}
.editor-save-actions .btn{min-width:160px}
.editor-save-actions .publish-row{padding:0;gap:12px}
.editor-save-actions .publish-title{font-size:13px;line-height:20px}
.editor-review-row{display:flex;align-items:center;justify-content:space-between;gap:20px;margin-top:24px;padding:20px 0;border-top:1px solid var(--line)}
.editor-review-title{display:block;font-size:14px;line-height:22px;font-weight:500}.editor-review-desc{display:block;margin-top:5px;color:var(--muted);font-size:12px;line-height:20px}.editor-review-row switch{flex-shrink:0}
</style>
