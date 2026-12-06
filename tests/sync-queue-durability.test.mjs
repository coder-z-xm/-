/**
 * 知序 · outbox 持久化 / 容量边界持久性测试。
 *
 * 与 sync-adversarial.test.mjs 分工：
 * - adversarial 覆盖推送流程的对抗性缺陷（身份、冲突、回写）；
 * - 本文件专攻「队列本身的持久化与容量」：
 *   1. localStorage 写失败（配额）必须如实报失败、保留内存待重试、不得假持久化；
 *   2. 队列容量 100：满时拒绝新 save，旧 save / delete 一条不丢，删除可临时超限；
 *   3. save / delete 的 uid+id 幂等去重、删后重存 tombstone 语义；
 *   4. 换号隔离：不同账号的同 id 条目互不覆盖、互不误删；
 *   5. 重启恢复：持久化队列与删除标记跨会话可用。
 *
 * harness 与 sync-adversarial 保持同一模式：node:vm 加载真实 src/core/sync.js。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'

const root = new URL('../', import.meta.url)
const read = path => fs.readFileSync(new URL(path, root), 'utf8')
const stripModule = source =>
	source.replace(/^import[\s\S]*?from ['"][^'"]+['"]\r?\n/gm, '').replace(/^export /gm, '')

const QUEUE_KEY = 'zhixu:sync-queue:v1'
const TOMBSTONE_KEY = 'zhixu:deleted-ids:v1'

const quotaError = () => Object.assign(new Error('配额已满'), { name: 'QuotaExceededError' })

function createHarness({ storage = new Map(), failKeys = [], seedQueue = [], user: initialUser, overrides = {} } = {}) {
	const failing = new Set(failKeys)
	if (seedQueue.length) storage.set(QUEUE_KEY, JSON.stringify(seedQueue))

	const localStorage = {
		getItem: key => (storage.has(key) ? storage.get(key) : null),
		setItem: (key, value) => {
			if (failing.has(key)) throw quotaError()
			storage.set(key, String(value))
		},
		removeItem: key => {
			if (failing.has(key)) throw quotaError()
			storage.delete(key)
		},
		get length() {
			return storage.size
		},
		key: index => [...storage.keys()][index] ?? null
	}

	const user = initialUser || { cloud: true, loggedIn: true, id: 'user-a', name: '用户 A' }
	const calls = { create: [], update: [], remove: [], applied: [], cleanup: [] }
	const notifications = []
	const warnings = []
	let handlers = {}

	const base = {
		console: { ...console, warn: (...args) => warnings.push(args) }, Date, Math, Promise, Map, Set, JSON, Number, String, Boolean, Array, Object, Error,
		structuredClone,
		reactive: value => value,
		setTimeout: () => 1,
		clearTimeout: () => {},
		localStorage,
		user,
		hasCloudSession: () => true,
		CLOUD_NOTE_ID_PATTERN: /^[A-Za-z0-9_-]{6,64}$/,
		toCloudPayload: note => ({
			id: String(note?.id || ''),
			title: String(note?.title || ''),
			content: String(note?.content || ''),
			summary: String(note?.summary || ''),
			category: String(note?.category || '未分类'),
			tags: Array.isArray(note?.tags) ? [...note.tags] : [],
			cards: Array.isArray(note?.cards) ? structuredClone(note.cards) : [],
			shared: Boolean(note?.published)
		}),
		validateCloudNote: () => ({ ok: true }),
		fromCloudNote: doc => (doc
			? {
				id: String(doc.id || ''),
				ownerId: String(doc.ownerId || ''),
				title: String(doc.title || ''),
				content: String(doc.content || ''),
				updatedAt: Number(doc.updatedAt) || 0,
				cloudVersion: Number(doc.cloudVersion) || 0,
				synced: true
			}
			: null),
		cloudCreateNote: async payload => {
			calls.create.push(structuredClone(payload))
			return {
				id: payload.id, ownerId: user.id, title: payload.title, content: payload.content,
				summary: payload.summary, category: payload.category, tags: payload.tags,
				cards: payload.cards, published: payload.shared,
				updatedAt: 1000, cloudVersion: 1, author: user.name
			}
		},
		cloudUpdateNote: async (id, payload, baseVersion) => {
			calls.update.push({ id, payload: structuredClone(payload), baseVersion })
			return {
				id, ownerId: user.id, title: payload.title, content: payload.content,
				updatedAt: 1000, cloudVersion: Number(baseVersion) + 1
			}
		},
		cloudRemoveNote: async id => {
			calls.remove.push(id)
			return id
		},
		cloudPurgeDeletedNoteFiles: async id => { calls.cleanup.push(id); return { pending: 0, hasMore: false, aborted: false } },
		registerSyncHandlers: value => {
			handlers = { ...handlers, ...value }
			return handlers
		}
	}

	const context = { ...base, ...overrides }

	vm.runInNewContext(
		`${stripModule(read('src/core/sync.js'))}
		 globalThis.api = {
			syncAdapter, flushQueue, syncState, isNoteDeleted, registerSyncHandlers,
			getQueue: () => queue, getTombstones: () => tombstones
		 };`,
		context
	)

	// 默认捕获所有 notify，测试再按需注册 getNote / applyCloudNote。
	context.registerSyncHandlers({ notify: message => notifications.push(String(message)) })

	const api = context.api
	return {
		...api,
		getQueue: () => structuredClone(api.getQueue()),
		syncState: new Proxy(api.syncState, {
			get(target, key) { const value = Reflect.get(target, key); return Array.isArray(value) ? structuredClone(value) : value }
		}),
		user,
		calls,
		notifications,
		warnings,
		storage,
		failing,
		handlers: () => handlers,
		register: value => context.registerSyncHandlers(value)
	}
}

/** 通用本地笔记：getNote 返回 updatedAt:0，保证不会走「本地更新 → 重新入队」分支。 */
const localStub = id => ({ id: String(id), updatedAt: 0, cloudVersion: 0, ownerId: 'user-a' })

