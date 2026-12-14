/**
 * 本地文件导入。
 *
 * 当前只支持：PDF / Markdown(.md) / PNG / JPG(.jpeg)。
 * 不接云存储：文件内容以 data URL 形式保存在本机 IDB 的笔记附件里。
 *
 * 限制文件大小是为了保护 localStorage 关闭草稿的 5MB 配额；
 * 文件再大时，正常关闭的兜底草稿可能写不下，只剩 IDB 主库。
 *
 * 图片导入压缩（见 ./imageCompression.js）：
 * - 图片先解码压缩（最长边 1600px、JPEG 逐档降质），输出更小且在预算内才采用；
 * - 校验顺序因此变为「先压缩、后校验」：超过单文件上限的图片先尝试压缩，
 *   压缩结果仍用同一套 2MB/4MB 上限校验，本文件不放宽任何限额；
 * - MAX_SOURCE_DECODE_SIZE 只是压缩尝试的解码输入护栏，不是新的导入上限。
 *
 * 推荐入口：prepareFileForImport(file, existingTotal, options)
 * - Markdown → { ok, kind:'markdown', text, isEmpty, ... }
 * - PDF/图片 → { ok, kind, attachment:{ id,name,type,size,kind,dataUrl,upload,... } }
 * - 失败 → { ok:false, reason, error }
 * 旧的 validateFile / readFileAsText / readFileAsDataURL 等保持原样，互不影响。
 */

import { normalizeMarkdownText } from './markdownText.js'
import {
	compressImageFile,
	resolveBudgetBytes,
	shouldAttemptImageDecode,
	MIME_BY_EXTENSION
} from './imageCompression.js'

export const ACCEPTED_EXTENSIONS = ['pdf', 'md', 'png', 'jpg', 'jpeg']
export const ACCEPT_ATTR = '.pdf,.md,.png,.jpg,.jpeg'
export const MAX_FILE_SIZE = 2 * 1024 * 1024
export const MAX_TOTAL_SIZE = 4 * 1024 * 1024
export const MAX_MARKDOWN_SIZE = 512 * 1024

/**
 * 允许尝试压缩解码的源文件护栏。仅限制「压缩流程最多读多大的文件」，
 * 不是新的导入上限：超过它的图片不会进入压缩，直接按原有限额校验并报错。
 */
export const MAX_SOURCE_DECODE_SIZE = 25 * 1024 * 1024

const EXTENSION_KIND = {
	pdf: 'pdf',
	md: 'markdown',
	png: 'image',
	jpg: 'image',
	jpeg: 'image'
}

const cancelled = signal => Boolean(signal?.aborted)
const cancelledResult = () => ({ ok: false, reason: 'cancelled', error: '导入已取消' })
const fileKind = extension => Object.prototype.hasOwnProperty.call(EXTENSION_KIND, extension) ? EXTENSION_KIND[extension] : null

export function getFileExtension(name) {
	const value = String(name || '')
	const index = value.lastIndexOf('.')
	return index >= 0 ? value.slice(index + 1).toLowerCase() : ''
}

/**
 * 校验单个文件。
 * @param {File} file
 * @param {number} existingTotal 已存在的附件总大小
 */
