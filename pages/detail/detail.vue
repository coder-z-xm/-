<template>
	<view class="page page-detail" :class="[{ 'theme-dark': isDark }, paletteClass]">
		<app-header :back="true" :action="canEdit ? '编辑' : ''" @action="edit" />

		<view class="shell">
			<!-- 正文 -->
			<view class="article" v-if="note" @contextmenu="removeNote">
				<view class="article-head">
					<view class="article-meta">
						<text class="article-category">{{ note.category }}</text>
						<text class="article-dot">·</text>
						<text class="article-date">{{ formatUpdatedAt(note.updatedAt) }}</text>
						<text class="article-theme">
							{{ paletteMode === 'auto' ? '自动轮播' : '手动配色' }} · {{ paletteInfo.name }}
						</text>
					</view>

					<text class="article-title">{{ note.title }}</text>
					<note-metrics ref="metricPanel" :note="note" record-view explain />

					<view class="article-byline">
						<view class="byline-avatar"><profile-avatar :src="user.loggedIn && note.ownerId === user.id ? user.avatar : ''" :name="note.author" /></view>
						<text class="byline-name">{{ note.author }}</text>
						<text class="byline-sep">/</text>
						<text class="byline-tags">{{ note.tags.map(tag => '#' + tag).join('　') }}</text>
					</view>
				</view>

				<view class="article-rule"></view>

				<view class="article-body">
					<text v-if="note.cards && note.cards.length" class="card-session-hint">可以试调参数；{{ canEdit ? '点击保存参数写入笔记。' : '调整仅在当前页面生效。' }}</text>
					<note-document :content="note.content || note.summary" :cards="note.cards || []" :card-drafts="cardDrafts" :saveable="canEdit" @update-card="cardDrafts[$event.id] = $event" @save-card="saveCard" />
				</view>

				<view v-if="note.attachments && note.attachments.length" class="article-attachments">
					<text class="article-attach-title">附件 / Files</text>

					<view
						v-for="file in note.attachments"
						:key="file.id"
						class="article-attach"
						@click="openAttachment(file)"
					>
						<image
							v-if="file.kind === 'image'"
							class="article-attach-thumb"
							:src="file.dataUrl"
							mode="aspectFill"
						/>
						<view v-else class="article-attach-icon">
							{{ file.kind === 'pdf' ? 'PDF' : 'FILE' }}
						</view>

						<view class="article-attach-copy">
							<text class="article-attach-name">{{ file.name }}</text>
							<text class="article-attach-meta">
								{{ formatFileSize(file.size) }} ·
								{{ file.kind === 'pdf' ? 'PDF' : '图片' }}
							</text>
						</view>

						<text class="article-attach-open">打开</text>
					</view>
				</view>

				<note-attachments :note="note" :local-files="note.attachments || []" :editable="canEdit" @uploaded="rememberUploadedAttachment" @removed="forgetCloudAttachment" />

				<view class="article-actions">
					<text class="article-action" @click="exportMarkdown">↓ 导出 Markdown</text>
					<text class="article-action" @click="exportPdf">⎙ 打印 / PDF</text>
					<text v-if="canEdit" class="article-action" @click="openHistory">◷ 历史版本</text>
					<text v-if="canEdit && Number(note.cloudVersion) > 0" class="article-action" @click="copyRestrictedLink">↗ 复制授权链接</text>
					<text v-if="qrShare && qrShare.ok" class="article-action" @click="openQrShare">
						⛶ 二维码分享
					</text>
					<text v-else class="article-action" @click="shareLongNote">↗ 系统分享</text>
				</view>

				<view class="article-end">
					<text class="article-end-mark">知</text>
					<text class="article-end-text">收录于「{{ note.category }}」</text>
				</view>
				<note-discussion v-if="Number(note.cloudVersion) > 0" :note="note" :own="canEdit" />
				<view v-if="canEdit" class="article-delete-zone"><button class="article-delete-button" @click="removeNote">删除这条笔记</button></view>
			</view>

			<!-- 空态 -->
			<view class="article-empty" v-else-if="loadingRemote">
				<text class="empty-title">载入中…</text>
				<text class="empty-desc">正在从云端读取这条笔记。</text>
			</view>

			<view class="article-empty" v-else-if="storeState.ready">
				<text class="empty-title">{{ remoteError || '找不到这条笔记' }}</text>
				<text class="empty-desc">
					{{ remoteError ? '请确认链接是否正确，或换一个账号再试。' : '它可能已被删除，或者链接不完整。' }}
				</text>
				<view class="btn btn-ghost empty-btn" @click="goNotes">返回笔记仓库</view>
			</view>

			<view class="article-empty" v-else>
				<text class="empty-title">载入中…</text>
				<text class="empty-desc">正在读取本机保存的笔记。</text>
			</view>
		</view>

		<view v-if="historyOpen" class="history-overlay" @click.self="historyOpen = false">
			<view class="history-panel">
				<view class="history-head"><text>正文历史版本</text><button class="history-close" @click="historyOpen = false">关闭</button></view>
				<text class="card-session-hint">保留最近 20 个检查点；恢复正文、标题、标签与卡片，沿用当前附件。</text>
				<text v-if="!versions.length" class="card-session-hint">继续编辑后，会自动保留历史版本。</text>
				<view v-for="version in versions" :key="version.id" class="history-item">
					<text>{{ version.title }} · {{ formatUpdatedAt(version.at) }}</text>
					<text class="history-preview">{{ version.content.slice(0, 160) || '交互卡片笔记' }}</text>
					<button class="history-restore" @click="restoreVersion(version)">恢复此版本</button>
				</view>
			</view>
		</view>

		<!-- 底部工具条 -->
		<view class="toolbar" v-if="note">
			<text v-if="canEdit" class="toolbar-item" @click="edit">✎ 编辑</text>
			<text
				class="toolbar-item"
				:class="{ 'is-active': isLiked(note.id) }"
				@click="toggleLike(note.id, note.title)"
			>
				{{ isLiked(note.id) ? '♥' : '♡' }} {{ likeCount(note.id) }}
			</text>
			<text
				class="toolbar-item"
				:class="{ 'is-active': isFavorite(note.id) }"
				@click="toggleFavorite(note.id, note.title)"
			>
				{{ isFavorite(note.id) ? '★ 已收藏' : '☆ 收藏' }}
			</text>
			<text class="toolbar-item" @click="share">↗ 分享</text>
			<text class="toolbar-item" @click="ai">✧ AI 整理</text>
		</view>
		<app-footer />
	</view>
