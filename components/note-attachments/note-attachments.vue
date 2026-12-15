<template>
	<view v-if="activeNoteId" class="note-attachments" :class="{ 'is-compact': compact }">
		<view class="na-head">
			<view class="na-heading">
				<text class="na-eyebrow" lang="en">Cloud Attachments</text>
				<text class="na-title">云端附件</text>
			</view>
			<view class="na-action" @click="refreshCloud">{{ listLoading ? '刷新中…' : '刷新' }}</view>
		</view>

		<text v-if="!serviceUnavailable" class="na-desc">{{ statusText }}</text>

		<view v-if="serviceUnavailable" class="na-notice">
			<text class="na-notice-text">云端附件暂未启用，本机文件不受影响。</text>
			<view class="na-action" @click="refreshCloud">重试</view>
		</view>

		<view v-else-if="listError" class="na-notice">
			<text class="na-notice-text">{{ listError }}</text>
			<view class="na-action" @click="refreshCloud">重试</view>
		</view>

		<view v-if="openNotice" class="na-notice">
			<text class="na-notice-text">{{ openNotice }}</text>
			<view class="na-notice-actions">
				<view v-if="tempUrl" class="na-action" @click="copyTempUrl">复制临时链接</view>
				<view v-if="blockedFileId" class="na-action" @click="retryBlockedOpen">重试</view>
			</view>
		</view>

		<view v-if="canList" class="na-cloud-block">
			<view v-if="listLoading && !cloudFiles.length" class="na-empty">正在读取云端附件…</view>
			<view v-else-if="!cloudFiles.length && listLoaded" class="na-empty">云端还没有附件。</view>

			<view v-for="file in cloudFiles" :key="file.id" class="na-cloud-row">
				<view class="na-file-icon">{{ file.kind === 'pdf' ? 'PDF' : 'IMG' }}</view>
				<view class="na-file-copy">
					<text class="na-file-name">{{ file.name }}</text>
					<text class="na-file-meta">{{ formatFileSize(file.size) }} · 云端文件</text>
				</view>
				<view class="na-action" @click.stop="openCloudFile(file)">{{ openingId === file.id ? '打开中…' : '打开' }}</view>
				<view v-if="isCloudAuthor" class="na-action is-danger" @click.stop="confirmRemove(file)">
					{{ deletingId === file.id ? '删除中…' : '删除' }}
				</view>
			</view>
		</view>

		<view v-if="localFiles.length" class="na-local-block">
			<view class="na-local-head">
				<text class="na-subtitle">本机附件</text>
				<text class="na-local-hint">{{ canUpload ? '逐个上传你选择的文件；成功后本机原件仍保留。' : '本机原件保存在当前设备，不会因为云端操作被删除。' }}</text>
			</view>

			<view v-for="file in localFiles" :key="file.id" class="na-local-row">
				<view class="na-file-icon">{{ file.kind === 'pdf' ? 'PDF' : file.kind === 'image' ? 'IMG' : 'FILE' }}</view>
				<view class="na-file-copy">
					<text class="na-file-name">{{ file.name }}</text>
					<text class="na-file-meta">{{ formatFileSize(file.size) }} · {{ kindLabel(file) }}</text>
					<text v-if="uploadStateOf(file)" class="na-progress">{{ progressText(file) }}</text>
					<text v-else-if="uploadedCloudId(file)" class="na-uploaded">已在云端</text>
					<text v-else class="na-local-state">仅本机</text>
				</view>
				<view v-if="canUpload && !uploadedCloudId(file)" class="na-action" @click="onUploadAction(file)">
					{{ uploadActionLabel(file) }}
				</view>
				<view v-if="canUpload && ['paused', 'failed'].includes(uploadStateOf(file)?.status)" class="na-action" @click="cancelUpload(file)">取消上传</view>
			</view>
		</view>
	</view>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { onHide, onShow } from '@dcloudio/uni-app'
import { ensureUserLoaded, user } from '../../src/core/userStore.js'
import { formatFileSize } from '../../src/core/fileImport.js'
import {
	getCloudAttachmentAccess,
	cancelNoteAttachmentUpload,
	listCloudAttachments,
	removeCloudAttachment,
	uploadNoteAttachment
} from '../../src/core/attachmentCloud.js'

