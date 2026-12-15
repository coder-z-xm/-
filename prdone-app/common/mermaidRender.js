/**
 * PRdone · Mermaid 渲染与导出（仅 H5 浏览器环境）
 *
 * - 本地静态资源加载 Mermaid（不依赖外网 CDN）；
 * - 用知序的 CSS 变量生成 Mermaid 主题，跟随深浅色与四套皮肤；
 * - SVG → PNG：优先关闭 htmlLabels，让标签全部是 SVG text，保证 Canvas 可导出；
 * - 提供 Blob 下载与剪贴板辅助函数。
 */

const MERMAID_SOURCES = [
	'prdone-app/static/mermaid.min.js',
	'/prdone-app/static/mermaid.min.js',
	'static/mermaid.min.js',
	'/static/mermaid.min.js'
]

const FONT_STACK = '"Sohne", "JetBrains Sans", "Inter", "PingFang SC", "Segoe UI", "Microsoft YaHei", sans-serif'

let loadingPromise = null
let renderCounter = 0

/** 按候选路径依次加载本地 Mermaid 脚本，返回 globalThis.mermaid。 */
export function loadMermaid() {
	if (typeof window === 'undefined' || typeof document === 'undefined') {
		return Promise.reject(new Error('当前环境不支持 Mermaid 渲染'))
	}
	if (window.mermaid) return Promise.resolve(window.mermaid)
	if (loadingPromise) return loadingPromise

	loadingPromise = new Promise((resolve, reject) => {
		const tryNext = index => {
			if (index >= MERMAID_SOURCES.length) {
				loadingPromise = null
				reject(new Error('未能加载本地 Mermaid 资源（prdone-app/static/mermaid.min.js）'))
				return
			}
			const script = document.createElement('script')
			script.src = MERMAID_SOURCES[index]
			script.async = true
			script.dataset.prdoneMermaid = '1'
			script.onload = () => {
				if (window.mermaid) resolve(window.mermaid)
				else {
					script.remove()
					tryNext(index + 1)
				}
			}
			script.onerror = () => {
				script.remove()
				tryNext(index + 1)
			}
			document.head.appendChild(script)
		}
		tryNext(0)
	})

	return loadingPromise
}

/** 从当前页面 / 元素读取知序设计变量，映射为 Mermaid base 主题。 */
export function readMermaidTheme(element) {
	const fallback = {
		dark: false,
		paper: '#f7f7f5',
		card: '#fdfdfc',
		ink: '#19191c',
		muted: '#6e6e75',
		blue: '#6b57ff',
		tintTop: '#efecff',
		tintBottom: '#e6f2ff'
	}
	if (typeof document === 'undefined' || typeof getComputedStyle !== 'function') return fallback

	const target = element || document.documentElement
	const style = getComputedStyle(target)
	const pick = (name, backup) => (style.getPropertyValue(name) || '').trim() || backup
	const dark =
		Boolean(target && target.classList && target.classList.contains('theme-dark')) ||
		Boolean(document.documentElement && document.documentElement.classList.contains('theme-dark'))
	const light = !dark

	return {
		dark,
		paper: pick('--paper', dark ? '#120e18' : '#f7f7f5'),
		card: pick('--card', dark ? '#1a1322' : '#fdfdfc'),
		ink: pick('--ink', dark ? '#f5f1f8' : '#19191c'),
		muted: pick('--muted', dark ? '#a994b8' : '#6e6e75'),
		blue: pick('--blue', dark ? '#e0709f' : '#6b57ff'),
		tintTop: pick('--tint-top', dark ? '#321a3e' : '#efecff'),
		tintBottom: pick('--tint-bottom', dark ? '#3b0a2a' : '#e6f2ff'),
		blueWash: pick('--blue-wash', dark ? 'rgba(163, 27, 82, 0.16)' : '#efecff'),
		line: pick('--line-strong', dark ? 'rgba(255,255,255,0.18)' : 'rgba(25,25,28,0.18)'),
		light
	}
}

