/**
 * 本地文件导入。
 *
 * 当前只支持：PDF / Markdown(.md) / PNG / JPG(.jpeg)。
 * 不接云存储：文件内容以 data URL 形式保存在本机 IDB 的笔记附件里。
 *
 * 限制文件大小是为了保护 localStorage 关闭草稿的 5MB 配额；
 * 文件再大时，正常关闭的兜底草稿可能写不下，只剩 IDB 主库。
 */

export const ACCEPTED_EXTENSIONS = ['pdf', 'md', 'png', 'jpg', 'jpeg']
export const ACCEPT_ATTR = '.pdf,.md,.png,.jpg,.jpeg'
export const MAX_FILE_SIZE = 2 * 1024 * 1024
export const MAX_TOTAL_SIZE = 4 * 1024 * 1024
export const MAX_MARKDOWN_SIZE = 512 * 1024

const EXTENSION_KIND = {
	pdf: 'pdf',
	md: 'markdown',
	png: 'image',
	jpg: 'image',
	jpeg: 'image'
}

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
	const kind = EXTENSION_KIND[extension]

	if (!kind) {
		return { ok: false, error: '仅支持 PDF / MD / PNG / JPG 格式' }
	}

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

/** 打开系统文件选择框；只在 H5 浏览器里可用 */
export function pickFile() {
	return new Promise((resolve, reject) => {
		if (typeof document === 'undefined') {
			reject(new Error('当前环境不支持文件选择'))
			return
		}

		const input = document.createElement('input')
		input.type = 'file'
		input.accept = ACCEPT_ATTR
		input.style.position = 'fixed'
		input.style.left = '-9999px'
		input.style.opacity = '0'

		let settled = false

		const finish = file => {
			if (settled) return
			settled = true
			input.remove()
			resolve(file)
		}

		input.onchange = () => {
			finish(input.files && input.files[0] ? input.files[0] : null)
		}

		// 用户取消时 change 不一定触发；窗口重新聚焦后做一次兜底
		const onFocus = () => {
			setTimeout(() => {
				if (!settled) finish(null)
				window.removeEventListener('focus', onFocus)
			}, 300)
		}

		window.addEventListener('focus', onFocus, { once: true })
		document.body.appendChild(input)
		input.click()
	})
}

export function readFileAsText(file) {
	return new Promise((resolve, reject) => {
		const reader = new FileReader()
		reader.onload = () => resolve(String(reader.result || ''))
		reader.onerror = () => reject(reader.error || new Error('读取文件失败'))
		reader.readAsText(file, 'utf-8')
	})
}

export function readFileAsDataURL(file) {
	return new Promise((resolve, reject) => {
		const reader = new FileReader()
		reader.onload = () => resolve(String(reader.result || ''))
		reader.onerror = () => reject(reader.error || new Error('读取文件失败'))
		reader.readAsDataURL(file)
	})
}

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
