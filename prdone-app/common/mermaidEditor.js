import { highlightMermaid, tokenClass } from './mermaidHighlight.js'

// The browser owns text, selection and undo. Highlighting never rewrites input.
export function bindMermaidEditor(host, { value = '', onChange = () => {}, onFocus = () => {}, onBlur = () => {} } = {}) {
	const doc = host.ownerDocument, listeners = []
	const mirror = doc.createElement('pre'), input = doc.createElement('textarea')
	mirror.className = 'mermaid-mirror'; mirror.setAttribute('aria-hidden', 'true')
	input.className = 'mermaid-input'; input.value = String(value)
	input.setAttribute('aria-label', 'Mermaid 源码编辑'); input.setAttribute('wrap', 'off')
	input.setAttribute('spellcheck', 'false'); input.spellcheck = false
	for (const name of ['autocorrect', 'autocapitalize', 'autocomplete']) input.setAttribute(name, 'off')
	input.placeholder = '输入 Mermaid 代码，例如 flowchart TD'
	host.appendChild(mirror); host.appendChild(input)
	let composing = false, suppressComposition = false, external = input.value, disposed = false
	const listen = (name, fn) => { input.addEventListener(name, fn); listeners.push(() => input.removeEventListener(name, fn)) }
	function render() {
		const fragment = doc.createDocumentFragment(), lines = highlightMermaid(input.value)
		lines.forEach((line, index) => {
			for (const token of line.tokens) { const span = doc.createElement('span'); span.className = tokenClass(token.type); span.textContent = token.text; fragment.appendChild(span) }
			if (index < lines.length - 1) fragment.appendChild(doc.createTextNode('\n'))
		})
		fragment.appendChild(doc.createTextNode('\n')) // Native textareas retain a final empty caret line.
		mirror.replaceChildren(fragment); syncScroll()
	}
	function syncScroll() { mirror.style.transform = `translate(${-input.scrollLeft}px, ${-input.scrollTop}px)` }
	function publish() { if (disposed || composing || suppressComposition) return; external = input.value; render(); onChange(input.value) }
	function setValue(next) {
		next = String(next ?? '')
		if (disposed || next === external && next === input.value) return
		external = next
		if (composing) suppressComposition = true
		const start = input.selectionStart, end = input.selectionEnd
		input.value = next; input.setSelectionRange(Math.min(start, next.length), Math.min(end, next.length)); render()
	}
	listen('input', publish)
	listen('scroll', syncScroll)
	listen('compositionstart', () => { composing = true; host.classList.add('is-composing') })
	listen('compositionend', () => {
		composing = false; host.classList.remove('is-composing')
		if (suppressComposition) { suppressComposition = false; input.value = external; render(); return }
		publish()
	})
	listen('focus', () => { host.classList.add('is-focused'); onFocus() })
	listen('blur', () => { host.classList.remove('is-focused'); publish(); onBlur() })
	listen('keydown', event => {
		if (composing || event.isComposing || event.key !== 'Tab') return
		event.preventDefault()
		const start = input.selectionStart, end = input.selectionEnd
		if (event.shiftKey) {
			const line = input.value.lastIndexOf('\n', start - 1) + 1, spaces = /^ {1,2}/.exec(input.value.slice(line))?.[0].length || 0
			if (!spaces) return
			input.setRangeText('', line, line + spaces, 'preserve'); input.setSelectionRange(Math.max(line, start - spaces), Math.max(line, end - spaces))
		} else if (!doc.execCommand?.('insertText', false, '  ')) input.setRangeText('  ', start, end, 'end')
		publish()
	})
	render()
	return { input, setValue, destroy() { disposed = true; listeners.forEach(remove => remove()); mirror.remove(); input.remove() } }
}
