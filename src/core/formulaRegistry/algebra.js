// 代数、指对与双曲函数；参数范围限定在可解释、可稳定采样的区间。
const p = (key, label, min, max, step, initial) => ({ key, label, min, max, step, initial })

export default [
	{
		id: 'linear', name: '一次函数与斜率', category: '多项式与代数', kicker: 'ALG · 01',
		expression: 'y = kx + b', mode: 'cartesian', fx: 'k*x+b',
		params: [p('k', '斜率 k', -3, 3, 0.1, 1), p('b', '纵截距 b', -4, 4, 0.1, 0)],
		window: { x: [-6, 6], y: [-6, 6] },
		note: 'k 表示 x 每增加 1 时 y 的改变量，b 是与 y 轴的交点；k = 0 时得到水平直线。'
	},
	{
		id: 'absolute-vertex', name: '绝对值函数的顶点', category: '多项式与代数', kicker: 'ALG · 02',
		expression: 'y = a|x − h| + k', mode: 'cartesian', fx: 'a*abs(x-h)+k',
		params: [p('a', '伸缩与方向 a', -2, 2, 0.1, 1), p('h', '横移 h', -3, 3, 0.1, 0), p('k', '纵移 k', -3, 3, 0.1, 0)],
		window: { x: [-6, 6], y: [-6, 6] },
		note: '折点位于 (h, k)，a 的符号决定 V 形朝上或朝下，绝对值决定两侧斜率的大小。'
	},
	{
		id: 'cubic-inflection', name: '三次函数与拐点', category: '多项式与代数', kicker: 'ALG · 03',
		expression: 'y = a(x − h)³ + k', mode: 'cartesian', fx: 'a*(x-h)^3+k',
		params: [p('a', '三次项系数 a', -2, 2, 0.1, 1), p('h', '横移 h', -2, 2, 0.1, 0), p('k', '纵移 k', -3, 3, 0.1, 0)],
		window: { x: [-4, 4], y: [-8, 8] },
		note: '当 a ≠ 0 时，(h, k) 同时是拐点与中心对称点；a = 0 时退化为常函数，不再有拐点。'
	},
	{
		id: 'quartic-double-well', name: '四次函数的双谷', category: '多项式与代数', kicker: 'ALG · 04',
		expression: 'y = ax⁴ − bx²', mode: 'cartesian', fx: 'a*x^4-b*x^2',
		params: [p('a', '四次项 a', 0.2, 1.2, 0.1, 0.6), p('b', '二次项 b', 0, 3, 0.1, 2)],
		window: { x: [-3, 3], y: [-8, 8] },
		note: '图像关于 y 轴对称；b > 0 时有两个谷底，位置为 x = ±√(b/2a)，b = 0 时两谷合并。'
	},
	{
		id: 'sqrt-shift', name: '平方根函数的起点', category: '幂函数与根式', kicker: 'ROOT · 01',
		expression: 'y = a√(x − h) + k', mode: 'cartesian', fx: 'a*sqrt(x-h)+k',
		params: [p('a', '纵向伸缩 a', -2, 2, 0.1, 1), p('h', '起点横坐标 h', -2, 2, 0.1, 0), p('k', '起点纵坐标 k', -3, 3, 0.1, 0)],
		window: { x: [-4, 8], y: [-6, 6] },
		note: '实数定义域为 x ≥ h，图像从 (h, k) 向右延伸；a < 0 时向下翻转。'
	},
	{
		id: 'cbrt-shift', name: '立方根函数的平移', category: '幂函数与根式', kicker: 'ROOT · 02',
		expression: 'y = a∛(x − h) + k', mode: 'cartesian', fx: 'a*cbrt(x-h)+k',
		params: [p('a', '纵向伸缩 a', -2, 2, 0.1, 1), p('h', '中心横坐标 h', -2, 2, 0.1, 0), p('k', '中心纵坐标 k', -2, 2, 0.1, 0)],
		window: { x: [-8, 8], y: [-6, 6] },
		note: '立方根对所有实数有定义，负数仍有实立方根；a ≠ 0 时图像关于 (h, k) 中心对称。'
	},
	{
		id: 'reciprocal-shift', name: '倒数函数与渐近线', category: '多项式与代数', kicker: 'RAT · 01',
		expression: 'y = a/(x − h) + k', mode: 'cartesian', fx: 'a/(x-h)+k',
		params: [p('a', '比例系数 a', -3, 3, 0.1, 1), p('h', '竖直渐近线 h', -2, 2, 0.1, 0), p('k', '水平渐近线 k', -2, 2, 0.1, 0)],
		window: { x: [-6, 6], y: [-6, 6] },
		note: 'a ≠ 0 时，两条渐近线是 x = h 与 y = k；x = h 不属于定义域。a = 0 时保留该定义域缺口。'
	},
	{
		id: 'inverse-square', name: '反平方函数', category: '幂函数与根式', kicker: 'RAT · 02',
		expression: 'y = a/(x − h)²', mode: 'cartesian', fx: 'a/(x-h)^2',
		params: [p('a', '比例系数 a', -3, 3, 0.1, 1), p('h', '对称轴 h', -2, 2, 0.1, 0)],
		window: { x: [-6, 6], y: [-5, 5] },
		note: 'x = h 不在定义域；两侧关于 x = h 对称，远离 h 时趋近 0，a 的符号决定图像位于 x 轴哪一侧。'
	},
	{
		id: 'rational-saturation', name: '有理函数的峰与谷', category: '多项式与代数', kicker: 'RAT · 03',
		expression: 'y = ax/(1 + x²)', mode: 'cartesian', fx: 'a*x/(1+x^2)',
		params: [p('a', '纵向伸缩 a', -4, 4, 0.1, 2)],
		window: { x: [-6, 6], y: [-3, 3] },
		note: '分母始终为正，实数范围内没有竖直渐近线；函数为奇函数，在 x = ±1 处达到峰或谷。'
	},
	{
		id: 'rational-removable', name: '可去间断与约分', category: '多项式与代数', kicker: 'RAT · 04',
		expression: 'y = (x² − a²)/(x − a)，x ≠ a', mode: 'cartesian', fx: '(x^2-a^2)/(x-a)',
		params: [p('a', '缺口位置 a', -2, 2, 0.1, 1)],
		window: { x: [-4, 4], y: [-6, 6] },
		compare: [{ fx: 'x+a', dashed: true, label: '延拓后的直线 y = x + a' }],
		note: '约分后与 y = x + a 重合，但原式在 x = a 处仍无定义，缺口坐标为 (a, 2a)；采样图不专门绘制空心点。'
	},
	{
		id: 'upper-semicircle', name: '上半圆与根式定义域', category: '幂函数与根式', kicker: 'ROOT · 03',
		expression: 'y = √(r² − x²)', mode: 'cartesian', fx: 'sqrt(r^2-x^2)',
		params: [p('r', '半径 r', 0.5, 4, 0.1, 3)],
		window: { x: [-5, 5], y: [-1, 5] },
		note: '根号内非负要求 −r ≤ x ≤ r；取正平方根只得到圆的上半支，不能代表整圆。'
	},
	{
		id: 'positive-part', name: '正部函数与分段表达', category: '多项式与代数', kicker: 'PIECE · 01',
		expression: 'y = (x + |x|)/2', mode: 'cartesian', fx: '(x+abs(x))/2',
		params: [], window: { x: [-5, 5], y: [-1, 6] },
		note: '用绝对值表达分段函数：x ≤ 0 时为 0，x ≥ 0 时为 x；在原点连续，但斜率从 0 变为 1。'
	},
	{
		id: 'tent-function', name: '帐篷函数与紧支撑', category: '多项式与代数', kicker: 'PIECE · 02',
		expression: 'y = (|x+a| − 2|x| + |x−a|)/(2a)', mode: 'cartesian', fx: '(abs(x+a)-2*abs(x)+abs(x-a))/(2*a)',
		params: [p('a', '半宽 a', 0.5, 3, 0.1, 2)],
		window: { x: [-5, 5], y: [-0.5, 1.5] },
		note: '顶点固定为 (0, 1)，在 |x| ≥ a 时等于 0；a 只改变底边宽度，图像面积等于 a。'
	},
	{
		id: 'log-base', name: '对数换底与增减性', category: '指数与对数', kicker: 'LOG · 01',
		expression: 'y = logₐx = ln(x)/ln(a)', mode: 'cartesian', fx: 'ln(x)/ln(a)',
		params: [p('a', '底数 a（大于 1）', 1.1, 4, 0.1, 2)],
		window: { x: [-1, 8], y: [-5, 5] },
		compare: [{ fx: 'ln(x)/ln(1/a)', dashed: true, label: '倒数底数 log₁/ₐx' }],
		note: '定义域 x > 0，两条曲线都过 (1, 0)；底数互为倒数时关于 x 轴对称，一条递增、一条递减。'
	},
	{
		id: 'log-shift', name: '自然对数的平移', category: '指数与对数', kicker: 'LOG · 02',
		expression: 'y = ln(x − h) + k', mode: 'cartesian', fx: 'ln(x-h)+k',
		params: [p('h', '横移 h', -2, 2, 0.1, 0), p('k', '纵移 k', -2, 2, 0.1, 0)],
		window: { x: [-4, 8], y: [-5, 5] },
		note: '定义域变为 x > h，竖直渐近线移动到 x = h；图像经过 (h + 1, k)。'
	},
	{
		id: 'gaussian-bell', name: '高斯钟形与宽度', category: '指数与对数', kicker: 'EXP · 05',
		expression: 'y = exp(−((x − m)/s)²)', mode: 'cartesian', fx: 'exp(-((x-m)/s)^2)',
		params: [p('m', '中心 m', -2, 2, 0.1, 0), p('s', '宽度 s', 0.3, 2.5, 0.1, 1)],
		window: { x: [-6, 6], y: [-0.2, 1.3] },
		note: '峰值始终为 1，中心位于 x = m，s 增大使钟形变宽；此式没有归一化系数，不直接作为概率密度。'
	},
	{
		id: 'logistic-sigmoid', name: 'Logistic S 形曲线', category: '指数与对数', kicker: 'EXP · 06',
		expression: 'y = 1/(1 + exp(−k(x − h)))', mode: 'cartesian', fx: '1/(1+exp(-k*(x-h)))',
		params: [p('k', '增长快慢 k', 0.2, 3, 0.1, 1), p('h', '中心 h', -2, 2, 0.1, 0)],
		window: { x: [-6, 6], y: [-0.2, 1.2] },
		note: '曲线严格递增且位于 0 与 1 之间，经过 (h, 1/2)；k 越大，中间过渡越陡，两端逐渐饱和。'
	},
	{
		id: 'softplus', name: 'Softplus 平滑正部', category: '指数与对数', kicker: 'EXP · 07',
		expression: 'y = ln(1 + exp(kx))/k', mode: 'cartesian', fx: 'ln(1+exp(k*x))/k',
		params: [p('k', '平滑参数 k', 0.5, 3, 0.1, 1)],
		window: { x: [-5, 5], y: [-1, 6] },
		compare: [{ fx: '(x+abs(x))/2', dashed: true, label: '正部函数' }],
		note: '虚线是正部函数；k 增大时平滑曲线越来越接近折线，在原点的高度为 ln(2)/k。'
	},
	{
		id: 'exponential-pulse', name: '增长与衰减的竞争', category: '指数与对数', kicker: 'EXP · 08',
		expression: 'y = x·exp(−kx)，x ≥ 0', mode: 'cartesian', fx: 'x*exp(-k*x)',
		params: [p('k', '衰减率 k', 0.3, 2, 0.1, 1)],
		window: { x: [0, 10], y: [-0.2, 1.6] },
		note: '仅观察 x ≥ 0：线性因子先推动增长，指数因子最终使曲线回落；峰值位置是 x = 1/k。'
	},
	{
		id: 'bilateral-exponential', name: '双边指数衰减', category: '指数与对数', kicker: 'EXP · 09',
		expression: 'y = exp(−k|x|)', mode: 'cartesian', fx: 'exp(-k*abs(x))',
		params: [p('k', '衰减率 k', 0.2, 2, 0.1, 1)],
		window: { x: [-6, 6], y: [-0.2, 1.3] },
		note: '峰值位于原点，左右按相同速率衰减；与高斯钟形不同，绝对值使原点形成尖角。'
	},
	{
		id: 'hyperbolic-sine', name: '双曲正弦与奇对称', category: '双曲函数', kicker: 'HYP · 01',
		expression: 'y = sinh(kx)/k', mode: 'cartesian', fx: 'sinh(k*x)/k',
		params: [p('k', '弯曲程度 k', 0.2, 1, 0.1, 0.6)],
		window: { x: [-3, 3], y: [-6, 6] },
		compare: [{ fx: 'x', dashed: true, label: '原点切线 y = x' }],
		note: 'sinh(z) = (exp(z) − exp(−z))/2，是奇函数；这里除以 k，使不同 k 的曲线在原点都有斜率 1。'
	},
	{
		id: 'catenary', name: '双曲余弦与悬链线', category: '双曲函数', kicker: 'HYP · 02',
		expression: 'y = a·cosh(x/a)', mode: 'cartesian', fx: 'a*cosh(x/a)',
		params: [p('a', '形状参数 a', 0.5, 3, 0.1, 1)],
		window: { x: [-4, 4], y: [0, 8] },
		note: 'cosh(z) = (exp(z) + exp(−z))/2；图像为偶函数，最低点是 (0, a)，近似 U 形但并非抛物线。'
	}
]