const cloudNote = (extra = {}) => ({
	id: 'note_abcdef',
	ownerId: 'user-a',
	title: '测试',
	content: '正文',
	summary: '',
	category: '数学',
	tags: [],
	cards: [],
	updatedAt: 200,
	cloudVersion: 0,
	...extra
})

const flushDefaults = h => {
	h.register({
		getNote: id => localStub(id),
		applyCloudNote: async (doc, id) => {
			h.calls.applied.push({ id: String(id), doc: structuredClone(doc) })
		}
	})
}

/* ---------- 1. localStorage 写失败：如实报失败、不假持久化、内存待重试 ---------- */

test('quota write failure: push reports failure honestly and never fakes persistence', async () => {
	const h = createHarness({ failKeys: [QUEUE_KEY] })

	const result = await h.syncAdapter.push(cloudNote())

	assert.equal(result.ok, false, '未持久化成功不得向调用方报 ok')
	assert.equal(result.queued, true, '条目应保留在内存队列等待重试')
	assert.equal(result.persisted, false)
	assert.equal(result.reason, 'persist-failed')
	assert.equal(h.storage.has(QUEUE_KEY), false, 'localStorage 里不得出现假装已持久化的队列')
	assert.equal(h.getQueue().length, 1, '内存队列保留条目继续重试')
	assert.equal(h.syncAdapter.pendingFor('note_abcdef', 'user-a').queued, true)
	assert.equal(h.syncAdapter.pendingFor('note_abcdef', 'user-a').persisted, false)
	assert.equal(h.syncState.pending, 1, '响应式 pending 与内存队列一致')
	assert.deepEqual(h.syncState.pendingIds, ['user-a:note_abcdef:save'])
	assert.match(String(h.syncState.persistError), /本机存储写入失败/)
	assert.ok(
		h.notifications.some(message => message.includes('本机存储写入失败')),
		'持久化失败必须给出用户可读提示'
	)
})

test('after quota recovers the in-memory queue is written back and persistError clears', async () => {
	const h = createHarness({ failKeys: [QUEUE_KEY] })
	flushDefaults(h)

	await h.syncAdapter.push(cloudNote({ id: 'note_one', updatedAt: 100 }))
	assert.equal(h.storage.has(QUEUE_KEY), false)

	h.failing.delete(QUEUE_KEY)
	const second = await h.syncAdapter.push(cloudNote({ id: 'note_two', updatedAt: 300 }))
	assert.equal(second.ok, true)
	assert.equal(second.persisted, true)
	assert.equal(h.syncState.persistError, '', '写入恢复后 persistError 必须清空')

	const persisted = JSON.parse(h.storage.get(QUEUE_KEY))
	assert.equal(persisted.length, 2)
	assert.deepEqual(persisted.map(item => item.id), ['note_one', 'note_two'])

	// 内存队列照常推送；全部出队后 localStorage 同步移除
	const flushed = await h.flushQueue()
	assert.equal(flushed.ok, true)
	assert.equal(flushed.pushed, 2)
	assert.equal(h.getQueue().length, 0)
	assert.equal(h.storage.has(QUEUE_KEY), false, '空队列应从 localStorage 移除')
})

test('quota failure is honest across restarts: nothing is pretended durable', async () => {
	const storage = new Map()
	const h = createHarness({ storage, failKeys: [QUEUE_KEY] })
	await h.syncAdapter.push(cloudNote({ id: 'note_x' }))
	assert.equal(h.storage.has(QUEUE_KEY), false)

	// 重启：内存队列如实消失（笔记正文仍在 IDB，由拉取 / 下次保存重推），模块加载不抛错
	const revived = createHarness({ storage })
	assert.equal(revived.getQueue().length, 0)
	assert.equal(revived.syncState.pending, 0)
	assert.equal(revived.syncAdapter.pendingFor('note_x', 'user-a').queued, false)
	assert.equal(revived.syncState.persistError, '')
})

