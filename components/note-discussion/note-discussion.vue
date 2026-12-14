<template>
	<view v-if="activeNoteId" class="note-discussion">
		<view class="discussion-head">
			<view class="discussion-heading">
				<text class="discussion-title">讨论与授权</text>
				<text class="heading-english" lang="en">Discussion &amp; Access</text>
				<text class="discussion-desc">{{ discussionDesc }}</text>
			</view>
			<view v-if="cloudLoggedIn" class="discussion-state">
				<text class="state-dot"></text>
				<text>{{ isAuthor ? '作者' : '已登录' }}</text>
			</view>
		</view>

		<!-- 云对象未部署 / 未连接服务空间：只给明确提示，不假装评论可用 -->
		<view v-if="serviceUnavailable" class="discussion-notice is-fatal">
			<text class="notice-text">{{ COLLAB_NOT_DEPLOYED_MESSAGE }}</text>
			<view class="touch-action notice-action" @click="retryRead">重试连接</view>
		</view>

		<view v-else-if="loadError" class="discussion-notice">
			<text class="notice-text">{{ loadError }}</text>
			<view class="touch-action notice-action" @click="retryRead">重新加载</view>
		</view>

		<view v-if="showGrants && !serviceUnavailable" class="grant-panel">
			<view class="section-head">
				<view class="section-copy">
					<text class="section-title">私有笔记授权</text>
					<text class="section-hint">按登录账号授权：reader 只读，commenter 可批注。没有编辑权限，本项目未做 CRDT / 编辑锁。</text>
				</view>
			</view>

			<view class="grant-form">
				<input
					class="grant-input"
					v-model="grantUsername"
					maxlength="32"
					confirm-type="done"
					placeholder="对方登录账号，不是昵称"
					placeholder-class="discussion-placeholder"
					:disabled="grantBusy"
				/>
				<view class="role-switch">
					<view class="role-option" :class="{ 'is-active': grantRole === 'reader' }" @click="grantRole = 'reader'">只读</view>
					<view class="role-option" :class="{ 'is-active': grantRole === 'commenter' }" @click="grantRole = 'commenter'">可批注</view>
				</view>
				<view class="primary-action grant-submit" :class="{ 'is-busy': grantBusy }" @click="submitGrant">
					{{ grantBusy ? '保存中…' : '授权' }}
				</view>
			</view>

			<text v-if="grantError" class="grant-error">{{ grantError }}</text>

			<view v-if="grantsLoading" class="grant-empty">正在读取授权…</view>
			<view v-else-if="!grants.length" class="grant-empty">还没有授权账号。</view>
			<view v-else class="grant-list">
				<view v-for="grant in grants" :key="grant.username" class="grant-row">
					<view class="grant-person">
						<text class="grant-name">{{ grant.nickname }}</text>
						<text class="grant-account">@{{ grant.username }}</text>
					</view>
					<text class="grant-role">{{ roleLabel(grant.role) }}</text>
					<view class="touch-action is-danger" @click="revokeGrant(grant)">
						{{ revoking === grant.username ? '撤销中…' : '撤销' }}
					</view>
				</view>
			</view>
		</view>

		<view v-if="!serviceUnavailable" class="comment-panel">
			<view class="section-head">
				<view class="section-copy">
					<text class="section-title">批注</text>
					<text class="section-hint">公开笔记游客可读、登录可评论；私有笔记仅作者与获授权账号可见。页面可见时每 10 秒刷新一次，不是实时共同编辑。</text>
				</view>
				<text class="comment-count">{{ comments.length }}{{ hasMore ? '+' : '' }}</text>
			</view>

			<view v-if="loading && !comments.length" class="comment-empty">正在读取批注…</view>
			<view v-else-if="!comments.length && !loadError" class="comment-empty">还没有批注。登录后可以留下第一条。</view>

			<view v-for="thread in threads" :key="thread.comment.id" class="thread">
				<view class="comment-card" :class="{ 'is-orphan': thread.orphan }">
					<view class="comment-avatar">{{ avatarOf(thread.comment) }}</view>
					<view class="comment-main">
						<view class="comment-meta">
							<text class="comment-author">{{ thread.comment.author }}</text>
							<text class="comment-time">{{ timeLabel(thread.comment.createdAt) }}</text>
							<text v-if="thread.orphan" class="comment-orphan">原评论已删除</text>
						</view>
						<view v-if="thread.comment.anchor" class="comment-anchor">
							<text class="anchor-quote">「{{ thread.comment.anchor.quote }}」</text>
							<text class="anchor-kind">{{ thread.comment.anchor.type === 'range' ? '正文范围' : '短引用' }}</text>
						</view>
						<text class="comment-content">{{ thread.comment.content }}</text>
						<view class="comment-actions">
							<view v-if="canAttemptComment" class="touch-action" @click="startReply(thread.comment)">回复</view>
							<view v-if="thread.comment.canDelete" class="touch-action is-danger" @click="requestDelete(thread.comment)">删除</view>
						</view>
					</view>
				</view>

				<view v-for="reply in thread.replies" :key="reply.id" class="comment-card is-reply">
					<view class="comment-avatar is-small">{{ avatarOf(reply) }}</view>
					<view class="comment-main">
						<view class="comment-meta">
							<text class="comment-author">{{ reply.author }}</text>
							<text class="comment-time">{{ timeLabel(reply.createdAt) }}</text>
						</view>
						<view v-if="reply.anchor" class="comment-anchor">
							<text class="anchor-quote">「{{ reply.anchor.quote }}」</text>
							<text class="anchor-kind">{{ reply.anchor.type === 'range' ? '正文范围' : '短引用' }}</text>
						</view>
						<text class="comment-content">{{ reply.content }}</text>
						<view class="comment-actions">
							<view v-if="reply.canDelete" class="touch-action is-danger" @click="requestDelete(reply)">删除</view>
						</view>
					</view>
				</view>
			</view>

			<view v-if="hasMore && !loadError" class="touch-action load-more" @click="loadMore">
				{{ loadingMore ? '加载中…' : '加载更早的批注' }}
			</view>

			<view class="composer">
				<template v-if="canAttemptComment">
					<view v-if="replyTo" class="reply-bar">
						<text class="reply-label">回复 {{ replyTo.author }}</text>
						<view class="touch-action" @click="cancelReply">取消</view>
					</view>

					<textarea
						class="comment-textarea"
						v-model="draft"
						maxlength="2000"
						auto-height
						placeholder="写下批注或回复，最多 2000 字…"
						placeholder-class="discussion-placeholder"
					></textarea>

					<view v-if="!replyTo" class="anchor-field">
						<text class="field-label">引用正文片段（可选，最多 300 字）</text>
						<input
							class="anchor-input"
							v-model="quote"
							maxlength="300"
							confirm-type="done"
							placeholder="粘贴正文中的一小段作为锚点"
							placeholder-class="discussion-placeholder"
						/>
					</view>

					<view class="composer-actions">
						<text class="composer-count">{{ draft.length }}/2000</text>
						<view class="primary-action" :class="{ 'is-busy': sending }" @click="submitComment">
							{{ sending ? '发送中…' : replyTo ? '发送回复' : '发表批注' }}
						</view>
					</view>
				</template>

				<view v-else-if="!cloudLoggedIn" class="login-prompt" @click="goLogin">
					<text class="login-title">登录云端账号后参与批注</text>
					<text class="login-desc">公开笔记游客可读；评论、回复与私有笔记授权都需要账号。</text>
				</view>

				<view v-else class="permission-hint">
					<text>{{ commentDenied || canComment === false ? '当前账号只有阅读权限，不能发表批注。' : '当前账号暂时不能发表批注。' }}</text>
				</view>
			</view>
		</view>
	</view>
