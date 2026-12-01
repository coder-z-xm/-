/**
 * 本地社交状态：点赞、收藏、关注。
 *
 * 没有云端账号时，这些状态只保存在当前浏览器的 localStorage。
 * 点赞数给演示笔记一个初始值；用户点赞 / 取消点赞会增减并持久化。
 * 收藏与关注只存布尔状态，不做服务端同步。
 */

import { reactive } from 'vue'

const STORAGE_KEY = 'zhixu:social:v1'
const DEFAULT_LIKES = {
	n1: 128,
	n2: 86,
	n3: 12
}

export const social = reactive({
	liked: {},
	likes: {},
	favorites: {},
	follows: {}
})

let loaded = false

export function ensureSocialLoaded() {
	if (loaded) return social
	loaded = true

	try {
		if (typeof localStorage !== 'undefined') {
			const raw = localStorage.getItem(STORAGE_KEY)

			if (raw) {
				const saved = JSON.parse(raw)

				Object.assign(social.liked, saved.liked || {})
				Object.assign(social.likes, saved.likes || {})
				Object.assign(social.favorites, saved.favorites || {})
				Object.assign(social.follows, saved.follows || {})
			}
		}
	} catch (error) {
		console.warn('[social] 读取本地社交状态失败', error)
	}

	// 初始点赞数只补缺失项，不覆盖用户已经改过的数
	Object.entries(DEFAULT_LIKES).forEach(([noteId, count]) => {
		if (typeof social.likes[noteId] !== 'number') {
			social.likes[noteId] = count
		}
	})

	return social
}

export function likeCount(noteId) {
	ensureSocialLoaded()
	return Number(social.likes[noteId] || 0)
}

export function isLiked(noteId) {
	ensureSocialLoaded()
	return Boolean(social.liked[noteId])
}

export function toggleLike(noteId) {
	ensureSocialLoaded()

	const current = Number(social.likes[noteId] || 0)

	if (social.liked[noteId]) {
		social.liked[noteId] = false
		social.likes[noteId] = Math.max(0, current - 1)
	} else {
		social.liked[noteId] = true
		social.likes[noteId] = current + 1
	}

	persist()
	return Boolean(social.liked[noteId])
}

export function isFavorite(noteId) {
	ensureSocialLoaded()
	return Boolean(social.favorites[noteId])
}

export function toggleFavorite(noteId) {
	ensureSocialLoaded()

	social.favorites[noteId] = !social.favorites[noteId]
	persist()
	return Boolean(social.favorites[noteId])
}

export function favoriteCount() {
	ensureSocialLoaded()
	return Object.keys(social.favorites).filter(noteId => social.favorites[noteId]).length
}

/** 笔记删除后清掉本机点赞 / 收藏状态，避免 localStorage 里留着孤儿 id */
export function forgetNote(noteId) {
	ensureSocialLoaded()

	const key = String(noteId || '')
	if (!key) return

	delete social.liked[key]
	delete social.likes[key]
	delete social.favorites[key]
	persist()
}

export function isFollowing(author) {
	ensureSocialLoaded()
	return Boolean(author && social.follows[author])
}

export function toggleFollow(author) {
	ensureSocialLoaded()

	if (!author) return false

	social.follows[author] = !social.follows[author]
	persist()
	return Boolean(social.follows[author])
}

function persist() {
	try {
		if (typeof localStorage === 'undefined') return

		localStorage.setItem(
			STORAGE_KEY,
			JSON.stringify({
				liked: social.liked,
				likes: social.likes,
				favorites: social.favorites,
				follows: social.follows
			})
		)
	} catch (error) {
		console.warn('[social] 保存本地社交状态失败', error)
	}
}
