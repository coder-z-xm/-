/**
 * 图片导入压缩（纯前端，H5 浏览器可用；无浏览器 API 时静默降级）。
 *
 * 目标：
 * - PNG/JPEG 压缩候选按原比例缩放，最长边不超过 MAX_IMAGE_EDGE(1600px)，只缩不放。
 * - JPEG 按质量阶梯逐步降低编码质量，直到体积进入预算（预算 = 单文件上限与
 *   总量余量取小，由 fileImport 传入，本模块不自带限额，不扩大 2MB/4MB 约束）。
 * - 带透明的 PNG 保持透明：绘制时不铺任何底色，输出仍是 image/png。
 * - 只有当输出比原文件更小且不超过预算时才采用，否则沿用原文件。
 *
 * 安全与资源：
 * - 所有浏览器 API 惰性探测，缺失（SSR / 隐私模式 / 旧内核）→ supported()=false，
 *   调用方拿到 { applied:false, reason:'no-support' } 后走原文件校验兜底。
 * - 解码源（ImageBitmap / img + ObjectURL）用完即在 finally 中释放；
 *   ObjectURL 一律 revoke，不依赖 GC。
 * - 质量阶梯是有限循环（固定步数），每步 await 让出主线程，绝不阻塞死循环。
 * - options.signal（任何带 aborted 的对象）可在每个异步边界取消。
 *
 * 本模块不做任何云存储操作；附件的 upload 描述字段由 fileImport.buildAttachment 统一给出。
 */

/** 最长边上限：解码后按比例缩到这条边以内 */
export const MAX_IMAGE_EDGE = 1600

/** JPEG 质量阶梯：从高到低逐档尝试，进入预算即停 */
export const JPEG_QUALITY_STEPS = [0.85, 0.72, 0.6, 0.5, 0.4]

/** PNG/JPEG 头部预检与解码后的二次像素护栏；超限不能回退为原图导入。 */
export const MAX_IMAGE_PIXELS = 40000000
export const MAX_SOURCE_IMAGE_EDGE = 32768

/** 扩展名 → 输出 MIME。PNG 仍输出 PNG（保透明），JPEG 仍输出 JPEG */
export const MIME_BY_EXTENSION = {
	png: 'image/png',
	jpg: 'image/jpeg',
	jpeg: 'image/jpeg'
}

/**
 * 按比例计算缩放后尺寸。只缩不放：最长边已 ≤ maxEdge 时原样返回。
 * 纯函数，供单测直接覆盖尺寸决策。
 * @returns {{width:number,height:number,scaled:boolean,scale:number}|null}
 */
export function computeScaledDimensions(width, height, maxEdge = MAX_IMAGE_EDGE) {
	const w = Math.floor(Number(width)), h = Math.floor(Number(height))
	const edge = Math.min(MAX_IMAGE_EDGE, Math.floor(Number(maxEdge)))
	if (![w, h, edge].every(Number.isFinite) || w <= 0 || h <= 0 || edge <= 0) return null

	const longest = Math.max(w, h)
	if (longest <= edge) {
		return { width: w, height: h, scaled: false, scale: 1 }
	}

	const scale = edge / longest
	return {
		width: Math.max(1, Math.round(w * scale)),
		height: Math.max(1, Math.round(h * scale)),
		scaled: true,
		scale
	}
}

/**
 * 计算本次导入的体积预算：min(单文件上限, 总量上限 - 已占用)。
 * 纯函数；上限数值由调用方（fileImport 的 2MB/4MB 常量）传入。
 */
export function resolveBudgetBytes({ existingTotal = 0, maxSingle, maxTotal }) {
	const existing = Number(existingTotal), total = Number(maxTotal), single = Number(maxSingle)
	if (![existing, total, single].every(Number.isFinite) || total <= 0 || single <= 0) return 0
	const remaining = Math.max(0, total - Math.max(0, existing))
	return Math.min(single, remaining)
}

