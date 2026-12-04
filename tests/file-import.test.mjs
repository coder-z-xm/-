import test from 'node:test'
import assert from 'node:assert/strict'
import {
	MAX_IMAGE_EDGE,
	JPEG_QUALITY_STEPS,
	MIME_BY_EXTENSION,
	computeScaledDimensions,
	resolveBudgetBytes,
	shouldAttemptImageDecode,
	chooseLadderResult,
	decideAdoption,
	compressImageFile,
	createBrowserEnv
} from '../src/core/imageCompression.js'
import {
	ACCEPTED_EXTENSIONS,
	ACCEPT_ATTR,
	MAX_FILE_SIZE,
	MAX_TOTAL_SIZE,
	MAX_MARKDOWN_SIZE,
	MAX_SOURCE_DECODE_SIZE,
	getFileExtension,
	formatFileSize,
	validateFile,
	buildAttachment,
	prepareFileForImport
} from '../src/core/fileImport.js'

// ---------- 测试替身 ----------

const fileLike = ({ name = 'photo.png', type = 'image/png', size = 1000 } = {}) => ({ name, type, size })

/**
 * 压缩环境替身：记录 close/revoke/canvas/draw 操作，验证资源释放与绘制行为。
 * encodeSizes 依次作为每次编码产物的体积。
 */
function makeFakeEnv({
	bitmap = { width: 3200, height: 1600 },
	decodeError = null,
	encodeSizes = [800000],
	failDraw = false,
	failEncode = false,
	failDataUrl = false,
	onDecoded = null
} = {}) {
	const calls = { release: 0, canvases: [], encodes: [], dataUrls: 0 }
	const env = {
		calls,
		supported: () => true,
		async decode() {
			if (decodeError) throw decodeError
			if (onDecoded) onDecoded()
			return {
				source: { fakeBitmap: true },
				width: bitmap.width,
				height: bitmap.height,
				release() {
					calls.release += 1
				}
			}
		},
		createCanvas(width, height) {
			const ops = []
			calls.canvases.push({ width, height, ops })
			return {
				canvas: { width, height },
				ctx: {
					drawImage(source, dx, dy, dw, dh) {
						if (failDraw) throw new Error('draw-failed')
						ops.push(['drawImage', source, dx, dy, dw, dh])
					},
					fillRect(...args) {
						ops.push(['fillRect', ...args])
					}
				}
			}
		},
		async canvasToBlob(canvas, mime, quality) {
			if (failEncode) throw new Error('encode-failed')
			const index = calls.encodes.length
			const size = encodeSizes[Math.min(index, encodeSizes.length - 1)]
			calls.encodes.push({ mime, quality: quality === undefined ? null : quality, size })
			return { size, type: mime }
		},
		async blobToDataURL(blob) {
			calls.dataUrls += 1
			if (failDataUrl) throw new Error('reader-failed')
			return 'data:' + blob.type + ';base64,QUJD'
		}
	}
	return env
}

function makeUrlMock() {
	const created = []
	const revoked = []
	let counter = 0
	return {
		created,
		revoked,
		URL: {
			createObjectURL() {
				const url = 'blob:mock-' + ++counter
				created.push(url)
				return url
			},
			revokeObjectURL(url) {
				revoked.push(url)
			}
		}
	}
}

class FakeImage {
	set src(value) {
		this._src = value
		queueMicrotask(() => {
			this.naturalWidth = 640
			this.naturalHeight = 480
			if (this.onload) this.onload()
		})
	}
	get src() {
		return this._src
	}
}

class FailingImage {
	set src() {
		queueMicrotask(() => {
			if (this.onerror) this.onerror()
		})
	}
}

class FakeFileReader {
	readAsDataURL(blob) {
		queueMicrotask(() => {
			this.result = 'data:' + ((blob && blob.type) || '') + ';base64,QUJD'
			if (this.onload) this.onload()
		})
	}
}

const fullBrowserHooks = urlMock => ({
	document: {
		createElement() {
			return { getContext: () => ({}), toBlob: () => {} }
		}
	},
	URL: urlMock.URL,
	Image: FakeImage,
	FileReader: FakeFileReader,
	createImageBitmap: null
})

// ---------- 纯尺寸决策 ----------