const props = defineProps({
	note: { type: Object, default: null },
	localFiles: { type: Array, default: () => [] },
	editable: { type: Boolean, default: false },
	compact: { type: Boolean, default: false }
})
const emit = defineEmits(['uploaded', 'removed'])

const UNAVAILABLE_CODES = new Set(['CLOUD_NOT_DEPLOYED', 'CLOUD_UNAVAILABLE', 'STORAGE_NOT_CONFIGURED'])
const SESSION_CODES = new Set(['NO_SESSION', 'TOKEN_INVALID', 'TOKEN_EXPIRED', 'ACCOUNT_NOT_FOUND', 'SESSION_CHANGED'])
const UNAVAILABLE_TEXT = '云端附件暂未启用，本机文件不受影响。'

const cloudFiles = ref([])
const uploadStates = ref({})
const listLoading = ref(false)
const listLoaded = ref(false)
const listError = ref('')
const serviceUnavailable = ref(false)
const openingId = ref('')
const deletingId = ref('')
const openNotice = ref('')
const tempUrl = ref('')
const blockedFileId = ref('')

let mounted = false
let visible = true
let epoch = 0
let listSeq = 0
let scopeKey = ''
const controllers = new Map()
const cancellations = new Map()

const activeNoteId = computed(() => String(props.note?.id || '').trim())
const cloudLoggedIn = computed(() => Boolean(user.cloud && user.loggedIn && user.id))
const identityKey = computed(() => (user.cloud ? 'cloud' : 'local') + ':' + (user.loggedIn ? String(user.id || '') : 'guest'))
const noteSynced = computed(() => Number(props.note?.cloudVersion) > 0)
const notePublished = computed(() => Boolean(props.note?.published))
const isCloudAuthor = computed(() => Boolean(
	props.editable &&
	cloudLoggedIn.value &&
	user.id &&
	props.note?.ownerId &&
	String(props.note.ownerId) === String(user.id) &&
	!['local', 'demo-other'].includes(String(props.note.ownerId))
))
// 公开笔记游客也能看有权附件；私有且未登录时不发起任何云端列表请求。
const canList = computed(() => Boolean(activeNoteId.value && noteSynced.value && (notePublished.value || cloudLoggedIn.value)))
const canUpload = computed(() => Boolean(isCloudAuthor.value && noteSynced.value && activeNoteId.value))

const statusText = computed(() => {
	if (!activeNoteId.value) return ''
	if (serviceUnavailable.value) return UNAVAILABLE_TEXT
	if (!cloudLoggedIn.value && !notePublished.value) {
		return noteSynced.value
			? '这篇笔记在云端有副本；登录后可查看云端附件。本机文件仍保留在当前设备。'
			: '附件目前只保存在本机；登录并同步笔记后可上传到云端。'
	}
	if (!noteSynced.value) return '这篇笔记还没有同步到云端，附件仍保留在本机。'
	if (!cloudLoggedIn.value) return '公开笔记的云端附件可直接打开；登录后可管理自己的笔记。'
	if (!isCloudAuthor.value) return '你可以打开有权限的云端附件；只有笔记作者可以在当前编辑状态下上传或删除。'
	return '本机文件逐个上传；删除云端文件不会影响本机原件。'
})

function scopeOf() {
	return identityKey.value + '|' + activeNoteId.value
}

/** 只有同一账号、同一篇笔记、同一请求轮次的结果才允许落回界面。 */
function isCurrent(ep, scope) {
	return mounted && visible && ep === epoch && scope === scopeOf() && scope === scopeKey
}

function messageForError(error, fallback) {
	const code = error?.code || ''
	if (UNAVAILABLE_CODES.has(code)) return UNAVAILABLE_TEXT
	if (SESSION_CODES.has(code)) return '登录状态已变化，请重新登录或刷新后再试。'
	return error?.message || fallback
}

