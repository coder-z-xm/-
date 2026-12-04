/** 本机社交数据的身份分区、持久化与排序；不依赖 Vue 或云对象。 */

export const SOCIAL_STORAGE_PREFIX = 'zhixu:social:v2:'
export const LEGACY_SOCIAL_KEY = 'zhixu:social:v1'
export const DEFAULT_LIKES = { n1: 128, n2: 86, n3: 12 }

const dictionary = () => Object.create(null)

export function emptySocial() {
	return { liked: dictionary(), likes: dictionary(), favorites: dictionary(), follows: dictionary(), followAuthors: dictionary() }
}

export function socialScope(identity) {
	if (!identity?.loggedIn || !identity.id) return 'guest'
	return `${identity.cloud ? 'cloud' : 'local'}:${identity.id}`
}

/** 同名云端作者以 uid 区分；演示数据的 demo-other 不是用户 uid，使用昵称兜底。 */
export function authorIdentity(author, ownerId = '') {
	const value = author && typeof author === 'object' ? author : { name: author, ownerId }
	const name = String(value.name || value.author || '').trim().slice(0, 120)
	const uid = String(value.ownerId || value.uid || '').trim().slice(0, 128)
	const stableUid = uid && uid !== 'local' && uid !== 'demo-other' ? uid : ''
	return { key: stableUid ? `uid:${stableUid}` : name ? `name:${name}` : '', ownerId: stableUid, name }
}

function booleanMap(raw) {
	const result = dictionary()
	if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
		Object.keys(raw).forEach(key => { if (raw[key] === true && key.length <= 256) result[key] = true })
	}
	return result
}

export function normalizeSocialSnapshot(raw, { legacy = false } = {}) {
	const result = emptySocial()
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) raw = {}
	result.liked = booleanMap(raw.liked)
	result.favorites = booleanMap(raw.favorites)
	if (raw.likes && typeof raw.likes === 'object' && !Array.isArray(raw.likes)) {
		Object.keys(raw.likes).forEach(key => {
			const count = Number(raw.likes[key])
			if (key.length <= 256 && Number.isFinite(count) && count >= 0) result.likes[key] = Math.floor(count)
		})
	}
	Object.entries(DEFAULT_LIKES).forEach(([id, base]) => {
		if (!Number.isFinite(result.likes[id])) result.likes[id] = base + (result.liked[id] ? 1 : 0)
	})
	const follows = booleanMap(raw.follows)
	Object.keys(follows).forEach(oldKey => {
		const stored = raw.followAuthors && Object.hasOwn(raw.followAuthors, oldKey) ? raw.followAuthors[oldKey] : null
		const entry = legacy ? authorIdentity(oldKey) : stored ? authorIdentity(stored) : oldKey.startsWith('uid:')
			? authorIdentity({ ownerId: oldKey.slice(4) })
			: authorIdentity(oldKey.startsWith('name:') ? oldKey.slice(5) : oldKey)
		if (entry.key) {
			result.follows[entry.key] = true
			result.followAuthors[entry.key] = { ownerId: entry.ownerId, name: entry.name }
		}
	})
	return result
}

/** 完整云端快照替换已同步状态，再叠加尚未发出的本机意图。 */
export function mergeSocialCloudSnapshot(current, entries, counts = {}, pending = []) {
	const cloudId = /^[A-Za-z0-9_-]{6,64}$/
	const next = emptySocial()
	for (const field of ['liked', 'favorites', 'likes']) {
		Object.keys(current[field] || {}).filter(id => !cloudId.test(id)).forEach(id => { next[field][id] = current[field][id] })
	}
	Object.keys(current.follows || {}).filter(key => !key.startsWith('uid:')).forEach(key => {
		next.follows[key] = current.follows[key]
		next.followAuthors[key] = current.followAuthors?.[key]
	})
	const remotelyLiked = new Set()
	for (const entry of entries) {
		if (!cloudId.test(String(entry.targetId || '')) || !entry.active) continue
		if (entry.kind === 'like') { next.liked[entry.targetId] = true; remotelyLiked.add(entry.targetId) }
		if (entry.kind === 'favorite') next.favorites[entry.targetId] = true
		if (entry.kind === 'follow') {
			const key = `uid:${entry.targetId}`
			next.follows[key] = true
			next.followAuthors[key] = { ownerId: entry.targetId, name: String(entry.name || '知序用户').slice(0, 120) }
		}
	}
	Object.keys(counts).forEach(id => {
		if (cloudId.test(id) && Number.isFinite(counts[id]) && counts[id] >= 0) next.likes[id] = Math.floor(counts[id])
	})
	for (const item of pending) {
		if (!cloudId.test(String(item.targetId || ''))) continue
		const field = item.kind === 'like' ? 'liked' : item.kind === 'favorite' ? 'favorites' : item.kind === 'follow' ? 'follows' : ''
		if (!field) continue
		const key = item.kind === 'follow' ? `uid:${item.targetId}` : item.targetId
		if (item.active) next[field][key] = true
		else delete next[field][key]
		if (item.kind === 'follow') {
			if (item.active) next.followAuthors[key] = current.followAuthors?.[key] || { ownerId: item.targetId, name: '知序用户' }
			else delete next.followAuthors[key]
		}
		if (item.kind === 'like') {
			const base = next.likes[item.targetId]
			next.likes[item.targetId] = base === undefined ? Number(current.likes?.[item.targetId]) || 0
				: Math.max(0, base + Number(item.active) - Number(remotelyLiked.has(item.targetId)))
		}
	}
	return normalizeSocialSnapshot(next)
}

