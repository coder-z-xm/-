// Parametric curves use t; every expression is evaluated by formulaEngine, never eval.
// Reference checks: https://mathworld.wolfram.com/ButterflyCurve.html
// https://mathworld.wolfram.com/Tractrix.html and /FoliumofDescartes.html
const pi = Math.PI
const p = (key, label, min, max, step, initial) => ({ key, label, min, max, step, initial })
const fmt = value => Number(value.toFixed(3)).toString()

export default [
	{
		id: 'param-circle', name: '圆的参数方程', category: '参数曲线', kicker: 'GEO · 01',
		expression: 'x = h + a cos t，y = k + a sin t', mode: 'parametric', fx: 'h+a*cos(t)', fy: 'k+a*sin(t)',
		params: [p('a', '半径 a', 0.5, 3.5, 0.1, 2), p('h', '圆心横坐标 h', -3, 3, 0.1, 0), p('k', '圆心纵坐标 k', -3, 3, 0.1, 0)],
		window: { x: [-6, 6], y: [-6, 6], t: [0, 2 * pi] },
		note: 'cos²t + sin²t = 1 保证到圆心的距离恒为 a；t 从 0 增大时逆时针走一周。',
		meta: v => [`圆心 (${fmt(v.h)}, ${fmt(v.k)})`, `半径 ${fmt(v.a)}`, `周长 ${fmt(2 * pi * v.a)}`]
	},
	{
		id: 'param-ellipse', name: '椭圆的参数方程', category: '参数曲线', kicker: 'GEO · 02',
		expression: 'x = a cos t，y = b sin t', mode: 'parametric', fx: 'a*cos(t)', fy: 'b*sin(t)',
		params: [p('a', '水平半轴 a', 0.5, 4, 0.1, 3), p('b', '竖直半轴 b', 0.5, 4, 0.1, 1.5)],
		window: { x: [-5, 5], y: [-5, 5], t: [0, 2 * pi] },
		note: '把单位圆沿两个坐标轴分别拉伸，得到 x²/a² + y²/b² = 1；a = b 时成为圆。',
		meta: v => [`面积 ${fmt(pi * v.a * v.b)}`, `焦距参数 c = ${fmt(Math.sqrt(Math.abs(v.a * v.a - v.b * v.b)))}`, v.a === v.b ? '两半轴相等：圆' : v.a > v.b ? '长轴在 x 轴上' : '长轴在 y 轴上']
	},
	{
		id: 'param-hyperbola', name: '双曲线与双曲函数', category: '参数曲线', kicker: 'GEO · 03',
		expression: 'x = ±a cosh t，y = b sinh t', mode: 'parametric', fx: 'a*cosh(t)', fy: 'b*sinh(t)',
		compare: [{ fx: '-a*cosh(t)', fy: 'b*sinh(t)', dashed: true, label: '左支' }],
		params: [p('a', '实半轴 a', 0.5, 3, 0.1, 1.5), p('b', '虚半轴 b', 0.5, 3, 0.1, 1)],
		window: { x: [-7, 7], y: [-5, 5], t: [-2, 2] },
		note: 'cosh²t − sinh²t = 1，因此实线与虚线分别描出 x²/a² − y²/b² = 1 的两支。',
		meta: v => [`顶点 (±${fmt(v.a)}, 0)`, `渐近线 y = ±${fmt(v.b / v.a)}x`, `离心率 ${fmt(Math.sqrt(1 + v.b * v.b / (v.a * v.a)))}`]
	},
	{
		id: 'param-parabola', name: '抛物线的参数化', category: '参数曲线', kicker: 'GEO · 04',
		expression: 'x = 2pt，y = pt²', mode: 'parametric', fx: '2*p*t', fy: 'p*t^2',
		params: [p('p', '焦点距离 p', 0.2, 2, 0.1, 1)],
		window: { x: [-7, 7], y: [-1, 11], t: [-3, 3] },
		note: '消去参数 t 得到 x² = 4py。p 是顶点到焦点的距离，越大曲线越宽。',
		meta: v => [`焦点 (0, ${fmt(v.p)})`, `准线 y = −${fmt(v.p)}`, '顶点 (0, 0)，开口向上']
	},
	{
		id: 'param-segment', name: '线段与线性插值', category: '参数曲线', kicker: 'GEO · 05',
		expression: 'P(t) = (1−t)P₀ + tP₁，0 ≤ t ≤ 1', mode: 'parametric', fx: '(1-t)*x0+t*x1', fy: '(1-t)*y0+t*y1',
		params: [p('x0', '起点 x₀', -4, 4, 0.1, -3), p('y0', '起点 y₀', -4, 4, 0.1, -2), p('x1', '终点 x₁', -4, 4, 0.1, 3), p('y1', '终点 y₁', -4, 4, 0.1, 2)],
		window: { x: [-5, 5], y: [-5, 5], t: [0, 1] },
		note: '权重 (1−t) 与 t 的和始终为 1；t = 0.5 是中点，端点重合时整条线段退化为一点。',
		meta: v => [`长度 ${fmt(Math.hypot(v.x1 - v.x0, v.y1 - v.y0))}`, `中点 (${fmt((v.x0 + v.x1) / 2)}, ${fmt((v.y0 + v.y1) / 2)})`, 't 的定义域 [0, 1]']
	},
	{
		id: 'param-bezier-quadratic', name: '二次贝塞尔曲线', category: '参数曲线', kicker: 'GEO · 06',
		expression: 'B(t) = (1−t)²P₀ + 2(1−t)tP₁ + t²P₂', mode: 'parametric', fx: '-3*(1-t)^2+2*(1-t)*t*h+3*t^2', fy: '2*(1-t)*t*k',
		params: [p('h', '控制点横坐标 h', -4, 4, 0.1, 0), p('k', '控制点纵坐标 k', -5, 5, 0.1, 4)],
		window: { x: [-5, 5], y: [-4, 4], t: [0, 1] },
		note: '端点固定为 (−3, 0) 与 (3, 0)，中间控制点为 (h, k)。曲线通常不经过控制点，但两端切线都指向它。',
		meta: v => [`控制点 (${fmt(v.h)}, ${fmt(v.k)})`, `t = 0.5 时坐标 (${fmt(v.h / 2)}, ${fmt(v.k / 2)})`, '三个 Bernstein 权重之和为 1']
	},
	{
		id: 'param-bezier-cubic', name: '三次贝塞尔曲线', category: '参数曲线', kicker: 'GEO · 07',
		expression: 'B(t) = (1−t)³P₀ + 3(1−t)²tP₁ + 3(1−t)t²P₂ + t³P₃', mode: 'parametric',
		fx: '-3*(1-t)^3-3*(1-t)^2*t+3*(1-t)*t^2+3*t^3', fy: '-(1-t)^3+3*p*(1-t)^2*t+3*q*(1-t)*t^2+t^3',
		params: [p('p', '左控制点高度 p', -5, 5, 0.1, 4), p('q', '右控制点高度 q', -5, 5, 0.1, -4)],
		window: { x: [-4, 4], y: [-4, 4], t: [0, 1] },
		note: '端点为 (−3, −1)、(3, 1)，控制点为 (−1, p)、(1, q)。两个控制点可分别调整进入与离开端点的切线。',
		meta: v => [`起点切向量 (6, ${fmt(3 * (v.p + 1))})`, `终点切向量 (6, ${fmt(3 * (1 - v.q))})`, 't 的定义域 [0, 1]']
	},
	{
		id: 'param-cycloid', name: '摆线', category: '参数曲线', kicker: 'GEO · 08',
		expression: 'x = a(t−sin t)，y = a(1−cos t)', mode: 'parametric', fx: 'a*(t-sin(t))', fy: 'a*(1-cos(t))',
		params: [p('a', '滚圆半径 a', 0.4, 2, 0.1, 1)],
		window: { x: [-1, 14], y: [-1, 5], t: [0, 4 * pi] },
		note: '圆沿直线无滑动滚动，圆周上一点留下摆线；每转一圈前进 2πa，接地点出现尖点。',
		meta: v => [`一拱宽度 ${fmt(2 * pi * v.a)}`, `一拱高度 ${fmt(2 * v.a)}`, `一拱弧长 ${fmt(8 * v.a)}`]
	},
	{
		id: 'param-trochoid', name: '长短幅旋轮线', category: '参数曲线', kicker: 'GEO · 09',
		expression: 'x = at−b sin t，y = a−b cos t', mode: 'parametric', fx: 'a*t-b*sin(t)', fy: 'a-b*cos(t)',
		params: [p('a', '滚圆半径 a', 0.5, 2, 0.1, 1), p('b', '描点离圆心距离 b', 0, 3, 0.1, 0.5)],
		window: { x: [-2, 15], y: [-3, 5], t: [0, 4 * pi] },
		note: '改变描点到圆心的距离：圆内点产生平滑短幅曲线，圆周点产生摆线尖点，圆外点会画出回环。',
		meta: v => [v.b === 0 ? 'b = 0：圆心沿水平直线运动' : Math.abs(v.a - v.b) < 1e-8 ? 'b = a：摆线，有尖点' : v.b < v.a ? 'b < a：短幅，无回环' : 'b > a：长幅，有回环', `水平周期 ${fmt(2 * pi * v.a)}`, `高度范围 [${fmt(v.a - v.b)}, ${fmt(v.a + v.b)}]`]
	},
	{
		id: 'param-epicycloid', name: '外摆线', category: '参数曲线', kicker: 'GEO · 10',
		expression: 'x = a(n+1)cos t−a cos((n+1)t)，y = a(n+1)sin t−a sin((n+1)t)', mode: 'parametric',
		fx: 'a*(n+1)*cos(t)-a*cos((n+1)*t)', fy: 'a*(n+1)*sin(t)-a*sin((n+1)*t)',
		params: [p('a', '小圆半径 a', 0.3, 1, 0.1, 0.8), p('n', '大圆/小圆半径比 n', 1, 6, 1, 3)],
		window: { x: [-9, 9], y: [-9, 9], t: [0, 2 * pi] },
		note: '小圆沿大圆外侧滚动，圆周点描出外摆线；这里把半径比限制为整数，使一周内闭合。',
		meta: v => [`尖点数 ${v.n}`, `固定大圆半径 ${fmt(v.a * v.n)}`, v.n === 1 ? 'n = 1：心形线' : v.n === 2 ? 'n = 2：肾形线' : 't ∈ [0, 2π]，曲线闭合']
	},
	{
		id: 'param-hypocycloid', name: '内摆线', category: '参数曲线', kicker: 'GEO · 11',
		expression: 'x = a(n−1)cos t+a cos((n−1)t)，y = a(n−1)sin t−a sin((n−1)t)', mode: 'parametric',
		fx: 'a*(n-1)*cos(t)+a*cos((n-1)*t)', fy: 'a*(n-1)*sin(t)-a*sin((n-1)*t)',
		params: [p('a', '小圆半径 a', 0.3, 1.3, 0.1, 1), p('n', '大圆/小圆半径比 n', 3, 7, 1, 4)],
		window: { x: [-10, 10], y: [-10, 10], t: [0, 2 * pi] },
		note: '小圆改在大圆内部滚动，生成向内凹的尖点；n = 3 为三尖瓣线，n = 4 为星形线。',
		meta: v => [`尖点数 ${v.n}`, `外接圆半径 ${fmt(v.a * v.n)}`, v.n === 4 ? 'n = 4：四尖星形线' : '整数半径比保证曲线闭合']
	},
	{
		id: 'param-lissajous', name: '利萨如曲线', category: '参数曲线', kicker: 'GEO · 12',
		expression: 'x = a sin(mt+φ)，y = b sin(nt)', mode: 'parametric', fx: 'a*sin(m*t+phi)', fy: 'b*sin(n*t)',
		params: [p('a', '水平振幅 a', 0.5, 3, 0.1, 3), p('b', '竖直振幅 b', 0.5, 3, 0.1, 2), p('m', '水平整数频率 m', 1, 6, 1, 3), p('n', '竖直整数频率 n', 1, 6, 1, 2), p('phi', '相位 φ', 0, 6.28, 0.01, 0.5)],
		window: { x: [-4, 4], y: [-4, 4], t: [0, 2 * pi] },
		note: '两个互相垂直的正弦变化叠加为平面轨迹。整数频率比使曲线闭合，相位控制交叉点与倾斜。',
		meta: v => [`频率比 m:n = ${v.m}:${v.n}`, `包围盒 [−${fmt(v.a)}, ${fmt(v.a)}] × [−${fmt(v.b)}, ${fmt(v.b)}]`, 'm = n 且 φ = 0 时退化为线段']
	},
	{
		id: 'param-gerono', name: '杰罗诺双纽线', category: '参数曲线', kicker: 'GEO · 13',
		expression: 'x = a sin t，y = a sin t cos t', mode: 'parametric', fx: 'a*sin(t)', fy: 'a*sin(t)*cos(t)',
		params: [p('a', '尺度 a', 0.5, 4, 0.1, 3)],
		window: { x: [-5, 5], y: [-3, 3], t: [0, 2 * pi] },
		note: '消去 t 得到 x⁴ = a²(x²−y²)。它与伯努利双纽线都呈“8”字，但代数方程与瓣形不同。',
		meta: v => [`水平范围 [−${fmt(v.a)}, ${fmt(v.a)}]`, `竖直范围 [−${fmt(v.a / 2)}, ${fmt(v.a / 2)}]`, '原点处两条切线 y = ±x']
	},
	{
		id: 'param-heart', name: '傅里叶心形曲线', category: '参数曲线', kicker: 'GEO · 14',
		expression: 'x = 16a sin³t，y = a(13cos t−5cos 2t−2cos 3t−cos 4t)', mode: 'parametric',
		fx: '16*a*sin(t)^3', fy: 'a*(13*cos(t)-5*cos(2*t)-2*cos(3*t)-cos(4*t))',
		params: [p('a', '整体尺度 a', 0.1, 0.3, 0.01, 0.22)],
		window: { x: [-5.5, 5.5], y: [-5.5, 4.5], t: [0, 2 * pi] },
		note: '少量三角谐波也能拼出熟悉的轮廓；x 为奇对称组合，y 为余弦组合，使图形关于 y 轴对称。',
		meta: v => [`最下端 (0, −${fmt(17 * v.a)})`, `t = 0 时 (0, ${fmt(5 * v.a)})`, '闭合周期 2π']
	},
	{
		id: 'param-butterfly', name: '蝴蝶曲线', category: '参数曲线', kicker: 'GEO · 15',
		expression: 'x = a sin t·F(t)，y = a cos t·F(t)，F(t)=e^(cos t)−2cos 4t+sin⁵(t/12)', mode: 'parametric',
		fx: 'a*sin(t)*(exp(cos(t))-2*cos(4*t)+sin(t/12)^5)', fy: 'a*cos(t)*(exp(cos(t))-2*cos(4*t)+sin(t/12)^5)',
		params: [p('a', '整体尺度 a', 0.5, 1.5, 0.1, 1)],
		window: { x: [-7, 7], y: [-7, 7], t: [0, 24 * pi] },
		note: '指数包络、四倍频余弦和慢变化项叠加，形成多层翼纹。描绘 0 到 24π 的完整轨迹，慢项决定相邻几圈之间的差异。',
		meta: () => ['参数区间 t ∈ [0, 24π]', 'sin(t/12) 引入比主振荡更慢的形状变化', '复杂纹理由同一条连续参数曲线产生']
	},
	{
		id: 'param-involute', name: '圆的渐开线', category: '参数曲线', kicker: 'GEO · 16',
		expression: 'x = a(cos t+t sin t)，y = a(sin t−t cos t)', mode: 'parametric', fx: 'a*(cos(t)+t*sin(t))', fy: 'a*(sin(t)-t*cos(t))',
		params: [p('a', '基圆半径 a', 0.15, 0.6, 0.05, 0.3)],
		window: { x: [-5, 5], y: [-5, 5], t: [0, 4 * pi] },
		note: '把绷紧的细线从圆周上展开，线端描出的轨迹就是渐开线；沿切线放出的长度为 at。',
		meta: v => [`起点 (${fmt(v.a)}, 0)`, '到原点距离 a√(1+t²)', '绘制两圈展开过程，t ∈ [0, 4π]']
	},
	{
		id: 'param-tractrix', name: '曳物线', category: '参数曲线', kicker: 'GEO · 17',
		expression: 'x = a(t−tanh t)，y = a/cosh t', mode: 'parametric', fx: 'a*(t-tanh(t))', fy: 'a/cosh(t)',
		params: [p('a', '切线段长度 a', 0.5, 2, 0.1, 1.5)],
		window: { x: [-6.5, 6.5], y: [-0.5, 2.5], t: [-4, 4] },
		note: '曲线上一点到其切线与 x 轴交点的距离恒为 a；曲线向两侧延伸时逐渐贴近 x 轴。',
		meta: v => [`最高点 (0, ${fmt(v.a)})`, 'y > 0，x 轴为渐近线', 't = 0 两侧构成关于 y 轴对称的两支']
	},
	{
		id: 'param-folium-loop', name: '笛卡尔叶形线的闭环', category: '参数曲线', kicker: 'GEO · 18',
		expression: 'x = 3a sin t cos²t/(sin³t+cos³t)，y = 3a sin²t cos t/(sin³t+cos³t)', mode: 'parametric',
		fx: '3*a*sin(t)*cos(t)^2/(sin(t)^3+cos(t)^3)', fy: '3*a*sin(t)^2*cos(t)/(sin(t)^3+cos(t)^3)',
		params: [p('a', '叶形尺度 a', 0.5, 3, 0.1, 2)],
		window: { x: [-0.5, 5], y: [-0.5, 5], t: [0, pi / 2] },
		note: '方程 x³+y³=3axy 的第一象限闭环。用有界角参数替代无界有理参数，避免跨越其他分支的渐近线。',
		meta: v => [`对称轴 y = x`, `与对称轴相交于 (${fmt(1.5 * v.a)}, ${fmt(1.5 * v.a)})`, '这里只展示第一象限闭环，不包含无界分支']
	}
]