function handleUnavailable(error) {
	if (!UNAVAILABLE_CODES.has(error?.code)) return false
	serviceUnavailable.value = true
	cloudFiles.value = []
	listLoaded.value = false
	listError.value = ''
	uploadStates.value = {}
	return true
}

function setUploadState(localId, patch) {
	const key = String(localId || '')
	if (!key) return
	const previous = uploadStates.value[key] || {
		status: 'idle', loaded: 0, total: 0, percent: 0, receivedParts: 0, partCount: 0,
		persistent: true, resumed: false, message: '', cloudId: ''
	}
	uploadStates.value = { ...uploadStates.value, [key]: { ...previous, ...patch } }
}

function uploadStateOf(file) {
	return uploadStates.value[String(file?.id || '')] || null
}

function uploadedCloudId(file) {
	const localId = String(file?.id || '')
	if (!localId) return ''
	const state = uploadStateOf(file)
	if (state?.status === 'complete' && state.cloudId) return String(state.cloudId)
	const declared = String(file?.cloudId || '')
	if (declared && cloudFiles.value.some(item => item.id === declared)) return declared
	const matched = cloudFiles.value.find(item => item.attachmentId === localId)
	return matched ? String(matched.id) : ''
}

function kindLabel(file) {
	if (file?.kind === 'pdf') return 'PDF'
	if (file?.kind === 'image') return '图片'
	return '文件'
}

function progressText(file) {
	const state = uploadStateOf(file)
	if (!state) return ''
	if (state.status === 'complete') return '已上传到云端'
	if (state.status === 'failed') return state.message || '上传失败，可重试。'
	if (state.status === 'paused') return state.message || '已暂停，可继续上传。'
	if (state.status === 'cancelled' || state.status === 'cancelling') return state.message
	const percent = Math.max(0, Math.min(100, Number(state.percent) || 0))
	const details = [`正在上传 ${percent}%`]
	if (state.resumed) details.push('已续传')
	if (state.persistent === false) details.push('进度仅保留本次打开期间')
	return details.join(' · ')
}

function uploadActionLabel(file) {
	const state = uploadStateOf(file)
	if (state?.status === 'uploading') return '暂停'
	if (state?.status === 'paused') return '继续'
	if (state?.status === 'failed') return '重试'
	return '上传'
}

function toast(message) {
	if (typeof uni !== 'undefined' && typeof uni.showToast === 'function') {
		uni.showToast({ title: String(message || ''), icon: 'none' })
	}
}

function mergeCloudFile(remote) {
	if (!remote?.id) return
	listSeq += 1
	listLoading.value = false
	cloudFiles.value = [...cloudFiles.value.filter(item => item.id !== remote.id), { ...remote }]
	listLoaded.value = true
}

async function refreshCloud() {
	if (!mounted || !visible) return
	if (!canList.value) {
		listSeq += 1
		cloudFiles.value = []
		listError.value = ''
		listLoaded.value = false
		listLoading.value = false
		return
	}

	const seq = ++listSeq
	const ep = epoch
	const scope = scopeKey
	listLoading.value = true
	listError.value = ''

	try {
		const files = await listCloudAttachments(activeNoteId.value)
		if (!isCurrent(ep, scope) || seq !== listSeq) return
		cloudFiles.value = Array.isArray(files) ? files : []
		listLoaded.value = true
		serviceUnavailable.value = false
	} catch (error) {
		if (!isCurrent(ep, scope) || seq !== listSeq) return
		cloudFiles.value = []
		listLoaded.value = false
		if (handleUnavailable(error)) return
		listError.value = messageForError(error, '云端附件读取失败，可稍后重试。')
	} finally {
		if (isCurrent(ep, scope) && seq === listSeq) listLoading.value = false
	}
}