</template>

<script setup>
import ProfileAvatar from '../../components/profile-avatar/profile-avatar.vue'
import AppFooter from '../../components/app-footer/app-footer.vue'
import { computed, ref, watch } from 'vue'
import { onHide, onLoad, onShow, onUnload } from '@dcloudio/uni-app'
import {
	deleteNote,
	ensureNotesLoaded,
	getNoteById,
	refreshNoteFromCloud,
	saveNote,
	storeState,
	visibleNotes as notes
} from '../../src/core/notesStore.js'
import { cloudGetNote } from '../../src/core/cloud.js'
import { fromCloudNote } from '../../src/core/cloudModel.js'
import { ensureUserLoaded, user } from '../../src/core/userStore.js'
import { canEditNote, canReadNote } from '../../src/core/permissions.js'
import { getSharedSample } from '../../src/data/sharedSamples.js'
import {
	ensureSocialLoaded,
	isFavorite,
	isLiked,
	likeCount,
	toggleFavorite,
	toggleLike,
	syncSocialFromCloud
} from '../../src/core/socialStore.js'
import {
	exportNoteMarkdown,
	noteToMarkdown,
	printNotes
} from '../../src/core/export.js'
import { buildQrShare, systemShare } from '../../src/core/qrshare.js'
import { copyNoteLink } from '../../src/core/share.js'
import { recordWebActivity } from '../../src/core/webActivity.js'
import { formatUpdatedAt } from '../../src/core/format.js'
import { formatFileSize, openAttachment } from '../../src/core/fileImport.js'
import { isDark } from '../../src/theme.js'
import {
	paletteClass,
	paletteInfo,
	paletteMode
} from '../../src/core/palette.js'
import AppHeader from '../../components/app-header/app-header.vue'
import NoteDocument from '../../components/note-document/note-document.vue'
import NoteMetrics from '../../components/note-metrics/note-metrics.vue'
import NoteDiscussion from '../../components/note-discussion/note-discussion.vue'
import NoteAttachments from '../../components/note-attachments/note-attachments.vue'
import { linkCloudAttachment, unlinkCloudAttachment } from '../../src/core/attachmentLinks.js'
import { createNoteAccessReader } from '../../src/core/noteAccess.js'
import { normalizeFormulaCards } from '../../src/core/formulaCards.js'
import { listNoteVersions, recordNoteVersion } from '../../src/core/noteHistory.js'