/** 每次操作先检查身份。全局 v1 仅迁入游客分区，原键保留为迁移备份。 */
export function createSocialController({ state = emptySocial(), identity = () => ({}), storage = () => null, onError = () => {} } = {}) {
	let activeScope = ''
	const read = key => {
		try {
			const raw = storage()?.getItem(key)
			return raw ? JSON.parse(raw) : null
		} catch (error) { onError(error); return null }
	}
	function persist() {
		try { storage()?.setItem(SOCIAL_STORAGE_PREFIX + activeScope, JSON.stringify(state)) }
		catch (error) { onError(error) }
	}
	function activate(force = false) {
		const scope = socialScope(identity())
		if (!force && scope === activeScope) return state
		activeScope = scope
		const saved = read(SOCIAL_STORAGE_PREFIX + scope)
		const legacy = !saved && scope === 'guest' ? read(LEGACY_SOCIAL_KEY) : null
		Object.assign(state, normalizeSocialSnapshot(saved || legacy, { legacy: Boolean(legacy) }))
		if (legacy) persist()
		return state
	}
	function likeCount(noteId) { activate(); return Number(state.likes[noteId] || 0) }
	function isLiked(noteId) { activate(); return Boolean(state.liked[noteId]) }
	function toggleLike(noteId) {
		activate()
		if (!noteId) return false
		const current = likeCount(noteId)
		if (state.liked[noteId]) {
			delete state.liked[noteId]
			state.likes[noteId] = Math.max(0, current - 1)
		} else {
			state.liked[noteId] = true
			state.likes[noteId] = current + 1
		}
		persist()
		return Boolean(state.liked[noteId])
	}
	function isFavorite(noteId) { activate(); return Boolean(state.favorites[noteId]) }
	function toggleFavorite(noteId) {
		activate()
		if (!noteId) return false
		if (state.favorites[noteId]) delete state.favorites[noteId]
		else state.favorites[noteId] = true
		persist()
		return Boolean(state.favorites[noteId])
	}
	function favoriteCount() { activate(); return Object.keys(state.favorites).length }
	function forgetNote(noteId) {
		activate()
		if (!noteId) return
		delete state.liked[noteId]
		delete state.likes[noteId]
		delete state.favorites[noteId]
		persist()
	}
	function isFollowing(author, ownerId) {
		activate()
		const entry = authorIdentity(author, ownerId)
		return Boolean(entry.key && state.follows[entry.key])
	}
	function toggleFollow(author, ownerId) {
		activate()
		const entry = authorIdentity(author, ownerId)
		if (!entry.key) return false
		if (state.follows[entry.key]) {
			delete state.follows[entry.key]
			delete state.followAuthors[entry.key]
		} else {
			state.follows[entry.key] = true
			state.followAuthors[entry.key] = { ownerId: entry.ownerId, name: entry.name }
		}
		persist()
		return Boolean(state.follows[entry.key])
	}
	function followedAuthors(notes = []) {
		activate()
		return Object.keys(state.follows).map(key => {
			const author = state.followAuthors[key] || { ownerId: '', name: key.replace(/^name:/, '') }
			const matched = notes.filter(note => note.published && (author.ownerId ? note.ownerId === author.ownerId : note.author === author.name))
			matched.sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0))
			return { key, ownerId: author.ownerId, name: matched[0]?.author || author.name || '知序用户', notes: matched }
		})
	}
	function applyCloud(entries, counts, pending) {
		activate()
		Object.assign(state, mergeSocialCloudSnapshot(state, entries, counts, pending))
		persist()
	}
	return { state, activate, likeCount, isLiked, toggleLike, isFavorite, toggleFavorite, favoriteCount, forgetNote, isFollowing, toggleFollow, followedAuthors, applyCloud }
}

/** 推荐优先已关注作者，热门按本机点赞数，最新按更新时间；始终不改原数组。 */
export function sortPublicNotes(notes, mode = 'recommended', { likeCount = () => 0, isFollowing = () => false } = {}) {
	const byDate = (a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0) || String(a.id).localeCompare(String(b.id))
	return notes.filter(note => note.published).sort((a, b) => {
		if (mode === 'popular') return likeCount(b.id) - likeCount(a.id) || byDate(a, b)
		if (mode === 'recommended') return Number(isFollowing(b)) - Number(isFollowing(a)) || byDate(a, b)
		return byDate(a, b)
	})
}
