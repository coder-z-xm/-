/**
 * IndexedDB 主存储。
 *
 * 设计取舍：
 * - 笔记正文是主体数据，放 IDB：容量大、异步写入不阻塞输入、支持事务。
 * - 所有写操作都走这里，revision 在事务内基于当前记录递增，避免两次写互相覆盖。
 * - 浏览器不支持 / 打开失败时降级到 localStorage 整表，保证页面仍然可用。
 *   注意：localStorage 只是兜底，不是主方案；它同步、容量小，写大文本会卡主线程。
 */

const DB_NAME = 'zhixu-notes'
const DB_VERSION = 1
const NOTES_STORE = 'notes'
const META_STORE = 'meta'

const FALLBACK_NOTES_KEY = 'zhixu:notes:fallback:v1'
const FALLBACK_META_KEY = 'zhixu:meta:fallback:v1'

let dbPromise = null
let fallbackMode = false

function hasIndexedDB() {
	return typeof indexedDB !== 'undefined'
}

function readFallbackNotes() {
	try {
		const raw = localStorage.getItem(FALLBACK_NOTES_KEY)
		const parsed = raw ? JSON.parse(raw) : []
		return Array.isArray(parsed) ? parsed : []
	} catch (error) {
		console.warn('[idb] 读取 localStorage 兜底笔记失败', error)
		return []
	}
}

function writeFallbackNotes(list) {
	// 必须把失败抛给调用方：否则编辑器会以为已保存，刷新后内容消失
	try {
		localStorage.setItem(FALLBACK_NOTES_KEY, JSON.stringify(list))
	} catch (error) {
		console.warn('[idb] 写入 localStorage 兜底笔记失败', error)
		throw error
	}
}

function readFallbackMeta() {
	try {
		const raw = localStorage.getItem(FALLBACK_META_KEY)
		const parsed = raw ? JSON.parse(raw) : {}
		return parsed && typeof parsed === 'object' ? parsed : {}
	} catch (error) {
		return {}
	}
}

function writeFallbackMeta(meta) {
	try {
		localStorage.setItem(FALLBACK_META_KEY, JSON.stringify(meta))
	} catch (error) {
		console.warn('[idb] 写入 localStorage 兜底元数据失败', error)
		throw error
	}
}

function openDB() {
	if (!hasIndexedDB()) {
		return Promise.reject(new Error('当前浏览器不支持 IndexedDB'))
	}

	if (!dbPromise) {
		dbPromise = new Promise((resolve, reject) => {
			const request = indexedDB.open(DB_NAME, DB_VERSION)

			request.onupgradeneeded = () => {
				const db = request.result

				if (!db.objectStoreNames.contains(NOTES_STORE)) {
					const notesStore = db.createObjectStore(NOTES_STORE, { keyPath: 'id' })
					notesStore.createIndex('updatedAt', 'updatedAt', { unique: false })
				}

				if (!db.objectStoreNames.contains(META_STORE)) {
					db.createObjectStore(META_STORE, { keyPath: 'key' })
				}
			}

			request.onsuccess = () => resolve(request.result)
			request.onerror = () => reject(request.error || new Error('打开 IndexedDB 失败'))
			request.onblocked = () => reject(new Error('IndexedDB 被其他标签页占用，请关闭旧页面后重试'))
		})
	}

	return dbPromise
}

function putNoteFallback(note, options = {}) {
	const list = readFallbackNotes()
	const index = list.findIndex(item => item.id === note.id)
	const current = index >= 0 ? list[index] : null

	const saved = {
		...note,
		revision: (current?.revision || 0) + 1,
		// updatedAt 表示「这份内容是什么时候输入的」，不是事务完成时间。
		// 关闭时若有旧快照的提交在途，用完成时间会把更新的草稿误判成更旧。
		updatedAt: options.preserveUpdatedAt
			? note.updatedAt
			: Number(note.updatedAt) || Date.now(),
		savedAt: Date.now(),
		dirty: false
	}

	if (index >= 0) list[index] = saved
	else list.push(saved)

	writeFallbackNotes(list)
	return saved
}

/** 读取全部笔记；失败时切到 localStorage 兜底 */
export async function getAllNotes() {
	if (fallbackMode) return readFallbackNotes()

	try {
		const db = await openDB()

		return await new Promise((resolve, reject) => {
			const transaction = db.transaction(NOTES_STORE, 'readonly')
			const request = transaction.objectStore(NOTES_STORE).getAll()

			request.onsuccess = () => resolve(request.result || [])
			request.onerror = () => reject(request.error || new Error('读取笔记失败'))
		})
	} catch (error) {
		console.warn('[idb] 读取失败，降级到 localStorage', error)
		fallbackMode = true
		return readFallbackNotes()
	}
}