test('computeScaledDimensions: longest edge limited to 1600, aspect kept, never upscales', () => {
	assert.deepEqual(computeScaledDimensions(3200, 1600), { width: 1600, height: 800, scaled: true, scale: 0.5 })
	assert.deepEqual(computeScaledDimensions(1000, 3000), { width: 533, height: 1600, scaled: true, scale: 1600 / 3000 })
	assert.deepEqual(computeScaledDimensions(800, 600), { width: 800, height: 600, scaled: false, scale: 1 })
	assert.equal(computeScaledDimensions(0, 100), null)
	assert.equal(computeScaledDimensions(100, 0), null)

	// 极端比例不产生 0 尺寸
	const extreme = computeScaledDimensions(20000, 2)
	assert.equal(extreme.width, 1600)
	assert.equal(extreme.height, 1)

	// 自定义上限
	assert.equal(computeScaledDimensions(1000, 500, 500).width, 500)
	assert.equal(MAX_IMAGE_EDGE, 1600)
})

// ---------- 纯预算决策 ----------

test('resolveBudgetBytes: min(single limit, total remaining), floored at 0', () => {
	const budget = existing => resolveBudgetBytes({ existingTotal: existing, maxSingle: MAX_FILE_SIZE, maxTotal: MAX_TOTAL_SIZE })
	assert.equal(budget(0), MAX_FILE_SIZE)
	assert.equal(budget(3 * 1024 * 1024), 1024 * 1024)
	assert.equal(budget(4 * 1024 * 1024), 0)
	assert.equal(budget(9 * 1024 * 1024), 0)
})

test('shouldAttemptImageDecode: only supported images within decode guard', () => {
	assert.equal(shouldAttemptImageDecode('png', 1024, MAX_SOURCE_DECODE_SIZE), true)
	assert.equal(shouldAttemptImageDecode('JPG', 1024, MAX_SOURCE_DECODE_SIZE), true)
	assert.equal(shouldAttemptImageDecode('jpeg', 1024, MAX_SOURCE_DECODE_SIZE), true)
	assert.equal(shouldAttemptImageDecode('gif', 1024, MAX_SOURCE_DECODE_SIZE), false)
	assert.equal(shouldAttemptImageDecode('png', 0, MAX_SOURCE_DECODE_SIZE), false)
	assert.equal(shouldAttemptImageDecode('png', MAX_SOURCE_DECODE_SIZE, MAX_SOURCE_DECODE_SIZE), true)
	assert.equal(shouldAttemptImageDecode('png', MAX_SOURCE_DECODE_SIZE + 1, MAX_SOURCE_DECODE_SIZE), false)
})

// ---------- 纯质量决策 ----------

test('chooseLadderResult: first acceptable quality wins, otherwise smallest output', () => {
	const mb = 1024 * 1024
	const results = [
		{ quality: 0.85, size: 1.5 * mb },
		{ quality: 0.72, size: 0.9 * mb },
		{ quality: 0.6, size: 0.8 * mb }
	]
	assert.equal(chooseLadderResult(results, mb).quality, 0.72)
	assert.equal(chooseLadderResult(results, 10 * mb).quality, 0.85)
	// 全部超预算 → 最小的一档
	assert.equal(chooseLadderResult(results, 0.5 * mb).quality, 0.6)
	assert.equal(chooseLadderResult([], mb), null)
	assert.equal(chooseLadderResult([{ quality: 0.5, size: 0 }], mb), null)
	assert.equal(JPEG_QUALITY_STEPS[0], 0.85)
})

test('decideAdoption: adopt only when smaller and within budget', () => {
	const decision = (original, output, budget) => decideAdoption({ originalSize: original, outputSize: output, budget })
	assert.equal(decision(3000, 800, 2000), 'adopt')
	assert.equal(decision(800, 800, 2000), 'keep-original')
	assert.equal(decision(800, 1000, 2000), 'keep-original')
	assert.equal(decision(3000, 2500, 2000), 'reject')
	assert.equal(decision(1000, 0, 2000), 'reject')
})

// ---------- 限额不放宽（契约保护） ----------

test('file limits stay at 2MB single / 4MB total / 512KB markdown', () => {
	assert.deepEqual(ACCEPTED_EXTENSIONS, ['pdf', 'md', 'png', 'jpg', 'jpeg'])
	assert.equal(ACCEPT_ATTR, '.pdf,.md,.png,.jpg,.jpeg')
	assert.equal(MAX_FILE_SIZE, 2 * 1024 * 1024)
	assert.equal(MAX_TOTAL_SIZE, 4 * 1024 * 1024)
	assert.equal(MAX_MARKDOWN_SIZE, 512 * 1024)
})