const id = ref('')
const metricPanel = ref(null)
const remoteNote = ref(null)
const remoteDenied=ref(false)
const remoteError = ref('')
const loadingRemote = ref(false)
const cardDrafts = ref(Object.create(null))
const historyOpen = ref(false)
const versions = ref([])
const sharedFor = ref('')
let requestEpoch = 0
let sharedTimer = null
const readAccess = createNoteAccessReader({ getNote: noteId => {
	const cached = getNoteById(noteId)
	return cached && Number(cached.cloudVersion) > 0 ? refreshNoteFromCloud(noteId) : cloudGetNote(noteId)
} })

onLoad(async options => {
	id.value = options?.id ? safeDecode(options.id) : ''
	ensureUserLoaded()
	await ensureNotesLoaded()
	await loadRemoteIfNeeded()
	syncSocialFromCloud([id.value]).catch(() => {})
})

onShow(() => {
	// 登录 / 退出后重新计算阅读权与编辑权
	ensureUserLoaded()
	ensureSocialLoaded()
	loadRemoteIfNeeded()
	startSharedRefresh()
})

function stopSharedRefresh() { if (sharedTimer) clearInterval(sharedTimer); sharedTimer = null }
function startSharedRefresh() {
	stopSharedRefresh()
	sharedTimer = setInterval(() => {
		if (sharedFor.value && (typeof document === 'undefined' || !document.hidden)) loadRemoteIfNeeded()
	}, 10000)
}
onHide(() => { stopSharedRefresh(); requestEpoch++; loadingRemote.value = false })
onUnload(() => { stopSharedRefresh(); requestEpoch++ })
watch(() => [user.cloud, user.loggedIn, user.id], () => {
	requestEpoch++
	sharedFor.value = ''
	remoteNote.value = null
	remoteDenied.value=false
	cardDrafts.value = Object.create(null)
	loadingRemote.value = false
	if (storeState.ready && id.value) loadRemoteIfNeeded()
}, { flush: 'sync' })

function safeDecode(value) {
	try {
		return decodeURIComponent(value)
	} catch (error) {
		return value
	}
}

const localNote = computed(() => notes.find(item => item.id === id.value) || getSharedSample(id.value))
const note = computed(() => remoteDenied.value?null:localNote.value || (canReadNote(remoteNote.value) || user.cloud && user.loggedIn && sharedFor.value === user.id ? remoteNote.value : null))

/**
 * 本机没有可读副本时，按 ID 从云端取一次：
 * 公开笔记可匿名读，私有笔记由服务端按 token 判断。
 * 取到的内容只放内存，不写入本机库。
 */