export function validateFile(file, existingTotal = 0) {
	if (!file) return { ok: false, error: '没有选择文件' }

	const extension = getFileExtension(file.name)
	const kind = fileKind(extension)

	if (!kind) {
		return { ok: false, error: '仅支持 PDF / MD / PNG / JPG 格式' }
	}
	if (typeof file.size !== 'number' || !Number.isFinite(file.size) || file.size < 0) return { ok: false, error: '文件大小无效' }
	if (!file.size && kind !== 'markdown') return { ok: false, error: '文件为空' }
	existingTotal = Math.max(0, Number(existingTotal))
	if (!Number.isFinite(existingTotal)) return { ok: false, error: '附件总大小无效' }

	if (kind === 'markdown' && file.size > MAX_MARKDOWN_SIZE) {
		return {
			ok: false,
			error: `Markdown 正文不能超过 ${formatFileSize(MAX_MARKDOWN_SIZE)}`
		}
	}

	if (file.size > MAX_FILE_SIZE) {
		return {
			ok: false,
			error: `单个文件不能超过 ${formatFileSize(MAX_FILE_SIZE)}`
		}
	}

	if (existingTotal + file.size > MAX_TOTAL_SIZE) {
		return {
			ok: false,
			error: `附件合计不能超过 ${formatFileSize(MAX_TOTAL_SIZE)}`
		}
	}

	return {
		ok: true,
		extension,
		kind
	}
}

/**
 * 统一构造附件对象。
 *
 * upload 字段是为将来接入云存储预留的描述位：本地导入一律如实标记
 * status:'local'、provider/objectKey/remoteId/uploadedAt 为 null。
 * 接入云存储后由上传方改写为 'pending'/'uploaded' 并补齐云端字段；
 * 在真正上传完成前，任何代码都不应把这些字段伪装成已上传。
 */
export function buildAttachment({
	id,
	name,
	type,
	size,
	kind,
	dataUrl,
	width,
	height,
	compressed,
	originalSize,
	quality
}) {
	const attachment = {
		id: id || createAttachmentId(),
		name: String(name || ''),
		type: String(type || ''),
		size: Number(size) || 0,
		kind,
		dataUrl: String(dataUrl || ''),
		upload: {
			status: 'local',
			provider: null,
			objectKey: null,
			remoteId: null,
			uploadedAt: null
		}
	}

	if (kind === 'image') {
		// 图片独有的元信息：供预览、压缩溯源与后续云存储描述使用
		attachment.width = Number(width) || 0
		attachment.height = Number(height) || 0
		attachment.compressed = Boolean(compressed)
		if (compressed) {
			attachment.originalSize = Number(originalSize) || 0
			attachment.quality = quality === null || quality === undefined ? null : Number(quality)
		}
	}

	return attachment
}

/**
 * 导入准备一体化入口：校验 + 读取/压缩，返回可直接进编辑器的数据。
 *
 * @param {File} file
 * @param {number} existingTotal 已存在附件总大小
 * @param {object} [options]
 * @param {object} [options.signal] 取消信号（带 aborted 的对象）
 * @param {object} [options.env] 注入压缩环境（测试用）
 * @param {function} [options.readFileAsText] 注入文本读取器（测试用）
 * @param {function} [options.readFileAsDataURL] 注入 dataURL 读取器（测试用）
 * @returns {Promise<object>}
 *   成功：
 *   - { ok:true, kind:'markdown', extension, name, size, text, isEmpty }
 *   - { ok:true, kind:'pdf'|'image', attachment, compression }
 *   失败：{ ok:false, reason, error }
 *   reason: empty | cancelled | unsupported | md-too-large | too-large |
 *           total-exceeded | read-failed
 */
export async function prepareFileForImport(file, existingTotal = 0, options = {}) {
	const signal = options.signal || null
	if (!file) {
		return { ok: false, reason: 'empty', error: '没有选择文件' }
	}
	if (signal && signal.aborted) {
		return { ok: false, reason: 'cancelled', error: '导入已取消' }
	}

	const extension = getFileExtension(file.name)
	const kind = fileKind(extension)

	if (!kind) {
		return { ok: false, reason: 'unsupported', error: '仅支持 PDF / MD / PNG / JPG 格式' }
	}
	if (typeof file.size !== 'number' || !Number.isFinite(file.size) || file.size < 0) return { ok: false, reason: 'invalid-file', error: '文件大小无效' }
	if (!file.size && kind !== 'markdown') return { ok: false, reason: 'empty-file', error: '文件为空' }
	existingTotal = Math.max(0, Number(existingTotal))
	if (!Number.isFinite(existingTotal)) return { ok: false, reason: 'invalid-file', error: '附件总大小无效' }

	if (kind === 'markdown') {
		return prepareMarkdown(file, extension, options)
	}
	if (kind === 'image') {
		return prepareImage(file, extension, existingTotal, options)
	}
	return preparePdf(file, existingTotal, options)
}