/**
 * 是否值得对这张图尝试解码压缩：
 * 必须是受支持的图片扩展名、体积为正、且不超过解码护栏。
 * 纯函数；护栏值由调用方传入（fileImport.MAX_SOURCE_DECODE_SIZE）。
 */
export function shouldAttemptImageDecode(extension, size, decodeLimit) {
	const ext = String(extension || '').toLowerCase()
	if (!Object.prototype.hasOwnProperty.call(MIME_BY_EXTENSION, ext)) return false

	const bytes = Number(size)
	if (!Number.isFinite(bytes) || bytes <= 0) return false

	return bytes <= (Number(decodeLimit) || 0)
}

/**
 * 从质量阶梯的实测结果里挑选最终档位：
 * 优先取第一档已进入预算的结果；全部超预算时取体积最小的一档（供“仍然超限”的判定）。
 * 纯函数，供单测覆盖质量决策。
 * @param {Array<{quality:number,size:number}>} results
 */
export function chooseLadderResult(results, budget) {
	const list = (Array.isArray(results) ? results : []).filter(
		item => item && Number.isFinite(Number(item.size)) && Number(item.size) > 0
	)
	if (!list.length) return null

	const acceptable = list.find(item => item.size <= budget)
	if (acceptable) return acceptable

	return list.reduce(
		(smallest, item) => (item.size < smallest.size ? item : smallest),
		list[0]
	)
}

/**
 * 压缩结果是否采用（纯函数）：
 * - reject：输出仍超预算，不能采用；
 * - keep-original：输出不比原文件小，压缩无收益；
 * - adopt：输出更小且在预算内。
 */
export function decideAdoption({ originalSize, outputSize, budget }) {
	const original = Number(originalSize) || 0
	const output = Number(outputSize) || 0
	if (![original, output, budget].every(Number.isFinite) || original <= 0 || output <= 0 || budget <= 0) return 'reject'
	if (output > budget) return 'reject'
	if (output >= original) return 'keep-original'
	return 'adopt'
}

function abortError() {
	const error = new Error('导入已取消')
	error.name = 'AbortError'
	return error
}

// Native bitmap decoding and toBlob cannot be stopped. Drop late outputs and,
// for bitmaps, close a result that arrives after the caller has cancelled.
function withAbort(pending, signal, releaseLate = () => {}) {
	return new Promise((resolve, reject) => {
		let settled = false
		const disposeLate = value => { try { releaseLate(value) } catch { /* Already released by the decoder. */ } }
		const cleanup = () => signal?.removeEventListener?.('abort', cancel)
		function cancel() { if (!settled) { settled = true; cleanup(); reject(abortError()) } }
		if (signal?.aborted) cancel()
		else signal?.addEventListener?.('abort', cancel, { once: true })
		Promise.resolve(pending).then(value => {
			if (settled) { disposeLate(value); return }
			if (signal?.aborted) { disposeLate(value); cancel(); return }
			settled = true; cleanup(); resolve(value)
		}, error => {
			if (settled) return
			settled = true; cleanup(); reject(signal?.aborted ? abortError() : error)
		})
	})
}

function once(action) {
	let released = false
	return () => { if (!released) { released = true; try { action() } catch { /* Best effort cleanup. */ } } }
}

/** Read only a bounded header so huge PNG/JPEG dimensions can fail before full decode. */
export async function readImageHeaderDimensions(file, { signal } = {}) {
	if (typeof file?.slice !== 'function') return null
	const slice = file.slice(0, 256 * 1024)
	if (typeof slice.arrayBuffer !== 'function') return null
	const bytes = new Uint8Array(await withAbort(slice.arrayBuffer(), signal))
	if (bytes.length >= 24 && [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value)) {
		const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
		return { width: view.getUint32(16), height: view.getUint32(20), mime: 'image/png' }
	}
	if (bytes[0] !== 255 || bytes[1] !== 216) return null
	let offset = 2
	while (offset + 3 < bytes.length) {
		if (bytes[offset++] !== 255) return null
		while (bytes[offset] === 255) offset += 1
		const marker = bytes[offset++]
		if (marker === 217 || marker === 218) return null
		if (marker === 216 || marker === 1 || marker >= 208 && marker <= 215) continue
		if (offset + 2 > bytes.length) return null
		const length = bytes[offset] * 256 + bytes[offset + 1]
		if (length < 2 || offset + length > bytes.length) return null
		if ([192, 193, 194, 195, 197, 198, 199, 201, 202, 203, 205, 206, 207].includes(marker) && length >= 7) {
			return { width: bytes[offset + 5] * 256 + bytes[offset + 6], height: bytes[offset + 3] * 256 + bytes[offset + 4], mime: 'image/jpeg' }
		}
		offset += length
	}
	return null
}