</template>
<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { onHide, onShow } from '@dcloudio/uni-app'
import { ensureUserLoaded, user } from '../../src/core/userStore.js'
import { formatUpdatedAt } from '../../src/core/format.js'
import {
	COLLAB_NOT_DEPLOYED_MESSAGE,
	COLLAB_POLL_INTERVAL,
	addComment,
	buildCommentThreads,
	listComments,
	listGrants,
	mergeCommentPages,
	removeComment,
	setGrant
} from '../../src/core/collabCloud.js'

const props = defineProps({
	noteId: { type: String, default: '' },
	note: { type: Object, default: null },
	own: { type: Boolean, default: false }
})

const cloudLoggedIn = computed(() => Boolean(user.loggedIn && user.cloud && user.id))
const identityKey = computed(() => (user.cloud ? 'cloud' : 'local') + ':' + (user.loggedIn ? user.id : 'guest'))
const activeNoteId = computed(() => String(props.noteId || props.note?.id || '').trim())
const notePublished = computed(() => Boolean(props.note?.published))
// 详情页的 own 来自本机可编辑副本；作者从共享链接打开时本机可能还没有副本，
// 再用云端 ownerId 兜底判断一次。真正的授权写权限仍由服务端校验。
const isAuthor = computed(() => Boolean(
	props.own ||
	(cloudLoggedIn.value && props.note?.ownerId && user.id && props.note.ownerId === user.id)
))
const showGrants = computed(() => Boolean(
	isAuthor.value &&
	cloudLoggedIn.value &&
	activeNoteId.value &&
	props.note &&
	props.note.ownerId &&
	!['local', 'demo-other'].includes(String(props.note.ownerId))
))
const canAttemptComment = computed(() => Boolean(
	cloudLoggedIn.value &&
	canComment.value !== false &&
	!commentDenied.value
))
const threads = computed(() => buildCommentThreads(comments.value))
const discussionDesc = computed(() => {
	if (showGrants.value) return '作者可以按账号授予只读 / 批注权限；授权只影响这篇私有笔记，不会改变现有笔记编辑权限。'
	if (notePublished.value) return '公开笔记：游客可读批注，登录账号可参与讨论。'
	return '私有笔记：只有作者和获授权账号可以阅读与参与。'
})

const comments = ref([])
const grants = ref([])
// null = 还没拿到服务端权限；false = 明确只读，不能显示输入框。
const canComment = ref(null)
const loading = ref(false)
const loadingMore = ref(false)
const refreshing = ref(false)
const loadError = ref('')
const serviceUnavailable = ref(false)
const commentDenied = ref(false)
const hasMore = ref(false)
const nextSkip = ref(0)
const pagesLoaded = ref(0)
const draft = ref('')
const quote = ref('')
const replyTo = ref(null)
const sending = ref(false)
const grantUsername = ref('')
const grantRole = ref('commenter')
const grantBusy = ref(false)
const grantError = ref('')
const grantsLoading = ref(false)
const revoking = ref('')