async function prepareMarkdown(file, extension, options) {
	if (file.size > MAX_MARKDOWN_SIZE) {
		return {
			ok: false,
			reason: 'md-too-large',
			error: `Markdown 正文不能超过 ${formatFileSize(MAX_MARKDOWN_SIZE)}`
		}
	}

	const readText = options.readFileAsText || readFileAsText
	let text = ''
	try {
		text = await readText(file, { signal: options.signal })
	} catch (error) {
		if (cancelled(options.signal) || error.name === 'AbortError') return cancelledResult()
		return { ok: false, reason: 'read-failed', error: '读取文件失败' }
	}
	if (cancelled(options.signal)) return cancelledResult()
	text = normalizeMarkdownText(text)

	return {
		ok: true,
		kind: 'markdown',
		extension,
		name: file.name,
		size: file.size,
		text: String(text || ''),
		isEmpty: !String(text || '').trim()
	}
}

async function preparePdf(file, existingTotal, options) {
	// PDF 无法无损压缩，维持原有校验口径
	if (file.size > MAX_FILE_SIZE) {
		return {
			ok: false,
			reason: 'too-large',
			error: `单个文件不能超过 ${formatFileSize(MAX_FILE_SIZE)}`
		}
	}
	if (existingTotal + file.size > MAX_TOTAL_SIZE) {
		return {
			ok: false,
			reason: 'total-exceeded',
			error: `附件合计不能超过 ${formatFileSize(MAX_TOTAL_SIZE)}`
		}
	}

	const readDataUrl = options.readFileAsDataURL || readFileAsDataURL
	let dataUrl = ''
	try {
		dataUrl = await readDataUrl(file, { signal: options.signal })
	} catch (error) {
		if (cancelled(options.signal) || error.name === 'AbortError') return cancelledResult()
		return { ok: false, reason: 'read-failed', error: '读取文件失败' }
	}
	if (cancelled(options.signal)) return cancelledResult()

	const attachment = buildAttachment({
		name: file.name,
		type: file.type || 'application/pdf',
		size: file.size,
		kind: 'pdf',
		dataUrl
	})
	return { ok: true, kind: 'pdf', attachment, compression: null }
}

