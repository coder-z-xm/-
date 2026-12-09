import { compileExpression } from './formulaEngine.js'

const finite = point => point && [point.x, point.y].every(Number.isFinite)
/** Preserve the analytical conventions of the three transforms. Complex maps
 * are interpreted as parameter signals; their spectrum is a finite-window DFT. */
export function complexAnalysis(template, params, count = 128) {
	const real = compileExpression(template.fx), imaginary = compileExpression(template.fy)
	const periodic = template.window.t[0] >= -Math.PI - 1e-6 && template.window.t[1] <= Math.PI + 1e-6
	const domain = template.window.t
	const response = t => ({ x: real.evaluate({ ...params, t }), y: imaginary.evaluate({ ...params, t }) })
	const scanKey = template.params.some(parameter => parameter.key === 'omega') ? 'omega' : 'theta'
	const focus = { ...response(params[scanKey]), input: params[scanKey] }
	const locus = Array.from({ length: 241 }, (_, i) => { const input = domain[0] + (domain[1] - domain[0]) * i / 240; return { ...response(input), input } }).filter(finite)
	let time = [], frequency = [], timeLabel = 't', frequencyLabel = 'ω', spectrumLabel = '幅频响应', description = ''
	if (template.id === 'complex-fourier-exp' || template.id === 'complex-laplace-exp') {
		const end = Math.max(4, 6 / params.a)
		time = Array.from({ length: count + 1 }, (_, i) => { const x = -end * 0.1 + end * 1.1 * i / count; return { x, real: x < 0 ? 0 : Math.exp(-params.a * x), imaginary: 0 } })
		// Keep the unilateral jump at t=0 exact rather than smoothing it across
		// the nearest two uniform samples.
		time.push({ x: -Number.EPSILON, real: 0, imaginary: 0 }, { x: 0, real: 1, imaginary: 0 })
		time.sort((a, b) => a.x - b.x)
		frequency = locus.map(point => ({ x: point.input, magnitude: Math.hypot(point.x, point.y), phase: Math.atan2(point.y, point.x) }))
		description = template.id === 'complex-laplace-exp' ? '时域为原信号；频域沿当前 σ 的竖线扫描拉普拉斯变换。' : '时域单边指数与解析傅里叶变换联动，采用角频率 ω。'
	} else if (template.id === 'complex-z-geometric') {
		timeLabel = 'n'; frequencyLabel = 'θ'; spectrumLabel = '径向扫描幅值'
		time = Array.from({ length: 25 }, (_, x) => ({ x, real: params.a ** x, imaginary: 0 }))
		frequency = locus.map(point => ({ x: point.input, magnitude: Math.hypot(point.x, point.y), phase: Math.atan2(point.y, point.x) }))
		description = '时域为离散序列 aⁿ；频域在 ρ=a+距离 的圆上扫描 Z 变换，ρ=1 时对应单位圆频响。'
	} else {
		timeLabel = periodic ? 'θ / t' : 't'; spectrumLabel = '参数信号离散频谱'
		time = Array.from({ length: count }, (_, i) => {
			const x = domain[0] + (domain[1] - domain[0]) * i / count, value = response(x)
			return { x, real: value.x, imaginary: value.y }
		})
		const period = domain[1] - domain[0], bins = Math.min(24, count / 2 - 1)
		for (let k = -bins; k <= bins; k++) {
			let re = 0, im = 0
			for (let i = 0; i < count; i++) {
				const phase = -2 * Math.PI * k * i / count, c = Math.cos(phase), s = Math.sin(phase), value = time[i]
				re += value.real * c - value.imaginary * s; im += value.real * s + value.imaginary * c
			}
			frequency.push({ x: 2 * Math.PI * k / period, magnitude: Math.hypot(re, im) / count, phase: Math.atan2(im, re) })
		}
		description = '把复映射轨迹看作参数信号 w(t)，展示其实部/虚部与有限窗离散频谱。'
	}
	return { locus, focus, scanKey, time, frequency, timeLabel, frequencyLabel, spectrumLabel, description, discrete: template.id === 'complex-z-geometric', numericalSpectrum: !['complex-fourier-exp', 'complex-laplace-exp', 'complex-z-geometric'].includes(template.id) }
}
