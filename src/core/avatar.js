import { createBrowserEnv, readImageHeaderDimensions } from './imageCompression.js'

export const MAX_AVATAR_BYTES = 64 * 1024
export const MAX_AVATAR_DATA_LENGTH = 24 + Math.ceil(MAX_AVATAR_BYTES / 3) * 4
const MAX_SOURCE_BYTES = 8 * 1024 * 1024
const MAX_SOURCE_PIXELS = 16000000

export function normalizeAvatar(value) {
	return typeof value === 'string' && value.length <= MAX_AVATAR_DATA_LENGTH && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(value) ? value : ''
}

function checkCancelled(signal) {
	if (signal?.aborted) throw Object.assign(new Error('已取消选择头像'), { name: 'AbortError' })
}

/** Center-crop locally; only the small re-encoded image becomes profile data. */
export async function prepareAvatar(file, { signal, env = createBrowserEnv() } = {}) {
	checkCancelled(signal)
	if (!file || !Number.isFinite(file.size) || file.size <= 0 || file.size > MAX_SOURCE_BYTES) throw new Error('请选择 8MB 以内的 JPG 或 PNG 图片')
	const header = await readImageHeaderDimensions(file, { signal })
	checkCancelled(signal)
	if (!header || !['image/png', 'image/jpeg'].includes(header.mime)) throw new Error('头像支持 JPG 和 PNG 图片')
	if (header.width <= 0 || header.height <= 0 || header.width * header.height > MAX_SOURCE_PIXELS || Math.max(header.width, header.height) > 16384) throw new Error('图片尺寸过大，请先缩小后再选择')
	if (!env.supported()) throw new Error('当前环境暂不支持处理头像图片')
	let decoded, surface
	try {
		decoded = await env.decode(file, { signal })
		checkCancelled(signal)
		const { width, height } = decoded || {}
		if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0 || width * height > MAX_SOURCE_PIXELS || Math.max(width, height) > 16384) throw new Error('无法读取图片，或图片尺寸过大')
		const crop = Math.min(width, height)
		const edge = Math.min(256, crop)
		surface = env.createCanvas(edge, edge)
		surface.ctx.fillStyle = '#ffffff'
		surface.ctx.fillRect(0, 0, edge, edge)
		surface.ctx.drawImage(decoded.source, (width - crop) / 2, (height - crop) / 2, crop, crop, 0, 0, edge, edge)
		for (const quality of [.86, .72, .58]) {
			const blob = await env.canvasToBlob(surface.canvas, 'image/jpeg', quality, { signal })
			checkCancelled(signal)
			if (!blob || blob.type !== 'image/jpeg' || !blob.size || blob.size > MAX_AVATAR_BYTES) continue
			const data = await env.blobToDataURL(blob, { signal })
			checkCancelled(signal)
			if (normalizeAvatar(data)) return data
		}
		throw new Error('头像压缩后仍过大，请换一张图片')
	} finally {
		decoded?.release?.()
		if (surface?.canvas) surface.canvas.width = surface.canvas.height = 0
	}
}
