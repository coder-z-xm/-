import { MAX_MARKDOWN_SIZE, MAX_TOTAL_SIZE } from './fileImport.js'
import { MAX_BATCH_FILES } from './batchImport.js'
import { normalizeMarkdownText } from './markdownText.js'
import { sha256AttachmentBytes } from './attachmentCloud.js'

export const IMPORT_PACKAGE_VERSION = 1
export const MAX_IMPORT_PACKAGE_SIZE = 8 * 1024 * 1024
export const MAX_PACKAGE_RESULTS = 1000
const encoder = new TextEncoder()
const fail = message => { throw new Error(`预处理包无效：${message}`) }
const checkAbort = signal => {
	if (signal?.aborted) { const error = new Error('导入已取消'); error.name = 'AbortError'; throw error }
}
function fields(value, allowed, required = allowed) {
	if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !allowed.includes(key)) || required.some(key => !Object.hasOwn(value, key))) fail('字段不符合 schemaVersion 1')
}
function relativePath(value) {
	if (typeof value !== 'string' || !value || encoder.encode(value).length > 1024 || /[\\:\u0000-\u001f\u007f-\u009f]/.test(value) || value.split('/').some(part => !part || part === '.' || part === '..')) fail('相对路径不合法')
	for (const char of value) if (char.codePointAt(0) >= 0xd800 && char.codePointAt(0) <= 0xdfff) fail('路径不是有效的 Unicode 文本')
	return value
}
function validString(value, max) { return typeof value === 'string' && value.length <= max }

/** Validate the complete package before constructing any files or saving any notes. */
export async function parseMarkdownImportPackage(text, { signal } = {}) {
	checkAbort(signal)
	if (typeof text !== 'string' || text.length > MAX_IMPORT_PACKAGE_SIZE || encoder.encode(text).length > MAX_IMPORT_PACKAGE_SIZE) fail('JSON 总大小不能超过 8 MB')
	let pack
	try { pack = JSON.parse(text.replace(/^\uFEFF/, '')) } catch { fail('不是有效的 JSON') }
	fields(pack, ['schemaVersion', 'files', 'results', 'summary'])
	if (pack.schemaVersion !== IMPORT_PACKAGE_VERSION) fail('不支持的 schemaVersion')
	if (!Array.isArray(pack.files) || pack.files.length > MAX_BATCH_FILES) fail('每包最多 100 个 Markdown 文件')
	if (!Array.isArray(pack.results) || pack.results.length > MAX_PACKAGE_RESULTS) fail('处理结果最多 1000 项')
	const paths = new Map(), hashes = new Map(), duplicates = new Map()
	let total = 0
	for (const item of pack.files) {
		checkAbort(signal)
		fields(item, ['filename', 'relativePath', 'markdown', 'sourceSize', 'size', 'sha256'])
		const path = relativePath(item.relativePath)
		if (paths.has(path)) fail('文件相对路径重复')
		if (item.filename !== path.split('/').at(-1) || !/\.md$/i.test(item.filename)) fail('文件名必须是相对路径中的 .md 文件名')
		if (!validString(item.markdown, MAX_MARKDOWN_SIZE) || !item.markdown.trim() || item.markdown.includes('\0') || item.markdown !== normalizeMarkdownText(item.markdown)) fail('正文为空、未规范化或超过限制')
		// JSON can contain lone UTF-16 surrogates even though the package bytes are valid UTF-8.
		for (const char of item.markdown) if (char.codePointAt(0) >= 0xd800 && char.codePointAt(0) <= 0xdfff) fail('正文不是有效的 Unicode 文本')
		const bytes = encoder.encode(item.markdown)
		if (!Number.isInteger(item.size) || item.size !== bytes.length || item.size > MAX_MARKDOWN_SIZE || !Number.isInteger(item.sourceSize) || item.sourceSize < item.size || item.sourceSize > MAX_MARKDOWN_SIZE) fail('文件大小不符合 512 KB 限制')
		total += bytes.length
		if (total > MAX_TOTAL_SIZE) fail('Markdown 正文合计不能超过 4 MB')
		if (typeof item.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(item.sha256) || await sha256AttachmentBytes(bytes) !== item.sha256) fail('SHA-256 校验不一致')
		checkAbort(signal)
		if (hashes.has(item.sha256)) duplicates.set(path, hashes.get(item.sha256))
		else hashes.set(item.sha256, path)
		paths.set(path, item)
	}
	const receipts = new Set()
	let rejected = 0
	for (const result of pack.results) {
		fields(result, ['relativePath', 'status', 'code', 'message', 'duplicateOf'], ['relativePath', 'status'])
		const path = relativePath(result.relativePath)
		if (receipts.has(path) || !['ready', 'rejected'].includes(result.status)) fail('处理结果状态或路径重复')
		if ((result.message !== undefined && !validString(result.message, 300)) || (result.code !== undefined && (!validString(result.code, 64) || !/^[a-z-]+$/.test(result.code)))) fail('处理结果文案无效')
		if (result.status === 'ready') {
			if (!paths.has(path) || result.code || (result.duplicateOf || '') !== (duplicates.get(path) || '')) fail('处理结果与文件或重复记录不一致')
		} else {
			if (paths.has(path) || !result.code || result.duplicateOf) fail('被拒绝的文件不能同时包含正文')
			rejected++
		}
		receipts.add(path)
	}
	fields(pack.summary, ['scanned', 'ready', 'rejected', 'duplicates'])
	const expected = { scanned: pack.results.length, ready: pack.files.length, rejected, duplicates: duplicates.size }
	if (Object.keys(expected).some(key => pack.summary[key] !== expected[key]) || pack.results.length !== pack.files.length + rejected) fail('处理结果统计不一致')
	for (const path of paths.keys()) if (!receipts.has(path)) fail('缺少文件处理结果')
	checkAbort(signal)
	// Only these new File objects enter the existing import pipeline; package metadata cannot set identity or permissions.
	return {
		files: pack.files.map(item => Object.assign(new File([item.markdown], item.filename, { type: 'text/markdown;charset=utf-8' }), { relativePath: item.relativePath })),
		results: pack.results, summary: expected
	}
}

export async function readMarkdownImportPackage(file, { signal } = {}) {
	checkAbort(signal)
	if (!file || !Number.isInteger(file.size) || file.size < 1 || file.size > MAX_IMPORT_PACKAGE_SIZE) fail('JSON 总大小必须在 1 B–8 MB 之间')
	const bytes = new Uint8Array(await file.arrayBuffer())
	checkAbort(signal)
	if (bytes.length !== file.size || bytes.length > MAX_IMPORT_PACKAGE_SIZE) fail('实际包大小与文件不一致')
	let text
	try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch { fail('仅支持 UTF-8 JSON') }
	return parseMarkdownImportPackage(text, { signal })
}
