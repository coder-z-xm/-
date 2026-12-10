/** Shared transport normalization only; Markdown and card syntax stay in the existing parser. */
export function normalizeMarkdownText(text) {
	return String(text ?? '').replace(/^\uFEFF+/, '').replace(/\r\n?/g, '\n')
}