async function loadRemoteIfNeeded() {
	if (!storeState.ready || !id.value || loadingRemote.value) {
		return
	}

	const raw = getNoteById(id.value)
	if (getSharedSample(id.value) || raw && !Number(raw.cloudVersion)) return

	loadingRemote.value = true
	remoteError.value = ''
	const epoch = ++requestEpoch

	try {
		const result = await readAccess(id.value)
		if (epoch !== requestEpoch) return
		const mapped = fromCloudNote(result.note)
		if (mapped && (canReadNote(mapped) || result.sharedFor && result.sharedFor === user.id)) {
			remoteDenied.value=false
			sharedFor.value = result.sharedFor
			remoteNote.value = mapped
		}
	} catch (error) {
		if (epoch !== requestEpoch) return
		if (['FORBIDDEN', 'NOT_FOUND', 'NOT_AVAILABLE', 'SESSION_CHANGED'].includes(error?.code)) {
			remoteDenied.value=true
			sharedFor.value = ''
			remoteNote.value = null
		}
		if (['FORBIDDEN', 'NOT_AVAILABLE'].includes(error?.code)) remoteError.value = '这篇笔记未向当前账号开放'
		else if (error?.code === 'NOT_FOUND') remoteError.value = '这条笔记不存在或已删除'
	} finally {
		if (epoch === requestEpoch) loadingRemote.value = false
	}
}

async function saveCard(card) {
	if (!canEdit.value || !note.value) return
	try {
		const cards = normalizeFormulaCards(note.value.cards).map(item => item.id === card.id ? card : item)
		await saveNote({ ...note.value, cards, updatedAt: Date.now() })
		delete cardDrafts.value[card.id]
		uni.showToast({ title: '参数已保存', icon: 'none' })
	} catch (error) { uni.showToast({ title: error.message || '保存失败', icon: 'none' }) }
}

async function rememberUploadedAttachment({ localId, file }) {
	if (!canEdit.value) return
	try { await saveNote({ ...note.value, attachments: linkCloudAttachment(note.value.attachments, localId, file), updatedAt: Date.now() }) }
	catch { uni.showToast({ title: '文件已上传，本机标识保存失败，请刷新查看云端附件', icon: 'none' }) }
}
async function forgetCloudAttachment({ id }) {
	if (!canEdit.value) return
	try { await saveNote({ ...note.value, attachments: unlinkCloudAttachment(note.value.attachments, id), updatedAt: Date.now() }) }
	catch { uni.showToast({ title: '云端已删除，本机标识未更新，请刷新', icon: 'none' }) }
}

async function openHistory() {
	if (!canEdit.value) return
	versions.value = await listNoteVersions(note.value)
	historyOpen.value = true
}

function copyRestrictedLink() {
	if (note.value) {
		copyNoteLink(note.value.id)
		recordWebActivity('share', { targetId: note.value.id, title: note.value.title })
	}
}

function restoreVersion(version) {
	if (!canEdit.value || version.noteId !== note.value?.id || version.ownerId !== note.value.ownerId) return
	uni.showModal({ title: '恢复历史版本', content: '当前内容会先保留检查点，然后恢复所选版本。', success: async result => {
		if (!result.confirm || !canEdit.value) return
		try {
			await recordNoteVersion(note.value, 'restore')
			await saveNote({ ...note.value, title: version.title, content: version.content, category: version.category, tags: version.tags, cards: version.cards, updatedAt: Date.now() })
			cardDrafts.value = Object.create(null)
			historyOpen.value = false
			uni.showToast({ title: '版本已恢复', icon: 'none' })
		} catch (error) { uni.showToast({ title: error.message || '恢复失败', icon: 'none' }) }
	} })
}

// 仅从云端拉取的只读副本不直接进编辑器，避免在本机没有完整记录时误覆盖
const canEdit = computed(() => Boolean(localNote.value) && canEditNote(note.value))

// 短内容生成二维码；长内容不显示二维码入口，改用系统分享
const qrShare = computed(() => (note.value ? buildQrShare(note.value) : null))

// 正文里如果开头就是摘要，避免详情页重复显示两次
const body = computed(() => {
	const content = String(note.value?.content || '')
	const summary = String(note.value?.summary || '')

	if (summary && content.startsWith(summary)) {
		return content.slice(summary.length).trim()
	}

	// summary 被截断成「前 80 字 + …」时，正文仍然从完整内容开始
	if (summary.endsWith('…')) {
		const prefix = summary.slice(0, -1)
		if (content.startsWith(prefix)) return content.slice(prefix.length).trim()
	}

	return content === summary ? '' : content
})

