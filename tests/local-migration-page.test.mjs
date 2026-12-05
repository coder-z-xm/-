/**
 * 迁移页确认框的真实脚本测试。
 *
 * 直接读取 local-migration.vue 的 <script setup>，在 vm 中运行；
 * 不是重写一份页面逻辑，确保测到的是页面真正使用的 onMigrate / runMigration / openCopy。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'

const tick = () => new Promise(resolve => setTimeout(resolve, 0))

const readPage = () => fs.readFileSync(new URL('../pages/local-migration/local-migration.vue', import.meta.url), 'utf8')

function pageHarness({ user: initialUser, notes = {}, migrateImpl } = {}) {
	const html = readPage()
	const match = html.match(/<\s*script\s+setup\s*>([\s\S]*?)<\s*\/script\s*>/)
	if (!match) throw new Error('script setup not found')
	const script = match[1].replace(/^import[\s\S]*?from ['"][^'"]+['"]\r?\n/gm, '')

	const user = initialUser || { cloud: true, loggedIn: true, id: 'author-a', name: '作者 A' }
	const noteMap = new Map(Object.entries(notes).map(([id, note]) => [id, { ...note, id }]))
	const calls = { migrate: [], navigate: [], toasts: [], modals: [] }
	let onShowCb = null
	let onHideCb = null
	let onUnloadCb = null

	const context = {
		console, Date, Math, Promise, Map, Set, JSON, Number, String, Boolean, Array, Object, Error,
		structuredClone,
		reactive: value => value,
		computed: fn => ({ get value() { return fn() } }),
		ref: value => ({ value }),
		user,
		uni: {
			showModal(options) { calls.modals.push(options) },
			showToast(options) { calls.toasts.push(options) },
			navigateTo(options) { calls.navigate.push(options) }
		},
		onShow: callback => { onShowCb = callback },
		onHide: callback => { onHideCb = callback },
		onUnload: callback => { onUnloadCb = callback },
		ensureUserLoaded() {},
		ensureNotesLoaded() {},
		getNoteById: id => noteMap.get(String(id || '')) || null,
		listLocalNotesForMigration: () => [...noteMap.values()],
		migrationStatusFor: () => ({ status: 'none', copy: null }),
		migrateLocalNoteToCloud: async id => {
			calls.migrate.push(id)
			return migrateImpl ? migrateImpl(id) : { ok: true, status: 'queued' }
		},
		formatUpdatedAt: () => '',
		isDark: { value: false },
		paletteClass: { value: '' }
	}

	vm.runInNewContext(
		`${script}
		 globalThis.__page = { onMigrate, runMigration, openCopy, rows, accountLabel, busy, confirming };`,
		context
	)

	return {
		user,
		calls,
		page: context.__page,
		show: () => onShowCb && onShowCb(),
		hide: () => onHideCb && onHideCb(),
		unload: () => onUnloadCb && onUnloadCb(),
		confirm(index = 0) { calls.modals[index].success({ confirm: true }) },
		cancel(index = 0) { calls.modals[index].success({ confirm: false }) },
		setNote(id, note) { noteMap.set(id, { ...note, id }) }
	}
}

const migrationItem = (extra = {}) => ({
	note: { id: 'n3', title: '本机旧笔记' },
	status: 'none',
	copy: null,
	...extra
})

test('confirmation is bound to the account captured before the modal opens', async () => {
	const h = pageHarness()

	h.page.onMigrate(migrationItem())
	assert.equal(h.calls.modals.length, 1)
	assert.equal(h.calls.modals[0].confirmText, '保存')

	// 弹出确认框后切到 B，再用 A 的确认回调推进
	h.user.id = 'author-b'
	h.user.name = '作者 B'
	h.confirm()
	await tick()

	assert.deepEqual(h.calls.migrate, [], 'A 的确认不能用在 B 账号上')
	assert.equal(h.page.confirming.n3, undefined, '确认框状态必须清理')
	assert.equal(h.calls.toasts.length, 0)
})

test('hiding or unloading the page invalidates a pending confirmation', async () => {
	const hidden = pageHarness()
	hidden.page.onMigrate(migrationItem())
	hidden.hide()
	hidden.confirm()
	await tick()
	assert.deepEqual(hidden.calls.migrate, [], '页面隐藏后旧确认必须失效')

	const unloaded = pageHarness()
	unloaded.page.onMigrate(migrationItem())
	unloaded.unload()
	unloaded.confirm()
	await tick()
	assert.deepEqual(unloaded.calls.migrate, [], '页面卸载后旧确认必须失效')
})

test('a second tap while the modal is open does not open another modal', async () => {
	const h = pageHarness()

	h.page.onMigrate(migrationItem())
	h.page.onMigrate(migrationItem())

	assert.equal(h.calls.modals.length, 1)
	assert.equal(h.page.confirming.n3, true)
})

test('cancelling the modal clears the waiting state and allows a later confirm', async () => {
	const h = pageHarness()

	h.page.onMigrate(migrationItem())
	h.cancel()
	await tick()

	assert.deepEqual(h.calls.migrate, [])
	assert.equal(h.page.confirming.n3, undefined)

	h.page.onMigrate(migrationItem())
	assert.equal(h.calls.modals.length, 2)
	h.confirm(1)
	await tick()

	assert.deepEqual(h.calls.migrate, ['n3'])
	assert.equal(h.page.busy.n3, undefined)
	assert.equal(h.page.confirming.n3, undefined)
	assert.equal(h.calls.toasts.length, 1)
	assert.match(h.calls.toasts[0].title, /等待同步/)
})

test('tapping again while the migration push is in flight is ignored', async () => {
	let release
	const h = pageHarness({ migrateImpl: () => new Promise(resolve => { release = resolve }) })

	h.page.onMigrate(migrationItem())
	h.confirm()
	await tick()

	assert.equal(h.page.busy.n3, true)
	h.page.onMigrate(migrationItem())
	assert.equal(h.calls.modals.length, 1, '推送中不应再弹确认框')

	release({ ok: true, status: 'queued' })
	await tick()
	await tick()

	assert.equal(h.page.busy.n3, undefined)
	assert.deepEqual(h.calls.migrate, ['n3'])
})

test('openCopy only navigates to the current account’s live copy', async () => {
	const h = pageHarness({
		notes: {
			own_copy: { ownerId: 'author-a', title: '自己的副本' },
			other_copy: { ownerId: 'author-b', title: '别人的副本' }
		}
	})

	h.page.openCopy({ id: 'other_copy', ownerId: 'author-b' })
	assert.equal(h.calls.navigate.length, 0, '不能打开其他账号的副本')

	h.page.openCopy({ id: 'missing_copy', ownerId: 'author-a' })
	assert.equal(h.calls.navigate.length, 0, '已删除 / 不存在的副本不跳转')

	h.page.openCopy({ id: 'own_copy', ownerId: 'author-a' })
	assert.equal(h.calls.navigate.length, 1)
	assert.match(h.calls.navigate[0].url, /id=own_copy/)
})

test('switching account during the in-flight migration suppresses stale toasts', async () => {
	let release
	const h = pageHarness({ migrateImpl: () => new Promise(resolve => { release = resolve }) })

	h.page.onMigrate(migrationItem())
	h.confirm()
	await tick()

	h.user.id = 'author-b'
	release({ ok: false, reason: 'session-changed', status: 'none' })
	await tick()
	await tick()

	assert.equal(h.calls.toasts.length, 0, '切号后的旧结果不应提示给新账号')
	assert.equal(h.page.busy.n3, undefined)
})