test('partial persistence: flushed-from-memory items replay idempotently after restart', async () => {
	const storage = new Map()
	const h = createHarness({ storage })
	flushDefaults(h)

	await h.syncAdapter.push(cloudNote({ id: 'note_x', updatedAt: 100 }))
	h.failing.add(QUEUE_KEY)
	await h.syncAdapter.push(cloudNote({ id: 'note_y', updatedAt: 100 }))

	const flushed = await h.flushQueue()
	assert.equal(flushed.ok, false, '持续存储失败时不能把整轮同步报告为可靠成功')
	assert.equal(flushed.persisted, false)
	assert.equal(h.syncState.lastSyncedAt, 0)
	assert.equal(flushed.pushed, 2, '内存中的两条照常推送成功')
	assert.equal(h.getQueue().length, 0)
	assert.equal(JSON.parse(h.storage.get(QUEUE_KEY)).length, 1, '存储仍持有旧快照，不假装已更新')

	// 重启后旧快照回放：create 按笔记 id 幂等兜底，不产生重复云端数据
	const revived = createHarness({ storage })
	flushDefaults(revived)
	assert.equal(revived.getQueue().length, 1)
	const replay = await revived.flushQueue()
	assert.equal(replay.ok, true)
	assert.equal(revived.calls.create.length, 1)
	assert.equal(revived.getQueue().length, 0)
})

/* ---------- 2. 网络失败重试：单条持久化、不重复入队（回归） ---------- */

test('network failure keeps exactly one persisted entry and retry does not duplicate', async () => {
	let attempts = 0
	const h = createHarness({
		overrides: {
			cloudCreateNote: async payload => {
				attempts += 1
				if (attempts === 1) throw Object.assign(new Error('断网'), { code: 'NETWORK_ERROR' })
				return { id: payload.id, ownerId: 'user-a', content: payload.content, updatedAt: 1000, cloudVersion: 1, published: false }
			}
		}
	})
	flushDefaults(h)

	await h.syncAdapter.push(cloudNote({ id: 'note_x', updatedAt: 100 }))
	assert.equal(JSON.parse(h.storage.get(QUEUE_KEY)).length, 1, '失败前队列已持久化')

	const failed = await h.flushQueue()
	assert.equal(failed.ok, false)
	assert.equal(failed.pending, 1)
	assert.equal(h.getQueue().length, 1, '失败项保留且不重复')

	const retried = await h.flushQueue()
	assert.equal(retried.ok, true)
	assert.equal(h.getQueue().length, 0)
	assert.equal(attempts, 2, '重试只发一次网络请求，不重复入队')
	assert.ok(h.syncState.lastSyncedAt > 0)
})

/* ---------- 3. 容量 100：拒绝新保存、保护全部既有条目 ---------- */

test('capacity 100 rejects the 101st new save without evicting history, then allows a retry after drain', async () => {
	const h = createHarness()
	flushDefaults(h)

	let lastResult = null
	for (let index = 1; index <= 101; index += 1) {
		const id = `note_${String(index).padStart(3, '0')}`
		lastResult = await h.syncAdapter.push(cloudNote({ id, updatedAt: 100 }))
	}

	assert.equal(h.getQueue().length, 100, '队列容量恒为 100')
	assert.equal(h.getQueue().some(item => item.id === 'note_001'), true, '最旧的保存必须完整保留')
	assert.equal(h.getQueue().some(item => item.id === 'note_101'), false, '新保存应被拒绝排队，内容仍在IDB')
	assert.equal(lastResult.ok, false)
	assert.equal(lastResult.queued, false)
	assert.equal(lastResult.persisted, false)
	assert.equal(lastResult.reason, 'queue-full')
	assert.equal(lastResult.dropped, 1, 'push 结果必须携带 dropped 计数')
	assert.equal(h.syncState.dropped, 1)
	assert.match(String(h.syncState.lastError), /队列已满/)
	assert.ok(h.notifications.some(message => message.includes('待同步队列已满')), '容量拒绝必须提示')
	assert.equal(h.syncState.pendingIds.length, 100)
	assert.equal(h.syncAdapter.pendingFor('note_001', 'user-a').queued, true)
	assert.equal(h.syncAdapter.pendingFor('note_101', 'user-a').queued, false)

	// 推完已接纳队列也不算「已全部同步」：新保存尚未排队
	const flushed = await h.flushQueue()
	assert.equal(flushed.ok, false, '仍有本账号容量阻塞时，不得宣称全部同步')
	assert.equal(flushed.reason, 'queue-full')
	assert.equal(flushed.pushed, 100)
	assert.equal(flushed.dropped, 1)
	assert.equal(h.getQueue().length, 0)
	assert.equal(h.syncState.lastSyncedAt, 0, 'dropped 未清零时不得推进 lastSyncedAt')

	// 模拟容量释放后重试被拒绝的新保存 → 可靠入队后销账
	const requeued = await h.syncAdapter.push(cloudNote({ id: 'note_101', updatedAt: 100 }))
	assert.equal(requeued.ok, true)
	assert.equal(h.syncState.dropped, 0, '被拒绝的新保存可靠入队后销账')
	await h.flushQueue()
	assert.ok(h.syncState.lastSyncedAt > 0, '队列清空且无容量阻塞后推进 lastSyncedAt')
})

