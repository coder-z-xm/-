/**
 * 目标 1 · 轻量化分享。
 *
 * 短笔记：把标题 / 正文编码进 URL 的 `d` 参数，再编码成二维码。
 * B 扫码打开 share-view 只读页，内容随二维码传入，不读本地库、不写入本机；
 * 页面本身仍需要当前 H5 地址可访问（不需要云端数据库）。
 * 长笔记：不生成二维码，改用系统分享（手机浏览器里会出现微信 / QQ）或复制全文。
 *
 * 二维码编码使用 vendored 的 qrcode-generator（MIT，Kazuhiko Arase），见 src/vendor/。
 */

import qrcode from '../vendor/qrcode.mjs'
import { normalizeFormulaCards } from './formulaCards.js'

const SHARE_VERSION = 1
const SHARE_ROUTE = '/pages/share-view/share-view'

// 超过这个字节数就不再生成二维码：模块太密，手机扫码可靠性下降
const MAX_QR_LINK_BYTES = 1600
const MAX_SHARE_TEXT = 5000

/* ---------------- UTF-8 / base64url ---------------- */

function utf8Bytes(text) {
	const bytes = []

	for (const char of String(text ?? '')) {
		const code = char.codePointAt(0)

		if (code < 0x80) {
			bytes.push(code)
		} else if (code < 0x800) {
			bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f))
		} else if (code < 0x10000) {
			bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f))
		} else {
			bytes.push(
				0xf0 | (code >> 18),
				0x80 | ((code >> 12) & 0x3f),
				0x80 | ((code >> 6) & 0x3f),
				0x80 | (code & 0x3f)
			)
		}
	}

	return bytes
}

function utf8Decode(bytes) {
	let out = ''
	let index = 0

	while (index < bytes.length) {
		const first = bytes[index++]

		if (first < 0x80) {
			out += String.fromCharCode(first)
		} else if (first < 0xe0) {
			const second = bytes[index++] || 0
			out += String.fromCharCode(((first & 0x1f) << 6) | (second & 0x3f))
		} else if (first < 0xf0) {
			const second = bytes[index++] || 0
			const third = bytes[index++] || 0
			out += String.fromCharCode(
				((first & 0x0f) << 12) | ((second & 0x3f) << 6) | (third & 0x3f)
			)
		} else {
			const second = bytes[index++] || 0
			const third = bytes[index++] || 0
			const fourth = bytes[index++] || 0
			const code =
				((first & 0x07) << 18) |
				((second & 0x3f) << 12) |
				((third & 0x3f) << 6) |
				(fourth & 0x3f)
			out += String.fromCodePoint(code)
		}
	}

	return out
}

function bytesToBase64Url(bytes) {
	let binary = ''
	for (const byte of bytes) binary += String.fromCharCode(byte)

	const base64 =
		typeof btoa === 'function'
			? btoa(binary)
			: Buffer.from(binary, 'binary').toString('base64')

	return base64.replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_')
}

function base64UrlToBytes(value) {
	const normalized = String(value || '')
		.replace(/-/g, '+')
		.replace(/_/g, '/')
	const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4)

	const binary =
		typeof atob === 'function'
			? atob(padded)
			: Buffer.from(padded, 'base64').toString('binary')

	const bytes = []
	for (let index = 0; index < binary.length; index += 1) {
		bytes.push(binary.charCodeAt(index))
	}

	return bytes
}

/* ---------------- 分享数据 ---------------- */

export function encodeNotePayload(note) {
	const data = {
		v: SHARE_VERSION,
		t: String(note?.title || ''),
		c: String(note?.content || ''),
		s: String(note?.summary || ''),
		g: String(note?.category || '未分类'),
		a: String(note?.author || '知序用户'),
		u: Number(note?.updatedAt) || 0,
		k: normalizeFormulaCards(note?.cards)
	}

	return bytesToBase64Url(utf8Bytes(JSON.stringify(data)))
}

export function decodeNotePayload(value) {
	if (typeof value !== 'string' || !value || value.length > 131072) return null

	try {
		const data = JSON.parse(utf8Decode(base64UrlToBytes(value)))
		if (!data || data.v !== SHARE_VERSION || typeof data.t !== 'string') return null

		return {
			title: data.t.slice(0, 120),
			content: String(data.c || '').slice(0, 20000),
			summary: String(data.s || '').slice(0, 500),
			category: String(data.g || '未分类').slice(0, 40),
			author: String(data.a || '知序用户').slice(0, 40),
			updatedAt: Number(data.u) || 0,
			cards: normalizeFormulaCards(data.k)
		}
	} catch (error) {
		return null
	}
}

/** 当前 H5 的根地址；HBuilderX 预览 / 部署后都会自动取当时地址 */
export function getShareBaseUrl() {
	if (typeof window === 'undefined' || !window.location) return ''

	const { origin, pathname } = window.location
	if (!origin || origin === 'null') return ''

	let path = String(pathname || '/').replace(/\/index\.html?$/i, '/')
	if (!path.endsWith('/')) path += '/'

	return origin + path
}

export function buildShareLink(note, baseUrl) {
	const base = String(baseUrl === undefined ? getShareBaseUrl() : baseUrl || '')
	if (!base) return ''

	const root = base.endsWith('/') ? base : base + '/'
	return `${root}#${SHARE_ROUTE}?d=${encodeNotePayload(note)}`
}

