import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { createRequire } from 'node:module'
import { findToolchain } from '../scripts/toolchain.mjs'

const componentPath = new URL('../components/note-attachments/note-attachments.vue', import.meta.url)
const source = fs.readFileSync(componentPath, 'utf8')
const setup = source.match(/<script setup>([\s\S]*?)<\/script>/)[1].replace(/import[\s\S]*?from\s+['"][^'"]+['"]/g, '')

const localFile = (id = 'file_local_1', extra = {}) => ({
	id, name: '笔记.pdf', type: 'application/pdf', kind: 'pdf', size: 2048,
	dataUrl: 'data:application/pdf;base64,JVBERi0xLjc=', ...extra
})
const remoteFile = (id = 'remote_1', extra = {}) => ({
	id, noteId: 'note_abcdef', name: '云端.pdf', type: 'application/pdf', size: 2048,
	kind: 'pdf', sha256: 'a'.repeat(64), cloud: true, ...extra
})
const tick = () => new Promise(resolve => setTimeout(resolve, 0))
const plain = value => JSON.parse(JSON.stringify(value))
function deferred() {
	let resolve, reject
	const promise = new Promise((res, rej) => { resolve = res; reject = rej })
	return { promise, resolve, reject }
}

function harness(options = {}) {
	const runtime = options.realReactivity ? createRequire(path.join(findToolchain(), 'package.json'))('vue') : null
	const state = {
		user: options.user || { cloud: true, loggedIn: true, id: 'author_1' },
		props: {
			note: options.note || { id: 'note_abcdef', ownerId: 'author_1', cloudVersion: 4, published: false },
			localFiles: options.localFiles || [localFile()],
			editable: options.editable !== undefined ? options.editable : true
		},
		listResult: options.listResult || [],
		listFailure: options.listFailure || null,
		uploadHandler: options.uploadHandler || null,
		access: options.access || { url: 'https://files.example.test/temp.pdf' },
		accessHandler: options.accessHandler || null,
		removeFailure: options.removeFailure || null,
		cancelHandler: options.cancelHandler || null,
		confirm: options.confirm !== false,
		confirmHandler: options.confirmHandler || null,
		popup: options.popup !== false,
		clipboard: '',
		openedUrls: [],
		modalCount: 0
	}
	const calls = [], emitted = [], mounted = [], unmounted = [], hidden = [], watches = []
	if (runtime) { state.user = runtime.reactive(state.user); state.props = runtime.reactive(state.props) }
	const uni = {
		showToast() {},
		setClipboardData(opts) { state.clipboard = opts.data; opts.success?.() },
		showModal(opts) { state.modalCount += 1; if (state.confirmHandler) state.confirmHandler(opts); else opts.success?.({ confirm: state.confirm }) }
	}
	const window = {
		open(url) {
			state.openedUrls.push(url)
			return state.popup ? { opener: null } : null
		},
		confirm() { state.modalCount += 1; return state.confirm }
	}
	const context = {
		user: state.user,
		ensureUserLoaded() {},
		formatFileSize(bytes) { return `${Number(bytes) || 0} B` },
		listCloudAttachments: async noteId => {
			calls.push({ method: 'list', noteId })
			if (state.listFailure) throw state.listFailure
			return typeof state.listResult === 'function' ? state.listResult(noteId) : state.listResult
		},
		uploadNoteAttachment: async (noteId, file, opts) => {
			calls.push({ method: 'upload', noteId, localId: file.id, opts })
			if (state.uploadHandler) return state.uploadHandler(noteId, file, opts)
			return remoteFile('remote_1', { attachmentId: file.id })
		},
		getCloudAttachmentAccess: async id => {
			calls.push({ method: 'access', id })
			if (state.accessHandler) return state.accessHandler(id)
			return { file: remoteFile(id), url: state.access.url }
		},
		removeCloudAttachment: async id => {
			calls.push({ method: 'remove', id })
			if (state.removeFailure) throw state.removeFailure
			return true
		},
		cancelNoteAttachmentUpload: async (noteId, attachmentId) => {
			calls.push({ method: 'cancel', noteId, attachmentId })
			return state.cancelHandler ? state.cancelHandler(noteId, attachmentId) : true
		},
		AbortController,
		console,
		window,
		uni,
		navigator: { clipboard: { writeText: async text => { state.clipboard = text } } },
		ref: runtime?.ref || (value => ({ value })),
		computed: runtime?.computed || (fn => ({ get value() { return fn() } })),
		watch(sourceValue, callback, watchOptions) {
			if (runtime) return runtime.watch(sourceValue, callback, watchOptions)
			watches.push({ source: sourceValue, callback, watchOptions })
			if (watchOptions?.immediate) callback(typeof sourceValue === 'function' ? sourceValue() : sourceValue.value)
		},
		onMounted: callback => mounted.push(callback),
		onUnmounted: callback => unmounted.push(callback),
		onHide: callback => hidden.push(callback),
		onShow() {},
		defineExpose() {},
		defineProps: () => state.props,
		defineEmits: () => (name, payload) => emitted.push({ name, payload })
	}
	const exports = `;({ activeNoteId, identityKey, cloudLoggedIn, noteSynced, isCloudAuthor, canList, canUpload,
		statusText, cloudFiles, uploadStates, listLoading, listLoaded, listError, serviceUnavailable,
		openNotice, tempUrl, blockedFileId, openingId, deletingId, refreshCloud, startUpload, pauseUpload,
		pauseAllUploads, onUploadAction, cancelUpload, releaseLocalFile, openCloudFile, retryBlockedOpen, copyTempUrl, confirmRemove,
		handleIdentityChange, handleNoteChange, resetScope, uploadedCloudId, uploadStateOf, progressText,
		uploadActionLabel, kindLabel });`
	const api = vm.runInNewContext(`${setup}\n${exports}`, context)
	mounted.forEach(callback => callback())
	return { api, state, calls, emitted, mounted, unmounted, hidden, watches, window, uni }
}