test('capacity rejection keeps every accepted save and delete, with deletes first', async () => {
	const h = createHarness()
	flushDefaults(h)

	for (let index = 1; index <= 98; index += 1) {
		const id = `note_${String(index).padStart(3, '0')}`
		await h.syncAdapter.push(cloudNote({ id, updatedAt: 100 }))
	}
	await h.syncAdapter.remove('note_010', { cloud: true })
	await h.syncAdapter.remove('note_020', { cloud: true })
	await h.syncAdapter.remove('note_030', { cloud: true })
	assert.equal(h.getQueue().length, 98)

	// 第 101 条触发拒绝：已接纳的 3 条删除和 97 条保存完整保留
	await h.syncAdapter.push(cloudNote({ id: 'note_099', updatedAt: 100 }))
	await h.syncAdapter.push(cloudNote({ id: 'note_100', updatedAt: 100 }))
	await h.syncAdapter.push(cloudNote({ id: 'note_101', updatedAt: 100 }))

	const entries = h.getQueue()
	assert.equal(entries.length, 100)
	assert.deepEqual(entries.slice(0, 3).map(item => item.type), ['delete', 'delete', 'delete'], '删除排在队首')
	assert.equal(entries.filter(item => item.type === 'delete').length, 3, '删除永不因容量被丢')
	assert.equal(entries.filter(item => (item.type || 'save') === 'save').length, 97)
	assert.equal(entries.some(item => item.id === 'note_001'), true, '不得淘汰最旧的保存')
	assert.equal(entries.some(item => item.id === 'note_101'), false, '容量满后只拒绝新条目')
	assert.equal(h.syncState.dropped, 1)

	const flushed = await h.flushQueue()
	assert.equal(flushed.ok, false)
	assert.equal(h.calls.remove.length, 3, '三个云端删除全部推送')
	assert.equal(h.calls.create.length, 97)
	assert.equal(h.getQueue().length, 0)
	assert.equal(flushed.dropped, 1)
	assert.equal(h.syncState.lastSyncedAt, 0, '仍有被拒绝的新保存时不推进 lastSyncedAt')
})

/* ---------- 4. save / delete 幂等 + 删后重存 tombstone ---------- */

test('duplicate push for the same uid+id keeps a single latest entry', async () => {
	const h = createHarness()

	await h.syncAdapter.push(cloudNote({ id: 'note_x', content: '第一版', updatedAt: 100 }))
	await h.syncAdapter.push(cloudNote({ id: 'note_x', content: '第二版', updatedAt: 200 }))

	const entries = h.getQueue()
	assert.equal(entries.length, 1, '同 uid+id 重复入队只保留一条')
	assert.equal(entries[0].payload.content, '第二版')
	assert.equal(entries[0].updatedAt, 200)
	assert.equal(h.syncState.pending, 1)
})

test('delete is idempotent and re-saving after delete clears the tombstone', async () => {
	const h = createHarness()

	await h.syncAdapter.push(cloudNote({ id: 'note_x' }))
	await h.syncAdapter.remove('note_x', { cloud: true })
	assert.equal(h.isNoteDeleted('note_x'), true)
	assert.equal(h.getQueue().filter(item => item.type === 'delete').length, 1)

	await h.syncAdapter.remove('note_x', { cloud: true })
	assert.equal(h.getQueue().filter(item => item.type === 'delete').length, 1, '重复删除不产生重复条目')

	// 删后重存：tombstone 解除，同 uid 的保存替换删除条目，队列只剩一条
	const requeued = await h.syncAdapter.push(cloudNote({ id: 'note_x', updatedAt: 300 }))
	assert.equal(requeued.ok, true)
	assert.equal(h.isNoteDeleted('note_x'), false, '重存必须解除删除标记')
	assert.equal(h.getQueue().length, 1)
	assert.equal(h.getQueue()[0].type || 'save', 'save')

	flushDefaults(h)
	const flushed = await h.flushQueue()
	assert.equal(flushed.ok, true)
	assert.equal(h.calls.create.length, 1, '云端副本已删，重存走 create')
	assert.equal(h.isNoteDeleted('note_x'), false)
})

/* ---------- 5. 换号隔离 ---------- */