async function startUpload(file) {
	if (!mounted || !visible) return false
	const localId = String(file?.id || '')
	if (!localId || controllers.has(localId)) return false
	if (!canUpload.value) return false
	if (controllers.size || cancellations.size || Object.entries(uploadStates.value).some(([id, state]) => id !== localId && ['uploading', 'paused', 'failed'].includes(state.status))) {
		toast('请先继续或取消上一项上传')
		return false
	}

	const noteId = activeNoteId.value
	const controller = new AbortController()
	const ep = epoch
	const scope = scopeKey
	controllers.set(localId, controller)
	setUploadState(localId, {
		status: 'uploading', loaded: 0, total: Number(file.size) || 0, percent: 0,
		receivedParts: 0, partCount: 0, persistent: true, resumed: false, message: '', cloudId: ''
	})

	try {
		const remote = await uploadNoteAttachment(noteId, file, {
			signal: controller.signal,
			onProgress(progress) {
				if (!isCurrent(ep, scope) || controllers.get(localId) !== controller) return
				const raw = progress?.status
				const status = raw === 'paused' ? 'paused' : raw === 'failed' ? 'failed' : 'uploading'
				setUploadState(localId, {
					status,
					loaded: Number(progress?.loaded) || 0,
					total: Number(progress?.total) || Number(file.size) || 0,
					percent: raw === 'complete' ? 100 : Number(progress?.percent) || 0,
					receivedParts: Number(progress?.receivedParts) || 0,
					partCount: Number(progress?.partCount) || 0,
					persistent: progress?.persistent !== false,
					resumed: Boolean(progress?.resumed),
					message: ''
				})
			}
		})
		if (!isCurrent(ep, scope) || controllers.get(localId) !== controller) return false
		serviceUnavailable.value = false
		listError.value = ''
		setUploadState(localId, {
			status: 'complete', percent: 100, loaded: Number(remote?.size) || Number(file.size) || 0,
			total: Number(remote?.size) || Number(file.size) || 0, persistent: true,
			resumed: false, message: '', cloudId: String(remote?.id || '')
		})
		mergeCloudFile(remote)
		emit('uploaded', { localId, file: remote })
		toast('附件已上传到云端')
		return true
	} catch (error) {
		if (!isCurrent(ep, scope) || controllers.get(localId) !== controller) return false
		if (handleUnavailable(error)) {
			setUploadState(localId, { status: 'failed', message: UNAVAILABLE_TEXT })
		} else if (error?.code === 'UPLOAD_PAUSED') {
			setUploadState(localId, { status: 'paused', message: '已暂停，可继续上传。' })
		} else if (SESSION_CODES.has(error?.code)) {
			setUploadState(localId, { status: 'failed', message: '登录状态已变化，请刷新后再试。' })
		} else {
			setUploadState(localId, { status: 'failed', message: error?.message || '上传失败，可重试。' })
		}
		return false
	} finally {
		if (controllers.get(localId) === controller) controllers.delete(localId)
	}
}

function pauseUpload(localId) {
	const key = String(localId || '')
	const controller = controllers.get(key)
	if (!controller) return false
	setUploadState(key, { status: 'paused', message: '正在暂停…' })
	try { controller.abort() } catch (error) { /* 已结束的上传无需处理 */ }
	return true
}

function pauseAllUploads() {
	for (const controller of controllers.values()) {
		try { controller.abort() } catch (error) { /* 已结束的上传无需处理 */ }
	}
}

function onUploadAction(file) {
	const state = uploadStateOf(file)
	if (state?.status === 'uploading') {
		pauseUpload(file?.id)
		return
	}
	startUpload(file)
}

async function cancelUpload(file) {
	if (!canUpload.value || !file?.id || cancellations.size) return false
	const ep = epoch, scope = scopeKey, localId = String(file.id)
	const controller = controllers.get(localId)
	const cancellation = {}
	cancellations.set(localId, cancellation)
	controllers.delete(localId)
	setUploadState(localId, { status: 'cancelling', message: '正在取消上传…' })
	controller?.abort()
	try {
		await cancelNoteAttachmentUpload(activeNoteId.value, localId)
		if (!isCurrent(ep, scope)) return false
		if (controllers.get(localId) === controller) controllers.delete(localId)
		setUploadState(localId, { status: 'cancelled', loaded: 0, percent: 0, message: '已取消，本机文件仍保留。' })
		// complete may have won the server race. Cancellation never deletes that file;
		// refresh its authoritative metadata rather than presenting a missing upload.
		await refreshCloud()
		if (!isCurrent(ep, scope)) return false
		const completed = cloudFiles.value.find(item => item.attachmentId === localId)
		if (completed) {
			setUploadState(localId, { status: 'complete', percent: 100, loaded: completed.size, total: completed.size, cloudId: completed.id, message: '' })
			emit('uploaded', { localId, file: completed })
		}
		return true
	} catch (error) {
		if (isCurrent(ep, scope)) {
			setUploadState(localId, { status: 'failed', message: error?.message || '取消失败，请重试' })
			toast(error?.message || '取消失败，请重试')
		}
		return false
	} finally {
		if (cancellations.get(localId) === cancellation) cancellations.delete(localId)
	}
}