let mounted = false
// uni-app 页面 onHide 与浏览器 visibilitychange 任一发生就暂停；两者都恢复才继续。
let pageActive = true
let ownerPage = null
let pollTimer = null
let requestSeq = 0

function stopPolling() {
	if (pollTimer) {
		clearInterval(pollTimer)
		pollTimer = null
	}
}

function isDocumentVisible() {
	if (typeof document === 'undefined' || !document.visibilityState) return true
	return document.visibilityState === 'visible'
}

/** 页面级隐藏（切到其它页面）也暂停轮询；DOM 不可见或 onHide 先触发。 */
function isPageVisible() {
	return pageActive && isDocumentVisible()
}

/**
 * 组件挂在详情页里，uni-app 的 onHide 不一定会传到子组件；
 * 用 getCurrentPages() 栈顶判断当前页面是否仍在前台，避免被覆盖后还轮询。
 */
function isOwnerPageTop() {
	if (!ownerPage || typeof getCurrentPages !== 'function') return true
	try {
		const pages = getCurrentPages()
		return Boolean(pages && pages.length && pages[pages.length - 1] === ownerPage)
	} catch (error) {
		// 非 uni 运行时（或页面栈尚未就绪）时不要阻断轮询。
		return true
	}
}

function startPolling() {
	stopPolling()
	if (!mounted || !activeNoteId.value || serviceUnavailable.value || loadError.value) return
	if (!isPageVisible() || !isOwnerPageTop()) return

	pollTimer = setInterval(() => {
		if (!mounted || serviceUnavailable.value || loadError.value) {
			stopPolling()
			return
		}
		if (!isPageVisible()) {
			stopPolling()
			return
		}
		// 被其它页面覆盖时保留定时器但跳过请求；返回后下一次 tick 自动恢复。
		if (!isOwnerPageTop()) return
		refreshComments()
	}, COLLAB_POLL_INTERVAL)
}

/** 权限被收回 / 登录失效后，不能继续把上一次成功读取的私有批注留在页面上。 */
function clearDiscussionContent() {
	comments.value = []
	grants.value = []
	canComment.value = false
	hasMore.value = false
	nextSkip.value = 0
	pagesLoaded.value = 0
	replyTo.value = null
	draft.value = ''
	quote.value = ''
	commentDenied.value = true
}

function resetDiscussion() {
	requestSeq += 1
	stopPolling()
	comments.value = []
	grants.value = []
	canComment.value = null
	loading.value = false
	loadingMore.value = false
	refreshing.value = false
	loadError.value = ''
	serviceUnavailable.value = false
	commentDenied.value = false
	hasMore.value = false
	nextSkip.value = 0
	pagesLoaded.value = 0
	draft.value = ''
	quote.value = ''
	replyTo.value = null
	sending.value = false
	grantUsername.value = ''
	grantError.value = ''
	grantsLoading.value = false
	revoking.value = ''
	grantBusy.value = false
}

function handleReadError(error) {
	stopPolling()
	const code = error?.code || ''

	if (code === 'CLOUD_NOT_DEPLOYED' || code === 'CLOUD_UNAVAILABLE') {
		serviceUnavailable.value = true
		loadError.value = COLLAB_NOT_DEPLOYED_MESSAGE
		return
	}

	serviceUnavailable.value = false
	if (code === 'NOT_AVAILABLE') {
		// 撤权后服务端立即拒绝；组件必须同步清掉旧正文批注，不能靠轮询等下一条。
		clearDiscussionContent()
		loadError.value = '批注暂不可用：笔记尚未同步到云端，或当前账号没有访问权限。'
		return
	}
	if (['TOKEN_INVALID', 'TOKEN_EXPIRED', 'NO_SESSION', 'ACCOUNT_NOT_FOUND'].includes(code)) {
		clearDiscussionContent()
		loadError.value = '云端登录已失效，请重新登录后再查看批注。'
		return
	}
	loadError.value = error?.message || '批注加载失败，请稍后重试。'
}

async function loadDiscussion({ manual = false } = {}) {
	if (!mounted || !activeNoteId.value) return
	if (!manual && loading.value) return

	const seq = ++requestSeq
	loading.value = true
	if (manual) {
		loadError.value = ''
		serviceUnavailable.value = false
	}

	try {
		const result = await listComments({ noteId: activeNoteId.value, skip: 0, limit: 30 })
		if (!mounted || seq !== requestSeq) return

		comments.value = result.comments
		hasMore.value = result.hasMore
		canComment.value = result.canComment
		nextSkip.value = result.comments.length
		pagesLoaded.value = 1
		loadError.value = ''
		serviceUnavailable.value = false
		commentDenied.value = false
		startPolling()
		if (showGrants.value) loadGrants()
	} catch (error) {
		if (!mounted || seq !== requestSeq) return
		handleReadError(error)
	} finally {
		if (seq === requestSeq) loading.value = false
	}
}