function edit() {
	if (!canEdit.value) {
		uni.showToast({ title: '这是别人的笔记，只能查看', icon: 'none' })
		return
	}

	uni.navigateTo({ url: '/pages/editor/editor?id=' + encodeURIComponent(id.value) })
}

function share() {
	if (!note.value) return

	// 短内容走二维码，长内容走系统分享；复制链接保留在二维码页里
	if (qrShare.value?.ok) {
		openQrShare()
		return
	}

	shareLongNote()
}

function exportMarkdown() {
	if (!note.value) return

	const result = exportNoteMarkdown(note.value)
	if (result.ok) {
		metricPanel.value?.recordDownload()
		uni.showToast({ title: '已开始下载 Markdown', icon: 'none' })
		return
	}

	uni.setClipboardData({
		data: noteToMarkdown(note.value),
		success() {
			uni.showToast({ title: '当前平台不支持下载，已复制 Markdown', icon: 'none' })
		}
	})
}

function exportPdf() {
	if (!note.value) return

	const result = printNotes([note.value], note.value.title)
	if (result.ok) return

	uni.showToast({
		title: result.reason === 'popup-blocked' ? '浏览器拦截了打印窗口，请允许弹窗' : '当前平台不支持打印',
		icon: 'none'
	})
}

function openQrShare() {
	if (!note.value) return
	recordWebActivity('share', { targetId: note.value.id, title: note.value.title })
	uni.navigateTo({ url: '/pages/qrcode/qrcode?id=' + encodeURIComponent(note.value.id) })
}

async function shareLongNote() {
	if (!note.value) return

	const result = await systemShare(note.value)
	if (result.ok) {
		recordWebActivity('share', { targetId: note.value.id, title: note.value.title })
		uni.showToast({ title: '已打开系统分享', icon: 'none' })
		return
	}

	if (result.reason === 'cancelled') return

	uni.setClipboardData({
		data: result.text,
		success() {
			recordWebActivity('share', { targetId: note.value.id, title: note.value.title })
			uni.showToast({ title: '当前环境不支持系统分享，已复制全文', icon: 'none' })
		}
	})
}

function removeNote(event) {
	// 输入框 / 可编辑区域保留浏览器右键（粘贴等），不触发删除
	if (event?.target?.closest?.('input, textarea, [contenteditable="true"]')) return
	event?.preventDefault?.()

	if (!note.value) return
	if (!canEdit.value) {
		uni.showToast({ title: '只能删除自己的笔记', icon: 'none' })
		return
	}

	uni.showModal({
		title: '删除笔记',
		content: user.cloud
			? '将删除本机与云端副本，本机回收站会保留 30 天，恢复后是新的私有副本。'
			: '本机回收站会保留 30 天，确定删除这条笔记？',
		confirmColor: '#b45309',
		success(result) {
			if (!result.confirm) return

			// 不要把 async 函数直接当 success 回调：uni 会等返回值，弹窗迟迟不关
			performDelete()
		}
	})
}

async function performDelete() {
	try {
		const outcome = await deleteNote(id.value)
		if (!outcome.ok) {
			uni.showToast({ title: '没有删除权限', icon: 'none' })
			return
		}

		uni.showToast({
			title: outcome.cloudDeletePersisted === false ? '已移入回收站，云端删除记录暂未保存，请保留页面重试同步' : '已移入本机回收站',
			icon: 'none', duration: outcome.cloudDeletePersisted === false ? 3500 : 1500
		})
		setTimeout(leaveDetail, 350)
	} catch (error) {
		uni.showToast({ title: error?.message || '删除失败，请重试', icon: 'none' })
	}
}

function leaveDetail() {
	const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : []

	if (pages.length > 1) {
		uni.navigateBack()
		return
	}

	goNotes()
}