async function releaseLocalFile(localId) {
	const state = uploadStates.value[localId]
	if (cancellations.has(localId)) return false
	if (controllers.has(localId) || ['uploading', 'paused', 'failed'].includes(state?.status)) {
		if (!await cancelUpload({ id: localId })) return false
	}
	const next = { ...uploadStates.value }
	delete next[localId]
	uploadStates.value = next
	return true
}
defineExpose({ releaseLocalFile })

function openUrl(url) {
	if (typeof window === 'undefined' || typeof window.open !== 'function') return false
	try {
		const opened = window.open(url, '_blank')
		if (opened) {
			try { opened.opener = null } catch (error) { /* 跨域窗口可能不允许写 opener */ }
		}
		return Boolean(opened)
	} catch (error) {
		return false
	}
}

async function openCloudFile(file) {
	const id = String(file?.id || '')
	if (!id || openingId.value) return false
	const ep = epoch
	const scope = scopeKey
	openingId.value = id
	openNotice.value = ''
	tempUrl.value = ''
	blockedFileId.value = ''

	try {
		const access = await getCloudAttachmentAccess(id)
		if (!isCurrent(ep, scope)) return false
		const url = String(access?.url || '')
		// 只接受服务端本次返回的 http(s) 地址，不信任本地保存过的永久链接。
		if (!/^https?:\/\//i.test(url)) throw Object.assign(new Error('云端附件访问地址无效，请刷新后重试。'), { code: 'INVALID_RESPONSE' })
		serviceUnavailable.value = false
		if (openUrl(url)) return true
		tempUrl.value = url
		blockedFileId.value = id
		openNotice.value = '浏览器拦截了新窗口。可以复制临时访问链接，或重试打开。'
		return false
	} catch (error) {
		if (!isCurrent(ep, scope)) return false
		if (handleUnavailable(error)) {
			openNotice.value = UNAVAILABLE_TEXT
			return false
		}
		openNotice.value = messageForError(error, '附件暂时无法打开，请稍后重试。')
		return false
	} finally {
		if (isCurrent(ep, scope)) openingId.value = ''
	}
}

function retryBlockedOpen() {
	const id = blockedFileId.value
	if (!id) return false
	const file = cloudFiles.value.find(item => item.id === id)
	if (!file) return false
	openCloudFile(file)
	return true
}

function copyTempUrl() {
	const url = tempUrl.value
	if (!url) return false
	if (typeof uni !== 'undefined' && typeof uni.setClipboardData === 'function') {
		uni.setClipboardData({
			data: url,
			success() { toast('临时链接已复制，仅在本次访问有效') },
			fail() { toast('复制失败，请重试打开') }
		})
		return true
	}
	if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
		navigator.clipboard.writeText(url).then(
			() => toast('临时链接已复制，仅在本次访问有效'),
			() => toast('复制失败，请重试打开')
		)
		return true
	}
	return false
}

function requestConfirm(message) {
	return new Promise(resolve => {
		if (typeof uni !== 'undefined' && typeof uni.showModal === 'function') {
			uni.showModal({
				title: '删除云端附件',
				content: message,
				success(result) { resolve(Boolean(result?.confirm)) },
				fail() { resolve(false) }
			})
			return
		}
		if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
			resolve(Boolean(window.confirm(message)))
			return
		}
		resolve(false)
	})
}

