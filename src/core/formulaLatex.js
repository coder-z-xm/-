import { parseExpression } from './formulaEngine.js'

// These are presentation formulas, kept separate from executable expressions.
// Every registered formula has an explicit mathematical definition here.
const definitions = String.raw`
shm|x(t)=A\cos(2\pi ft+\varphi)
quad|y=ax^2+bx+c
exp|y=a^x
power|y=x^n
linear|y=kx+b
absolute-vertex|y=a\lvert x-h\rvert+k
cubic-inflection|y=a(x-h)^3+k
quartic-double-well|y=ax^4-bx^2
sqrt-shift|y=a\sqrt{x-h}+k
cbrt-shift|y=a\sqrt[3]{x-h}+k
reciprocal-shift|y=\frac{a}{x-h}+k
inverse-square|y=\frac{a}{(x-h)^2}
rational-saturation|y=\frac{ax}{1+x^2}
rational-removable|y=\frac{x^2-a^2}{x-a},\quad x\ne a
upper-semicircle|y=\sqrt{r^2-x^2}
positive-part|y=\frac{x+\lvert x\rvert}{2}
tent-function|y=\frac{\lvert x+a\rvert-2\lvert x\rvert+\lvert x-a\rvert}{2a}
log-base|y=\log_a x=\frac{\ln x}{\ln a}
log-shift|y=\ln(x-h)+k
gaussian-bell|y=\exp\!\left[-\left(\frac{x-m}{s}\right)^2\right]
logistic-sigmoid|y=\frac{1}{1+e^{-k(x-h)}}
softplus|y=\frac{\ln(1+e^{kx})}{k}
exponential-pulse|y=xe^{-kx},\quad x\ge0
bilateral-exponential|y=e^{-k\lvert x\rvert}
hyperbolic-sine|y=\frac{\sinh(kx)}{k}
catenary|y=a\cosh\!\left(\frac{x}{a}\right)
sine-transform|y=A\sin(Bx+\varphi)+D
cosine-transform|y=A\cos(Bx+\varphi)
tangent|y=A\tan(Bx)
cotangent|y=A\cot(Bx)=\frac{A\cos(Bx)}{\sin(Bx)}
rectified-sine|y=A\lvert\sin(Bx)\rvert
sine-cosine-sum|y=a\sin x+b\cos x
two-frequency-sum|y=\sin x+a\sin(nx)
beat-envelope|y=\sin((1+d)x)+\sin((1-d)x)
amplitude-modulation|y=(1+m\cos x)\sin(kx)
frequency-modulation|y=\sin(kx+m\sin x)
sine-squared|y=\sin^2(Bx)=\frac{1-\cos(2Bx)}{2}
sine-cosine-product|y=\sin(Bx)\cos(Bx)=\frac{\sin(2Bx)}{2}
damped-sine-function|y=e^{-kx}\sin(Bx),\quad x\ge0
param-circle|\begin{cases}x=h+a\cos t\\y=k+a\sin t\end{cases}
param-ellipse|\begin{cases}x=a\cos t\\y=b\sin t\end{cases}
param-hyperbola|\begin{cases}x=\pm a\cosh t\\y=b\sinh t\end{cases}
param-parabola|\begin{cases}x=2pt\\y=pt^2\end{cases}
param-segment|P(t)=(1-t)P_0+tP_1,\quad 0\le t\le1
param-bezier-quadratic|B(t)=(1-t)^2P_0+2(1-t)tP_1+t^2P_2
param-bezier-cubic|B(t)=(1-t)^3P_0+3(1-t)^2tP_1+3(1-t)t^2P_2+t^3P_3
param-cycloid|\begin{cases}x=a(t-\sin t)\\y=a(1-\cos t)\end{cases}
param-trochoid|\begin{cases}x=at-b\sin t\\y=a-b\cos t\end{cases}
param-epicycloid|\begin{cases}x=a(n+1)\cos t-a\cos((n+1)t)\\y=a(n+1)\sin t-a\sin((n+1)t)\end{cases}
param-hypocycloid|\begin{cases}x=a(n-1)\cos t+a\cos((n-1)t)\\y=a(n-1)\sin t-a\sin((n-1)t)\end{cases}
param-lissajous|\begin{cases}x=a\sin(mt+\varphi)\\y=b\sin(nt)\end{cases}
param-gerono|\begin{cases}x=a\sin t\\y=a\sin t\cos t\end{cases}
param-heart|\begin{cases}x=16a\sin^3t\\y=a(13\cos t-5\cos2t-2\cos3t-\cos4t)\end{cases}
param-butterfly|\begin{gathered}x=a\sin t\,F(t),\quad y=a\cos t\,F(t)\\F(t)=e^{\cos t}-2\cos4t+\sin^5(t/12)\end{gathered}
param-involute|\begin{cases}x=a(\cos t+t\sin t)\\y=a(\sin t-t\cos t)\end{cases}
param-tractrix|\begin{cases}x=a(t-\tanh t)\\y=\frac{a}{\cosh t}\end{cases}
param-folium-loop|\begin{cases}x=\frac{3a\sin t\cos^2t}{\sin^3t+\cos^3t}\\y=\frac{3a\sin^2t\cos t}{\sin^3t+\cos^3t}\end{cases}
polar-archimedean|r=a+b\theta
polar-logarithmic|r=ae^{b\theta}
polar-fermat|r=\pm a\sqrt{\theta}
polar-hyperbolic|r=\frac{a}{\theta}
polar-lituus|r=\frac{a}{\sqrt{\theta}}
polar-cardioid|r=a(1+\cos\theta)
polar-limacon|r=a+b\cos\theta
polar-rose|r=a\cos(k\theta)
polar-lemniscate|r^2=a^2\cos(2\theta)
polar-focus-ellipse|r=\frac{p}{1+e\cos\theta},\quad 0\le e<1
polar-cochleoid|r=\frac{a\sin\theta}{\theta}
polar-cissoid|r=\frac{2a\sin^2\theta}{\cos\theta}
polar-strophoid|r=\frac{a\cos(2\theta)}{\cos\theta}
polar-superellipse|r=\frac{a}{(\lvert\cos\theta\rvert^n+\lvert\sin\theta\rvert^n)^{1/n}}
calc_square_derivative|f(x)=ax^2,\quad f'(x)=2ax
calc_cubic_derivative|f(x)=ax^3,\quad f'(x)=3ax^2
calc_sine_derivative|f(x)=\sin(kx),\quad f'(x)=k\cos(kx)
calc_exp_derivative|f(x)=e^{kx},\quad f'(x)=ke^{kx}
calc_log_derivative|f(x)=\ln x,\quad f'(x)=\frac{1}{x}
calc_tangent|f(x)=x^2,\quad y=2h(x-h)+h^2
calc_secant|m_{\mathrm{sec}}=\frac{(h+d)^2-h^2}{d}
calc_linear_primitive|f(x)=ax,\quad F(x)=\frac{ax^2}{2}+C
calc_cosine_primitive|f(x)=\cos(kx),\quad F(x)=\frac{\sin(kx)}{k}+C
calc_variable_integral|F(x)=\int_h^x t^2\,dt=\frac{x^3-h^3}{3}
calc_sine_taylor|\sin x\approx x-\frac{x^3}{3!}+\frac{x^5}{5!}-\cdots
calc_exp_taylor|e^x\approx1+x+\frac{x^2}{2!}+\cdots
calc_difference_quotient|D_h(x)=\frac{\sin(x+h)-\sin x}{h}
calc_riemann|L_n=\sum_{i=0}^{n-1}\left(\frac{i}{n}\right)^2\frac{1}{n}\;\longrightarrow\;\int_0^1 x^2\,dx=\frac13
calc_smooth_absolute|f(x)=\sqrt{x^2+\varepsilon^2},\quad f'(x)=\frac{x}{\sqrt{x^2+\varepsilon^2}}
series_square|S_n(x)=\frac4\pi\sum_{k=1}^{n}\frac{\sin((2k-1)x)}{2k-1}
series_sawtooth|S_n(x)=2\sum_{k=1}^{n}\frac{(-1)^{k+1}\sin(kx)}{k}
series_triangle|S_n(x)=\frac8{\pi^2}\sum_{k=1}^{n}\frac{(-1)^{k-1}\sin((2k-1)x)}{(2k-1)^2}
series_dirichlet|D_n(x)=1+2\sum_{k=1}^{n}\cos(kx)
series_fejer|F_n(x)=1+2\sum_{k=1}^{n}\left(1-\frac{k}{n+1}\right)\cos(kx)
series_spectral_filter|S_\tau(x)=\frac4\pi\sum_{k=1}^{n}\frac{e^{-(2k-1)^2\tau}\sin((2k-1)x)}{2k-1}
series_sinc|\operatorname{sinc}_b(x)=\frac{\sin(bx)}{bx},\quad\operatorname{sinc}_b(0)=1
series_normal|f(x)=\frac{e^{-\frac{(x-\mu)^2}{2\sigma^2}}}{\sigma\sqrt{2\pi}}
series_uniform|f(x)=\begin{cases}\frac1w&\lvert x-m\rvert<\frac w2\\0&\text{其他}\end{cases}
series_exponential_density|f(x)=\begin{cases}\lambda e^{-\lambda x}&x>0\\0&x\le0\end{cases}
series_laplace|f(x)=\frac{e^{-\lvert x-\mu\rvert/b}}{2b}
series_cauchy|f(x)=\frac{\gamma}{\pi((x-m)^2+\gamma^2)}
series_logistic_density|f(x)=\frac{e^{-z}}{s(1+e^{-z})^2},\quad z=\frac{x-m}{s}
series_weibull|f(x)=\frac{k}{s}\left(\frac{x}{s}\right)^{k-1}e^{-(x/s)^k},\quad x>0
series_beta22|f(x)=\frac{6u(1-u)}{s},\quad u=\frac{x-m}{s}\in[0,1]
q3d-ellipsoid|\frac{x^2}{a^2}+\frac{y^2}{b^2}+\frac{z^2}{c^2}=1
q3d-hyperboloid-one|\frac{x^2}{a^2}+\frac{y^2}{b^2}-\frac{z^2}{c^2}=1
q3d-hyperboloid-two|\frac{z^2}{c^2}-\frac{x^2}{a^2}-\frac{y^2}{b^2}=1
q3d-elliptic-paraboloid|z=\frac{x^2}{a^2}+\frac{y^2}{b^2}
q3d-hyperbolic-paraboloid|z=\frac{x^2}{a^2}-\frac{y^2}{b^2}
q3d-elliptic-cone|\frac{x^2}{a^2}+\frac{y^2}{b^2}=\frac{z^2}{c^2}
solid-sphere|x^2+y^2+z^2=R^2
solid-cylinder|x^2+y^2=R^2,\quad0\le z\le h
solid-cone|x^2+y^2=R^2\left(1-\frac zh\right)^2,\quad0\le z\le h
solid-torus|\left(\sqrt{x^2+y^2}-R\right)^2+z^2=r^2
saddle-hyperbolic-cylinder|\frac{x^2}{a^2}-\frac{y^2}{b^2}=1
saddle-quadratic-general|z=ax^2+by^2+cxy
saddle-monkey|z=a(x^3-3xy^2)
saddle-catenoid|x^2+y^2=a^2\cosh^2(z/a)
saddle-helicoid|\begin{cases}x=u\cos v\\y=u\sin v\\z=cv\end{cases}
saddle-xy|z=axy
saddle-enneper|\begin{cases}x=u-\frac{u^3}{3}+uv^2\\y=v-\frac{v^3}{3}+vu^2\\z=u^2-v^2\end{cases}
complex-fourier-exp|F(\omega)=\int_0^\infty e^{-at}e^{-i\omega t}\,dt=\frac1{a+i\omega}
complex-laplace-exp|\mathcal L\{e^{-at}\}(s)=\frac1{s+a},\quad s=\sigma+i\omega
complex-z-geometric|\mathcal Z\{a^n\}(z)=\frac z{z-a},\quad n\ge0,\quad z=\rho e^{i\theta}
complex-square|w=z^2,\quad z=c_x+ic_y+re^{i\theta}
complex-exp|w=e^z,\quad z=u+i\theta
complex-reciprocal|w=\frac1z,\quad z=a+i\omega
`
export const formulaLatexDefinitions = Object.fromEntries(definitions.trim().split('\n').map(line => { const at = line.indexOf('|'); return [line.slice(0, at), line.slice(at + 1)] }))

