import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { createRequire } from 'node:module'
import { findToolchain } from '../scripts/toolchain.mjs'
import { CLOUD_NOTE_ID_PATTERN, fromCloudNote } from '../src/core/cloudModel.js'
import { createFormulaCard } from '../src/core/formulaCards.js'
import { decodeNotePayload, encodeNotePayload, noteShareText } from '../src/core/qrshare.js'

const source = fs.readFileSync(new URL('../pages/share-view/share-view.vue', import.meta.url), 'utf8')
const setup = source.match(/<script setup>([\s\S]*?)<\/script>/)[1].replace(/import[\s\S]*?from\s+['"][^'"]+['"]/g, '')
const flush = async () => { for (let index = 0; index < 14; index += 1) await Promise.resolve() }
const plain = value => JSON.parse(JSON.stringify(value))
function deferred() {
	let resolve, reject
	const promise = new Promise((res, rej) => { resolve = res; reject = rej })
	return { promise, resolve, reject }
}
function publicNote(id = 'note_abcdef', extra = {}) {
	return {
		id, title: '公开笔记', content: '正文', summary: '', category: '数学', author: '作者', ownerId: 'author_1',
		published: true, cards: [createFormulaCard('quad', { a: 1 }, { id: 'card_1' })],
		cloudVersion: 1, updatedAt: 200, createdAt: 100, ...extra
	}
}
function harness(options = {}) {
	const calls = [], timers = new Map(), watches = [], listeners = new Map()
	const hooks = { load: [], show: [], hide: [], unload: [], mount: [], unmount: [] }
	let timerId = 0, api, ensureCalls = 0, clipboard = ''
	let handler = options.handler || (id => publicNote(id))
	const read = value => typeof value === 'function' ? value() : Array.isArray(value) ? value.map(read) : value.value
	function notify() {
		for (const watch of watches) {
			const next = read(watch.source), key = JSON.stringify(next)
			if (key === watch.key) continue
			const previous = watch.previous
			watch.key = key; watch.previous = plain(next)
			watch.callback(next, previous)
		}
	}
	const user = new Proxy(options.user || { cloud: false, loggedIn: false, id: '' }, { set(target, key, value) { target[key] = value; notify(); return true } })
	const document = { hidden: false, visibilityState: 'visible', addEventListener: (name, fn) => listeners.set(name, fn), removeEventListener: name => listeners.delete(name) }
	const context = {
		console, Promise, Symbol, Map, Set, JSON, CLOUD_NOTE_ID_PATTERN, fromCloudNote, decodeNotePayload, noteShareText,
		noteBody: value => value.content || '', formatExportTime: () => '', isDark: { value: false }, paletteClass: { value: '' },
		user, ensureUserLoaded() { ensureCalls += 1 }, document,
		ref(initial) { let value = initial; return { get value() { return value }, set value(next) { value = next; notify() } } },
		computed: fn => ({ get value() { return fn() } }),
		watch(source, callback, watchOptions) {
			const previous = plain(read(source))
			watches.push({ source, callback, previous, key: JSON.stringify(previous) })
			if (watchOptions?.immediate) callback(previous)
		},
		onLoad: fn => hooks.load.push(fn), onShow: fn => hooks.show.push(fn), onHide: fn => hooks.hide.push(fn),
		onUnload: fn => hooks.unload.push(fn), onMounted: fn => hooks.mount.push(fn), onBeforeUnmount: fn => hooks.unmount.push(fn),
		setTimeout(fn, delay) { const id = ++timerId; timers.set(id, { fn, delay }); return id }, clearTimeout: id => timers.delete(id),
		cloudGetNote: async id => { calls.push({ id, identity: `${user.cloud}:${user.loggedIn}:${user.id}` }); return handler(id) },
		uni: { setClipboardData(opts) { clipboard = opts.data; opts.success?.() }, showToast() {}, switchTab() {} }
	}
	api = vm.runInNewContext(`${setup}\n;({note,cloudId,loading,errorTitle,errorDescription,loadCloudShare,updateCard,copyContent,handleDocumentVisibility,CLOUD_RECHECK_INTERVAL_MS,CLOUD_REQUEST_TIMEOUT_MS});`, context)
	hooks.mount.forEach(fn => fn())
	return {
		api, user, calls, timers, listeners, hooks,
		get ensureCalls() { return ensureCalls }, get clipboard() { return clipboard },
		setHandler(next) { handler = next },
		async start(route = { id: 'note_abcdef' }) { hooks.load.forEach(fn => fn(route)); hooks.show.forEach(fn => fn()); await flush() },
		load(route) { hooks.load.forEach(fn => fn(route)) },
		show() { hooks.show.forEach(fn => fn()) }, hide() { hooks.hide.forEach(fn => fn()) },
		unload() { hooks.unload.forEach(fn => fn()) }, unmount() { hooks.unmount.forEach(fn => fn()) },
		async runTimer(delay) {
			const entry = [...timers].find(([, timer]) => timer.delay === delay)
			assert.ok(entry, `missing timer ${delay}`)
			timers.delete(entry[0]); entry[1].fn(); await flush()
		},
		setDocumentHidden(hidden) { document.hidden = hidden; document.visibilityState = hidden ? 'hidden' : 'visible'; listeners.get('visibilitychange')?.() }
	}
}

