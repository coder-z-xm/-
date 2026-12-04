// Polar fx is a radius r(theta), converted to (r cos theta, r sin theta) by formulaGraph.
// Reference checks: https://mathworld.wolfram.com/Lituus.html and /Cochleoid.html
// https://mathworld.wolfram.com/RightStrophoid.html and /CissoidofDiocles.html
const pi = Math.PI
const p = (key, label, min, max, step, initial) => ({ key, label, min, max, step, initial })
const fmt = value => Number(value.toFixed(3)).toString()

export default [
	{
		id: 'polar-archimedean', name: '阿基米德螺线', category: '极坐标曲线', kicker: 'POL · 01',
		expression: 'r = a+bθ', mode: 'polar', fx: 'a+b*theta',
		params: [p('a', '起始半径 a', 0, 2, 0.1, 0), p('b', '径向增长 b', 0.05, 0.4, 0.01, 0.2)],
		window: { x: [-6, 6], y: [-6, 6], t: [0, 6 * pi] },
		note: '角度每增加相同的量，半径增加相同的量；相邻两圈的径向间隔恒为 2πb。',
		meta: v => [`圈间距 ${fmt(2 * pi * v.b)}`, `起始半径 ${fmt(v.a)}`, '绘制角度 [0, 6π]，共三圈']
	},
	{
		id: 'polar-logarithmic', name: '对数螺线', category: '极坐标曲线', kicker: 'POL · 02',
		expression: 'r = a·e^(bθ)', mode: 'polar', fx: 'a*exp(b*theta)',
		params: [p('a', '起始半径 a', 0.1, 1, 0.05, 0.5), p('b', '指数增长 b', -0.2, 0.2, 0.01, 0.15)],
		window: { x: [-6, 6], y: [-6, 6], t: [0, 4 * pi] },
		note: '每转一圈，半径乘以相同倍数；b 改变增长速度，b = 0 时退化为圆，b < 0 时向内收缩。',
		meta: v => [`每圈半径倍率 ${fmt(Math.exp(2 * pi * v.b))}`, v.b === 0 ? 'b = 0：圆' : v.b > 0 ? '随 θ 增大向外扩张' : '随 θ 增大向内收缩', '定义域 θ ∈ [0, 4π]，r > 0']
	},
	{
		id: 'polar-fermat', name: '费马螺线', category: '极坐标曲线', kicker: 'POL · 03',
		expression: 'r = ±a√θ', mode: 'polar', fx: 'a*sqrt(theta)',
		compare: [{ fx: '-a*sqrt(theta)', dashed: true, label: '负半径分支' }],
		params: [p('a', '尺度 a', 0.2, 1, 0.05, 0.7)],
		window: { x: [-6, 6], y: [-6, 6], t: [0, 8 * pi] },
		note: 'r² 与 θ 成正比，两种半径符号给出相反方向的双臂；随着圈数增加，相邻圈的径向距离逐渐变小。',
		meta: v => [`r² = ${fmt(v.a * v.a)}θ`, '实数半径要求 θ ≥ 0', '虚线负半径等价于把方向再转 π']
	},
	{
		id: 'polar-hyperbolic', name: '双曲螺线', category: '极坐标曲线', kicker: 'POL · 04',
		expression: 'r = a/θ', mode: 'polar', fx: 'a/theta',
		params: [p('a', '尺度 a', 0.5, 2, 0.1, 1)],
		window: { x: [-5, 5], y: [-5, 5], t: [0.25, 8 * pi] },
		note: '半径与角度成反比，向内盘绕越来越密；θ = 0 是奇点，本卡从 θ = 0.25 开始绘制。',
		meta: v => [`rθ = ${fmt(v.a)}`, 'θ 增大时 r → 0', '这里只绘制正角度分支，排除 θ = 0']
	},
	{
		id: 'polar-lituus', name: '连锁螺线', category: '极坐标曲线', kicker: 'POL · 05',
		expression: 'r = a/√θ', mode: 'polar', fx: 'a/sqrt(theta)',
		params: [p('a', '尺度 a', 0.5, 2, 0.1, 1)],
		window: { x: [-6, 6], y: [-6, 6], t: [0.15, 8 * pi] },
		note: 'r²θ 保持不变，半径衰减速度介于常半径与双曲螺线之间；实数定义域要求 θ > 0。',
		meta: v => [`r²θ = ${fmt(v.a * v.a)}`, 'θ 加倍时半径变为原来的 1/√2', '从 θ = 0.15 起绘制，避开奇点']
	},
	{
		id: 'polar-cardioid', name: '极坐标心形线', category: '极坐标曲线', kicker: 'POL · 06',
		expression: 'r = a(1+cos θ)', mode: 'polar', fx: 'a*(1+cos(theta))',
		params: [p('a', '尺度 a', 0.5, 2, 0.1, 1.5)],
		window: { x: [-2, 5], y: [-3.5, 3.5], t: [0, 2 * pi] },
		note: '半径在 θ = π 时缩到 0，产生原点尖点；关于 x 轴对称。这是严格的心形线，区别于三角谐波拼出的爱心轮廓。',
		meta: v => [`最大半径 ${fmt(2 * v.a)}`, `面积 ${fmt(1.5 * pi * v.a * v.a)}`, '尖点 (0, 0)，对称轴为 x 轴']
	},
	{
		id: 'polar-limacon', name: '蚶线与内环', category: '极坐标曲线', kicker: 'POL · 07',
		expression: 'r = a+b cos θ', mode: 'polar', fx: 'a+b*cos(theta)',
		params: [p('a', '常量半径 a', 0, 3, 0.1, 1), p('b', '余弦幅度 b', 0.5, 2, 0.1, 1.5)],
		window: { x: [-3, 6], y: [-4, 4], t: [0, 2 * pi] },
		note: '半径变为负值时，点会画到相反方向，产生内环。拖动 a 穿过 b 与 2b，观察内环、尖点、凹形和凸形之间的变化。',
		meta: v => [v.a < v.b ? 'a < b：有内环（a = 0 时轨迹退化为圆）' : Math.abs(v.a - v.b) < 1e-8 ? 'a = b：心形线尖点' : v.a < 2 * v.b ? 'b < a < 2b：凹形蚶线' : 'a ≥ 2b：凸形蚶线', `半径范围 [${fmt(v.a - v.b)}, ${fmt(v.a + v.b)}]`, '负半径按相反方向解释']
	},
	{
		id: 'polar-rose', name: '玫瑰线', category: '极坐标曲线', kicker: 'POL · 08',
		expression: 'r = a cos(kθ)', mode: 'polar', fx: 'a*cos(k*theta)',
		params: [p('a', '花瓣半径 a', 0.5, 3, 0.1, 2.5), p('k', '整数频率 k', 1, 8, 1, 3)],
		window: { x: [-4, 4], y: [-4, 4], t: [0, 2 * pi] },
		note: '正负半径共同形成花瓣；奇数 k 有 k 瓣，偶数 k 有 2k 瓣。k = 1 时轨迹成为一个经过原点的圆。',
		meta: v => [`花瓣数 ${v.k % 2 === 0 ? 2 * v.k : v.k}`, `最大半径 ${fmt(v.a)}`, v.k === 1 ? '圆心 (a/2, 0)，半径 a/2' : '整数 k 保证在 2π 内闭合']
	},
	{
		id: 'polar-lemniscate', name: '伯努利双纽线', category: '极坐标曲线', kicker: 'POL · 09',
		expression: 'r² = a² cos(2θ)', mode: 'polar', fx: 'a*sqrt(cos(2*theta))',
		params: [p('a', '瓣端距离 a', 0.5, 4, 0.1, 3)],
		window: { x: [-5, 5], y: [-3, 3], t: [0, 2 * pi] },
		note: '只有 cos(2θ) ≥ 0 时存在实数半径；其余角度自动断开，不连接不存在的点。两瓣关于坐标轴对称。',
		meta: v => [`左右端点 (±${fmt(v.a)}, 0)`, `两瓣总面积 ${fmt(v.a * v.a)}`, '原点切线方向 θ = ±π/4']
	},
	{
		id: 'polar-focus-ellipse', name: '以焦点为原点的椭圆', category: '极坐标曲线', kicker: 'POL · 10',
		expression: 'r = p/(1+e cos θ)，0 ≤ e < 1', mode: 'polar', fx: 'p/(1+ecc*cos(theta))',
		params: [p('p', '半通径 p', 0.5, 2, 0.1, 1.5), p('ecc', '离心率 e', 0, 0.8, 0.05, 0.5)],
		window: { x: [-8, 4], y: [-5, 5], t: [0, 2 * pi] },
		note: '原点在焦点而非椭圆中心；离心率越接近 1，远端越长。滑块限制 e ≤ 0.8，保证分母始终为正。',
		meta: v => [`近端距离 ${fmt(v.p / (1 + v.ecc))}`, `远端距离 ${fmt(v.p / (1 - v.ecc))}`, v.ecc === 0 ? 'e = 0：以原点为圆心的圆' : `中心 (${fmt(-v.p * v.ecc / (1 - v.ecc * v.ecc))}, 0)`]
	},
	{
		id: 'polar-cochleoid', name: '蜗线', category: '极坐标曲线', kicker: 'POL · 11',
		expression: 'r = a sin θ/θ', mode: 'polar', fx: 'a*sin(theta)/theta',
		params: [p('a', '尺度 a', 0.5, 4, 0.1, 3)],
		window: { x: [-1.5, 4.5], y: [-2.5, 2.5], t: [0.001, 6 * pi] },
		note: 'sinc 型半径在每个正整数倍 π 处回到原点，形成越来越小的环。θ = 0 可去间断的极限为 a，这里从 0.001 起采样。',
		meta: v => [`lim(θ→0) r = ${fmt(v.a)}`, 'θ = nπ（n 为正整数）时 r = 0', '展示正角度到 6π 的轨迹，不包含负角度分支']
	},
	{
		id: 'polar-cissoid', name: '狄奥克勒斯蔓叶线', category: '极坐标曲线', kicker: 'POL · 12',
		expression: 'r = 2a sin²θ/cos θ', mode: 'polar', fx: '2*a*sin(theta)^2/cos(theta)',
		params: [p('a', '尺度 a', 0.5, 2, 0.1, 1)],
		window: { x: [-0.5, 4.5], y: [-7, 7], t: [-1.45, 1.45] },
		note: '消去角度得到 y² = x³/(2a−x)，原点出现尖点，x = 2a 为渐近线。角度限制在 ±1.45 内以避开 cos θ = 0。',
		meta: v => [`渐近线 x = ${fmt(2 * v.a)}`, '实点横坐标 0 ≤ x < 2a', '关于 x 轴对称；原点为尖点']
	},
	{
		id: 'polar-strophoid', name: '直角蔓叶线', category: '极坐标曲线', kicker: 'POL · 13',
		expression: 'r = a cos(2θ)/cos θ', mode: 'polar', fx: 'a*cos(2*theta)/cos(theta)',
		params: [p('a', '尺度 a', 0.5, 3, 0.1, 2)],
		window: { x: [-4, 4], y: [-7, 7], t: [-1.35, 1.35] },
		note: '原点既是闭环的交点，也是两条无界分支的起点；有理关系为 y² = x²(a−x)/(a+x)。角度不取 ±π/2。',
		meta: v => [`渐近线 x = −${fmt(v.a)}`, `环的右端点 (${fmt(v.a)}, 0)`, '原点有两条切线 y = ±x']
	},
	{
		id: 'polar-superellipse', name: '超椭圆与单位范数球', category: '极坐标曲线', kicker: 'POL · 14',
		expression: 'r = a/(|cos θ|ⁿ+|sin θ|ⁿ)^(1/n)', mode: 'polar', fx: 'a/(abs(cos(theta))^n+abs(sin(theta))^n)^(1/n)',
		params: [p('a', '轴截距 a', 0.5, 3, 0.1, 2), p('n', '指数 n', 0.5, 6, 0.1, 4)],
		window: { x: [-4, 4], y: [-4, 4], t: [0, 2 * pi] },
		note: '曲线满足 |x/a|ⁿ+|y/a|ⁿ=1：n = 1 是菱形，n = 2 是圆，n > 2 趋近圆角方形；n < 1 时图形向内凹。',
		meta: v => [`轴截距 ±${fmt(v.a)}`, v.n < 1 ? '0 < n < 1：内凹，不对应范数' : v.n === 1 ? 'n = 1：L¹ 单位球的缩放' : v.n === 2 ? 'n = 2：欧氏距离圆' : `n = ${fmt(v.n)}：Lⁿ 单位球的缩放`, 'n > 0，分母始终大于 0']
	}
]