test('validateFile keeps original messages and thresholds', () => {
	assert.equal(validateFile(null).ok, false)
	assert.equal(validateFile(fileLike({ name: 'a.gif', size: 10 })).error, '仅支持 PDF / MD / PNG / JPG 格式')
	assert.equal(
		validateFile(fileLike({ name: 'a.md', size: MAX_MARKDOWN_SIZE + 1 })).error,
		`Markdown 正文不能超过 ${formatFileSize(MAX_MARKDOWN_SIZE)}`
	)
	assert.equal(
		validateFile(fileLike({ name: 'a.png', size: MAX_FILE_SIZE + 1 })).error,
		`单个文件不能超过 ${formatFileSize(MAX_FILE_SIZE)}`
	)
	assert.equal(
		validateFile(fileLike({ name: 'a.png', size: 1024 * 1024 }), 3.2 * 1024 * 1024).error,
		`附件合计不能超过 ${formatFileSize(MAX_TOTAL_SIZE)}`
	)
	const ok = validateFile(fileLike({ name: 'a.png', size: 1024 }))
	assert.equal(ok.ok, true)
	assert.equal(ok.kind, 'image')
})

// ---------- 压缩流程：成功与透明保持 ----------

test('compressImageFile PNG: scaled to 1600px, alpha untouched (no fill), source released once', async () => {
	const env = makeFakeEnv({ encodeSizes: [800000] })
	const result = await compressImageFile(fileLike({ size: 3000000 }), { env, budget: MAX_FILE_SIZE, mime: 'image/png' })

	assert.equal(result.applied, true)
	assert.equal(result.reason, 'applied')
	assert.equal(result.mime, 'image/png')
	assert.equal(result.width, 1600)
	assert.equal(result.height, 800)
	assert.equal(result.scaled, true)
	assert.equal(result.size, 800000)
	assert.equal(result.quality, null)
	assert.ok(result.dataUrl.startsWith('data:image/png;base64,'))

	// 资源释放
	assert.equal(env.calls.release, 1)

	// 画布按比例缩放，drawImage 参数正确
	const canvas = env.calls.canvases[0]
	assert.equal(canvas.width, 1600)
	assert.equal(canvas.height, 800)
	const draws = canvas.ops.filter(op => op[0] === 'drawImage')
	assert.equal(draws.length, 1)
	assert.equal(draws[0][4], 1600)
	assert.equal(draws[0][5], 800)
	// 透明背景不得被铺底色：不允许任何 fillRect
	assert.equal(canvas.ops.some(op => op[0] === 'fillRect'), false)
})

test('compressImageFile: small image is not upscaled', async () => {
	const env = makeFakeEnv({ bitmap: { width: 800, height: 600 }, encodeSizes: [400] })
	const result = await compressImageFile(fileLike({ size: 500 }), { env, budget: MAX_FILE_SIZE, mime: 'image/png' })
	assert.equal(result.scaled, false)
	assert.equal(result.width, 800)
	assert.equal(result.height, 600)
	assert.equal(env.calls.canvases[0].width, 800)
})

test('compressImageFile JPEG: steps down quality until within budget then stops', async () => {
	const mb = 1024 * 1024
	const env = makeFakeEnv({ encodeSizes: [1.5 * mb, 0.9 * mb] })
	const result = await compressImageFile(fileLike({ name: 'a.jpg', type: 'image/jpeg', size: 1.8 * mb }), {
		env,
		budget: mb,
		mime: 'image/jpeg'
	})

	assert.equal(result.applied, true)
	assert.equal(result.quality, 0.72)
	assert.equal(result.mime, 'image/jpeg')
	assert.equal(result.size, 0.9 * mb)
	// 0.85 超预算后停在第 2 档，不再继续降质
	assert.equal(env.calls.encodes.length, 2)
	assert.equal(env.calls.encodes[0].quality, 0.85)
	assert.equal(env.calls.encodes[1].quality, 0.72)
	assert.equal(env.calls.release, 1)
})

test('compressImageFile JPEG: ladder is bounded, never loops forever', async () => {
	const mb = 1024 * 1024
	const env = makeFakeEnv({ encodeSizes: [1.5 * mb] })
	const result = await compressImageFile(fileLike({ name: 'a.jpg', type: 'image/jpeg', size: 1.8 * mb }), {
		env,
		budget: mb,
		mime: 'image/jpeg'
	})

	assert.equal(result.applied, false)
	assert.equal(result.reason, 'still-too-big')
	assert.equal(env.calls.encodes.length, JPEG_QUALITY_STEPS.length)
	assert.equal(env.calls.release, 1)
})

