<template>
	<view class="page page-editor" :class="[{ 'theme-dark': isDark }, paletteClass]">
		<app-header :back="true" action="保存" :status="saveStatusText" @action="saveNow" />

		<view class="shell">
			<!-- 页头 -->
			<view class="page-head">
				<text class="page-title">{{ isNewNote ? '写一条笔记' : '编辑笔记' }}</text>
				<text class="title-english" lang="en">Writer · Draft</text>
				<text class="page-desc">先记下来，之后再慢慢整理。</text>
			</view>

			<!-- 表单 -->
			<view class="sheet">
				<view class="edit-tools">
					<button class="edit-tool" :disabled="!canUndo" @click="undoEdit">↶ 撤销</button>
					<button class="edit-tool" :disabled="!canRedo" @click="redoEdit">↷ 重做</button>
					<button class="edit-tool" @click="previewMarkdown = !previewMarkdown">{{ previewMarkdown ? '继续编辑' : '预览 Markdown' }}</button>
					<picker :range="cardNames" :disabled="!loaded" @change="addSelectedCard"><view class="edit-tool">＋ 公式</view></picker>
					<button class="edit-tool" :disabled="!loaded" @click="symbolsOpen = true">＋ 字符</button>
					<button class="edit-tool" @click="sourceMode = !sourceMode; previewMarkdown = false">{{ sourceMode ? '排版编辑' : 'Markdown 源码' }}</button>
				</view>
				<view class="field">
					<text class="label">标题 / Title</text>
					<input
						class="input input-title"
						v-model="title"
						:disabled="!loaded"
						placeholder="给这条笔记起个标题"
						placeholder-style="color: var(--faint)"
						maxlength="60"
						@blur="flushSave"
					/>
				</view>

				<view class="field-row">
					<view class="field half">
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
					</view>

					<view class="field half">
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
					</view>
				</view>

				<view class="field field-body">
					<view class="label-row">
						<text class="label">正文 / Body</text>
					<text class="counter">{{ visibleLength }} 字{{ cards.length ? ' · ' + cards.length + ' 个公式' : '' }}</text>
					</view>

					<note-document v-if="previewMarkdown" :content="content" :cards="cards" @update-card="updateCardById" />
					<note-body-editor v-else-if="!sourceMode" v-model="content" :cards="cards" :disabled="!loaded" @cursor="rememberCursor" @blur="flushSave" @update-card="updateCardById" @remove-card="removeCardById" @place-card="placeCard" @undo="undoEdit" @redo="redoEdit" />
					<textarea
						v-else
						class="textarea"
						v-model="content"
						:disabled="!loaded"
						placeholder="记录此刻的想法…"
						placeholder-style="color: var(--faint)"
						:maxlength="-1"
						@input="rememberCursor"
						@blur="bodyBlur"
					/>
					<text class="attach-hint">输入 #、列表、引用、加粗等 Markdown 语法后按空格，自动排版；支持 $公式$、==高亮==、~下划线~、~~删除线~~。也可用「＋ 公式」「＋ 字符」插入，或切到 Markdown 源码。</text>
				</view>


				<view class="field field-attach">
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
				</view>

				<note-attachments v-if="loaded" ref="cloudAttachmentsPanel" :note="attachmentNote" :local-files="attachments" :editable="!denied" @uploaded="rememberUploadedAttachment" @removed="forgetCloudAttachment" />

				<view class="publish-row">
					<view class="publish-copy">
						<text class="publish-title">公开分享</text>
						<text class="publish-desc">
							{{
								user.cloud
									? '开启后会出现在共享广场，并推送到云端'
									: '开启后会出现在共享广场（本地演示，登录云端后同步）'
							}}
						</text>
					</view>

					<switch
						:checked="published"
						:disabled="!loaded"
						:color="switchColor"
						@change="published = $event.detail.value"
					/>
				</view>
			</view>

			<!-- 保存 -->
			<view class="save-row">
				<view class="btn btn-primary btn-block" @click="saveNow">保存笔记</view>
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
		</view>
		<symbol-picker v-if="symbolsOpen" @close="symbolsOpen = false" @insert="insertSymbol" />
		<app-footer />
	</view>
</template>

<script setup>
import AppFooter from '../../components/app-footer/app-footer.vue'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { onHide, onLoad, onShow, onUnload } from '@dcloudio/uni-app'
import { isDark } from '../../src/theme.js'
import { currentAccent, paletteClass } from '../../src/core/palette.js'
import AppHeader from '../../components/app-header/app-header.vue'
import NoteBodyEditor from '../../components/note-body-editor/note-body-editor.vue'
import SymbolPicker from '../../components/symbol-picker/symbol-picker.vue'
import { insertCharacter } from '../../src/core/symbols.js'
import NoteDocument from '../../components/note-document/note-document.vue'
import { insertCardReference, removeCardReference, mergeImportedDocument, editorDocumentBlocks } from '../../src/core/noteDocument.js'
import NoteAttachments from '../../components/note-attachments/note-attachments.vue'
import { linkCloudAttachment, unlinkCloudAttachment } from '../../src/core/attachmentLinks.js'
import { createEditHistory } from '../../src/core/editHistory.js'
import { extractFormulaCardsFromMarkdown } from '../../src/core/export.js'
import { createFormulaCard, decodeFormulaCard, formulaTemplates, getFormulaTemplate, normalizeFormulaCards } from '../../src/core/formulaCards.js'
import { ensureNotesLoaded, getNoteById, saveNote, createNoteId, storeState } from '../../src/core/notesStore.js'
import { ensureUserLoaded, user } from '../../src/core/userStore.js'
import { canEditNote, currentAuthorName } from '../../src/core/permissions.js'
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
	// 从其他页面返回时确保数据层已经就绪；若期间退出登录，重新校验编辑权
	ensureNotesLoaded()
	ensureUserLoaded()
	if (loaded.value && !verifyEditorIdentity()) return

	if (loaded.value && currentId.value) {
		const note = getNoteById(currentId.value)
		if (note && !canEditNote(note)) denyEdit()
	}
})

// 切后台 / 切标签页 / 跳转离开：先同步写草稿，再尽力提交 IDB
onHide(() => {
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

	window.addEventListener('pagehide', handlePageHide)
	window.addEventListener('beforeunload', handlePageHide)

	if (typeof document !== 'undefined') {
		document.addEventListener('visibilitychange', handleVisibilityChange)
	}
}

function unbindDomEvents() {
	if (!domBound || typeof window === 'undefined') return
	domBound = false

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
	font-size: var(--type-p1-size);
	line-height: var(--type-p1-line);
	letter-spacing: var(--type-p1-track);
	font-weight: var(--type-p1-weight);
}

.input-title {
	height: 46px;
	font-family: var(--font-display);
	font-size: var(--type-h3-size);
	font-weight: var(--type-h3-weight);
	line-height: var(--type-h3-line);
	letter-spacing: var(--type-h3-track);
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
	font-size: var(--type-p1-size);
	line-height: var(--type-p1-line);
	letter-spacing: var(--type-p1-track);
	font-weight: var(--type-p1-weight);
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
</style>