function ai() {
	uni.showToast({ title: 'AI 功能预留中', icon: 'none' })
}

function goNotes() {
	uni.switchTab({ url: '/pages/notes/notes' })
}
</script>

<style scoped>
.article-cards { display: grid; gap: 16px; margin: 28px 0; }
.card-session-hint { display: block; color: var(--muted); font-size: var(--type-caption-size); line-height: var(--type-caption-line); letter-spacing: var(--type-caption-track); font-weight: var(--type-caption-weight); }
.history-overlay { position: fixed; inset: 0; z-index: 2000; display: grid; place-items: center; padding: 20px; background: var(--overlay); }
.history-panel { width: 100%; max-width: 680px; max-height: 80vh; overflow: auto; padding: 24px; background: var(--paper); color: var(--ink); border-radius: var(--r-lg); box-sizing: border-box; }
.history-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 14px; }
.history-close, .history-restore { margin: 0; padding: 6px 12px; font-size: var(--type-p2-size); color: var(--ink); background: var(--card); border: 1px solid var(--line); line-height: var(--type-p2-line); letter-spacing: var(--type-p2-track); font-weight: var(--type-p2-weight); }
.history-item { display: grid; gap: 10px; padding: 18px 0; border-bottom: 1px solid var(--line); }
.history-preview { color: var(--muted); white-space: pre-wrap; overflow-wrap: anywhere; font-size: var(--type-p2-size); line-height: var(--type-p2-line); letter-spacing: var(--type-p2-track); font-weight: var(--type-p2-weight); }
.page-detail {
	padding-bottom: 140px;
}

/* 文章容器：一张浮起的纸 */
.article {
	max-width: 760px;
	margin: 32px auto 0;
	padding: 40px 24px 36px;
	background: linear-gradient(180deg, var(--panel-top) 0%, var(--panel-bottom) 100%);
	border: 1px solid var(--surface-border);
	border-radius: var(--r-lg);
	box-shadow: var(--shadow-lg), var(--edge-highlight);
}

.article-meta {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	row-gap: 6px;
	gap: 10px;
}

.article-category {
	padding: 4px 8px;
	background: linear-gradient(180deg, var(--tint-top) 0%, var(--tint-bottom) 100%);
	border-radius: var(--r-sm);
	box-shadow: inset 0 1px 0 var(--surface-highlight);
	color: var(--blue);
	font-size: var(--type-meta-size);
	letter-spacing: var(--type-meta-track);
	white-space: nowrap;
	line-height: var(--type-meta-line);
	font-weight: var(--type-meta-weight);
}

.article-dot {
	color: var(--faint);
	font-family: var(--font-mono);
}

.article-date {
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: var(--type-meta-size);
	letter-spacing: var(--type-meta-track);
	text-transform: uppercase;
	white-space: nowrap;
	line-height: var(--type-meta-line);
	font-weight: var(--type-meta-weight);
}

.article-theme {
	margin-left: auto;
	padding: 3px 8px;
	background: var(--blue-wash);
	border: 1px solid var(--blue-line);
	border-radius: var(--r-sm);
	color: var(--blue);
	font-family: var(--font-mono);
	font-size: var(--type-p2-size);
	letter-spacing: var(--type-p2-track);
	white-space: nowrap;
	line-height: var(--type-p2-line);
	font-weight: var(--type-p2-weight);
}

@media (max-width: 420px) {
	.article-theme {
		margin-left: 0;
	}
}

.article-title {
	display: block;
	margin-top: 20px;
	font-family: var(--font-display);
	font-size: clamp(30px, 6vw, 46px);
	font-weight: 600;
	line-height: 1.25;
}

/* 作者信息 */
.article-byline {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 9px;
	margin-top: 22px;
}