/**
 * 写入一条笔记。
 *
 * revision 必须在事务内读取当前值再 +1，而不是由调用方传入：
 * 这样即使定时器和 flush 同时触发，后完成的事务也能拿到正确版本号。
 * 多标签页同时写时，IDB 的 readwrite 事务会串行执行，最终是「最后保存者赢」。
 */
export async function putNote(note, options = {}) {
	if (fallbackMode) return putNoteFallback(note, options)

	try {
		const db = await openDB()

		return await new Promise((resolve, reject) => {
			const transaction = db.transaction(NOTES_STORE, 'readwrite')
			const store = transaction.objectStore(NOTES_STORE)
			const getRequest = store.get(note.id)

			let saved = null

			getRequest.onsuccess = () => {
				const current = getRequest.result

				saved = {
					...note,
					revision: (current?.revision || 0) + 1,
					// 同上：updatedAt 取内容快照时间，savedAt 才是本次事务完成时间
					updatedAt: options.preserveUpdatedAt
						? note.updatedAt
						: Number(note.updatedAt) || Date.now(),
					savedAt: Date.now(),
					dirty: false
				}

				try {
					store.put(saved)
				} catch (error) {
					try {
						transaction.abort()
					} catch (abortError) {
						// 忽略：事务可能已经结束
					}
					reject(error)
				}
			}

			getRequest.onerror = () => reject(getRequest.error || new Error('读取当前笔记失败'))

			transaction.oncomplete = () => {
				if (saved) resolve(saved)
				else reject(new Error('笔记未写入'))
			}
			transaction.onerror = () => reject(transaction.error || new Error('写入事务失败'))
			transaction.onabort = () => reject(transaction.error || new Error('写入事务被中止'))
		})
	} catch (error) {
		// 注意：只有「IDB 一开始就不可用」才走 localStorage 兜底（由 getAllNotes 设置 fallbackMode）。
		// 这里如果已经读到了 IDB 笔记、只是本次写失败，静默切到空 localStorage 会让已有笔记看起来消失。
		// 因此直接抛出，让编辑器显示「保存失败，重试中」并继续保留草稿。
		console.warn('[idb] 写入失败', error)
		throw error
	}
}

/** 删除一条笔记；IDB 不可用时同步删 localStorage 兜底表 */
export async function deleteNote(id) {
	if (!id) return false

	if (fallbackMode) {
		const list = readFallbackNotes()
		const next = list.filter(note => note.id !== id)
		writeFallbackNotes(next)
		return next.length !== list.length
	}

	try {
		const db = await openDB()

		return await new Promise((resolve, reject) => {
			const transaction = db.transaction(NOTES_STORE, 'readwrite')
			transaction.objectStore(NOTES_STORE).delete(id)

			transaction.oncomplete = () => resolve(true)
			transaction.onerror = () => reject(transaction.error || new Error('删除笔记失败'))
			transaction.onabort = () => reject(transaction.error || new Error('删除事务被中止'))
		})
	} catch (error) {
		console.warn('[idb] 删除失败', error)
		throw error
	}
}

export async function getMeta(key) {
	if (fallbackMode) return readFallbackMeta()[key]

	try {
		const db = await openDB()

		return await new Promise((resolve, reject) => {
			const transaction = db.transaction(META_STORE, 'readonly')
			const request = transaction.objectStore(META_STORE).get(key)

			request.onsuccess = () => resolve(request.result ? request.result.value : undefined)
			request.onerror = () => reject(request.error || new Error('读取元数据失败'))
		})
	} catch (error) {
		fallbackMode = true
		return readFallbackMeta()[key]
	}
}

export async function setMeta(key, value) {
	if (fallbackMode) {
		const meta = readFallbackMeta()
		meta[key] = value
		writeFallbackMeta(meta)
		return value
	}

	try {
		const db = await openDB()

		return await new Promise((resolve, reject) => {
			const transaction = db.transaction(META_STORE, 'readwrite')
			transaction.objectStore(META_STORE).put({ key, value })

			transaction.oncomplete = () => resolve(value)
			transaction.onerror = () => reject(transaction.error || new Error('写入元数据失败'))
			transaction.onabort = () => reject(transaction.error || new Error('写入元数据被中止'))
		})
	} catch (error) {
		fallbackMode = true
		const meta = readFallbackMeta()
		meta[key] = value
		writeFallbackMeta(meta)
		return value
	}
}

export function isFallbackMode() {
	return fallbackMode
}