function excessiveDimensions(width, height) {
	return width > MAX_SOURCE_IMAGE_EDGE || height > MAX_SOURCE_IMAGE_EDGE || width * height > MAX_IMAGE_PIXELS
}

/**
 * 创建浏览器压缩环境。测试可通过 hooks 注入 document/Image/URL/FileReader/
 * createImageBitmap 的替身，用于验证真实实现里的资源释放行为。
 */
export function createBrowserEnv(hooks = {}) {
	const pick = name => (hooks[name] !== undefined ? hooks[name] : globalThis[name])

	const getBitmapDecoder = () => {
		const ctor = pick('createImageBitmap')
		return typeof ctor === 'function' ? ctor : null
	}
	const getImageCtor = () => {
		const ctor = pick('Image')
		return typeof ctor === 'function' ? ctor : null
	}
	const getUrlApi = () => {
		const api = pick('URL')
		return api && typeof api.createObjectURL === 'function' && typeof api.revokeObjectURL === 'function'
			? api
			: null
	}
	const getFileReaderCtor = () => {
		const ctor = pick('FileReader')
		return typeof ctor === 'function' ? ctor : null
	}

	function loadImageElement(url, signal) {
		return new Promise((resolve, reject) => {
			const ImageCtor = getImageCtor()
			if (!ImageCtor) {
				reject(new Error('no-image-constructor'))
				return
			}
			const img = new ImageCtor()
			let settled = false
			const cleanup = () => { img.onload = null; img.onerror = null; signal?.removeEventListener?.('abort', cancel) }
			const finish = (error, value) => {
				if (settled) return
				settled = true; cleanup()
				if (error) reject(error); else resolve(value)
			}
			function cancel() { finish(abortError()); try { img.src = '' } catch { /* Already detached. */ } }
			img.onload = () => finish(null, img)
			img.onerror = () => finish(new Error('image-decode-failed'))
			if (signal?.aborted) { cancel(); return }
			signal?.addEventListener?.('abort', cancel, { once: true })
			try { img.src = url } catch (error) { finish(error) }
		})
	}

	const env = {
		/** 同步探测：缺少任一关键能力即视为不支持（SSR / 隐私模式 / 旧内核） */
		supported() {
			if (!getBitmapDecoder() && !getImageCtor()) return false
			if (!getBitmapDecoder() && !getUrlApi()) return false
			if (!getFileReaderCtor()) return false

			const doc = pick('document')
			if (!doc || typeof doc.createElement !== 'function') return false

			let canvas
			try {
				canvas = doc.createElement('canvas')
				if (!canvas || typeof canvas.getContext !== 'function') return false
				if (!canvas.getContext('2d')) return false
				if (typeof canvas.toBlob !== 'function') return false
			} catch (error) {
				return false
			} finally {
				try { if (canvas) { canvas.width = 0; canvas.height = 0 } } catch { /* Unsupported surface. */ }
			}
			return true
		},

		/**
		 * 解码为一个可绘制的源。返回 { source, width, height, release() }。
		 * release() 负责 close() ImageBitmap 或 revoke() ObjectURL，调用方必须在 finally 里执行。
		 */
		async decode(blob, { signal } = {}) {
			if (signal?.aborted) throw abortError()
			const bitmapDecoder = getBitmapDecoder()
			if (bitmapDecoder) {
				let bitmap = null
				// 优先按 EXIF 方向解码；旧内核不认识该选项时退回无参调用
				try {
					bitmap = await withAbort(bitmapDecoder(blob, { imageOrientation: 'from-image' }), signal, value => value?.close?.())
				} catch (errorWithOption) {
					if (signal?.aborted || errorWithOption.name === 'AbortError') throw errorWithOption
					try {
						bitmap = await withAbort(bitmapDecoder(blob), signal, value => value?.close?.())
					} catch (errorPlain) {
						if (signal?.aborted || errorPlain.name === 'AbortError') throw errorPlain
						bitmap = null
					}
				}

				if (bitmap && bitmap.width && bitmap.height) {
					return {
						source: bitmap,
						width: bitmap.width,
						height: bitmap.height,
						release: once(() => {
							try {
								if (typeof bitmap.close === 'function') bitmap.close()
							} catch (error) {
								// close 失败只能交给 GC，不再影响导入流程
							}
						})
					}
				}
				if (bitmap) {
					try {
						if (typeof bitmap.close === 'function') bitmap.close()
					} catch (error) {
						// 同上
					}
				}
				// 解码失败时继续尝试 img + ObjectURL 兜底
			}

			const urlApi = getUrlApi()
			const ImageCtor = getImageCtor()
			if (!urlApi || !ImageCtor) {
				throw new Error('no-decoder')
			}

			const objectUrl = urlApi.createObjectURL(blob)
			const revoke = once(() => urlApi.revokeObjectURL(objectUrl))
			try {
				const img = await loadImageElement(objectUrl, signal)
				return {
					source: img,
					width: img.naturalWidth || img.width || 0,
					height: img.naturalHeight || img.height || 0,
					release: once(() => { revoke(); img.onload = null; img.onerror = null; img.src = '' })
				}
			} catch (error) {
				// 解码失败也必须释放 ObjectURL
				revoke()
				throw error
			}
		},

		createCanvas(width, height) {
			const doc = pick('document')
			if (!doc || typeof doc.createElement !== 'function') {
				throw new Error('no-canvas')
			}
			const canvas = doc.createElement('canvas')
			canvas.width = width
			canvas.height = height
			let ctx
			try { ctx = canvas.getContext('2d'); if (!ctx) throw new Error('no-2d-context') }
			catch (error) { canvas.width = 0; canvas.height = 0; throw error }
			return { canvas, ctx }
		},

		canvasToBlob(canvas, mime, quality, { signal } = {}) {
			const pending = new Promise((resolve, reject) => {
				if (!canvas || typeof canvas.toBlob !== 'function') {
					reject(new Error('encode-unsupported'))
					return
				}
				try {
					canvas.toBlob(
						blob => {
							if (blob) resolve(blob)
							else reject(new Error('encode-failed'))
						},
						mime,
						quality
					)
				} catch (error) {
					reject(error)
				}
			})
			return withAbort(pending, signal)
		},

		blobToDataURL(blob, { signal } = {}) {
			return new Promise((resolve, reject) => {
				const ReaderCtor = getFileReaderCtor()
				if (!ReaderCtor) {
					reject(new Error('no-file-reader'))
					return
				}
				try {
					const reader = new ReaderCtor()
					let settled = false
					const cleanup = () => { reader.onload = null; reader.onerror = null; reader.onabort = null; signal?.removeEventListener?.('abort', cancel) }
					const finish = (error, value) => {
						if (settled) return
						settled = true; cleanup()
						if (error) reject(error); else resolve(value)
					}
					function cancel() { finish(abortError()); try { reader.abort?.() } catch { /* Reader already finished. */ } }
					reader.onload = () => signal?.aborted ? cancel() : finish(null, String(reader.result || ''))
					reader.onerror = () => finish(reader.error || new Error('读取文件失败'))
					reader.onabort = () => finish(abortError())
					if (signal?.aborted) { cancel(); return }
					signal?.addEventListener?.('abort', cancel, { once: true })
					try { reader.readAsDataURL(blob) } catch (error) { finish(error) }
				} catch (error) {
					reject(error)
				}
			})
		}
	}

	return env
}

