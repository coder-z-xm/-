// Adapted from the user's local segplus/common/{auto-split,languages}.js.
// Only the functional modules are reused; no segplus page or theme is included.
import { autoSplit } from './auto-split.js'
import { langFromName, isSupportedName } from './languages.js'
export { langFromName, isSupportedName }
export const MAX_SOURCE_LENGTH = 512 * 1024
export const MAX_SOURCE_LINES = 20000

export function segmentSource(source, filename = 'source.txt') {
	const text = String(source ?? '').replace(/\r\n?/g, '\n')
	if (text.length > MAX_SOURCE_LENGTH) throw new Error('源码不能超过 512K 字符，请分批处理')
	const lines = text.split('\n')
	if (lines.length > MAX_SOURCE_LINES) throw new Error('源码不能超过 20000 行，请分批处理')
	if (!text.trim()) return { language: langFromName(filename), segments: [] }
	const raw = autoSplit(text, filename)
	if (raw.length > 300) throw new Error('分段超过 300 个，请缩小文件范围')
	// The original splitter omits blank gaps. Extend adjacent intervals so every
	// source line (including leading/trailing comments) belongs to exactly one block.
	const segments = raw.map((segment, index) => {
		const start = index === 0 ? 1 : Math.max(1, Math.min(lines.length, segment.start))
		const end = index + 1 < raw.length ? Math.max(start, raw[index + 1].start - 1) : lines.length
		return { ...segment, id: index + 1, start, end, lines: end - start + 1, code: lines.slice(start - 1, end).join('\n') }
	})
	return { language: langFromName(filename), segments }
}

export function segmentToMarkdown(segment, filename, language) {
	const code = String(segment.code || '')
	const longest = (code.match(/`+/g) || []).reduce((max, run) => Math.max(max, run.length), 2)
	const fence = '`'.repeat(longest + 1)
	const safeLanguage = /^[a-z]+$/.test(language) ? language : 'plain'
	const safeName = String(filename || 'source.txt').replace(/[\r\n]/g, ' ').slice(0, 160)
	return `来源：${safeName} · 第 ${segment.start}–${segment.end} 行\n\n${fence}${safeLanguage}\n${code}\n${fence}`
}