test('compressImageFile: output not smaller than original is rejected', async () => {
	const env = makeFakeEnv({ encodeSizes: [2000] })
	const result = await compressImageFile(fileLike({ size: 1000 }), { env, budget: 5000, mime: 'image/png' })

	assert.equal(result.applied, false)
	assert.equal(result.reason, 'not-smaller')
	// 未采用的输出不应转成 dataUrl 浪费内存
	assert.equal(env.calls.dataUrls, 0)
	assert.equal(env.calls.release, 1)
})

// ---------- 压缩流程：失败 / 取消 / 护栏 ----------

test('compressImageFile: decode failure falls back gracefully without throwing', async () => {
	const env = makeFakeEnv({ decodeError: new Error('bad image') })
	const result = await compressImageFile(fileLike({ size: 1000 }), { env, budget: 1000, mime: 'image/png' })

	assert.equal(result.applied, false)
	assert.equal(result.reason, 'decode-failed')
})

test('compressImageFile: draw/encode failures still release the decoded source', async () => {
	const drawEnv = makeFakeEnv({ failDraw: true })
	const drawResult = await compressImageFile(fileLike({ size: 1000 }), { env: drawEnv, budget: 1000, mime: 'image/png' })
	assert.equal(drawResult.reason, 'encode-failed')
	assert.equal(drawEnv.calls.release, 1)

	const encodeEnv = makeFakeEnv({ failEncode: true })
	const encodeResult = await compressImageFile(fileLike({ size: 1000 }), { env: encodeEnv, budget: 1000, mime: 'image/png' })
	assert.equal(encodeResult.reason, 'encode-failed')
	assert.equal(encodeEnv.calls.release, 1)
})

test('compressImageFile: cancel before start and cancel mid-flight both release resources', async () => {
	const before = makeFakeEnv()
	const beforeResult = await compressImageFile(fileLike({ size: 1000 }), {
		env: before,
		budget: 1000,
		mime: 'image/png',
		signal: { aborted: true }
	})
	assert.equal(beforeResult.reason, 'cancelled')
	assert.equal(before.calls.encodes.length, 0)
	assert.equal(before.calls.release, 0)

	const signal = { aborted: false }
	const mid = makeFakeEnv({ onDecoded: () => (signal.aborted = true) })
	const midResult = await compressImageFile(fileLike({ size: 1000 }), {
		env: mid,
		budget: 1000,
		mime: 'image/png',
		signal
	})
	assert.equal(midResult.reason, 'cancelled')
	assert.equal(mid.calls.encodes.length, 0)
	assert.equal(mid.calls.release, 1)
})

test('compressImageFile: decompression-bomb guard rejects huge pixel counts', async () => {
	const env = makeFakeEnv({ bitmap: { width: 8100, height: 6000 } })
	const result = await compressImageFile(fileLike({ size: 1000 }), { env, budget: 1000, mime: 'image/png' })

	assert.equal(result.reason, 'too-many-pixels')
	assert.equal(env.calls.canvases.length, 0)
	assert.equal(env.calls.release, 1)
})

test('compressImageFile: missing browser APIs degrade to no-support', async () => {
	const result = await compressImageFile(fileLike({ size: 1000 }), { budget: 1000, mime: 'image/png' })
	assert.equal(result.applied, false)
	assert.equal(result.reason, 'no-support')
})

// ---------- createBrowserEnv：真实实现的资源释放（注入浏览器替身） ----------

test('createBrowserEnv bitmap path: tries EXIF-aware decode, falls back, close() on release', async () => {
	const calls = []
	let closeCalls = 0
	const env = createBrowserEnv({
		createImageBitmap: async (blob, options) => {
			calls.push(options ? 'with-options' : 'plain')
			if (options) throw new Error('option unsupported')
			return {
				width: 2000,
				height: 1000,
				close() {
					closeCalls += 1
				}
			}
		}
	})

	const decoded = await env.decode({ type: 'image/png' })
	assert.deepEqual(calls, ['with-options', 'plain'])
	assert.equal(decoded.width, 2000)
	decoded.release()
	assert.equal(closeCalls, 1)
})