async function refreshComments() {
	if (!mounted || !activeNoteId.value || refreshing.value || loading.value || sending.value) return
	if (loadError.value || serviceUnavailable.value) return

	const seq = requestSeq
	const pages = Math.max(1, pagesLoaded.value)
	refreshing.value = true

	try {
		const collected = []
		let skip = 0
		let more = false
		let permission = undefined
		let fetchedPages = 0

		for (let page = 0; page < pages; page += 1) {
			const result = await listComments({ noteId: activeNoteId.value, skip, limit: 30 })
			if (!mounted || seq !== requestSeq) return
			collected.push(...result.comments)
			skip += result.comments.length
			more = result.hasMore
			permission = result.canComment
			fetchedPages = page + 1
			if (!result.hasMore) break
		}

		comments.value = mergeCommentPages([], collected)
		hasMore.value = more
		canComment.value = permission === undefined ? canComment.value : permission
		nextSkip.value = skip
		pagesLoaded.value = Math.max(1, fetchedPages)
		loadError.value = ''
		serviceUnavailable.value = false
	} catch (error) {
		if (!mounted || seq !== requestSeq) return
		handleReadError(error)
	} finally {
		if (seq === requestSeq) refreshing.value = false
	}
}

async function loadMore() {
	if (!mounted || loadingMore.value || loading.value || !hasMore.value || loadError.value) return

	const seq = requestSeq
	loadingMore.value = true

	try {
		const result = await listComments({ noteId: activeNoteId.value, skip: nextSkip.value, limit: 30 })
		if (!mounted || seq !== requestSeq) return

		comments.value = mergeCommentPages(comments.value, result.comments)
		nextSkip.value += result.comments.length
		hasMore.value = result.hasMore
		if (result.canComment !== null) canComment.value = result.canComment
		pagesLoaded.value += 1
		loadError.value = ''
	} catch (error) {
		if (!mounted || seq !== requestSeq) return
		handleReadError(error)
	} finally {
		if (seq === requestSeq) loadingMore.value = false
	}
}

async function loadGrants() {
	if (!mounted || !showGrants.value || !activeNoteId.value || grantsLoading.value) return

	const seq = requestSeq
	grantsLoading.value = true
	grantError.value = ''

	try {
		const list = await listGrants({ noteId: activeNoteId.value })
		if (!mounted || seq !== requestSeq) return
		grants.value = list
	} catch (error) {
		if (!mounted || seq !== requestSeq) return
		const code = error?.code || ''
		if (code === 'CLOUD_NOT_DEPLOYED' || code === 'CLOUD_UNAVAILABLE') {
			grantError.value = COLLAB_NOT_DEPLOYED_MESSAGE
		} else if (code === 'NOT_AVAILABLE') {
			grants.value = []
			grantError.value = '没有授权管理权限。'
		} else {
			grantError.value = error?.message || '读取授权失败。'
		}
	} finally {
		if (seq === requestSeq) grantsLoading.value = false
	}
}

async function submitComment() {
	if (sending.value) return
	if (!cloudLoggedIn.value) {
		goLogin()
		return
	}

	const text = draft.value.trim()
	if (!text) {
		uni.showToast({ title: '评论不能为空', icon: 'none' })
		return
	}
	if (text.length > 2000) {
		uni.showToast({ title: '评论最多 2000 个字符', icon: 'none' })
		return
	}

	const quoteText = replyTo.value ? '' : quote.value.trim()
	if (quoteText.length > 300) {
		uni.showToast({ title: '引用片段最多 300 个字符', icon: 'none' })
		return
	}

	const seq = requestSeq
	sending.value = true

	try {
		const comment = await addComment({
			noteId: activeNoteId.value,
			content: text,
			parentId: replyTo.value?.id || '',
			anchor: quoteText || undefined
		})
		if (!mounted || seq !== requestSeq) return
		if (!comment) throw new Error('批注服务返回了空评论')

		const wasReply = Boolean(replyTo.value)
		comments.value = mergeCommentPages([comment], comments.value)
		nextSkip.value += 1
		draft.value = ''
		quote.value = ''
		replyTo.value = null
		canComment.value = true
		commentDenied.value = false
		loadError.value = ''
		uni.showToast({ title: wasReply ? '已发表回复' : '已发表批注', icon: 'none' })
		if (!pollTimer) startPolling()
	} catch (error) {
		if (!mounted || seq !== requestSeq) return
		const code = error?.code || ''
		if (code === 'NOT_AVAILABLE') {
			canComment.value = false
			commentDenied.value = true
			uni.showToast({ title: '当前账号只有阅读权限，不能发表批注', icon: 'none' })
			// 可能是 reader 尝试发言，也可能是刚被撤权。重新读一次：
			// reader 仍能读，内容保留；被撤权则这次读取会立即 NOT_AVAILABLE 并清空旧批注。
			loadDiscussion({ manual: true })
		} else if (['TOKEN_INVALID', 'TOKEN_EXPIRED', 'NO_SESSION', 'ACCOUNT_NOT_FOUND'].includes(code)) {
			uni.showToast({ title: '登录已失效，请重新登录', icon: 'none' })
		} else {
			uni.showToast({ title: error?.message || '发表失败，请稍后重试', icon: 'none' })
		}
	} finally {
		if (seq === requestSeq) sending.value = false
	}
}

