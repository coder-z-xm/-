import test from 'node:test'
import assert from 'node:assert/strict'
import { pickFile, pickFiles } from '../src/core/fileImport.js'

function pickerBrowser({ nativeCancel = true } = {}) {
	const original = new Map(['window', 'document', 'setTimeout', 'clearTimeout'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]))
	const inputs = [], listeners = new Map(), timers = new Map()
	let nextTimer = 0
	const win = {
		addEventListener(name, fn) { listeners.set(name, fn) },
		removeEventListener(name, fn) { if (listeners.get(name) === fn) listeners.delete(name) }
	}
	const doc = { body: { appendChild() {} }, createElement() {
		const input = { style: {}, files: [], webkitdirectory: false, removed: 0, click() {}, remove() { this.removed++ } }
		if (nativeCancel) input.oncancel = null
		inputs.push(input); return input
	} }
	for (const [key, value] of Object.entries({ window: win, document: doc,
		setTimeout: fn => { timers.set(++nextTimer, fn); return nextTimer }, clearTimeout: id => timers.delete(id)
	})) Object.defineProperty(globalThis, key, { configurable: true, value })
	return {
		inputs, listeners, focus() { listeners.get('focus')?.() },
		runTimers() { for (const [id, fn] of [...timers]) { timers.delete(id); fn() } },
		restore() { for (const [key, descriptor] of original) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key] } }
	}
}
const files = [{ name: '中文笔记.md', webkitRelativePath: '课程/第一章/中文笔记.md' }]

for (const nativeCancel of [true, false]) test(`directory enumeration survives early focus (native cancel: ${nativeCancel})`, async () => {
	const browser = pickerBrowser({ nativeCancel })
	try {
		let settled = false
		const pending = pickFiles({ directory: true }).then(result => { settled = true; return result })
		browser.focus(); browser.runTimers(); await Promise.resolve()
		assert.equal(settled, false, 'focus must not race ahead of the delayed directory change event')
		assert.equal(browser.inputs[0].removed, 0)
		browser.inputs[0].files = files; browser.inputs[0].onchange()
		assert.deepEqual(await pending, files)
		assert.equal(browser.inputs[0].removed, 1); assert.equal(browser.listeners.size, 0)
	} finally { browser.restore() }
})

test('native cancel support also protects delayed multi-file selection from focus fallback', async () => {
	const browser = pickerBrowser()
	try {
		let settled = false
		const pending = pickFiles().then(result => { settled = true; return result })
		browser.focus(); browser.runTimers(); await Promise.resolve()
		assert.equal(settled, false)
		browser.inputs[0].files = files; browser.inputs[0].onchange()
		assert.deepEqual(await pending, files)
	} finally { browser.restore() }
})

test('native cancel and explicit abort resolve once, notify cancellation and remove the input', async () => {
	const browser = pickerBrowser()
	try {
		let cancelled = 0
		const pending = pickFiles({ directory: true, onCancel: () => cancelled++ })
		const cancel = browser.inputs[0].oncancel
		cancel(); cancel()
		assert.deepEqual(await pending, []); assert.equal(cancelled, 1)
		assert.equal(browser.inputs[0].removed, 1)
		const controller = new AbortController()
		const next = pickFiles({ directory: true, signal: controller.signal, onCancel: () => cancelled++ })
		controller.abort(); assert.deepEqual(await next, [])
		assert.equal(cancelled, 2); assert.equal(browser.inputs[1].removed, 1)
		assert.equal(browser.listeners.size, 0)
	} finally { browser.restore() }
})

test('legacy single-file focus fallback preserves files already returned by the picker', async () => {
	const browser = pickerBrowser({ nativeCancel: false })
	try {
		const pending = pickFile()
		browser.inputs[0].files = files
		browser.focus(); browser.runTimers()
		assert.equal(await pending, files[0])
		assert.equal(browser.inputs[0].removed, 1)
	} finally { browser.restore() }
})