test('createBrowserEnv image path: object URL created then revoked on success', async () => {
	const urlMock = makeUrlMock()
	const env = createBrowserEnv({ ...fullBrowserHooks(urlMock) })

	const decoded = await env.decode({ type: 'image/png' })
	assert.equal(urlMock.created.length, 1)
	assert.equal(decoded.width, 640)
	assert.equal(decoded.height, 480)

	decoded.release()
	assert.deepEqual(urlMock.revoked, urlMock.created)
})

test('createBrowserEnv image path: object URL revoked even when decode fails', async () => {
	const urlMock = makeUrlMock()
	const env = createBrowserEnv({ ...fullBrowserHooks(urlMock), Image: FailingImage })

	await assert.rejects(env.decode({ type: 'image/png' }), /image-decode-failed/)
	assert.equal(urlMock.created.length, 1)
	assert.deepEqual(urlMock.revoked, urlMock.created)
})

test('createBrowserEnv: blobToDataURL uses injected FileReader', async () => {
	const urlMock = makeUrlMock()
	const env = createBrowserEnv({ ...fullBrowserHooks(urlMock) })
	const dataUrl = await env.blobToDataURL({ type: 'image/jpeg' })
	assert.equal(dataUrl, 'data:image/jpeg;base64,QUJD')
})

test('createBrowserEnv supported(): true with full stubs, false in SSR/private-like env', () => {
	const urlMock = makeUrlMock()
	assert.equal(createBrowserEnv({ ...fullBrowserHooks(urlMock) }).supported(), true)
	// 缺 FileReader（部分隐私模式）→ 不支持
	assert.equal(createBrowserEnv({ ...fullBrowserHooks(urlMock), FileReader: null }).supported(), false)
	// 缺 canvas 2d（旧内核）→ 不支持
	assert.equal(
		createBrowserEnv({
			...fullBrowserHooks(urlMock),
			document: { createElement: () => ({ getContext: () => null, toBlob: () => {} }) }
		}).supported(),
		false
	)
	// Node / SSR 没有 document → 不支持
	assert.equal(createBrowserEnv().supported(), false)
})

// ---------- buildAttachment / prepareFileForImport ----------

test('buildAttachment: honest upload descriptor, image meta only for images', () => {
	const image = buildAttachment({
		name: 'a.png',
		type: 'image/png',
		size: 800,
		kind: 'image',
		dataUrl: 'data:image/png;base64,AAA',
		width: 1600,
		height: 800,
		compressed: true,
		originalSize: 3000,
		quality: 0.85
	})
	assert.equal(image.upload.status, 'local')
	assert.equal(image.upload.provider, null)
	assert.equal(image.upload.objectKey, null)
	assert.equal(image.upload.remoteId, null)
	assert.equal(image.upload.uploadedAt, null)
	assert.equal(image.compressed, true)
	assert.equal(image.originalSize, 3000)
	assert.equal(image.quality, 0.85)
	assert.ok(image.id.startsWith('file_'))

	const pdf = buildAttachment({ name: 'a.pdf', size: 10, kind: 'pdf', dataUrl: 'data:application/pdf;base64,AAA' })
	assert.equal(pdf.compressed, undefined)
	assert.equal(pdf.width, undefined)
	assert.equal(pdf.upload.status, 'local')
})

test('prepareFileForImport: image compressed and validated after compression', async () => {
	const env = makeFakeEnv({ encodeSizes: [800000] })
	const result = await prepareFileForImport(fileLike({ size: 3000000 }), 0, { env })

	assert.equal(result.ok, true)
	assert.equal(result.kind, 'image')
	assert.equal(result.compression.applied, true)
	assert.equal(result.attachment.size, 800000)
	assert.equal(result.attachment.compressed, true)
	assert.equal(result.attachment.originalSize, 3000000)
	assert.equal(result.attachment.width, 1600)
	assert.equal(result.attachment.height, 800)
	assert.equal(result.attachment.kind, 'image')
	assert.equal(result.attachment.upload.status, 'local')
	assert.ok(result.attachment.dataUrl.startsWith('data:image/png;base64,'))
})

test('prepareFileForImport: oversized PNG without compression support is rejected, limit NOT expanded', async () => {
	// 默认环境（Node / 隐私模式）→ 不支持压缩 → 原文件校验 → 原有文案
	const result = await prepareFileForImport(fileLike({ size: 3 * 1024 * 1024 }), 0)
	assert.equal(result.ok, false)
	assert.equal(result.reason, 'too-large')
	assert.equal(result.error, `单个文件不能超过 ${formatFileSize(MAX_FILE_SIZE)}`)
})