test('account switch: entries of different uids never overwrite each other and flush only pushes the current uid', async () => {
	const h = createHarness()
	flushDefaults(h)

	await h.syncAdapter.push(cloudNote({ id: 'note_x', content: 'A 的内容', updatedAt: 100 }))
	h.user.id = 'user-b'
	h.user.name = '用户 B'
	await h.syncAdapter.push(cloudNote({ id: 'note_x', ownerId: 'user-b', content: 'B 的内容', updatedAt: 150 }))

	const entries = h.getQueue()
	assert.equal(entries.length, 2, '不同 uid 的同 id 条目各自保留')
	assert.deepEqual(entries.map(item => item.uid).sort(), ['user-a', 'user-b'])
	assert.equal(h.syncAdapter.pendingFor('note_x', 'user-a').queued, true)
	assert.equal(h.syncAdapter.pendingFor('note_x', 'user-b').queued, true)

	const first = await h.flushQueue()
	assert.equal(first.ok, true)
	assert.equal(h.calls.create.length, 1)
	assert.equal(h.calls.create[0].content, 'B 的内容', '只推送当前账号的条目')
	assert.equal(h.getQueue().length, 1, 'A 的条目原样保留')

	h.user.id = 'user-a'
	const second = await h.flushQueue()
	assert.equal(second.ok, true)
	assert.equal(h.calls.create.length, 2)
	assert.equal(h.calls.create[1].content, 'A 的内容')
	assert.equal(h.getQueue().length, 0)
})

test('account switch: remove/discard never discard another account\'s pending save', async () => {
	const h = createHarness()

	await h.syncAdapter.push(cloudNote({ id: 'note_x', content: 'A 的内容', updatedAt: 100 }))

	h.user.id = 'user-b'
	const removed = await h.syncAdapter.remove('note_x', { cloud: true })
	assert.equal(removed.ok, true)
	assert.equal(removed.discardedSave, false, 'B 的删除不得算作丢弃 A 的保存')

	const entries = h.getQueue()
	assert.equal(entries.length, 2, 'A 的待推送保存必须保留')
	assert.equal(entries.some(item => item.id === 'note_x' && item.uid === 'user-a' && (item.type || 'save') === 'save'), true)
	assert.equal(entries.some(item => item.id === 'note_x' && item.uid === 'user-b' && item.type === 'delete'), true)
	assert.equal(h.isNoteDeleted('note_x'), true, '删除标记照常生效')

	const discarded = h.syncAdapter.discard('note_x')
	assert.equal(discarded.removed, 1, 'discard 只清当前账号的条目')
	assert.equal(h.getQueue().some(item => item.uid === 'user-a'), true, 'A 的保存仍在')
	assert.equal(h.getQueue().some(item => item.uid === 'user-b'), false)
})

test('legacy uid-less entry cannot evict a properly attributed entry for the same id', async () => {
	const legacy = {
		type: 'save',
		id: 'note_x',
		updatedAt: 500,
		baseVersion: 0,
		attempts: 0,
		payload: { id: 'note_x', title: '旧账号内容', content: '旧账号内容' }
	}
	const h = createHarness({
		seedQueue: [legacy],
		user: { cloud: true, loggedIn: true, id: 'user-b', name: '用户 B' }
	})
	flushDefaults(h)

	await h.syncAdapter.push(cloudNote({ id: 'note_x', ownerId: 'user-b', content: 'B 的内容', updatedAt: 200 }))
	assert.equal(h.getQueue().length, 2, '无 uid 的 legacy 条目不参与新账号的去重')

	await h.flushQueue()

	assert.equal(h.calls.create.length, 1, 'legacy 条目不得阻止新账号条目被推送')
	assert.equal(h.calls.create[0].content, 'B 的内容')
	assert.equal(h.getQueue().length, 0, 'legacy 条目按自身清理，不误删新条目')
})

/* ---------- 6. 重启恢复 ---------- */

test('restart recovery: persisted queue and tombstones survive into a fresh module instance', async () => {
	const storage = new Map()
	const h = createHarness({ storage })
	flushDefaults(h)

	await h.syncAdapter.push(cloudNote({ id: 'note_x', updatedAt: 100 }))
	await h.syncAdapter.push(cloudNote({ id: 'note_y', updatedAt: 200 }))
	await h.syncAdapter.remove('note_x', { cloud: true })

	// 模拟重启：同一份 localStorage，重新加载 sync.js
	const revived = createHarness({ storage })
	revived.register({
		getNote: id => (id === 'note_y' ? cloudNote({ id: 'note_y', updatedAt: 200 }) : null),
		applyCloudNote: async () => {}
	})

	assert.equal(revived.getQueue().length, 2, '持久化队列在重启后恢复')
	assert.deepEqual(
		revived.getQueue().map(item => `${item.uid}:${item.id}:${item.type || 'save'}`).sort(),
		['user-a:note_x:delete', 'user-a:note_y:save']
	)
	assert.equal(revived.isNoteDeleted('note_x'), true, '删除标记在重启后恢复')
	assert.equal(revived.syncState.pending, 2)

	const flushed = await revived.flushQueue()
	assert.equal(flushed.ok, true)
	assert.deepEqual(revived.calls.remove, ['note_x'], '重启后云端删除照常执行')
	assert.equal(revived.calls.create.length, 1)
	assert.equal(revived.getQueue().length, 0)
	assert.equal(revived.storage.has(QUEUE_KEY), false)
	assert.equal(revived.isNoteDeleted('note_x'), false, '云端删除成功后 tombstone 清除')
})

/* ---------- 7. tombstone 持久化失败：内存保护 + 成功后补写 ---------- */

