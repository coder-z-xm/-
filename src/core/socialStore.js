/** 社交状态本地优先；云账号经独立 outbox 同步，游客与本机身份保持本机模式。 */

import { reactive, watch } from 'vue'
import { ensureUserLoaded, user } from './userStore.js'
import { authorIdentity, createSocialController, emptySocial, socialScope } from './socialModel.js'
import { readCloudSession } from './cloud.js'
import { createSocialSynchronizer, emptySocialSyncState } from './socialCloud.js'
import { recordWebActivity } from './webActivity.js'

export const social = reactive(emptySocial())
export const socialSyncState = reactive(emptySocialSyncState())
let loaded = false
let scheduledContext = null

const controller = createSocialController({
	state: social,
	identity: () => user,
	storage: () => typeof localStorage === 'undefined' ? null : localStorage,
	onError: error => console.warn('[social] 本机社交存储不可用', error)
})

const synchronizer = createSocialSynchronizer({
	identity: () => user,
	session: readCloudSession,
	storage: () => typeof localStorage === 'undefined' ? null : localStorage,
	readLocal: () => controller.activate(),
	applyRemote: (entries, counts, pending) => controller.applyCloud(entries, counts, pending),
	onState: patch => Object.assign(socialSyncState, patch)
})

function activateSocial() {
	controller.activate()
	const context = synchronizer.activate()
	if (context !== scheduledContext) {
		scheduledContext = context
		if (context) synchronizer.schedule(150)
	}
	return social
}

// 直接读取 social.follows 的页面也随登录、退出、换账号立即更新。
watch(() => socialScope(user), () => {
	if (loaded) activateSocial()
}, { flush: 'sync' })

export function ensureSocialLoaded() {
	ensureUserLoaded()
	loaded = true
	return activateSocial()
}

function invoke(method, args) {
	ensureSocialLoaded()
	return controller[method](...args)
}

export function likeCount(noteId) { return invoke('likeCount', [noteId]) }
export function isLiked(noteId) { return invoke('isLiked', [noteId]) }
export function toggleLike(noteId, title = '') {
	const active = invoke('toggleLike', [noteId])
	synchronizer.enqueue('like', noteId, active)
	recordWebActivity(active ? 'like' : 'unlike', { targetId: noteId, title })
	return active
}
export function isFavorite(noteId) { return invoke('isFavorite', [noteId]) }
export function toggleFavorite(noteId, title = '') {
	const active = invoke('toggleFavorite', [noteId])
	synchronizer.enqueue('favorite', noteId, active)
	recordWebActivity(active ? 'favorite' : 'unfavorite', { targetId: noteId, title })
	return active
}
export function favoriteCount() { return invoke('favoriteCount', []) }
export function forgetNote(noteId) {
	invoke('forgetNote', [noteId])
	synchronizer.enqueue('like', noteId, false)
	synchronizer.enqueue('favorite', noteId, false)
}
export function isFollowing(author, ownerId) { return invoke('isFollowing', [author, ownerId]) }
export function toggleFollow(author, ownerId) {
	const active = invoke('toggleFollow', [author, ownerId])
	const entry = authorIdentity(author, ownerId)
	if (entry.ownerId) synchronizer.enqueue('follow', entry.ownerId, active)
	recordWebActivity(active ? 'follow' : 'unfollow', { targetId: entry.ownerId || entry.name, title: entry.name })
	return active
}
export function followedAuthors(notes) { return invoke('followedAuthors', [notes]) }

export function syncSocialFromCloud(noteIds = []) {
	ensureSocialLoaded()
	return synchronizer.sync(noteIds)
}

// 回连只重试当前账号，旧账号队列留在它自己的存储分区。
if (typeof window !== 'undefined') {
	window.addEventListener('online', () => { if (loaded) syncSocialFromCloud().catch(() => {}) })
}