async function submitGrant() {
	if (!showGrants.value || grantBusy.value) return
	const username = grantUsername.value.trim()
	if (!username) {
		uni.showToast({ title: '请输入对方登录账号', icon: 'none' })
		return
	}

	const seq = requestSeq
	grantBusy.value = true
	grantError.value = ''

	try {
		await setGrant({ noteId: activeNoteId.value, username, role: grantRole.value })
		if (!mounted || seq !== requestSeq) return
		grantUsername.value = ''
		uni.showToast({ title: grantRole.value === 'commenter' ? '已授予批注权限' : '已授予只读权限', icon: 'none' })
		grantsLoading.value = false
		await loadGrants()
	} catch (error) {
		if (!mounted || seq !== requestSeq) return
		const code = error?.code || ''
		if (code === 'CLOUD_NOT_DEPLOYED' || code === 'CLOUD_UNAVAILABLE') grantError.value = COLLAB_NOT_DEPLOYED_MESSAGE
		else if (code === 'NOT_AVAILABLE') grantError.value = '没有授权管理权限。'
		else grantError.value = error?.message || '授权失败，请稍后重试。'
		uni.showToast({ title: grantError.value, icon: 'none' })
	} finally {
		if (seq === requestSeq) grantBusy.value = false
	}
}

function revokeGrant(grant) {
	if (!showGrants.value || revoking.value) return

	uni.showModal({
		title: '撤销授权',
		content: '撤销 @' + grant.username + ' 的' + roleLabel(grant.role) + '权限？撤销后该账号再次请求会直接拒绝。',
		confirmColor: '#fe2857',
		success(result) {
			if (result.confirm) performRevoke(grant)
		}
	})
}

async function performRevoke(grant) {
	if (!showGrants.value) return
	const seq = requestSeq
	revoking.value = grant.username

	try {
		await setGrant({ noteId: activeNoteId.value, username: grant.username, role: 'none' })
		if (!mounted || seq !== requestSeq) return
		grants.value = grants.value.filter(item => item.username !== grant.username)
		uni.showToast({ title: '已撤销授权', icon: 'none' })
	} catch (error) {
		if (!mounted || seq !== requestSeq) return
		uni.showToast({ title: error?.message || '撤销失败，请稍后重试', icon: 'none' })
	} finally {
		if (seq === requestSeq) revoking.value = ''
	}
}

function startReply(comment) {
	if (!canAttemptComment.value) {
		if (!cloudLoggedIn.value) goLogin()
		else uni.showToast({ title: '当前账号不能回复', icon: 'none' })
		return
	}
	if (comment.parentId) {
		uni.showToast({ title: '只允许一层回复', icon: 'none' })
		return
	}

	replyTo.value = comment
	quote.value = ''
}

function cancelReply() {
	replyTo.value = null
}

function requestDelete(comment) {
	if (!comment?.canDelete) return

	uni.showModal({
		title: '删除批注',
		content: '删除后无法恢复，确定删除这条批注？',
		confirmColor: '#fe2857',
		success(result) {
			if (result.confirm) performDelete(comment)
		}
	})
}

async function performDelete(comment) {
	const seq = requestSeq

	try {
		await removeComment({ id: comment.id })
		if (!mounted || seq !== requestSeq) return
		comments.value = comments.value.filter(item => item.id !== comment.id)
		if (replyTo.value?.id === comment.id) replyTo.value = null
		uni.showToast({ title: '已删除', icon: 'none' })
	} catch (error) {
		if (!mounted || seq !== requestSeq) return
		const code = error?.code || ''
		uni.showToast({ title: code === 'NOT_AVAILABLE' ? '没有删除权限或评论已不存在' : error?.message || '删除失败，请稍后重试', icon: 'none' })
	}
}

function retryRead() {
	if (!mounted) return
	loadDiscussion({ manual: true })
}

/** 页面重新可见：失败态按一次重试，正常态恢复轮询并顺手补一次刷新。 */
function resumeAfterVisible() {
	if (!mounted || serviceUnavailable.value || !isPageVisible() || !isOwnerPageTop()) return
	if (loadError.value) {
		retryRead()
		return
	}
	if (comments.value.length) refreshComments()
	if (!pollTimer) startPolling()
}

function handleVisibilityChange() {
	if (!mounted) return
	if (!isPageVisible()) {
		stopPolling()
		return
	}
	resumeAfterVisible()
}

function handleOnline() {
	if (!mounted || serviceUnavailable.value) return
	if (loadError.value) retryRead()
	else if (!pollTimer) startPolling()
}

function bindEvents() {
	if (typeof document !== 'undefined' && document.addEventListener) {
		document.addEventListener('visibilitychange', handleVisibilityChange)
	}
	if (typeof window !== 'undefined' && window.addEventListener) {
		window.addEventListener('online', handleOnline)
	}
}

function unbindEvents() {
	if (typeof document !== 'undefined' && document.removeEventListener) {
		document.removeEventListener('visibilitychange', handleVisibilityChange)
	}
	if (typeof window !== 'undefined' && window.removeEventListener) {
		window.removeEventListener('online', handleOnline)
	}
}

function goLogin() {
	uni.navigateTo({ url: '/pages/login/login' })
}

function roleLabel(role) {
	if (role === 'reader') return '只读'
	if (role === 'commenter') return '可批注'
	return '已撤销'
}

function avatarOf(comment) {
	return String(comment?.author || '知').slice(0, 1)
}

function timeLabel(value) {
	return formatUpdatedAt(Number(value)) || '刚刚'
}