async function confirmRemove(file) {
	const id = String(file?.id || '')
	if (!id || deletingId.value || !isCloudAuthor.value) return false
	const ep = epoch
	const scope = scopeKey
	const confirmed = await requestConfirm(`确定从云端删除「${String(file?.name || '附件')}」吗？本机原文件不会受影响。`)
	if (!confirmed || !isCurrent(ep, scope) || !isCloudAuthor.value) return false
	deletingId.value = id
	try {
		await removeCloudAttachment(id)
		if (!isCurrent(ep, scope)) return false
		serviceUnavailable.value = false
		listError.value = ''
		listSeq += 1
		listLoading.value = false
		cloudFiles.value = cloudFiles.value.filter(item => item.id !== id)
		const nextStates = { ...uploadStates.value }
		for (const [localId, state] of Object.entries(nextStates)) {
			if (state.cloudId === id) delete nextStates[localId]
		}
		uploadStates.value = nextStates
		if (blockedFileId.value === id) {
			blockedFileId.value = ''
			tempUrl.value = ''
			openNotice.value = ''
		}
		emit('removed', { id })
		toast('已从云端删除，本机原文件仍保留')
		return true
	} catch (error) {
		if (!isCurrent(ep, scope)) return false
		if (!handleUnavailable(error)) listError.value = messageForError(error, '删除云端附件失败，可重试。')
		return false
	} finally {
		if (isCurrent(ep, scope)) deletingId.value = ''
	}
}

function resetScope() {
	epoch += 1
	listSeq += 1
	pauseAllUploads()
	controllers.clear()
	cancellations.clear()
	cloudFiles.value = []
	uploadStates.value = {}
	listLoading.value = false
	listLoaded.value = false
	listError.value = ''
	serviceUnavailable.value = false
	openingId.value = ''
	deletingId.value = ''
	openNotice.value = ''
	tempUrl.value = ''
	blockedFileId.value = ''
	scopeKey = scopeOf()
	if (mounted && canList.value) refreshCloud()
}

function handleIdentityChange() {
	if (mounted) resetScope()
}

function handleNoteChange() {
	if (mounted) resetScope()
}

watch(activeNoteId, handleNoteChange)
watch(identityKey, handleIdentityChange)
watch([() => props.note?.ownerId, noteSynced, notePublished], handleNoteChange)

onMounted(() => {
	mounted = true
	ensureUserLoaded()
	scopeKey = scopeOf()
	refreshCloud()
})

onUnmounted(() => {
	mounted = false
	pauseAllUploads()
	controllers.clear()
	tempUrl.value = ''
	blockedFileId.value = ''
	openNotice.value = ''
})

// 页面隐藏只暂停，不自动重试；回到页面后由用户点“继续”断点续传。
onHide(() => {
	visible = false
	epoch += 1
	listSeq += 1
	for (const localId of controllers.keys()) setUploadState(localId, { status: 'paused', message: '已暂停，可继续上传。' })
	pauseAllUploads()
	controllers.clear()
	listLoading.value = false
	openingId.value = ''
	tempUrl.value = ''
	blockedFileId.value = ''
	openNotice.value = ''
})
onShow(() => {
	visible = true
	if (mounted) refreshCloud()
})
</script>

<style scoped>
.note-attachments.is-compact { margin-top: 0; padding: 12px 0; }
.is-compact .na-heading { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 10px; }
.is-compact .na-title { margin-top: 0; font-size: 14px; line-height: 22px; }
.is-compact .na-eyebrow { font-size: 11px; line-height: 18px; }
.is-compact .na-desc { margin-top: 4px; font-size: 12px; line-height: 18px; }
.note-attachments {
	box-sizing: border-box;
	width: 100%;
	margin-top: 24px;
	padding-top: 20px;
	border-top: 1px solid var(--line);
	color: var(--ink);
	font-family: var(--font-sans);
}

.na-head {
	display: flex;
	align-items: flex-start;
	justify-content: space-between;
	gap: 14px;
}

.na-heading {
	min-width: 0;
}

.na-eyebrow {
	display: block;
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: var(--type-meta-size);
	letter-spacing: var(--type-meta-track);
	text-transform: uppercase;
	line-height: var(--type-meta-line);
	font-weight: var(--type-meta-weight);
}