test('tombstone write failure stays effective in memory and is backfilled on the next successful persist', async () => {
	const h = createHarness({ failKeys: [TOMBSTONE_KEY] })

	const removed = await h.syncAdapter.remove('note_x', { cloud: true })
	assert.equal(removed.ok, true)
	assert.equal(h.isNoteDeleted('note_x'), true, '内存中的删除保护立即生效')
	assert.equal(h.storage.has(TOMBSTONE_KEY), false, '不得假装删除标记已持久化')
	assert.match(String(h.syncState.persistError), /删除标记/)
	assert.equal(h.getQueue().some(item => item.type === 'delete'), true, '云端删除条目保留在队列')

	// 存储恢复后，下一次成功的持久化自动补写删除标记
	h.failing.delete(TOMBSTONE_KEY)
	await h.syncAdapter.push(cloudNote({ id: 'note_y', updatedAt: 200 }))
	assert.equal(h.storage.has(TOMBSTONE_KEY), true, '队列写成功后补写 tombstone')
	assert.deepEqual(JSON.parse(h.storage.get(TOMBSTONE_KEY)), ['note_x'])
	assert.equal(h.syncState.persistError, '')
})

test('pendingFor distinguishes a restored durable entry from a newer memory-only replacement', async () => {
	const storage = new Map()
	const first = createHarness({ storage })
	await first.syncAdapter.push(cloudNote({ id: 'note_old', updatedAt: 100 }))
	const h = createHarness({ storage, failKeys: [QUEUE_KEY] })
	assert.equal(h.syncAdapter.pendingFor('note_old').persisted, true, '初始化必须信任确实从存储恢复的对应快照')
	await h.syncAdapter.push(cloudNote({ id: 'note_new', updatedAt: 200 }))
	assert.equal(h.syncAdapter.pendingFor('note_old').persisted, true)
	assert.equal(h.syncAdapter.pendingFor('note_new').persisted, false)
	await h.syncAdapter.push(cloudNote({ id: 'note_old', content: '更新未落盘', updatedAt: 300 }))
	assert.equal(h.syncAdapter.pendingFor('note_old').persisted, false, '不能用旧快照的持久化冒充新内容已排队')
	storage.delete(QUEUE_KEY)
	assert.equal(h.syncAdapter.pendingFor('note_old').persisted, false)
})

test('no localStorage and silent storage writes never report reliable queueing or a successful flush', async () => {
	for (const localStorage of [undefined, { getItem: () => null, setItem() {}, removeItem() {} }]) {
		const h = createHarness({ overrides: { localStorage } })
		flushDefaults(h)
		const pushed = await h.syncAdapter.push(cloudNote())
		assert.equal(pushed.queued, true)
		assert.equal(pushed.ok, false)
		assert.equal(pushed.persisted, false)
		assert.equal(h.syncAdapter.pendingFor('note_abcdef').persisted, false)
		if (!localStorage) {
			const flushed = await h.flushQueue()
			assert.equal(flushed.ok, false)
			assert.equal(flushed.persisted, false)
			assert.equal(h.syncState.lastSyncedAt, 0)
		}
	}
})

test('a full queue permits same-owner updates in place but never evicts an older accepted entry', async () => {
	const h = createHarness()
	for (let index = 0; index < 100; index += 1) await h.syncAdapter.push(cloudNote({ id: `filled_${index}`, updatedAt: 100 }))
	const before = h.getQueue().map(item => item.id)
	const update = await h.syncAdapter.push(cloudNote({ id: 'filled_0', content: '最新版本', updatedAt: 200 }))
	assert.equal(update.ok, true)
	assert.deepEqual(h.getQueue().map(item => item.id), before, '已有 uid+id 必须原位更新')
	assert.equal(h.getQueue()[0].payload.content, '最新版本')
	const refused = await h.syncAdapter.push(cloudNote({ id: 'overflow_note', updatedAt: 300 }))
	assert.equal(refused.reason, 'queue-full')
	assert.deepEqual(h.getQueue().map(item => item.id), before)
})

test('delete intents may exceed capacity without trimming any accepted save or historical queue entry', async () => {
	const seed = Array.from({ length: 120 }, (_, index) => ({
		type: 'save', uid: 'user-a', id: `history_${index}`, updatedAt: 100, baseVersion: 0,
		payload: { id: `history_${index}`, title: '旧队列内容', content: String(index) }
	}))
	const h = createHarness({ seedQueue: seed })
	assert.equal(h.getQueue().length, 120)
	await h.syncAdapter.remove('delete_new_one', { cloud: true })
	await h.syncAdapter.remove('delete_new_two', { cloud: true })
	assert.equal(h.getQueue().length, 122)
	assert.equal(h.getQueue().filter(item => item.type === 'save').length, 120)
	assert.equal((await h.syncAdapter.push(cloudNote({ id: 'too_full' }))).reason, 'queue-full')
	assert.equal(h.getQueue().length, 122)
	assert.deepEqual(h.getQueue().filter(item => item.type === 'save').map(item => item.id), seed.map(item => item.id))
	const revived = createHarness({ storage: h.storage })
	assert.equal(revived.getQueue().length, 122)
	assert.equal(revived.isNoteDeleted('delete_new_one'), true)
})