watch(identityKey, () => {
	if (!mounted) return
	resetDiscussion()
	if (activeNoteId.value) loadDiscussion()
})

watch(activeNoteId, () => {
	if (!mounted) return
	resetDiscussion()
	if (activeNoteId.value) loadDiscussion()
})

watch(showGrants, visible => {
	if (!mounted) return
	if (!visible) {
		grants.value = []
		return
	}
	loadGrants()
})

onMounted(() => {
	ensureUserLoaded()
	mounted = true
	pageActive = true
	try {
		const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : []
		ownerPage = pages && pages.length ? pages[pages.length - 1] : null
	} catch (error) {
		ownerPage = null
	}
	bindEvents()
	if (activeNoteId.value) loadDiscussion()
})

// 页面被 navigateTo / tab 切换覆盖时，组件不会卸载；必须在这里停掉定时器，
// 否则隐藏页面仍会每 10 秒请求一次私有批注。
onHide(() => {
	pageActive = false
	stopPolling()
})

onShow(() => {
	if (!mounted) return
	pageActive = true
	resumeAfterVisible()
})

onUnmounted(() => {
	mounted = false
	pageActive = false
	requestSeq += 1
	stopPolling()
	unbindEvents()
})
</script>

<style scoped>
.note-discussion {
	box-sizing: border-box;
	width: 100%;
	max-width: 760px;
	margin: 28px auto 0;
	padding: 26px 24px 22px;
	background: linear-gradient(180deg, var(--panel-top) 0%, var(--panel-bottom) 100%);
	border: 1px solid var(--surface-border);
	border-radius: var(--r-lg);
	box-shadow: var(--shadow-md), var(--edge-highlight);
	color: var(--ink);
	font-family: var(--font-sans);
}

.discussion-head {
	display: flex;
	align-items: flex-start;
	justify-content: space-between;
	gap: 16px;
	padding-bottom: 18px;
	border-bottom: 1px solid var(--line);
}

.discussion-heading {
	min-width: 0;
}

.discussion-eyebrow {
	display: block;
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: var(--type-meta-size);
	letter-spacing: var(--type-meta-track);
	text-transform: uppercase;
	line-height: var(--type-meta-line);
	font-weight: var(--type-meta-weight);
}

.discussion-title {
	display: block;
	margin-top: 8px;
	font-family: var(--font-display);
	font-size: var(--type-h3-size);
	font-weight: var(--type-h3-weight);
	line-height: var(--type-h3-line);
	letter-spacing: var(--type-h3-track);
}

