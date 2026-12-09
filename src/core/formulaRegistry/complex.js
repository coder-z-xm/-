// Fourier convention: integral f(t) exp(-i*omega*t) dt (angular frequency).
// Laplace: https://mathworld.wolfram.com/LaplaceTransform.html
// Unilateral Z definition: https://www.mathworks.com/help/symbolic/sym.ztrans.html
const p = (key, label, min, max, step, initial) => ({ key, label, min, max, step, initial })
const f = value => Number(value.toFixed(3)).toString()
const omega = () => p('omega', '扫描角频率 ω', -8, 8, 0.05, 0)
const decay = () => p('a', '衰减系数 a', 0.2, 3, 0.05, 1)
const focusMeta = (re, im) => [`当前值 ${f(re)} ${im < 0 ? '−' : '+'} ${f(Math.abs(im))} i`, `模长 ${f(Math.hypot(re, im))}`, `辐角 ${f(Math.atan2(im, re))} rad`]
const plane = (id, name, expression, fx, fy, params, focus, note, meta, window = {}) => ({
	id, name, category: '复平面与变换', kicker: 'COMPLEX', expression, mode: 'parametric', complexPlane: true,
	fx, fy, params, focus, window: { x: [-3, 3], y: [-3, 3], t: [-12, 12], ...window }, note, meta
})
const laplaceReal = '(a+sigma)/((a+sigma)^2+t^2)', laplaceImag = '-t/((a+sigma)^2+t^2)'
const ratio = '(a/(a+gap))'
const zDenominator = `(1-2*${ratio}*cos(t)+${ratio}^2)`
const zReal = `(1-${ratio}*cos(t))/${zDenominator}`, zImag = `(-${ratio}*sin(t))/${zDenominator}`
const at = (source, variable) => source.replace(/\bt\b/g, variable)
const circleReal = '(cx+r*cos(t))', circleImag = '(cy+r*sin(t))'
const squareReal = `${circleReal}^2-${circleImag}^2`, squareImag = `2*${circleReal}*${circleImag}`
const theta = () => p('theta', '扫描角度 θ', -3.14, 3.14, 0.01, 0)

export default [
	plane('complex-fourier-exp', '傅里叶变换 · 单边指数', 'F(ω) = ∫₀∞ e⁻ᵃᵗ e⁻ⁱωᵗ dt = 1/(a+iω)',
		'a/(a^2+t^2)', '-t/(a^2+t^2)', [decay(), omega()],
		{ fx: 'a/(a^2+omega^2)', fy: '-omega/(a^2+omega^2)' },
		'三轴依次显示扫描角频率、实部和虚部。播放角频率，观察轨迹与幅频标记联动；时域为原单边指数信号。采用 e⁻ⁱωᵗ 约定，a > 0。',
		q => [...focusMeta(q.a / (q.a ** 2 + q.omega ** 2), -q.omega / (q.a ** 2 + q.omega ** 2)), '原信号：t≥0时 e⁻ᵃᵗ，否则0']),
	plane('complex-laplace-exp', '拉普拉斯变换 · 扫描竖线', 'L{e⁻ᵃᵗ}(s) = 1/(s+a)，s = σ+iω',
		laplaceReal, laplaceImag, [decay(), p('sigma', '实部 σ', 0, 3, 0.05, 0.5), omega()],
		{ fx: at(laplaceReal, 'omega'), fy: at(laplaceImag, 'omega') },
		'在 s 平面固定 σ 并扫描 ω，显示 F(s) 的复数像。滑动 σ 改变扫描竖线；收敛域 Re(s)>−a，极点 s=−a，当前参数始终位于收敛域。',
		q => { const b = q.a + q.sigma, d = b * b + q.omega * q.omega; return [`s = ${f(q.sigma)} + ${f(q.omega)} i`, ...focusMeta(b / d, -q.omega / d), `收敛域 Re(s) > ${f(-q.a)}`] }),
	plane('complex-z-geometric', 'Z变换 · 几何序列', 'Z{aⁿ}(z) = z/(z−a)，n≥0，z=ρeⁱθ',
		zReal, zImag, [p('a', '序列系数 a', 0, 0.95, 0.01, 0.6), p('gap', '扫描半径超出极点的距离', 0.1, 2, 0.05, 0.4), theta()],
		{ fx: at(zReal, 'theta'), fy: at(zImag, 'theta') },
		'固定输入圆半径 ρ=a+距离，扫描 θ 显示 F(z) 的像。收敛域 |z|>a；扫描圆始终在收敛域内，极点为 z=a。播放角度观察复数值周期变化。',
		q => { const r = q.a / (q.a + q.gap), d = 1 - 2 * r * Math.cos(q.theta) + r * r; return [`ρ = ${f(q.a + q.gap)}，ROC |z| > ${f(q.a)}`, ...focusMeta((1 - r * Math.cos(q.theta)) / d, -r * Math.sin(q.theta) / d)] },
		{ t: [-Math.PI, Math.PI] }),
	plane('complex-square', '复变函数 · 平方映射', 'w = z²，z = cₓ+i cᵧ + r eⁱθ', squareReal, squareImag,
		[p('cx', '输入圆心实部', -1.5, 1.5, 0.1, 0.5), p('cy', '输入圆心虚部', -1.5, 1.5, 0.1, 0), p('r', '输入圆半径 r', 0.2, 1.5, 0.05, 1), theta()],
		{ fx: at(squareReal, 'theta'), fy: at(squareImag, 'theta') },
		'绘制输入圆在 w=z² 下的像。原点中心圆的模长平方、辐角翻倍；移动圆心可观察像曲线变形。点标记跟随扫描角度。',
		q => { const x = q.cx + q.r * Math.cos(q.theta), y = q.cy + q.r * Math.sin(q.theta); return [`输入 z = ${f(x)} + ${f(y)} i`, ...focusMeta(x * x - y * y, 2 * x * y)] },
		{ t: [-Math.PI, Math.PI], x: [-8, 8], y: [-8, 8] }),
	plane('complex-exp', '复变函数 · 指数映射', 'w = exp(z)，z = u+iθ', 'exp(u)*cos(t)', 'exp(u)*sin(t)',
		[p('u', '输入实部 u', -2, 2, 0.05, 0), theta()], { fx: 'exp(u)*cos(theta)', fy: 'exp(u)*sin(theta)' },
		'沿输入竖线 z=u+iθ 扫描，像在半径 eᵘ 的圆上运动。虚部增加2π时复指数重复，实部改变圆半径。',
		q => [`|exp(z)| = eᵘ = ${f(Math.exp(q.u))}`, ...focusMeta(Math.exp(q.u) * Math.cos(q.theta), Math.exp(q.u) * Math.sin(q.theta))], { t: [-Math.PI, Math.PI], x: [-8, 8], y: [-8, 8] }),
	plane('complex-reciprocal', '复变函数 · 倒数映射', 'w = 1/z，z = a+iω', 'a/(a^2+t^2)', '-t/(a^2+t^2)', [decay(), omega()],
		{ fx: 'a/(a^2+omega^2)', fy: '-omega/(a^2+omega^2)' },
		'输入为避开原点的竖线，倒数像位于圆上；原点是1/z的极点，当前a>0不会触碰极点。扫描ω查看取值和模长。',
		q => focusMeta(q.a / (q.a ** 2 + q.omega ** 2), -q.omega / (q.a ** 2 + q.omega ** 2)))
]