test('capacity debt belongs to uid+id and survives restart without being cleared by another account', async () => {
	const h = createHarness()
	flushDefaults(h)
	for (let index = 0; index < 100; index += 1) await h.syncAdapter.push(cloudNote({ id: `account_${index}`, updatedAt: 100 }))
	await h.syncAdapter.push(cloudNote({ id: 'shared_capacity', updatedAt: 200 }))
	assert.equal(h.syncState.dropped, 1)
	h.user.id = 'user-b'
	await h.syncAdapter.remove('shared_capacity', { cloud: true })
	h.syncAdapter.discard('shared_capacity')
	h.syncAdapter.clear()
	assert.equal(h.syncState.dropped, 1, 'B 的删除/丢弃/清空不能销掉 A 的容量阻塞')
	assert.equal(h.getQueue().length, 100)
	const revived = createHarness({ storage: h.storage })
	flushDefaults(revived)
	assert.equal(revived.syncState.dropped, 1, '重启后仍知道尚有未排队内容')
	const drained = await revived.flushQueue()
	assert.equal(drained.ok, false)
	assert.equal(revived.syncState.lastSyncedAt, 0)
	assert.equal((await revived.syncAdapter.push(cloudNote({ id: 'shared_capacity', updatedAt: 200 }))).ok, true)
	assert.equal(revived.syncState.dropped, 0)
	assert.equal((await revived.flushQueue()).ok, true)
	assert.ok(revived.syncState.lastSyncedAt > 0)
})

test('more than 200 queued deletions retain every tombstone across restart', async () => {
	const h = createHarness()
	for (let index = 0; index < 205; index += 1) await h.syncAdapter.remove(`remove_${index}`, { cloud: true })
	assert.equal(h.getQueue().length, 205)
	assert.equal(JSON.parse(h.storage.get(TOMBSTONE_KEY)).length, 205)
	const revived = createHarness({ storage: h.storage })
	assert.equal(revived.isNoteDeleted('remove_0'), true)
	assert.equal(revived.isNoteDeleted('remove_204'), true)
	assert.equal(revived.getQueue().length, 205)
})

test('pendingFor checks actual storage presence, and permanent server refusal cannot advance lastSyncedAt', async () => {
	const h = createHarness({ overrides: { cloudCreateNote: async () => { throw Object.assign(new Error('正文超限'), { code: 'CONTENT_TOO_LONG' }) } } })
	flushDefaults(h)
	await h.syncAdapter.push(cloudNote())
	assert.equal(h.syncAdapter.pendingFor('note_abcdef').persisted, true)
	const raw = h.storage.get(QUEUE_KEY)
	h.storage.delete(QUEUE_KEY)
	assert.equal(h.syncAdapter.pendingFor('note_abcdef').persisted, false, '外部清理站点存储后不能继续声称可靠排队')
	h.storage.set(QUEUE_KEY, raw)
	const result = await h.flushQueue()
	assert.equal(result.ok, false)
	assert.equal(h.syncState.lastSyncedAt, 0)
	assert.equal(h.syncAdapter.pendingFor('note_abcdef').queued, false)
})

test('a capacity retry that only reaches memory never erases its durable blocked record', async () => {
	const h = createHarness()
	flushDefaults(h)
	for (let index = 0; index < 100; index += 1) await h.syncAdapter.push(cloudNote({ id: `retry_${index}`, updatedAt: 100 }))
	await h.syncAdapter.push(cloudNote({ id: 'retry_blocked', updatedAt: 200 }))
	await h.flushQueue()
	h.failing.add(QUEUE_KEY)
	const retry = await h.syncAdapter.push(cloudNote({ id: 'retry_blocked', updatedAt: 200 }))
	assert.equal(retry.queued, true)
	assert.equal(retry.persisted, false)
	assert.equal(h.syncAdapter.pendingFor('retry_blocked').persisted, false)
	assert.equal(h.syncState.dropped, 1)
	const revived = createHarness({ storage: h.storage })
	assert.equal(revived.getQueue().length, 0)
	assert.equal(revived.syncState.dropped, 1, '内存重试失败后，重启仍能看到原容量阻塞')
	assert.equal((await revived.flushQueue()).ok, false)
	assert.equal((await revived.syncAdapter.push(cloudNote({ id: 'retry_blocked', updatedAt: 200 }))).persisted, true)
	assert.equal(revived.syncState.dropped, 0)
})

test('a deletion captured before an account switch stays queued for its original owner', async () => {
	const h = createHarness()
	flushDefaults(h)
	await h.syncAdapter.push(cloudNote())
	h.user.id = 'user-b'
	await h.syncAdapter.remove('note_abcdef', { cloud: true, uid: 'user-a' })
	assert.deepEqual(h.getQueue().map(item => [item.uid, item.type]), [['user-a', 'delete']])
	await h.flushQueue()
	assert.equal(h.calls.remove.length, 0)
	h.user.id = 'user-a'
	await h.flushQueue()
	assert.deepEqual(h.calls.remove, ['note_abcdef'])
	assert.equal(h.getQueue().length, 0)
})