.discussion-desc {
	display: block;
	margin-top: 8px;
	color: var(--muted);
	font-size: var(--type-p2-size);
	line-height: var(--type-p2-line);
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

.discussion-state {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	flex-shrink: 0;
	padding: 5px 9px;
	border: 1px solid var(--line);
	border-radius: var(--r-sm);
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: var(--type-caption-size);
	letter-spacing: var(--type-caption-track);
	line-height: var(--type-caption-line);
	font-weight: var(--type-caption-weight);
}

.state-dot {
	width: 6px;
	height: 6px;
	border-radius: 50%;
	background: var(--moss, #00d886);
	box-shadow: 0 0 0 3px var(--blue-wash);
}

.discussion-notice {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
	margin-top: 16px;
	padding: 12px 14px;
	background: var(--blue-wash);
	border: 1px solid var(--blue-line);
	border-radius: var(--r-md);
}

.discussion-notice.is-fatal {
	background: var(--surface-top);
	border-color: var(--line-strong);
}

.notice-text {
	flex: 1;
	min-width: 0;
	color: var(--ink);
	font-size: var(--type-caption-size);
	line-height: var(--type-caption-line);
	overflow-wrap: anywhere;
	letter-spacing: var(--type-caption-track);
	font-weight: var(--type-caption-weight);
}

.notice-action {
	flex-shrink: 0;
}

.section-head {
	display: flex;
	align-items: flex-start;
	justify-content: space-between;
	gap: 16px;
	margin-bottom: 14px;
}

.section-copy {
	min-width: 0;
}

.section-title {
	display: block;
	font-family: var(--font-display);
	font-size: var(--type-h4-size);
	font-weight: var(--type-h4-weight);
	line-height: var(--type-h4-line);
	letter-spacing: var(--type-h4-track);
}

.section-hint {
	display: block;
	margin-top: 5px;
	color: var(--muted);
	font-size: var(--type-caption-size);
	line-height: var(--type-caption-line);
	letter-spacing: var(--type-caption-track);
	font-weight: var(--type-caption-weight);
}

.comment-count {
	flex-shrink: 0;
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: var(--type-meta-size);
	line-height: var(--type-meta-line);
	letter-spacing: var(--type-meta-track);
	font-weight: var(--type-meta-weight);
}

.grant-panel {
	margin-top: 20px;
	padding: 18px;
	background: var(--card);
	border: 1px solid var(--line);
	border-radius: var(--r-md);
}

.grant-form {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px;
}

.grant-input {
	flex: 1 1 190px;
	box-sizing: border-box;
	min-height: 44px;
	padding: 0 12px;
	background: var(--surface-top);
	border: 1px solid var(--line-strong);
	border-radius: var(--r-sm);
	color: var(--ink);
	font-size: var(--type-p1-size);
	line-height: var(--type-p1-line);
	letter-spacing: var(--type-p1-track);
	font-weight: var(--type-p1-weight);
}

.role-switch {
	display: inline-flex;
	flex-shrink: 0;
	padding: 3px;
	background: var(--surface-top);
	border: 1px solid var(--line);
	border-radius: var(--r-sm);
}

.role-option {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	min-height: 44px;
	padding: 0 12px;
	border-radius: 3px;
	color: var(--muted);
	font-size: var(--type-p2-size);
	cursor: pointer;
	line-height: var(--type-p2-line);
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

.role-option.is-active {
	background: var(--blue-wash);
	color: var(--blue);
	font-weight: 500;
}

.grant-submit {
	flex-shrink: 0;
}

.grant-error {
	display: block;
	margin-top: 10px;
	color: var(--clay, #fe2857);
	font-size: var(--type-caption-size);
	line-height: var(--type-caption-line);
	letter-spacing: var(--type-caption-track);
	font-weight: var(--type-caption-weight);
}

.grant-empty {
	margin-top: 12px;
	color: var(--faint);
	font-size: var(--type-p2-size);
	line-height: var(--type-p2-line);
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

.grant-list {
	display: grid;
	gap: 0;
	margin-top: 12px;
	border-top: 1px solid var(--line);
}

.grant-row {
	display: flex;
	align-items: center;
	gap: 10px;
	min-height: 52px;
	padding: 6px 0;
	border-bottom: 1px solid var(--line);
}

.grant-person {
	flex: 1;
	min-width: 0;
}

.grant-name {
	display: block;
	font-size: var(--type-h5-size);
	line-height: var(--type-h5-line);
	overflow-wrap: anywhere;
	letter-spacing: var(--type-h5-track);
	font-weight: var(--type-h5-weight);
}

.grant-account {
	display: block;
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: var(--type-meta-size);
	line-height: var(--type-meta-line);
	overflow-wrap: anywhere;
	letter-spacing: var(--type-meta-track);
	font-weight: var(--type-meta-weight);
}

.grant-role {
	flex-shrink: 0;
	padding: 3px 7px;
	background: var(--blue-wash);
	border-radius: var(--r-sm);
	color: var(--blue);
	font-size: var(--type-p2-size);
	white-space: nowrap;
	line-height: var(--type-p2-line);
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

.comment-panel {
	margin-top: 22px;
}

.comment-empty {
	padding: 18px 0;
	color: var(--faint);
	font-size: var(--type-p2-size);
	line-height: var(--type-p2-line);
	text-align: center;
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

.thread {
	margin-top: 12px;
}

.comment-card {
	display: flex;
	align-items: flex-start;
	gap: 10px;
	padding: 14px 0;
	border-bottom: 1px solid var(--line);
}

.comment-card.is-reply {
	margin-left: 38px;
	padding: 12px 0 12px 14px;
	border-left: 2px solid var(--blue-line);
	border-bottom: 0;
}

.comment-card.is-orphan {
	background: linear-gradient(90deg, var(--blue-wash) 0%, transparent 70%);
	border-radius: var(--r-sm);
	padding-left: 10px;
}

.comment-avatar {
	display: flex;
	flex-shrink: 0;
	align-items: center;
	justify-content: center;
	width: 30px;
	height: 30px;
	background: linear-gradient(160deg, var(--tint-soft-top) 0%, var(--tint-soft-bottom) 100%);
	border-radius: var(--r-sm);
	color: var(--blue);
	font-family: var(--font-display);
	font-size: 12px;
	line-height: 1;
}

.comment-avatar.is-small {
	width: 24px;
	height: 24px;
	font-size: 10px;
}

.comment-main {
	flex: 1;
	min-width: 0;
}

.comment-meta {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px;
}

.comment-author {
	font-size: var(--type-h5-size);
	font-weight: var(--type-h5-weight);
	line-height: var(--type-h5-line);
	overflow-wrap: anywhere;
	letter-spacing: var(--type-h5-track);
}

.comment-time {
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: var(--type-meta-size);
	letter-spacing: var(--type-meta-track);
	white-space: nowrap;
	line-height: var(--type-meta-line);
	font-weight: var(--type-meta-weight);
}

.comment-orphan {
	padding: 1px 5px;
	background: var(--blue-wash);
	border-radius: var(--r-sm);
	color: var(--blue);
	font-size: var(--type-p2-size);
	white-space: nowrap;
	line-height: var(--type-p2-line);
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

.comment-anchor {
	margin: 7px 0 5px;
	padding: 7px 9px;
	background: var(--blue-wash);
	border-left: 2px solid var(--blue-line);
	border-radius: 0 var(--r-sm) var(--r-sm) 0;
}

.anchor-quote {
	display: block;
	color: var(--ink-2);
	font-size: var(--type-p2-size);
	line-height: var(--type-p2-line);
	white-space: pre-wrap;
	overflow-wrap: anywhere;
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

.anchor-kind {
	display: block;
	margin-top: 3px;
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: var(--type-p2-size);
	line-height: var(--type-p2-line);
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

.comment-content {
	display: block;
	margin-top: 6px;
	color: var(--ink);
	font-size: var(--type-p2-size);
	line-height: var(--type-p2-line);
	white-space: pre-wrap;
	overflow-wrap: anywhere;
	word-break: break-word;
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

.comment-actions {
	display: flex;
	flex-wrap: wrap;
	gap: 4px;
	margin-top: 3px;
}

.touch-action {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	min-height: 44px;
	padding: 0 10px;
	border-radius: var(--r-sm);
	color: var(--blue);
	font-size: var(--type-cta-size);
	line-height: var(--type-cta-line);
	cursor: pointer;
	letter-spacing: var(--type-cta-track);
	font-weight: var(--type-cta-weight);
}

.touch-action:active {
	background: var(--blue-wash);
}

.touch-action.is-danger {
	color: var(--clay, #fe2857);
}

.touch-action.is-danger:active {
	background: var(--danger-wash);
}

.load-more {
	width: 100%;
	margin-top: 10px;
	border: 1px dashed var(--line-strong);
	color: var(--muted);
}

.composer {
	margin-top: 16px;
	padding: 16px;
	background: var(--card);
	border: 1px solid var(--line);
	border-radius: var(--r-md);
}

.reply-bar {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
	margin-bottom: 8px;
	padding: 2px 0 8px;
	border-bottom: 1px solid var(--line);
}

.reply-label {
	min-width: 0;
	color: var(--muted);
	font-size: var(--type-meta-size);
	line-height: var(--type-meta-line);
	overflow-wrap: anywhere;
	letter-spacing: var(--type-meta-track);
	font-weight: var(--type-meta-weight);
}

.comment-textarea {
	box-sizing: border-box;
	width: 100%;
	min-height: 84px;
	padding: 10px 12px;
	background: var(--surface-top);
	border: 1px solid var(--line-strong);
	border-radius: var(--r-sm);
	color: var(--ink);
	font-family: var(--font-sans);
	font-size: var(--type-p1-size);
	line-height: var(--type-p1-line);
	letter-spacing: var(--type-p1-track);
	font-weight: var(--type-p1-weight);
}

.anchor-field {
	margin-top: 10px;
}

.field-label {
	display: block;
	margin-bottom: 5px;
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: var(--type-meta-size);
	letter-spacing: var(--type-meta-track);
	line-height: var(--type-meta-line);
	font-weight: var(--type-meta-weight);
}

.anchor-input {
	box-sizing: border-box;
	width: 100%;
	min-height: 44px;
	padding: 0 12px;
	background: var(--surface-top);
	border: 1px solid var(--line);
	border-radius: var(--r-sm);
	color: var(--ink);
	font-size: var(--type-p1-size);
	line-height: var(--type-p1-line);
	letter-spacing: var(--type-p1-track);
	font-weight: var(--type-p1-weight);
}

.composer-actions {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
	margin-top: 12px;
}

.composer-count {
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: var(--type-meta-size);
	line-height: var(--type-meta-line);
	letter-spacing: var(--type-meta-track);
	font-weight: var(--type-meta-weight);
}

.primary-action {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	min-height: 44px;
	padding: 0 18px;
	background: linear-gradient(180deg, var(--fill-top) 0%, var(--fill-bottom) 100%);
	border-radius: var(--r-sm);
	color: var(--onfill);
	font-size: var(--type-cta-size);
	font-weight: var(--type-cta-weight);
	line-height: var(--type-cta-line);
	cursor: pointer;
	box-shadow: inset 0 1px 0 var(--btn-edge, rgba(255, 255, 255, 0.16)), 0 0 0 1px var(--frame-strong);
	letter-spacing: var(--type-cta-track);
}

.primary-action.is-busy {
	opacity: 0.62;
}

.login-prompt {
	padding: 16px;
	text-align: center;
	cursor: pointer;
}

.login-title {
	display: block;
	color: var(--blue);
	font-size: var(--type-h5-size);
	font-weight: var(--type-h5-weight);
	line-height: var(--type-h5-line);
	letter-spacing: var(--type-h5-track);
}

.login-desc {
	display: block;
	margin-top: 5px;
	color: var(--muted);
	font-size: var(--type-p2-size);
	line-height: var(--type-p2-line);
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

.permission-hint {
	padding: 14px;
	color: var(--muted);
	font-size: var(--type-caption-size);
	line-height: var(--type-caption-line);
	text-align: center;
	letter-spacing: var(--type-caption-track);
	font-weight: var(--type-caption-weight);
}

.discussion-placeholder {
	color: var(--faint);
}

@media (max-width: 520px) {
	.note-discussion {
		margin-top: 20px;
		padding: 20px 16px 18px;
		border-radius: var(--r-md);
	}

	.discussion-title {
		font-size: var(--type-h3-size);
		line-height: var(--type-h3-line);
		letter-spacing: var(--type-h3-track);
		font-weight: var(--type-h3-weight);
	}

	.discussion-state {
		display: none;
	}

	.grant-form {
		align-items: stretch;
	}

	.grant-input {
		flex-basis: 100%;
	}

	.role-switch {
		flex: 1;
	}

	.role-option {
		flex: 1;
	}

	.grant-submit {
		flex: 1;
	}

	.comment-card.is-reply {
		margin-left: 18px;
		padding-left: 10px;
	}

	.composer-actions {
		align-items: stretch;
		flex-direction: column;
	}

	.primary-action {
		width: 100%;
	}
}
</style>