const names = { theta: '\\theta', pi: '\\pi', phi: '\\varphi', eps: '\\varepsilon', omega: '\\omega', sigma: '\\sigma' }
const safeText = value => String(value).replace(/[\\{}%$#&_]/g, ch => '\\' + ch)
export function expressionToLatex(source) {
	const visit = node => {
		if (node.kind === 'number') return node.value === Math.PI ? '\\pi' : node.value === Math.E ? 'e' : String(node.value).replace(/e([+-]?\d+)/, '\\times10^{$1}')
		if (node.kind === 'variable') return names[node.name] || (node.name.length === 1 ? node.name : `\\mathrm{${safeText(node.name)}}`)
		if (node.kind === 'unary') return `${node.op}\\left(${visit(node.value)}\\right)`
		if (node.kind === 'call') {
			const arg = node.args.map(visit)
			if (node.name === 'sqrt') return `\\sqrt{${arg[0]}}`
			if (node.name === 'abs') return `\\left|${arg[0]}\\right|`
			if (node.name === 'exp') return `e^{${arg[0]}}`
			return `\\operatorname{${node.name}}\\left(${arg.join(',')}\\right)`
		}
		const a = visit(node.left), b = visit(node.right)
		if (node.op === '/') return `\\frac{${a}}{${b}}`
		if (node.op === '^') return `\\left(${a}\\right)^{${b}}`
		if (node.op === '*') return `\\left(${a}\\right)\\,\\left(${b}\\right)`
		return `\\left(${a}${node.op}${b}\\right)`
	}
	return visit(parseExpression(source))
}

export function formulaToLatex(cardOrTemplate) {
	const id = cardOrTemplate.type || cardOrTemplate.id, p = cardOrTemplate.params
	const n = value => Number(Number(value).toFixed(3))
	if (id === 'custom') return 'y=' + expressionToLatex(cardOrTemplate.expression || 'a*x^2+b*x+c')
	if (p && !Array.isArray(p)) {
		if (id === 'shm') return `x(t)=${n(p.amplitude)}\\${p.waveType === 'sin' ? 'sin' : 'cos'}(${n(2 * Math.PI * p.frequency)}t${p.phase < 0 ? '-' : '+'}${n(Math.abs(p.phase))})`
		if (id === 'quad') return `y=${n(p.a)}x^2${p.b < 0 ? '-' : '+'}${n(Math.abs(p.b))}x${p.c < 0 ? '-' : '+'}${n(Math.abs(p.c))}`
		if (id === 'exp') return `y=(${n(p.a)})^x`
		if (id === 'power') return `y=x^{${n(p.n)}}`
	}
	return formulaLatexDefinitions[id] || `\\text{${safeText(cardOrTemplate.name || '公式')}}`
}

export function mathTextToLatex(value) {
	const symbols = { 'π': '\\pi ', 'φ': '\\varphi ', 'ω': '\\omega ', 'θ': '\\theta ', 'ε': '\\varepsilon ', 'μ': '\\mu ', 'σ': '\\sigma ', 'λ': '\\lambda ', 'γ': '\\gamma ', 'τ': '\\tau ', 'ρ': '\\rho ', '∞': '\\infty ', '≈': '\\approx ', '≥': '\\ge ', '≤': '\\le ', '≠': '\\ne ', '∈': '\\in ', '∫': '\\int ', 'Σ': '\\sum ', '·': '\\cdot ', '−': '-', '′': "'", '″': "''", '→': '\\to ', '±': '\\pm ', '√': '\\surd ' }
	return String(value).replace(/[\\{}%$#&]/g, safeText).replace(/[\u3400-\u9fff]+/g, text => `\\text{${text}}`).replace(/[πφωθεμσλγτρ∞≈≥≤≠∈∫Σ·−′″→±√]/g, ch => symbols[ch])
		.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹ⁿˣ]/g, ch => `^{${({ '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', 'ⁿ': 'n', 'ˣ': 'x' })[ch]}}`)
		.replace(/[₀₁₂₃₄₅₆₇₈₉]/g, ch => `_{${'₀₁₂₃₄₅₆₇₈₉'.indexOf(ch)}}`)
}