export function buildMermaidVariables(colors) {
	const base = colors || readMermaidTheme()
	return {
		darkMode: Boolean(base.dark),
		background: base.paper,
		fontFamily: FONT_STACK,
		primaryColor: base.tintTop,
		primaryTextColor: base.ink,
		primaryBorderColor: base.blue,
		secondaryColor: base.tintBottom,
		secondaryTextColor: base.ink,
		secondaryBorderColor: base.blue,
		tertiaryColor: base.card,
		tertiaryTextColor: base.ink,
		tertiaryBorderColor: base.line,
		mainBkg: base.tintTop,
		nodeBorder: base.blue,
		nodeTextColor: base.ink,
		lineColor: base.muted,
		textColor: base.ink,
		clusterBkg: base.card,
		clusterBorder: base.blue,
		titleColor: base.ink,
		edgeLabelBackground: base.paper,
		labelBoxBkgColor: base.tintTop,
		labelBoxBorderColor: base.blue,
		labelTextColor: base.ink,
		loopTextColor: base.ink,
		noteBkgColor: base.tintBottom,
		noteBorderColor: base.blue,
		noteTextColor: base.ink,
		actorBkg: base.tintTop,
		actorBorder: base.blue,
		actorTextColor: base.ink,
		signalColor: base.muted,
		signalTextColor: base.ink,
		activationBkgColor: base.tintBottom,
		activationBorderColor: base.blue
	}
}

function cleanupMermaidNodes(id) {
	if (typeof document === 'undefined') return
	for (const candidate of [id, 'd' + id]) {
		const node = document.getElementById(candidate)
		if (node) node.remove()
	}
}

export function cleanMermaidError(error) {
	const raw = String((error && error.message) || error || 'Mermaid 渲染失败')
	const lines = raw
		.replace(/\r/g, '')
		.split('\n')
		.map(line => line.trim())
		.filter(Boolean)
		.filter(line => !/^(?:Error|Syntax error in text):?$/i.test(line))
	const message = lines.slice(0, 4).join(' ').replace(/\s+/g, ' ') || 'Mermaid 渲染失败'
	return message.slice(0, 300)
}

/** 渲染 Mermaid 源码为 SVG 字符串。 */
export async function renderMermaidSvg(code, options = {}) {
	const text = String(code == null ? '' : code).trim()
	if (!text) throw new Error('请输入 Mermaid 代码')
	if (text.length > 50000) throw new Error('流程图源码过长，请拆分为小图后预览')

	const mermaid = await loadMermaid()
	const id = 'prdoneMermaid' + (renderCounter += 1)
	const colors = options.colors || readMermaidTheme(options.element)
	const variables = buildMermaidVariables(colors)

	mermaid.initialize({
		startOnLoad: false,
		securityLevel: 'strict',
		htmlLabels: false,
		theme: 'base',
		themeVariables: variables,
		fontFamily: FONT_STACK,
		flowchart: { htmlLabels: false, curve: 'basis', useMaxWidth: false },
		sequence: { useMaxWidth: false, htmlLabels: false },
		class: { useMaxWidth: false, htmlLabels: false },
		state: { useMaxWidth: false },
		er: { useMaxWidth: false },
		gantt: { useMaxWidth: false },
		journey: { useMaxWidth: false },
		pie: { useMaxWidth: false }
	})

	try {
		const result = await mermaid.render(id, text)
		if (!result || !result.svg) throw new Error('Mermaid 没有返回 SVG')
		return { svg: result.svg, id }
	} catch (error) {
		cleanupMermaidNodes(id)
		throw new Error(cleanMermaidError(error))
	}
}