test('Vue SFC parses and compiles with the local toolchain; names are interpolated, never HTML', () => {
	assert.doesNotMatch(source, /v-html|innerHTML/)
	assert.doesNotMatch(source, /localStorage/)
	assert.match(source, /云端附件/)
	assert.match(source, /刷新/)
	assert.match(source, /defineProps\(\{/)
	assert.match(source, /localFiles:/)
	assert.match(source, /editable:/)
	assert.match(source, /defineEmits\(\['uploaded', 'removed'\]\)/)
	assert.match(source, /\{\{\s*file\.name\s*\}\}/)

	const toolchain = findToolchain()
	const requireFrom = createRequire(path.join(toolchain, 'package.json'))
	const sfc = requireFrom('@vue/compiler-sfc')
	const { descriptor, errors } = sfc.parse(source, { filename: 'note-attachments.vue' })
	assert.deepEqual(errors, [])
	assert.ok(descriptor.template && descriptor.scriptSetup && descriptor.styles.length)
	const script = sfc.compileScript(descriptor, { id: 'note-attachments' })
	assert.ok(script.content.includes('__props'))
	const template = sfc.compileTemplate({
		source: descriptor.template.content,
		filename: 'note-attachments.vue',
		id: 'note-attachments',
		compilerOptions: { bindingMetadata: script.bindings }
	})
	assert.deepEqual(template.errors, [])
	for (const style of descriptor.styles) {
		const compiled = sfc.compileStyle({
			source: style.content,
			filename: 'note-attachments.vue',
			id: 'data-v-note-attachments',
			scoped: style.scoped
		})
		assert.deepEqual(compiled.errors, [])
	}
})

test('private note with no cloud session never calls listFiles and keeps the local-only explanation', async () => {
	const h = harness({
		user: { cloud: false, loggedIn: false, id: '' },
		note: { id: 'note_local_abcdef', ownerId: 'local', cloudVersion: 0, published: false },
		editable: false
	})
	await tick()
	assert.equal(h.calls.filter(call => call.method === 'list').length, 0)
	assert.equal(h.api.canList.value, false)
	assert.equal(h.api.cloudFiles.value.length, 0)
	assert.match(h.api.statusText.value, /本机/)
	assert.doesNotMatch(h.api.statusText.value, /已上传/)
})

test('STORAGE_NOT_CONFIGURED shows cloud attachments unavailable while local files remain unaffected', async () => {
	const h = harness({ listFailure: Object.assign(new Error('storage missing'), { code: 'STORAGE_NOT_CONFIGURED' }) })
	await tick()
	assert.equal(h.api.serviceUnavailable.value, true)
	assert.match(h.api.statusText.value, /暂未启用/)
	assert.match(h.api.statusText.value, /本机文件不受影响/)
	assert.equal(h.api.cloudFiles.value.length, 0)
})

test('an empty cloud list renders the empty state without inventing uploaded files', async () => {
	const h = harness({ listResult: [] })
	await tick()
	assert.equal(h.api.listLoaded.value, true)
	assert.equal(h.api.listError.value, '')
	assert.equal(h.api.cloudFiles.value.length, 0)
	assert.equal(h.api.uploadStateOf(h.state.props.localFiles[0]), null)
})

test('only the editable cloud author gets upload/delete; read-only shared users can still open allowed files', async () => {
	const h = harness({ listResult: [remoteFile('remote_1', { attachmentId: 'file_local_1' })], localFiles: [localFile('file_local_1', { cloudId: 'remote_1' })] })
	await tick()
	assert.equal(h.api.isCloudAuthor.value, true)
	assert.equal(h.api.canUpload.value, true)
	assert.equal(h.api.uploadedCloudId(h.state.props.localFiles[0]), 'remote_1')
	const remote = h.api.cloudFiles.value[0]
	assert.equal(await h.api.openCloudFile(remote), true)
	assert.deepEqual(h.state.openedUrls, ['https://files.example.test/temp.pdf'])
	assert.equal(await h.api.confirmRemove(remote), true)
	assert.deepEqual(h.calls.filter(call => call.method === 'remove').map(call => call.id), ['remote_1'])
	assert.deepEqual(plain(h.emitted.filter(event => event.name === 'removed').map(event => event.payload)), [{ id: 'remote_1' }])
	assert.equal(h.api.cloudFiles.value.length, 0)
	assert.equal(h.state.props.localFiles.length, 1)

	const readonly = harness({
		listResult: [remoteFile('remote_2')],
		localFiles: [localFile('file_local_2')],
		editable: false
	})
	await tick()
	assert.equal(readonly.api.isCloudAuthor.value, false)
	assert.equal(readonly.api.canUpload.value, false)
	assert.equal(readonly.api.canList.value, true)
	const sharedFile = readonly.api.cloudFiles.value[0]
	assert.equal(await readonly.api.openCloudFile(sharedFile), true)
	assert.equal(readonly.state.openedUrls.length, 1)
	assert.equal(await readonly.api.confirmRemove(sharedFile), false)
	assert.equal(readonly.calls.filter(call => call.method === 'remove').length, 0)
	assert.equal(readonly.state.modalCount, 0)
})

test('cancelling the delete confirmation keeps both the cloud row and the local original', async () => {
	const h = harness({ listResult: [remoteFile('remote_1')], confirm: false })
	await tick()
	const remote = h.api.cloudFiles.value[0]
	assert.equal(await h.api.confirmRemove(remote), false)
	assert.equal(h.calls.filter(call => call.method === 'remove').length, 0)
	assert.equal(h.api.cloudFiles.value.length, 1)
	assert.equal(h.emitted.filter(event => event.name === 'removed').length, 0)
	assert.equal(h.state.props.localFiles[0].dataUrl, 'data:application/pdf;base64,JVBERi0xLjc=')
})

test('per-file upload shows progress, emits uploaded metadata and keeps the local dataUrl', async () => {
	const gate = deferred()
	const h = harness({
		uploadHandler: async (noteId, file, opts) => {
			opts.onProgress({ status: 'uploading', loaded: 1024, total: 2048, percent: 50, receivedParts: 1, partCount: 2, persistent: true, resumed: true })
			return gate.promise
		}
	})
	await tick()
	const file = h.state.props.localFiles[0]
	const running = h.api.startUpload(file)
	await tick()
	assert.match(h.api.progressText(file), /50%/)
	assert.match(h.api.progressText(file), /续传/)
	assert.equal(h.api.uploadActionLabel(file), '暂停')
	assert.equal(file.dataUrl, 'data:application/pdf;base64,JVBERi0xLjc=')
	gate.resolve(remoteFile('remote_up', { attachmentId: file.id, size: 2048 }))
	assert.equal(await running, true)
	assert.equal(h.api.uploadStateOf(file).status, 'complete')
	assert.equal(h.api.uploadStateOf(file).percent, 100)
	assert.equal(h.api.uploadedCloudId(file), 'remote_up')
	assert.ok(h.api.cloudFiles.value.some(item => item.id === 'remote_up'))
	assert.deepEqual(plain(h.emitted.filter(event => event.name === 'uploaded').map(event => event.payload)), [
		{ localId: file.id, file: remoteFile('remote_up', { attachmentId: file.id, size: 2048 }) }
	])
	assert.equal(file.dataUrl, 'data:application/pdf;base64,JVBERi0xLjc=')
})

test('upload failure is retryable only on explicit user action, never an automatic loop', async () => {
	let attempts = 0
	const h = harness({
		uploadHandler: async (noteId, file) => {
			attempts += 1
			if (attempts === 1) throw Object.assign(new Error('网络波动'), { code: 'NETWORK_ERROR' })
			return remoteFile('remote_retry', { attachmentId: file.id })
		}
	})
	await tick()
	const file = h.state.props.localFiles[0]
	assert.equal(await h.api.startUpload(file), false)
	assert.equal(attempts, 1)
	assert.equal(h.api.uploadStateOf(file).status, 'failed')
	assert.match(h.api.progressText(file), /网络波动/)
	await tick()
	assert.equal(attempts, 1)
	assert.equal(h.api.uploadActionLabel(file), '重试')
	assert.equal(await h.api.startUpload(file), true)
	assert.equal(attempts, 2)
	assert.equal(h.api.uploadStateOf(file).status, 'complete')
})

test('pause aborts the active upload, converges to paused, and resumes only from a new explicit action', async () => {
	const first = deferred()
	const signals = []
	let attempts = 0
	const h = harness({
		uploadHandler: (noteId, file, opts) => {
			attempts += 1
			signals.push(opts.signal)
			if (attempts === 1) return first.promise
			return Promise.resolve(remoteFile('remote_resume', { attachmentId: file.id }))
		}
	})
	await tick()
	const file = h.state.props.localFiles[0]
	const running = h.api.startUpload(file)
	assert.equal(h.api.uploadStateOf(file).status, 'uploading')
	assert.equal(h.api.onUploadAction(file), undefined)
	assert.equal(signals[0].aborted, true)
	first.reject(Object.assign(new Error('paused'), { code: 'UPLOAD_PAUSED' }))
	assert.equal(await running, false)
	assert.equal(h.api.uploadStateOf(file).status, 'paused')
	assert.match(h.api.progressText(file), /暂停/)
	assert.equal(attempts, 1)
	h.api.onUploadAction(file)
	assert.equal(attempts, 2)
	await tick()
	assert.equal(h.api.uploadStateOf(file).status, 'complete')
})

test('onHide pauses every active upload without clearing the local file', async () => {
	let signal = null
	const h = harness({
		uploadHandler: (noteId, file, opts) => {
			signal = opts.signal
			return new Promise(() => {})
		}
	})
	await tick()
	const file = h.state.props.localFiles[0]
	h.api.startUpload(file)
	assert.equal(signal.aborted, false)
	h.hidden.forEach(callback => callback())
	assert.equal(signal.aborted, true)
	assert.equal(file.dataUrl, 'data:application/pdf;base64,JVBERi0xLjc=')
})

test('identity switch aborts active uploads, clears lists/progress, and ignores stale responses', async () => {
	const listA = deferred(), listB = deferred(), uploadA = deferred()
	let phase = 'A'
	const h = harness({
		listResult: () => (phase === 'A' ? listA.promise : listB.promise),
		uploadHandler: () => uploadA.promise
	})
	assert.equal(h.calls.filter(call => call.method === 'list').length, 1)
	const file = h.state.props.localFiles[0]
	const running = h.api.startUpload(file)
	const uploadCall = h.calls.find(call => call.method === 'upload')
	assert.ok(uploadCall)
	assert.equal(uploadCall.opts.signal.aborted, false)

	h.state.user.id = 'author_2'
	phase = 'B'
	h.api.handleIdentityChange()
	assert.equal(uploadCall.opts.signal.aborted, true)
	assert.equal(Object.keys(h.api.uploadStates.value).length, 0)
	assert.equal(h.api.cloudFiles.value.length, 0)
	assert.equal(h.calls.filter(call => call.method === 'list').length, 2)

	listA.resolve([remoteFile('remote_a', { attachmentId: file.id })])
	await tick()
	assert.equal(h.api.cloudFiles.value.length, 0)

	uploadA.resolve(remoteFile('remote_a', { attachmentId: file.id }))
	assert.equal(await running, false)
	await tick()
	assert.equal(h.emitted.filter(event => event.name === 'uploaded').length, 0)
	assert.equal(Object.keys(h.api.uploadStates.value).length, 0)

	listB.resolve([remoteFile('remote_b')])
	await tick()
	assert.deepEqual(plain(h.api.cloudFiles.value.map(item => item.id)), ['remote_b'])
	assert.equal(h.api.identityKey.value, 'cloud:author_2')
})

test('opening first asks for temporary access; popup blocking offers copy or retry without persisting the URL', async () => {
	const h = harness({ listResult: [remoteFile('remote_1')], popup: false })
	await tick()
	const file = h.api.cloudFiles.value[0]
	assert.equal(await h.api.openCloudFile(file), false)
	assert.equal(h.calls.filter(call => call.method === 'access').length, 1)
	assert.equal(h.state.openedUrls.length, 1)
	assert.equal(h.api.tempUrl.value, 'https://files.example.test/temp.pdf')
	assert.equal(h.api.blockedFileId.value, 'remote_1')
	assert.match(h.api.openNotice.value, /拦截/)
	assert.match(h.api.openNotice.value, /复制临时访问链接/)
	assert.equal(h.api.copyTempUrl(), true)
	assert.equal(h.state.clipboard, 'https://files.example.test/temp.pdf')

	h.state.popup = true
	assert.equal(h.api.retryBlockedOpen(), true)
	await tick()
	assert.equal(h.state.openedUrls.length, 2)
	assert.equal(h.api.openNotice.value, '')
})

test('a non-http access URL is rejected before any browser navigation', async () => {
	const h = harness({
		listResult: [remoteFile('remote_bad')],
		access: { url: 'javascript:alert(1)' }
	})
	await tick()
	const file = h.api.cloudFiles.value[0]
	assert.equal(await h.api.openCloudFile(file), false)
	assert.equal(h.state.openedUrls.length, 0)
	assert.match(h.api.openNotice.value, /无效/)
	assert.equal(h.api.tempUrl.value, '')
})

test('upload stays hidden for a different account or a note not synced to the cloud', async () => {
	const other = harness({
		user: { cloud: true, loggedIn: true, id: 'author_2' },
		editable: true,
		listResult: [remoteFile('remote_3')]
	})
	await tick()
	assert.equal(other.api.isCloudAuthor.value, false)
	assert.equal(other.api.canUpload.value, false)
	assert.equal(other.calls.filter(call => call.method === 'upload').length, 0)
	assert.equal(await other.api.startUpload(other.state.props.localFiles[0]), false)
	assert.equal(other.calls.filter(call => call.method === 'upload').length, 0)

	const unsynced = harness({
		note: { id: 'note_abcdef', ownerId: 'author_1', cloudVersion: 0, published: false },
		editable: true
	})
	await tick()
	assert.equal(unsynced.api.noteSynced.value, false)
	assert.equal(unsynced.api.canList.value, false)
	assert.equal(unsynced.api.canUpload.value, false)
	assert.equal(unsynced.calls.filter(call => call.method === 'list').length, 0)
	assert.equal(await unsynced.api.startUpload(unsynced.state.props.localFiles[0]), false)
	assert.equal(unsynced.calls.filter(call => call.method === 'upload').length, 0)
})

test('one pending upload blocks other files until explicit cancellation completes', async () => {
	const gate = deferred(), cancel = deferred()
	const h = harness({ localFiles: [localFile('file_one'), localFile('file_two')], uploadHandler: () => gate.promise, cancelHandler: () => cancel.promise })
	await tick()
	const [one, two] = h.state.props.localFiles
	const running = h.api.startUpload(one)
	assert.equal(await h.api.startUpload(two), false)
	gate.reject(Object.assign(new Error('paused'), { code: 'UPLOAD_PAUSED' }))
	await running
	assert.equal(await h.api.startUpload(two), false)
	const cancelling = h.api.cancelUpload(one)
	assert.equal(await h.api.startUpload(one), false)
	assert.equal(await h.api.startUpload(two), false)
	assert.equal(await h.api.cancelUpload(one), false)
	cancel.resolve(true)
	assert.equal(await cancelling, true)
	assert.equal(h.api.uploadStateOf(one).status, 'cancelled')
	h.state.uploadHandler = async (_, file) => remoteFile('remote_second', { attachmentId: file.id })
	assert.equal(await h.api.startUpload(two), true)
	assert.equal(h.calls.filter(call => call.method === 'upload').length, 2)
	assert.equal(one.dataUrl, 'data:application/pdf;base64,JVBERi0xLjc=')
})

test('late upload completion after cancellation cannot restore cloud state or emit success', async () => {
	const gate = deferred()
	const h = harness({ uploadHandler: () => gate.promise })
	await tick()
	const file = h.state.props.localFiles[0]
	const running = h.api.startUpload(file)
	assert.equal(await h.api.cancelUpload(file), true)
	gate.resolve(remoteFile('late_remote', { attachmentId: file.id }))
	assert.equal(await running, false)
	assert.equal(h.emitted.length, 0)
	assert.equal(h.api.cloudFiles.value.length, 0)
	assert.equal(h.api.uploadStateOf(file).status, 'cancelled')
})

test('switching accounts while delete confirmation is open prevents the old delete', async () => {
	let respond
	const h = harness({ listResult: [remoteFile()], confirmHandler: opts => { respond = opts.success } })
	await tick()
	const removing = h.api.confirmRemove(h.api.cloudFiles.value[0])
	h.state.user.id = 'author_2'
	h.api.handleIdentityChange()
	respond({ confirm: true })
	assert.equal(await removing, false)
	assert.equal(h.calls.filter(call => call.method === 'remove').length, 0)
})

test('deleting an uploaded cloud row clears its complete state and permits upload again', async () => {
	const h = harness()
	await tick()
	const file = h.state.props.localFiles[0]
	assert.equal(await h.api.startUpload(file), true)
	assert.equal(await h.api.confirmRemove(h.api.cloudFiles.value[0]), true)
	assert.equal(h.api.uploadedCloudId(file), '')
	assert.equal(h.api.uploadStateOf(file), null)
	assert.equal(await h.api.startUpload(file), true)
})

test('releasing a paused local file cancels its staging session before another file uploads', async () => {
	const h = harness({ uploadHandler: async () => { throw Object.assign(new Error('paused'), { code: 'UPLOAD_PAUSED' }) } })
	await tick()
	const file = h.state.props.localFiles[0]
	await h.api.startUpload(file)
	assert.equal(await h.api.releaseLocalFile(file.id), true)
	assert.equal(h.calls.filter(call => call.method === 'cancel').length, 1)
	assert.equal(h.api.uploadStateOf(file), null)
	h.state.uploadHandler = async (_, next) => remoteFile('remote_next', { attachmentId: next.id })
	assert.equal(await h.api.startUpload(localFile('another_file')), true)
})

test('a stale initial list cannot overwrite a completed upload', async () => {
	const listing = deferred()
	const h = harness({ listResult: () => listing.promise })
	assert.equal(await h.api.startUpload(h.state.props.localFiles[0]), true)
	listing.resolve([])
	await tick()
	assert.deepEqual(plain(h.api.cloudFiles.value.map(file => file.id)), ['remote_1'])
	assert.equal(h.api.listLoading.value, false)
})

test('hiding the page prevents a pending signed URL from opening a new window', async () => {
	const access = deferred()
	const h = harness({ listResult: [remoteFile()], accessHandler: () => access.promise })
	await tick()
	const opening = h.api.openCloudFile(h.api.cloudFiles.value[0])
	h.hidden.forEach(callback => callback())
	access.resolve({ file: remoteFile(), url: 'https://files.example.test/late.pdf' })
	assert.equal(await opening, false)
	assert.equal(h.state.openedUrls.length, 0)
	assert.equal(h.api.tempUrl.value, '')
})

test('autosaving a note with identical permission fields does not reset an active upload', async () => {
	const gate = deferred()
	const h = harness({ realReactivity: true, uploadHandler: () => gate.promise })
	await tick()
	const file = h.state.props.localFiles[0]
	const running = h.api.startUpload(file)
	const upload = h.calls.find(call => call.method === 'upload')
	h.state.props.note = { ...h.state.props.note, title: 'a newer title', revision: 3 }
	await tick()
	assert.equal(upload.opts.signal.aborted, false)
	assert.equal(h.api.uploadStateOf(file).status, 'uploading')
	gate.resolve(remoteFile('after_save', { attachmentId: file.id }))
	assert.equal(await running, true)
})

test('cancellation refreshes a file that completed on the server instead of pretending it was deleted', async () => {
	const h = harness()
	await tick()
	const file = h.state.props.localFiles[0]
	h.state.listResult = [remoteFile('already_complete', { attachmentId: file.id })]
	assert.equal(await h.api.cancelUpload(file), true)
	assert.equal(h.api.uploadedCloudId(file), 'already_complete')
	assert.equal(h.api.uploadStateOf(file).status, 'complete')
	assert.equal(h.emitted.filter(event => event.name === 'uploaded').length, 1)
	assert.equal(h.calls.filter(call => call.method === 'remove').length, 0)
	assert.ok(file.dataUrl)
})