.na-title {
	display: block;
	margin-top: 6px;
	font-family: var(--font-display);
	font-size: var(--type-h4-size);
	font-weight: var(--type-h4-weight);
	line-height: var(--type-h4-line);
	letter-spacing: var(--type-h4-track);
}

.na-desc {
	display: block;
	margin-top: 8px;
	color: var(--muted);
	font-size: var(--type-p2-size);
	line-height: var(--type-p2-line);
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

.na-action {
	flex-shrink: 0;
	padding: 5px 10px;
	border: 1px solid var(--line);
	border-radius: var(--r-sm);
	color: var(--blue);
	font-size: var(--type-cta-size);
	line-height: var(--type-cta-line);
	cursor: pointer;
	transition: background-color 0.2s ease, border-color 0.2s ease;
	letter-spacing: var(--type-cta-track);
	font-weight: var(--type-cta-weight);
}

.na-action.is-danger {
	color: var(--clay);
}

.na-notice {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
	margin-top: 14px;
	padding: 10px 12px;
	border: 1px solid var(--line);
	border-radius: var(--r-sm);
}

.na-notice-text {
	flex: 1;
	min-width: 0;
	color: var(--muted);
	font-size: var(--type-caption-size);
	line-height: var(--type-caption-line);
	letter-spacing: var(--type-caption-track);
	font-weight: var(--type-caption-weight);
}

.na-notice-actions {
	display: flex;
	gap: 8px;
	flex-shrink: 0;
}

.na-cloud-block,
.na-local-block {
	display: flex;
	flex-direction: column;
	gap: 8px;
	margin-top: 16px;
}

.na-empty {
	padding: 12px 0;
	color: var(--faint);
	font-size: var(--type-p2-size);
	line-height: var(--type-p2-line);
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

.na-cloud-row,
.na-local-row {
	display: flex;
	align-items: center;
	gap: 10px;
	padding: 10px;
	border: 1px solid var(--line);
	border-radius: var(--r-sm);
}

.na-file-icon {
	display: flex;
	align-items: center;
	justify-content: center;
	width: 40px;
	height: 40px;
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

.na-file-copy {
	display: flex;
	flex-direction: column;
	gap: 3px;
	flex: 1;
	min-width: 0;
}

.na-file-name {
	overflow: hidden;
	font-size: var(--type-h5-size);
	text-overflow: ellipsis;
	white-space: nowrap;
	line-height: var(--type-h5-line);
	letter-spacing: var(--type-h5-track);
	font-weight: var(--type-h5-weight);
}

.na-file-meta {
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: var(--type-meta-size);
	line-height: var(--type-meta-line);
	letter-spacing: var(--type-meta-track);
	font-weight: var(--type-meta-weight);
}

.na-progress,
.na-uploaded,
.na-local-state {
	font-size: var(--type-caption-size);
	line-height: var(--type-caption-line);
	letter-spacing: var(--type-caption-track);
	font-weight: var(--type-caption-weight);
}

.na-progress {
	color: var(--blue);
}

.na-uploaded,
.na-local-state {
	color: var(--faint);
}

.na-local-head {
	display: flex;
	align-items: baseline;
	justify-content: space-between;
	gap: 12px;
	padding-top: 4px;
}

.na-subtitle {
	flex-shrink: 0;
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: var(--type-h5-size);
	letter-spacing: var(--type-h5-track);
	text-transform: uppercase;
	line-height: var(--type-h5-line);
	font-weight: var(--type-h5-weight);
}

.na-local-hint {
	flex: 1;
	min-width: 0;
	color: var(--faint);
	font-size: var(--type-caption-size);
	line-height: var(--type-caption-line);
	text-align: right;
	letter-spacing: var(--type-caption-track);
	font-weight: var(--type-caption-weight);
}

@media (hover: hover) {
	.na-action:hover {
		background: var(--hover);
		border-color: var(--line-strong);
	}

	.na-cloud-row:hover,
	.na-local-row:hover {
		background: var(--hover);
	}
}
</style>