async function prepareImage(file, extension, existingTotal, options) {
	const budget = resolveBudgetBytes({
		existingTotal,
		maxSingle: MAX_FILE_SIZE,
		maxTotal: MAX_TOTAL_SIZE
	})

	// 预算已耗尽（总量满）时连解码都不必尝试；解码护栏之外的大文件也不尝试
	let compressed = null
	const decodeAttemptAllowed = shouldAttemptImageDecode(
		extension,
		file.size,
		MAX_SOURCE_DECODE_SIZE
	)
	if (budget > 0 && decodeAttemptAllowed) {
		try {
			compressed = await compressImageFile(file, {
				budget,
				mime: MIME_BY_EXTENSION[extension],
				signal: options.signal || null,
				env: options.env || null
			})
		} catch (error) {
			// 压缩层承诺不抛错，这里兜底只为保险；任何意外都退回原文件校验
			compressed = null
		}
	}

	if (cancelled(options.signal) || compressed?.reason === 'cancelled') return cancelledResult()
	if (compressed?.reason === 'too-many-pixels') return { ok: false, reason: 'image-too-large', error: '图片尺寸过大，请先缩小到 4000 万像素、单边 32768 像素以内' }

	if (compressed && compressed.applied && compressed.dataUrl) {
		// 压缩结果体积 ≤ budget = min(单文件上限, 总量余量)，天然通过同一套校验
		const attachment = buildAttachment({
			name: file.name,
			type: compressed.mime || MIME_BY_EXTENSION[extension],
			size: compressed.size,
			kind: 'image',
			dataUrl: compressed.dataUrl,
			width: compressed.width,
			height: compressed.height,
			compressed: true,
			originalSize: compressed.originalSize,
			quality: compressed.quality
		})
		return {
			ok: true,
			kind: 'image',
			attachment,
			compression: {
				attempted: true,
				applied: true,
				reason: compressed.reason,
				outputSize: compressed.size,
				scaled: Boolean(compressed.scaled),
				quality: compressed.quality
			}
		}
	}

	// 原文件兜底：与 validateFile 完全同一套限制与文案，不放宽限额
	if (file.size > MAX_FILE_SIZE) {
		return {
			ok: false,
			reason: 'too-large',
			error: `单个文件不能超过 ${formatFileSize(MAX_FILE_SIZE)}`
		}
	}
	if (existingTotal + file.size > MAX_TOTAL_SIZE) {
		return {
			ok: false,
			reason: 'total-exceeded',
			error: `附件合计不能超过 ${formatFileSize(MAX_TOTAL_SIZE)}`
		}
	}

	const readDataUrl = options.readFileAsDataURL || readFileAsDataURL
	let dataUrl = ''
	try {
		dataUrl = await readDataUrl(file, { signal: options.signal })
	} catch (error) {
		if (cancelled(options.signal) || error.name === 'AbortError') return cancelledResult()
		return { ok: false, reason: 'read-failed', error: '读取文件失败' }
	}
	if (cancelled(options.signal)) return cancelledResult()

	const attachment = buildAttachment({
		name: file.name,
		type: file.type || MIME_BY_EXTENSION[extension],
		size: file.size,
		kind: 'image',
		dataUrl,
		width: compressed?.originalWidth,
		height: compressed?.originalHeight,
		compressed: false
	})
	return {
		ok: true,
		kind: 'image',
		attachment,
		compression: compressed
			? { attempted: true, applied: false, reason: compressed.reason }
			: {
					attempted: false,
					applied: false,
					reason: budget <= 0 ? 'no-budget' : 'source-over-decode-guard'
				}
	}
}

/** 打开系统文件选择框；只在 H5 浏览器里可用 */
export function pickFile({ signal, multiple = false, accept = ACCEPT_ATTR, directory = false, onCancel } = {}) {
	multiple = Boolean(multiple || directory)
	return new Promise((resolve, reject) => {
		if (cancelled(signal)) { resolve(multiple ? [] : null); return }
		if (typeof document === 'undefined') {
			reject(new Error('当前环境不支持文件选择'))
			return
		}

		const input = document.createElement('input')
		const nativeCancel = 'oncancel' in input
		if (directory && !('webkitdirectory' in input)) {
			reject(new Error('当前浏览器不支持选择文件夹，请使用文件导入或预处理包'))
			return
		}
		input.type = 'file'
		input.accept = accept
		input.multiple = multiple
		if (directory) { input.webkitdirectory = true; input.directory = true }
		input.style.position = 'fixed'
		input.style.left = '-9999px'
		input.style.opacity = '0'

		let settled = false
		let focusTimer = null
		const cancel = () => {
			if (settled) return
			finish(null)
			onCancel?.()
		}
		const cleanup = () => {
			if (focusTimer) clearTimeout(focusTimer)
			if (typeof window !== 'undefined') window.removeEventListener('focus', onFocus)
			signal?.removeEventListener?.('abort', cancel)
			input.onchange = null; input.oncancel = null
			input.remove()
		}

		const finish = file => {
			if (settled) return
			settled = true
			cleanup()
			resolve(multiple ? file || [] : file)
		}

		input.onchange = () => {
			finish(multiple ? Array.from(input.files || []) : input.files && input.files[0] ? input.files[0] : null)
		}
		input.oncancel = cancel

		// 目录枚举可能晚于窗口重新聚焦；不能用 300ms 的焦点计时器判定取消。
		// 新浏览器使用原生 cancel；旧浏览器的目录选择由调用方的取消按钮中止。
		const onFocus = () => {
			focusTimer = setTimeout(() => {
				if (!settled) finish(multiple ? Array.from(input.files || []) : input.files?.[0] || null)
			}, 300)
		}

		if (!nativeCancel && !directory && typeof window !== 'undefined') window.addEventListener('focus', onFocus, { once: true })
		signal?.addEventListener?.('abort', cancel, { once: true })
		try { document.body.appendChild(input); input.click() }
		catch (error) { settled = true; cleanup(); reject(error) }
	})
}