function releaseDecoded(decoded) {
	if (decoded && typeof decoded.release === 'function') {
		try {
			decoded.release()
		} catch (error) {
			// 释放失败不影响主流程
		}
	}
}

/**
 * 异步解码与编码一张图片，质量轮数有界；结果一律带 reason。
 *
 * @param {File|Blob} file 原始图片
 * @param {object} options
 * @param {number} options.budget 体积预算（字节），由调用方按 2MB/4MB 规则算好传入
 * @param {string} [options.mime] 输出 MIME；缺省时按 file.type 推断，否则按 PNG 处理
 * @param {string} [options.extension] 备选：用扩展名决定输出 MIME
 * @param {number} [options.maxEdge] 最长边上限，默认 1600
 * @param {number[]} [options.qualitySteps] JPEG 质量阶梯，默认 JPEG_QUALITY_STEPS
 * @param {object} [options.signal] 取消信号：带 aborted 属性的对象即可
 * @param {object} [options.env] 注入环境（测试用）；缺省用 createBrowserEnv()
 * @returns {Promise<{
 *   applied:boolean, reason:string, mime:string,
 *   originalSize:number, budget:number,
 *   size?:number, dataUrl?:string, blob?:Blob,
 *   width?:number, height?:number, scaled?:boolean, quality?:number|null
 * }>}
 */
