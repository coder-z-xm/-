/**
 * localStorage 紧急兜底草稿。
 *
 * 只在「页面要走了」时同步写：pagehide / beforeunload / visibilitychange(hidden)。
 * 原因：关闭页面时 IDB 的异步事务等不到完成，而 localStorage.setItem 是同步 API，
 * 至少能把当前正在编辑的这一条（正文 + revision 基准 + dirty）留在本机。
 *
 * 为什么按笔记 id 分键：
 * 多个标签页可能同时编辑不同笔记。如果共用一个 key，后关闭的标签页会把前一个的草稿覆盖掉。
 * 分键后，同一篇笔记仍然是「最后写入者赢」，但不同笔记的兜底互不影响。
 */

const DRAFT_PREFIX = 'zhixu:draft:v1:'
const LEGACY_KEY = 'zhixu:draft:v1'
const MAX_DRAFTS = 12

function getStorage() {
	try {
		return typeof localStorage !== 'undefined' ? localStorage : null
	} catch (error) {
		return null
	}
}

function draftKey(id) {
	return DRAFT_PREFIX + id
}

function parseDraft(raw) {
	if (!raw) return null

	try {
		const draft = JSON.parse(raw)
		if (!draft || typeof draft !== 'object' || !draft.id) return null
		return draft
	} catch (error) {
		return null
	}
}

/** 读取指定笔记的草稿；不传 id 时返回最新的一条 */
export function readDraft(id) {
	const storage = getStorage()
	if (!storage) return null

	if (id) {
		const direct = parseDraft(storage.getItem(draftKey(id)))
		if (direct) return direct

		const legacy = parseDraft(storage.getItem(LEGACY_KEY))
		return legacy && legacy.id === id ? legacy : null
	}

	return readAllDrafts()[0] || null
}

/** 扫描所有草稿，按更新时间倒序；同一 id 只保留最新一条 */
export function readAllDrafts() {
	const storage = getStorage()
	if (!storage) return []

	const byId = new Map()

	try {
		for (let index = 0; index < storage.length; index += 1) {
			const key = storage.key(index)
			if (!key) continue

			if (key.startsWith(DRAFT_PREFIX) || key === LEGACY_KEY) {
				const draft = parseDraft(storage.getItem(key))
				if (!draft) continue

				const current = byId.get(draft.id)
				if (!current || Number(draft.updatedAt || 0) > Number(current.updatedAt || 0)) {
					byId.set(draft.id, draft)
				}
			}
		}
	} catch (error) {
		console.warn('[draft] 扫描草稿失败', error)
		return []
	}

	return Array.from(byId.values()).sort(
		(a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0)
	)
}

export function writeDraft(draft) {
	const storage = getStorage()
	if (!storage || !draft || !draft.id) return false

	const payload = JSON.stringify({
		...draft,
		dirty: true
	})

	try {
		storage.setItem(draftKey(draft.id), payload)

		// 如果还有旧版本的单 key 草稿，顺手迁移掉，避免读回旧内容
		const legacy = parseDraft(storage.getItem(LEGACY_KEY))
		if (legacy && legacy.id === draft.id) storage.removeItem(LEGACY_KEY)

		pruneDrafts(storage)
		return true
	} catch (error) {
		// 配额满时尝试清掉最旧的草稿再重试一次
		try {
			pruneDrafts(storage, 1)
			storage.setItem(draftKey(draft.id), payload)
			return true
		} catch (retryError) {
			console.warn('[draft] 草稿写入失败', error)
			return false
		}
	}
}

export function clearDraft(id) {
	const storage = getStorage()
	if (!storage) return

	try {
		if (id) storage.removeItem(draftKey(id))

		const legacy = parseDraft(storage.getItem(LEGACY_KEY))
		if (legacy && (!id || legacy.id === id)) storage.removeItem(LEGACY_KEY)
	} catch (error) {
		console.warn('[draft] 清理草稿失败', error)
	}
}

function pruneDrafts(storage, keepFromOldest = 0) {
	const entries = []

	try {
		for (let index = 0; index < storage.length; index += 1) {
			const key = storage.key(index)
			if (!key || !key.startsWith(DRAFT_PREFIX)) continue

			const draft = parseDraft(storage.getItem(key))
			entries.push({
				key,
				updatedAt: Number(draft?.updatedAt || 0)
			})
		}
	} catch (error) {
		return
	}

	entries.sort((a, b) => a.updatedAt - b.updatedAt)

	const removeCount = Math.max(0, entries.length - MAX_DRAFTS + keepFromOldest)

	for (let index = 0; index < removeCount; index += 1) {
		try {
			storage.removeItem(entries[index].key)
		} catch (error) {
			// 忽略，继续清理下一条
		}
	}
}