export function pickFiles(options = {}) { return pickFile({ ...options, multiple: true }) }

function readWithFileReader(file, mode, { signal } = {}) {
	return new Promise((resolve, reject) => {
		const reader = new FileReader()
		let settled = false
		const cleanup = () => { reader.onload = null; reader.onerror = null; reader.onabort = null; signal?.removeEventListener?.('abort', cancel) }
		const finish = (error, value) => {
			if (settled) return
			settled = true; cleanup()
			if (error) reject(error); else resolve(value)
		}
		function cancel() {
			const error = new Error('导入已取消'); error.name = 'AbortError'
			finish(error)
			try { reader.abort?.() } catch { /* Reader already finished. */ }
		}
		reader.onload = () => cancelled(signal) ? cancel() : finish(null, String(reader.result || ''))
		reader.onerror = () => finish(reader.error || new Error('读取文件失败'))
		reader.onabort = cancel
		if (cancelled(signal)) { cancel(); return }
		signal?.addEventListener?.('abort', cancel, { once: true })
		try {
			if (mode === 'text') reader.readAsText(file, 'utf-8')
			else reader.readAsDataURL(file)
		} catch (error) { finish(error) }
	})
}

export function readFileAsText(file, options = {}) { return readWithFileReader(file, 'text', options) }
export function readFileAsDataURL(file, options = {}) { return readWithFileReader(file, 'data-url', options) }

export function formatFileSize(bytes) {
	const size = Number(bytes) || 0

	if (size < 1024) return `${size} B`
	if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`
	return `${(size / 1024 / 1024).toFixed(1)} MB`
}

export function createAttachmentId() {
	return 'file_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8)
}

/** 图片走 uni.previewImage，PDF 在浏览器新标签打开 */
export function openAttachment(file) {
	if (!file || !file.dataUrl) return false

	if (file.kind === 'image' && typeof uni !== 'undefined' && typeof uni.previewImage === 'function') {
		uni.previewImage({
			urls: [file.dataUrl],
			current: file.dataUrl
		})
		return true
	}

	if (typeof window !== 'undefined') {
		return openDataUrlInBrowser(file)
	}

	return false
}

function openDataUrlInBrowser(file) {
	try {
		const [meta, base64] = String(file.dataUrl).split(',')
		const mimeMatch = meta.match(/^data:([^;]+);base64$/)
		const mime = mimeMatch ? mimeMatch[1] : file.type || 'application/octet-stream'
		const binary = atob(base64)
		const bytes = new Uint8Array(binary.length)

		for (let index = 0; index < binary.length; index += 1) {
			bytes[index] = binary.charCodeAt(index)
		}

		// Chrome 会拦截顶层 data: URL 导航，改用 blob URL 再打开
		const blobUrl = URL.createObjectURL(new Blob([bytes], { type: mime }))
		const opened = window.open(blobUrl, '_blank')

		setTimeout(() => URL.revokeObjectURL(blobUrl), 60000)
		return Boolean(opened)
	} catch (error) {
		console.warn('[fileImport] 打开附件失败', error)
		return false
	}
}