export async function compressImageFile(file, options = {}) {
	const originalSize = Number(file && file.size) || 0
	const budget = Math.max(0, Number(options.budget) || 0)
	const maxEdge = Number.isFinite(Number(options.maxEdge)) && Number(options.maxEdge) > 0 ? Math.min(MAX_IMAGE_EDGE, Number(options.maxEdge)) : MAX_IMAGE_EDGE
	const steps = (Array.isArray(options.qualitySteps) && options.qualitySteps.length
		? options.qualitySteps
		: JPEG_QUALITY_STEPS
	)
		.slice(0, JPEG_QUALITY_STEPS.length)
		.filter(value => typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= 1)
		.sort((a, b) => b - a)

	let mime =
		options.mime ||
		(options.extension ? MIME_BY_EXTENSION[String(options.extension).toLowerCase()] : null) ||
		(file && file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png')

	const signal = options.signal || null
	const aborted = () => Boolean(signal && signal.aborted)
	let header = null
	const fail = reason => ({ applied: false, reason, mime, originalSize, budget, ...(header ? { originalWidth: header.width, originalHeight: header.height } : {}) })

	if (!file || !Number.isFinite(originalSize) || originalSize <= 0) return fail('empty-file')
	if (aborted()) return fail('cancelled')
	if (!Number.isFinite(budget) || budget <= 0) return fail('no-budget')
	if (!['image/png', 'image/jpeg'].includes(mime)) return fail('unsupported-type')
	try {
		header = await readImageHeaderDimensions(file, { signal })
		if (aborted()) return fail('cancelled')
		if (header && excessiveDimensions(header.width, header.height)) return fail('too-many-pixels')
		// An incorrectly named transparent PNG must never be flattened into JPEG.
		if (header?.mime === 'image/png') mime = 'image/png'
	} catch (error) { return fail(aborted() || error.name === 'AbortError' ? 'cancelled' : 'decode-failed') }

	const env = options.env || createBrowserEnv()
	let supported = false
	try { supported = typeof env.supported === 'function' ? env.supported() : Boolean(env) } catch { return fail('no-support') }
	if (!supported) return fail('no-support')

	let decoded = null
	try {
		decoded = await env.decode(file, { signal })
	} catch (error) {
		return fail(aborted() || error.name === 'AbortError' ? 'cancelled' : 'decode-failed')
	}

	let wrap = null
	try {
		if (aborted()) return fail('cancelled')
		if (!decoded || !Number.isFinite(decoded.width) || !Number.isFinite(decoded.height) || decoded.width <= 0 || decoded.height <= 0) return fail('decode-failed')

		if (excessiveDimensions(decoded.width, decoded.height)) {
			return fail('too-many-pixels')
		}

		const dims = computeScaledDimensions(decoded.width, decoded.height, maxEdge)
		if (!dims) return fail('decode-failed')

		try {
			wrap = env.createCanvas(dims.width, dims.height)
		} catch (error) {
			return fail('no-support')
		}

		// 不铺底色：canvas 初始是透明的，PNG 输出因此保留 alpha；
		// JPEG 源本身没有透明通道，不会出现“透明变黑”的问题。
		try {
			wrap.ctx.drawImage(decoded.source, 0, 0, dims.width, dims.height)
		} catch (error) {
			return fail('encode-failed')
		}

		if (aborted()) return fail('cancelled')

		let ladderResults = []
		if (mime === 'image/jpeg') {
			for (const quality of steps) {
				if (aborted()) return fail('cancelled')
				let blob = null
				try {
					blob = await env.canvasToBlob(wrap.canvas, mime, quality, { signal })
				} catch (error) {
					return fail(aborted() || error.name === 'AbortError' ? 'cancelled' : 'encode-failed')
				}
				if (aborted()) return fail('cancelled')
				if (!blob || blob.type !== mime) return fail('mime-mismatch')
				const size = Number(blob && blob.size) || 0
				if (!Number.isFinite(size) || size <= 0) return fail('encode-failed')
				ladderResults.push({ quality, size, blob })
				if (size <= budget) break // 已进入预算，停止降质
			}
		} else {
			// PNG：单次编码（toBlob 的 quality 参数对 PNG 无意义）
			let blob = null
			try {
				blob = await env.canvasToBlob(wrap.canvas, mime, undefined, { signal })
			} catch (error) {
				return fail(aborted() || error.name === 'AbortError' ? 'cancelled' : 'encode-failed')
			}
			if (aborted()) return fail('cancelled')
			if (!blob || blob.type !== mime) return fail('mime-mismatch')
			const size = Number(blob && blob.size) || 0
			ladderResults = [{ quality: null, size, blob }]
		}

		const chosen = chooseLadderResult(ladderResults, budget)
		if (!chosen || !chosen.blob) return fail('encode-failed')

		const decision = decideAdoption({ originalSize, outputSize: chosen.size, budget })
		const base = {
			mime,
			originalSize,
			budget,
			size: chosen.size,
			width: dims.width,
			height: dims.height,
			scaled: dims.scaled,
			quality: chosen.quality,
			originalWidth: decoded.width,
			originalHeight: decoded.height
		}

		if (decision === 'reject') {
			return { applied: false, reason: 'still-too-big', ...base }
		}
		if (decision === 'keep-original') {
			return { applied: false, reason: 'not-smaller', ...base }
		}
		if (aborted()) return fail('cancelled')

		let dataUrl = ''
		try {
			dataUrl = await env.blobToDataURL(chosen.blob, { signal })
		} catch (error) {
			return { applied: false, reason: aborted() || error.name === 'AbortError' ? 'cancelled' : 'dataurl-failed', ...base }
		}
		if (aborted()) return fail('cancelled')
		if (typeof dataUrl !== 'string' || !dataUrl.startsWith(`data:${mime};base64,`)) return { applied: false, reason: 'dataurl-failed', ...base }

		return {
			applied: true,
			reason: 'applied',
			...base,
			blob: chosen.blob,
			dataUrl
		}
	} finally {
		// 无论成功、失败还是取消，解码源都只在这里释放一次
		releaseDecoded(decoded)
		try { if (wrap?.canvas) { wrap.canvas.width = 0; wrap.canvas.height = 0 } } catch { /* Backing store already released. */ }
	}
}