.byline-avatar {
	display: flex;
	align-items: center;
	justify-content: center;
	width: 28px;
	height: 28px;
	background: linear-gradient(160deg, var(--tint-soft-top) 0%, var(--tint-soft-bottom) 100%);
	border-radius: var(--r-sm);
	box-shadow: inset 0 1px 0 var(--surface-highlight), 0 4px 10px -7px var(--blue-glow);
	color: var(--blue);
	font-family: var(--font-display);
	font-size: 12px;
	line-height: 1;
}

.byline-name {
	font-size: var(--type-h5-size);
	font-weight: var(--type-h5-weight);
	line-height: var(--type-h5-line);
	letter-spacing: var(--type-h5-track);
}

.byline-sep {
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: var(--type-p2-size);
	line-height: var(--type-p2-line);
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

.byline-tags {
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: var(--type-meta-size);
	letter-spacing: var(--type-meta-track);
	line-height: var(--type-meta-line);
	font-weight: var(--type-meta-weight);
}

.article-rule {
	height: 1px;
	margin: 34px 0;
	background: linear-gradient(90deg, rgba(18, 18, 17, 0) 0%, var(--line-strong) 18%, var(--line) 82%, rgba(18, 18, 17, 0) 100%);
}

/* 正文排版 */
.article-body {
	display: flex;
	flex-direction: column;
	gap: 26px;
}

.article-lead {
	display: block;
	color: var(--ink-2);
	font-size: var(--type-p1-size);
	line-height: var(--type-p1-line);
	letter-spacing: var(--type-p1-track);
	font-weight: var(--type-p1-weight);
}

.article-text {
	display: block;
	color: var(--muted);
	font-size: var(--type-p1-size);
	line-height: var(--type-p1-line);
	white-space: pre-wrap;
	letter-spacing: var(--type-p1-track);
	font-weight: var(--type-p1-weight);
}

/* 附件 */
.article-attachments {
	display: flex;
	flex-direction: column;
	gap: 10px;
	margin-top: 34px;
	padding-top: 24px;
	border-top: 1px solid var(--line);
}

.article-attach-title {
	font-family: var(--font-mono);
	font-size: var(--type-h5-size);
	letter-spacing: var(--type-h5-track);
	text-transform: uppercase;
	color: var(--faint);
	line-height: var(--type-h5-line);
	font-weight: var(--type-h5-weight);
}

.article-attach {
	display: flex;
	align-items: center;
	gap: 12px;
	padding: 12px 14px;
	border: 1px solid var(--line);
	border-radius: var(--r-sm);
	cursor: pointer;
	transition: background-color 0.2s ease, border-color 0.2s ease;
}

.article-attach-thumb {
	width: 48px;
	height: 48px;
	flex-shrink: 0;
	border-radius: var(--r-sm);
}

.article-attach-icon {
	display: flex;
	align-items: center;
	justify-content: center;
	width: 48px;
	height: 48px;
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

.article-attach-copy {
	display: flex;
	flex-direction: column;
	gap: 4px;
	flex: 1;
	min-width: 0;
}

.article-attach-name {
	overflow: hidden;
	font-size: var(--type-h5-size);
	text-overflow: ellipsis;
	white-space: nowrap;
	line-height: var(--type-h5-line);
	letter-spacing: var(--type-h5-track);
	font-weight: var(--type-h5-weight);
}

.article-attach-meta {
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: var(--type-meta-size);
	line-height: var(--type-meta-line);
	letter-spacing: var(--type-meta-track);
	font-weight: var(--type-meta-weight);
}

.article-attach-open {
	flex-shrink: 0;
	color: var(--blue);
	font-size: var(--type-p2-size);
	line-height: var(--type-p2-line);
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

@media (hover: hover) {
	.article-attach:hover {
		background: var(--hover);
		border-color: var(--line-strong);
	}
}

/* 导出 */
.article-actions {
	display: flex;
	flex-wrap: wrap;
	gap: 10px;
	margin-top: 46px;
}

.article-action {
	padding: 9px 14px;
	background: var(--surface-top);
	border: 1px solid var(--surface-border);
	border-radius: var(--r-sm);
	color: var(--muted);
	font-size: var(--type-cta-size);
	cursor: pointer;
	transition: color 0.2s ease, border-color 0.2s ease;
	line-height: var(--type-cta-line);
	letter-spacing: var(--type-cta-track);
	font-weight: var(--type-cta-weight);
}

.article-action:hover {
	border-color: var(--blue);
	color: var(--blue);
}

/* 文末 */
.article-end {
	display: flex;
	align-items: center;
	gap: 10px;
	margin-top: 56px;
	padding-top: 22px;
	border-top: 1px solid var(--line);
}

.article-end-mark {
	display: flex;
	align-items: center;
	justify-content: center;
	width: 26px;
	height: 26px;
	background: linear-gradient(155deg, var(--seal-top) 0%, var(--seal-mid) 55%, var(--seal-bottom) 100%);
	border-radius: var(--r-sm);
	box-shadow:
		inset 0 1px 0 rgba(255, 255, 255, 0.3),
		inset 0 -1px 0 rgba(0, 0, 0, 0.22),
		0 6px 12px -7px var(--blue-glow);
	color: var(--on-dark);
	font-family: var(--font-display);
	font-size: 13px;
	line-height: 1;
}

.article-end-text {
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: var(--type-p2-size);
	letter-spacing: var(--type-p2-track);
	line-height: var(--type-p2-line);
	font-weight: var(--type-p2-weight);
}

.article-delete {
	margin-left: auto;
	color: var(--clay);
	font-size: var(--type-p2-size);
	cursor: pointer;
	line-height: var(--type-p2-line);
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

.article-delete:hover {
	color: var(--ink);
}

/* 空态 */
.article-empty {
	display: flex;
	flex-direction: column;
	align-items: center;
	max-width: 420px;
	margin: 0 auto;
	padding: 100px 20px;
	text-align: center;
}

.empty-title {
	font-family: var(--font-display);
	font-size: var(--type-h4-size);
	font-weight: var(--type-h4-weight);
	line-height: var(--type-h4-line);
	letter-spacing: var(--type-h4-track);
}

.empty-desc {
	margin-top: 10px;
	color: var(--muted);
	font-size: var(--type-p2-size);
	line-height: var(--type-p2-line);
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

.empty-btn {
	margin-top: 24px;
}

/* 底部工具条 */
.toolbar {
	position: fixed;
	left: 50%;
	bottom: calc(18px + env(safe-area-inset-bottom, 0px));
	z-index: 20;
	display: flex;
	align-items: center;
	justify-content: space-around;
	width: calc(100% - 40px);
	max-width: 520px;
	padding: 9px;
	background: var(--glass-bg);
	border: 1px solid var(--glass-border);
	border-radius: var(--r-md);
	box-shadow:
		var(--shadow-lg),
		var(--edge-highlight);
	backdrop-filter: blur(20px) saturate(150%);
	-webkit-backdrop-filter: blur(20px) saturate(150%);
	transform: translateX(-50%);
}

.toolbar-item.is-active {
	color: var(--blue);
}

.toolbar-item {
	padding: 9px 14px;
	color: var(--muted);
	font-size: var(--type-p2-size);
	cursor: pointer;
	transition: color 0.2s ease, background-color 0.2s ease;
	line-height: var(--type-p2-line);
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

@media (hover: hover) {
	.toolbar-item:hover {
		background: var(--hover-strong);
		border-radius: var(--r-sm);
		color: var(--blue);
	}
}

@media (min-width: 900px) {
	.article {
		margin-top: 52px;
		padding: 56px 52px 48px;
	}

	.toolbar {
		bottom: 28px;
	}
}
.article-delete-zone{display:flex;justify-content:center;margin-top:32px;padding:24px 0 4px;border-top:1px solid var(--line)}
.article-delete-button{width:min(320px,100%);margin:0;padding:13px 24px;border:1px solid #df365d88;border-radius:10px;background:#df365d16;color:#df365d;font-size:14px;font-weight:500;line-height:22px}.article-delete-button::after{border:0}.article-delete-button:hover{background:#df365d25}
</style>
