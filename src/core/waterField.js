export const WATER_TRAVEL_TIME = 1800
export const WATER_LIFETIME = 3200
export const REFLECTION_LIFETIME = 1500
const TAU = Math.PI * 2
const clamp = (value, min, max) => Math.max(min, Math.min(max, value))

export function waterFront(wave, time) {
	const elapsed = Math.max(0, time - wave.time) / WATER_TRAVEL_TIME
	const progress = wave.reflected ? elapsed : Math.min(1, elapsed)
	return (wave.range || 1400) * progress
}

export function waterLifetime(wave) {
	if (!(wave.width > 0 && wave.height > 0 && wave.range > 0)) return WATER_LIFETIME
	const lastHit = Math.max(wave.x, wave.width - wave.x, wave.y, wave.height - wave.y) * WATER_TRAVEL_TIME / wave.range
	return Math.max(WATER_LIFETIME, lastHit + REFLECTION_LIFETIME)
}

export function waterStrength(wave, time, power = 1) {
	const age = time - (wave.reflected ? wave.startAt : wave.time)
	const life = wave.reflected ? REFLECTION_LIFETIME : WATER_LIFETIME
	if (age < 0 || age >= life) return 0
	return Math.pow(1 - age / life, power) * (wave.gain ?? 1)
}

// 一次边缘反射使用边界外的镜像波源。圆弧碰壁时连续向内回弹，不额外发射整圈。
export function waterSources(waves, time) {
	const sources = []
	for (const wave of waves) {
		const age = time - wave.time
		if (age < 0 || age >= waterLifetime(wave)) continue
		if (age < WATER_LIFETIME) sources.push(wave)
		if (!(wave.width > 0 && wave.height > 0 && wave.range > 0)) continue
		const speed = wave.range / WATER_TRAVEL_TIME
		const mirrors = [
			{ edge: 'left', x: -wave.x, y: wave.y, distance: wave.x },
			{ edge: 'right', x: wave.width * 2 - wave.x, y: wave.y, distance: wave.width - wave.x },
			{ edge: 'top', x: wave.x, y: -wave.y, distance: wave.y },
			{ edge: 'bottom', x: wave.x, y: wave.height * 2 - wave.y, distance: wave.height - wave.y }
		]
		for (const mirror of mirrors) {
			const startAt = wave.time + mirror.distance / speed
			if (time < startAt || time - startAt >= REFLECTION_LIFETIME) continue
			sources.push({ ...wave, ...mirror, reflected: true, startAt, gain: 0.46 })
		}
	}
	return sources
}

// 线性叠加有正负的径向波，交界处自然出现增强 / 抵消，而不是只叠加圆圈。
export function sampleWaterField(waves, x, y, time) {
	return sampleSources(waterSources(waves, time), x, y, time)
}

function sampleSources(sources, x, y, time) {
	let height = 0
	for (const wave of sources) {
		if (wave.width > 0 && wave.height > 0 && (x < 0 || x > wave.width || y < 0 || y > wave.height)) continue
		const vx = x - wave.x, vy = y - wave.y
		const distance = Math.hypot(vx, vy)
		if (!wave.reflected && distance >= wave.range) continue
		const offset = distance - waterFront(wave, time)
		if (Math.abs(offset) > 420) continue
		const edge = wave.reflected ? 1 : Math.min(1, (wave.range - distance) / Math.min(35, wave.range * 0.3))
		const envelope = Math.exp(-Math.pow(offset / 150, 2)) * waterStrength(wave, time, 0.65) * edge
		const value = Math.sin(offset * TAU / 76) * envelope
		height += value
	}
	return { height }
}

// 只绘制透明明暗波场；不再给网页施加任何折射、滤镜或位移。
export function createWaterInterference({ doc }) {
	let light = null, context = null, pixels = null, width = 0, height = 0, lastDraw = -Infinity
	const clear = () => { lastDraw = -Infinity }
	return {
		clear,
		draw(ctx, waves, time, w, h, dark) {
			if (!waves.length) { clear(); return }
			const sources = waterSources(waves, time)
			if (!light) { light = doc.createElement('canvas'); context = light.getContext('2d') }
			if (!context) return
			if (width !== w || height !== h) {
				width = w; height = h
				const ratio = Math.min(0.2, 240 / w, 240 / h)
				light.width = Math.max(1, Math.round(w * ratio))
				light.height = Math.max(1, Math.round(h * ratio))
				pixels = context.createImageData(light.width, light.height)
				lastDraw = -Infinity
			}
			if (time - lastDraw >= 32) {
				for (let row = 0; row < light.height; row++) {
					for (let col = 0; col < light.width; col++) {
						const field = sampleSources(sources, col / light.width * w, row / light.height * h, time)
						const at = (row * light.width + col) * 4
						const tint = field.height > 0 ? 255 : 16
						pixels.data[at] = pixels.data[at + 1] = pixels.data[at + 2] = tint
						pixels.data[at + 3] = clamp(Math.abs(field.height) * (dark ? 12 : 9), 0, 28)
					}
				}
				context.putImageData(pixels, 0, 0)
				lastDraw = time
			}
			ctx.drawImage(light, 0, 0, w, h)
		},
		destroy() { light = context = pixels = null; width = height = 0; clear() }
	}
}