test('delete persists a cleanup phase across restart and never repeats the successful note deletion', async () => {
	const h = createHarness({ overrides: { cloudPurgeDeletedNoteFiles: async () => { throw Object.assign(new Error('missing'), { code: 'CLOUD_NOT_DEPLOYED' }) } } })
	await h.syncAdapter.remove('note_abcdef')
	const first = await h.flushQueue()
	assert.equal(first.ok, false)
	assert.equal(h.calls.remove.length, 1)
	assert.equal(h.getQueue()[0].cleanupPhase, 'files')
	assert.equal(h.isNoteDeleted('note_abcdef'), true)
	assert.equal(h.syncState.lastSyncedAt, 0)
	const restarted = createHarness({ storage: h.storage })
	assert.equal((await restarted.flushQueue()).ok, true)
	assert.equal(restarted.calls.remove.length, 0)
	assert.deepEqual(restarted.calls.cleanup, ['note_abcdef'])
	assert.equal(restarted.getQueue().length, 0)
	assert.equal(restarted.isNoteDeleted('note_abcdef'), false)
})

test('an already absent note still cleans its files; pagination and active leases retain durable retry work', async () => {
	let step = 0
	const h = createHarness({ overrides: {
		cloudRemoveNote: async () => { throw Object.assign(new Error('gone'), { code: 'NOT_FOUND' }) },
		cloudPurgeDeletedNoteFiles: async () => (++step === 1 ? { pending: 0, hasMore: true, aborted: false } : step === 2 ? { pending: 1, hasMore: false, aborted: false } : { pending: 0, hasMore: false, aborted: false })
	} })
	await h.syncAdapter.remove('note_abcdef')
	assert.equal((await h.flushQueue()).ok, false)
	assert.equal(h.getQueue()[0].cleanupPhase, 'files')
	assert.equal((await h.flushQueue()).ok, false)
	assert.equal(h.syncState.lastSyncedAt, 0)
	assert.equal((await h.flushQueue()).ok, true)
	assert.equal(h.getQueue().length, 0)
})

test('deferred attachment cleanup does not block saves of other notes or report the batch complete', async () => {
	const h = createHarness({ overrides: { cloudPurgeDeletedNoteFiles: async () => { throw new Error('offline cleanup') } } })
	flushDefaults(h)
	await h.syncAdapter.remove('note_deleted')
	await h.syncAdapter.push(cloudNote({ id: 'note_live_123' }))
	const result = await h.flushQueue()
	assert.equal(result.ok, false)
	assert.equal(h.calls.create.length, 1)
	assert.equal(h.getQueue().length, 1)
	assert.equal(h.getQueue()[0].cleanupPhase, 'files')
	assert.equal(h.syncState.lastSyncedAt, 0)
})

test('switching account after the note deletion never sends its cleanup as the new account', async () => {
	let h
	h = createHarness({ overrides: { cloudRemoveNote: async () => { h.user.id = 'user-b' } } })
	await h.syncAdapter.remove('note_abcdef')
	assert.equal((await h.flushQueue()).ok, false)
	assert.equal(h.calls.cleanup.length, 0)
	assert.equal(h.getQueue()[0].uid, 'user-a')
})

test('a resaved note supersedes in-flight cleanup without losing the new save', async () => {
	let release, reached
	const gate = new Promise(resolve => { release = resolve })
	const started = new Promise(resolve => { reached = resolve })
	const h = createHarness({ overrides: { cloudPurgeDeletedNoteFiles: async () => { reached(); return gate } } })
	flushDefaults(h)
	await h.syncAdapter.remove('note_abcdef')
	const flushing = h.flushQueue()
	await started
	await h.syncAdapter.push(cloudNote())
	release({ pending: 0, hasMore: false, aborted: false })
	await flushing
	assert.equal(h.getQueue().length, 1)
	assert.equal(h.getQueue()[0].type, 'save')
	assert.equal(h.isNoteDeleted('note_abcdef'), false)
})

test('recreated notes and expired cleanup credentials keep retry intent without fabricating success', async () => {
	let expired = false
	const h = createHarness({ overrides: { cloudPurgeDeletedNoteFiles: async () => {
		if (expired) throw Object.assign(new Error('expired'), { code: 'TOKEN_EXPIRED' })
		return { pending: 0, hasMore: false, aborted: true }
	} } })
	await h.syncAdapter.remove('note_abcdef')
	assert.equal((await h.flushQueue()).ok, false)
	assert.match(h.syncState.lastError, /重新出现/)
	expired = true
	assert.equal((await h.flushQueue()).ok, false)
	assert.match(h.syncState.lastError, /登录已失效/)
	assert.equal(h.getQueue()[0].cleanupPhase, 'files')
	assert.equal(h.syncState.lastSyncedAt, 0)
})