/** 把 Mermaid SVG 画到 Canvas 并导出 PNG Blob。 */
export async function svgToPngBlob(svgText, options = {}) {
	if (typeof document === 'undefined' || typeof Image === 'undefined') {
		throw new Error('当前环境不支持 PNG 导出，请在浏览器中使用')
	}
	const text = String(svgText || '').trim()
	if (!text) throw new Error('没有可导出的流程图')

	const scale = Math.max(1, Math.min(4, Number(options.scale) || 2))
	const parser = new DOMParser()
	const doc = parser.parseFromString(text, 'image/svg+xml')
	const svgEl = doc.documentElement
	if (!svgEl || String(svgEl.nodeName).toLowerCase() !== 'svg') {
		throw new Error('流程图 SVG 无效')
	}

	const viewBox = String(svgEl.getAttribute('viewBox') || '')
		.trim()
		.split(/[\s,]+/)
		.map(Number)
	let width = Number(svgEl.getAttribute('width')) || 0
	let height = Number(svgEl.getAttribute('height')) || 0
	if (viewBox.length === 4 && viewBox.every(value => Number.isFinite(value))) {
		if (viewBox[2] > 0) width = viewBox[2]
		if (viewBox[3] > 0) height = viewBox[3]
	}
	if (!width || !height) throw new Error('无法读取流程图尺寸')

	const maxDimension = Number(options.maxDimension) || 8192
	const effectiveScale = Math.min(scale, maxDimension / Math.max(width, height))
	const outWidth = Math.max(1, Math.round(width * effectiveScale))
	const outHeight = Math.max(1, Math.round(height * effectiveScale))

	svgEl.setAttribute('width', String(width))
	svgEl.setAttribute('height', String(height))
	if (svgEl.style) {
		svgEl.style.maxWidth = 'none'
		svgEl.style.width = width + 'px'
		svgEl.style.height = height + 'px'
	}

	const serialized = new XMLSerializer().serializeToString(svgEl)
	const svgBlob = new Blob([serialized], { type: 'image/svg+xml;charset=utf-8' })
	const url = URL.createObjectURL(svgBlob)

	try {
		const image = new Image()
		await new Promise((resolve, reject) => {
			image.onload = () => resolve()
			image.onerror = () => reject(new Error('流程图渲染为图片失败'))
			image.src = url
		})

		const canvas = document.createElement('canvas')
		canvas.width = outWidth
		canvas.height = outHeight
		const context = canvas.getContext('2d')
		if (!context) throw new Error('当前浏览器不支持 Canvas')

		if (options.background) {
			context.fillStyle = options.background
			context.fillRect(0, 0, outWidth, outHeight)
		}
		context.drawImage(image, 0, 0, outWidth, outHeight)

		const blob = await new Promise(resolve => {
			try {
				canvas.toBlob(resolve, 'image/png')
			} catch (error) {
				resolve(null)
			}
		})
		if (!blob) throw new Error('PNG 生成失败（请确认浏览器允许 Canvas 导出）')
		return { blob, width: outWidth, height: outHeight }
	} finally {
		URL.revokeObjectURL(url)
	}
}

/** 浏览器下载 Blob。 */
export function downloadBlob(blob, filename) {
	if (typeof document === 'undefined') throw new Error('当前环境不支持下载')
	const url = URL.createObjectURL(blob)
	const anchor = document.createElement('a')
	anchor.href = url
	anchor.download = filename || 'download'
	anchor.style.display = 'none'
	document.body.appendChild(anchor)
	anchor.click()
	anchor.remove()
	setTimeout(() => URL.revokeObjectURL(url), 1500)
}

export function downloadText(text, filename) {
	downloadBlob(new Blob([String(text == null ? '' : text)], { type: 'text/plain;charset=utf-8' }), filename)
}

/** 复制文本到剪贴板，带旧浏览器回退。 */
export async function copyText(text) {
	const value = String(text == null ? '' : text)
	if (typeof document === 'undefined' && typeof uni !== 'undefined' && uni.setClipboardData) {
		return new Promise(resolve => uni.setClipboardData({ data: value, success: () => resolve(true), fail: () => resolve(false) }))
	}
	if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
		try {
			await navigator.clipboard.writeText(value)
			return true
		} catch (error) {
			// 继续尝试 execCommand
		}
	}
	if (typeof document === 'undefined') return false
	try {
		const area = document.createElement('textarea')
		area.value = value
		area.setAttribute('readonly', 'readonly')
		area.style.position = 'fixed'
		area.style.top = '-1000px'
		area.style.opacity = '0'
		document.body.appendChild(area)
		area.select()
		const ok = document.execCommand && document.execCommand('copy')
		area.remove()
		return Boolean(ok)
	} catch (error) {
		return false
	}
}