export function linkByteLength(link) {
	return utf8Bytes(link).length
}

/** 已公开且完成同步的笔记用 ID 分享；取消公开后服务端拒绝读取。 */
export function buildPublishedShareLink(note, baseUrl) {
	if (!note?.published || !note.synced || !(Number(note.cloudVersion) > 0) || !/^[A-Za-z0-9_-]{6,64}$/.test(String(note.id || ''))) return ''
	const base = String(baseUrl === undefined ? getShareBaseUrl() : baseUrl || '')
	if (!base) return ''
	return `${base.endsWith('/') ? base : base + '/'}#${SHARE_ROUTE}?id=${encodeURIComponent(note.id)}`
}

function hasRestrictedAudience(note) {
	return ['private','selected','excluded'].includes(note?.visibility) && (Number(note.cloudVersion)>0 || /^u_/.test(String(note.ownerId||'')))
}
export function buildRestrictedShareLink(note, baseUrl) {
	if (!hasRestrictedAudience(note) || !note.synced || !(Number(note.cloudVersion)>0) || !/^[A-Za-z0-9_-]{6,64}$/.test(String(note.id||''))) return ''
	const base=String(baseUrl===undefined?getShareBaseUrl():baseUrl||'')
	return base ? `${base.endsWith('/')?base:base+'/'}#/pages/detail/detail?id=${encodeURIComponent(note.id)}` : ''
}

/**
 * 生成二维码。
 * @returns {{ ok: true, link, svg, modules, bytes } | { ok: false, reason, link?, bytes?, message? }}
 */
export function buildQrShare(note, { baseUrl } = {}) {
	if (!note) return { ok: false, reason: 'missing-note' }

	const restricted=hasRestrictedAudience(note)
	if(restricted && (!note.synced || !(Number(note.cloudVersion)>0))) return {ok:false,reason:'not-synced'}
	const restrictedLink=restricted?buildRestrictedShareLink(note,baseUrl):''
	const publishedLink = buildPublishedShareLink(note, baseUrl)
	const link = restricted ? restrictedLink : publishedLink || buildShareLink(note, baseUrl)
	if (!link) return { ok: false, reason: 'no-origin' }

	const bytes = linkByteLength(link)

	if (bytes > MAX_QR_LINK_BYTES) {
		return { ok: false, reason: 'too-long', link, bytes, limit: MAX_QR_LINK_BYTES }
	}

	try {
		const qr = qrcode(0, 'L')
		qr.addData(link)
		qr.make()

		return {
			ok: true,
			mode: restrictedLink ? 'restricted' : publishedLink ? 'cloud' : 'snapshot',
			link,
			svg: qr.createSvgTag({ cellSize: 4, margin: 16, scalable: true }),
			modules: qr.getModuleCount(),
			bytes
		}
	} catch (error) {
		return {
			ok: false,
			reason: 'too-long',
			link,
			bytes,
			limit: MAX_QR_LINK_BYTES,
			message: error?.message || '二维码生成失败'
		}
	}
}

export function svgToDataUri(svg) {
	return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(String(svg || ''))}`
}

/** H5 把 SVG 画到 canvas 再导出 PNG；失败返回空字符串 */
export function svgToPngDataUrl(svg, size = 720) {
	if (typeof document === 'undefined' || typeof Image === 'undefined') {
		return Promise.resolve('')
	}

	return new Promise(resolve => {
		const image = new Image()

		image.onload = () => {
			try {
				const canvas = document.createElement('canvas')
				canvas.width = size
				canvas.height = size
				const context = canvas.getContext('2d')

				context.fillStyle = '#ffffff'
				context.fillRect(0, 0, size, size)
				context.drawImage(image, 0, 0, size, size)

				resolve(canvas.toDataURL('image/png'))
			} catch (error) {
				resolve('')
			}
		}

		image.onerror = () => resolve('')
		image.src = svgToDataUri(svg)
	})
}

/* ---------------- 长文系统分享 ---------------- */

export function noteShareText(note, maxChars = Infinity) {
	const title = String(note?.title || '知序笔记').trim()
	const content = String(note?.content || '').trim()
	const text = `${title}\n\n${content}`.trim()

	if (text.length <= maxChars) return text
	return `${text.slice(0, maxChars)}\n……（内容较长，已截断）`
}

/**
 * 调用系统分享。手机浏览器会弹出系统分享面板（微信 / QQ 等）。
 * 不支持时返回 { ok:false, reason:'unsupported', text }，由页面复制全文兜底。
 */
export async function systemShare(note) {
	const title = String(note?.title || '知序笔记')
	const restricted=hasRestrictedAudience(note), restrictedLink=restricted?buildRestrictedShareLink(note):''
	if(restricted&&!restrictedLink)return{ok:false,reason:'not-synced',text:''}
	const text = restricted ? restrictedLink : noteShareText(note)
	const shareText = restricted ? title : noteShareText(note, MAX_SHARE_TEXT)
	const url = restrictedLink || buildPublishedShareLink(note)

	if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
		try {
			await navigator.share({ title, text: shareText, ...(url ? { url } : {}) })
			return { ok: true, text }
		} catch (error) {
			if (error?.name === 'AbortError') return { ok: false, reason: 'cancelled', text }
		}
	}

	return { ok: false, reason: 'unsupported', text }
}

export { MAX_QR_LINK_BYTES, SHARE_VERSION, SHARE_ROUTE }