test('share view compiles while retaining the attachments and interactive-card markup', () => {
	assert.match(source, /<note-attachments v-if="cloudId" :note="note" :editable="false"/)
	assert.match(source, /<note-document[^>]*:cards="note\.cards \|\| \[\]"[^>]*@update-card="updateCard\(note\.cards\.findIndex/)
	const documentSource = fs.readFileSync(new URL('../components/note-document/note-document.vue', import.meta.url), 'utf8')
	assert.match(documentSource, /<inline-formula[^>]*@update:model-value="\$emit\('update-card', \$event\)"/)
	const requireFrom = createRequire(path.join(findToolchain(), 'package.json'))
	const compiler = requireFrom('@vue/compiler-sfc')
	const parsed = compiler.parse(source, { filename: 'share-view.vue' })
	assert.deepEqual(parsed.errors, [])
	const script = compiler.compileScript(parsed.descriptor, { id: 'share-view-test' })
	const template = compiler.compileTemplate({ source: parsed.descriptor.template.content, filename: 'share-view.vue', id: 'share-view-test', compilerOptions: { bindingMetadata: script.bindings } })
	assert.deepEqual(template.errors, [])
	for (const style of parsed.descriptor.styles) assert.deepEqual(compiler.compileStyle({ source: style.content, filename: 'share-view.vue', id: 'share-view-test', scoped: style.scoped }).errors, [])
})

test('onLoad/onShow create one request and one settled recheck timer', async () => {
	const pending = deferred(), h = harness({ handler: () => pending.promise })
	h.load({ id: 'note_abcdef' })
	assert.equal(h.calls.length, 0)
	h.show(); h.show()
	await flush()
	assert.equal(h.calls.length, 1)
	assert.equal(h.api.loading.value, true)
	assert.equal(h.timers.size, 1)
	pending.resolve(publicNote())
	await flush()
	assert.equal(h.api.note.value.id, 'note_abcdef')
	assert.equal(h.api.loading.value, false)
	assert.deepEqual([...h.timers.values()].map(timer => timer.delay), [30000])
})

test('private notes remain hidden even from their author and truthy non-booleans are not public', async () => {
	for (const published of [false, 'false', 1, undefined]) {
		const h = harness({ user: { cloud: true, loggedIn: true, id: 'author_1' }, handler: () => publicNote('note_abcdef', { published }) })
		await h.start()
		assert.equal(h.api.note.value, null)
		assert.match(h.api.errorTitle.value, /取消|删除/)
		h.unmount()
	}
})

test('visible rechecks hide content when publication is cancelled or the record is deleted', async () => {
	for (const revoked of [false, 'NOT_FOUND', 'FORBIDDEN']) {
		const h = harness()
		await h.start()
		assert.ok(h.api.note.value)
		h.setHandler(() => {
			if (revoked === false) return publicNote('note_abcdef', { published: false })
			throw Object.assign(new Error('revoked'), { code: revoked })
		})
		await h.runTimer(h.api.CLOUD_RECHECK_INTERVAL_MS)
		assert.equal(h.api.note.value, null)
		assert.match(h.api.errorTitle.value, /取消|删除/)
		assert.equal(h.calls.length, 2)
		h.unmount()
	}
})

test('a successful recheck preserves experiments for unchanged cards and accepts fresh author edits', async () => {
	const h = harness()
	await h.start()
	h.api.updateCard(0, createFormulaCard('quad', { a: -2 }, { id: 'card_1' }))
	h.setHandler(id => publicNote(id, { title: '作者更新正文', cloudVersion: 2, updatedAt: 300 }))
	await h.runTimer(h.api.CLOUD_RECHECK_INTERVAL_MS)
	assert.equal(h.api.note.value.title, '作者更新正文')
	assert.equal(h.api.note.value.cards[0].params.a, -2)
	h.setHandler(id => publicNote(id, { cards: [createFormulaCard('quad', { a: 3 }, { id: 'card_1' })], cloudVersion: 3 }))
	await h.runTimer(h.api.CLOUD_RECHECK_INTERVAL_MS)
	assert.equal(h.api.note.value.cards[0].params.a, 3)
})

test('hiding invalidates in-flight data and returning reads the public state again', async () => {
	const first = deferred(), second = deferred()
	let request = 0
	const h = harness({ handler: () => ++request === 1 ? first.promise : second.promise })
	await h.start()
	h.hide()
	assert.equal(h.timers.size, 0)
	assert.equal(h.api.note.value, null)
	first.resolve(publicNote('note_abcdef', { title: '旧响应' }))
	await flush()
	assert.equal(h.api.note.value, null)
	h.show(); await flush()
	assert.equal(h.calls.length, 2)
	second.resolve(publicNote('note_abcdef', { published: false }))
	await flush()
	assert.equal(h.api.note.value, null)
	assert.match(h.api.errorTitle.value, /取消/)
})

test('a route change drops both stale success and stale failure without changing the newer request', async () => {
	for (const staleFails of [false, true]) {
		const first = deferred(), second = deferred()
		const h = harness({ handler: id => id === 'note_abcdef' ? first.promise : second.promise })
		await h.start()
		h.api.cloudId.value = 'note_changed'
		await flush()
		assert.equal(h.calls.length, 2)
		if (staleFails) first.reject(Object.assign(new Error('old forbidden'), { code: 'FORBIDDEN' }))
		else first.resolve(publicNote('note_abcdef', { title: '旧内容' }))
		await flush()
		assert.equal(h.api.note.value, null)
		assert.equal(h.api.loading.value, true)
		second.resolve(publicNote('note_changed', { title: '当前内容' }))
		await flush()
		assert.equal(h.api.note.value.title, '当前内容')
		assert.equal(h.api.loading.value, false)
		assert.equal(h.timers.size, 1)
		h.unmount()
	}
})

test('a batched account change discards old responses and sends only one request for the final identity', async () => {
	const first = deferred(), second = deferred()
	let requests = 0
	const h = harness({ handler: () => ++requests === 1 ? first.promise : second.promise })
	await h.start()
	Object.assign(h.user, { cloud: true, loggedIn: true, id: 'author_2' })
	await flush()
	assert.equal(h.calls.length, 2)
	assert.equal(h.calls[1].identity, 'true:true:author_2')
	first.resolve(publicNote('note_abcdef', { title: '旧身份响应' }))
	await flush()
	assert.equal(h.api.note.value, null)
	assert.equal(h.api.loading.value, true)
	second.resolve(publicNote('note_abcdef', { title: '重新验证的公开内容' }))
	await flush()
	assert.equal(h.api.note.value.title, '重新验证的公开内容')
})

test('browser-tab hiding stops polling without letting visibility events revive a hidden route', async () => {
	const h = harness()
	await h.start()
	h.setDocumentHidden(true)
	assert.equal(h.timers.size, 0)
	assert.equal(h.api.note.value, null)
	h.setDocumentHidden(false)
	await flush()
	assert.equal(h.calls.length, 2)
	h.hide()
	h.setDocumentHidden(true); h.setDocumentHidden(false)
	await flush()
	assert.equal(h.calls.length, 2)
	assert.equal(h.timers.size, 0)
})

test('network failures clear unverified content, describe the failure honestly, and retry while visible', async () => {
	const h = harness()
	await h.start()
	h.setHandler(() => { throw Object.assign(new Error('offline'), { code: 'NETWORK_ERROR' }) })
	await h.runTimer(h.api.CLOUD_RECHECK_INTERVAL_MS)
	assert.equal(h.api.note.value, null)
	assert.match(h.api.errorTitle.value, /暂时无法/)
	assert.doesNotMatch(h.api.errorTitle.value, /取消|删除/)
	assert.match(h.api.errorDescription.value, /已隐藏.*自动重试/)
	h.setHandler(id => publicNote(id, { title: '联网后重读' }))
	await h.runTimer(h.api.CLOUD_RECHECK_INTERVAL_MS)
	assert.equal(h.api.note.value.title, '联网后重读')
})

test('a stalled poll times out and late completion cannot restore its cached content', async () => {
	const stalled = deferred(), h = harness()
	await h.start()
	h.setHandler(() => stalled.promise)
	await h.runTimer(h.api.CLOUD_RECHECK_INTERVAL_MS)
	assert.ok(h.api.note.value)
	await h.runTimer(h.api.CLOUD_REQUEST_TIMEOUT_MS)
	assert.equal(h.api.note.value, null)
	assert.match(h.api.errorTitle.value, /暂时无法/)
	stalled.resolve(publicNote('note_abcdef', { title: '已过期响应' }))
	await flush()
	assert.equal(h.api.note.value, null)
	assert.deepEqual([...h.timers.values()].map(timer => timer.delay), [h.api.CLOUD_RECHECK_INTERVAL_MS])
})

test('unload/unmount clear every timer and listener and invalidate late cloud callbacks', async () => {
	const pending = deferred(), h = harness({ handler: () => pending.promise })
	await h.start()
	h.unload(); h.unmount(); h.unload()
	assert.equal(h.timers.size, 0)
	assert.equal(h.listeners.size, 0)
	pending.resolve(publicNote())
	await flush()
	h.show(); await flush()
	assert.equal(h.api.note.value, null)
	assert.equal(h.calls.length, 1)
	assert.equal(h.timers.size, 0)
})

test('immediate hiding and already-queued timers cannot start a request after leaving', async () => {
	const h = harness()
	h.load({ id: 'note_abcdef' }); h.show(); h.hide()
	await flush()
	assert.equal(h.calls.length, 0)
	h.show(); await flush()
	const callback = [...h.timers.values()].find(timer => timer.delay === h.api.CLOUD_RECHECK_INTERVAL_MS).fn
	h.hide(); callback(); await flush()
	assert.equal(h.calls.length, 1)
	assert.equal(h.timers.size, 0)
})

test('inline snapshots keep offline card interaction through account changes and never poll', async () => {
	const snapshot = publicNote('note_abcdef', { title: '离线快照', published: false })
	const h = harness({ handler: () => { throw new Error('must stay offline') } })
	await h.start({ d: encodeNotePayload(snapshot) })
	assert.equal(h.api.note.value.title, '离线快照')
	h.api.updateCard(0, createFormulaCard('quad', { a: 2 }, { id: 'card_1' }))
	Object.assign(h.user, { cloud: true, loggedIn: true, id: 'author_2' })
	h.hide(); h.show(); await flush()
	assert.equal(h.api.note.value.cards[0].params.a, 2)
	h.api.copyContent()
	assert.equal(h.clipboard, noteShareText(h.api.note.value))
	assert.equal(h.calls.length, 0)
	assert.equal(h.ensureCalls, 0)
	assert.equal(h.timers.size, 0)
})

test('invalid IDs and mismatched server IDs cannot render another note', async () => {
	const invalid = harness()
	await invalid.start({ id: '../private' })
	assert.equal(invalid.calls.length, 0)
	assert.equal(invalid.api.note.value, null)
	assert.equal(invalid.timers.size, 0)
	const mismatch = harness({ handler: () => publicNote('other_abcdef') })
	await mismatch.start()
	assert.equal(mismatch.api.note.value, null)
	assert.match(mismatch.api.errorTitle.value, /暂时无法/)
})