test('prepareFileForImport: total budget exhausted forces compression below remaining budget', async () => {
	const mb = 1024 * 1024
	// 已占 3MB → 预算 1MB；压缩到 800KB 应被采用
	const fitEnv = makeFakeEnv({ encodeSizes: [800000] })
	const fit = await prepareFileForImport(fileLike({ size: 2 * mb }), 3 * mb, { env: fitEnv })
	assert.equal(fit.ok, true)
	assert.equal(fit.attachment.size, 800000)

	// 已占 3.5MB → 预算 0.5MB；压缩不到 → 退回原文件校验 → 合计超限
	const tightEnv = makeFakeEnv({ encodeSizes: [800000] })
	const tight = await prepareFileForImport(fileLike({ size: 2 * mb }), 3.5 * mb, { env: tightEnv })
	assert.equal(tight.ok, false)
	assert.equal(tight.reason, 'total-exceeded')
	assert.equal(tight.error, `附件合计不能超过 ${formatFileSize(MAX_TOTAL_SIZE)}`)
})

test('prepareFileForImport: smaller-but-not-smaller output falls back to original file', async () => {
	const env = makeFakeEnv({ encodeSizes: [800] })
	const readDataUrlCalls = []
	const result = await prepareFileForImport(fileLike({ size: 500 }), 0, {
		env,
		readFileAsDataURL: async file => {
			readDataUrlCalls.push(file.name)
			return 'data:image/png;base64,AAA'
		}
	})

	assert.equal(result.ok, true)
	assert.equal(result.compression.applied, false)
	assert.equal(result.compression.reason, 'not-smaller')
	assert.equal(result.attachment.size, 500)
	assert.equal(result.attachment.compressed, false)
	assert.equal(result.attachment.dataUrl, 'data:image/png;base64,AAA')
	assert.deepEqual(readDataUrlCalls, ['photo.png'])
})

test('prepareFileForImport: unsupported format, empty call and cancelled signal', async () => {
	const none = await prepareFileForImport(null)
	assert.equal(none.ok, false)
	assert.equal(none.reason, 'empty')

	const gif = await prepareFileForImport(fileLike({ name: 'a.gif', size: 10 }))
	assert.equal(gif.ok, false)
	assert.equal(gif.reason, 'unsupported')
	assert.equal(gif.error, '仅支持 PDF / MD / PNG / JPG 格式')

	const cancelled = await prepareFileForImport(fileLike({ size: 10 }), 0, { signal: { aborted: true } })
	assert.equal(cancelled.ok, false)
	assert.equal(cancelled.reason, 'cancelled')
})

test('prepareFileForImport: markdown returns text plus isEmpty flag', async () => {
	const good = await prepareFileForImport(fileLike({ name: 'a.md', size: 10 }), 0, {
		readFileAsText: async () => '# hello'
	})
	assert.equal(good.ok, true)
	assert.equal(good.kind, 'markdown')
	assert.equal(good.text, '# hello')
	assert.equal(good.isEmpty, false)

	const empty = await prepareFileForImport(fileLike({ name: 'a.md', size: 10 }), 0, {
		readFileAsText: async () => '   '
	})
	assert.equal(empty.ok, true)
	assert.equal(empty.isEmpty, true)

	const tooLarge = await prepareFileForImport(fileLike({ name: 'a.md', size: MAX_MARKDOWN_SIZE + 1 }), 0)
	assert.equal(tooLarge.ok, false)
	assert.equal(tooLarge.reason, 'md-too-large')
})

test('prepareFileForImport: pdf keeps original validation and attachment shape', async () => {
	const ok = await prepareFileForImport(fileLike({ name: 'a.pdf', size: 1000 }), 0, {
		readFileAsDataURL: async () => 'data:application/pdf;base64,AAA'
	})
	assert.equal(ok.ok, true)
	assert.equal(ok.kind, 'pdf')
	assert.equal(ok.attachment.kind, 'pdf')
	assert.equal(ok.attachment.upload.status, 'local')
	assert.equal(ok.compression, null)

	const tooLarge = await prepareFileForImport(fileLike({ name: 'a.pdf', size: MAX_FILE_SIZE + 1 }), 0)
	assert.equal(tooLarge.ok, false)
	assert.equal(tooLarge.reason, 'too-large')
})

test('extension mapping stays in sync between modules', () => {
	for (const extension of ['png', 'jpg', 'jpeg']) {
		assert.ok(MIME_BY_EXTENSION[extension])
		assert.equal(getFileExtension('photo.' + extension), extension)
	}
})
