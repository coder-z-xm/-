const fmt = number => Number(number.toFixed(3)).toString()

export default [
	{
		id: 'quad', name: '二次函数', category: '多项式与代数', kicker: 'QUAD · 02',
		expression: 'y = ax² + bx + c', mode: 'cartesian', fx: 'a*x^2+b*x+c',
		params: [
			{ key: 'a', label: '二次项 a', min: -3, max: 3, step: 0.1, initial: 1 },
			{ key: 'b', label: '一次项 b', min: -6, max: 6, step: 0.1, initial: 0 },
			{ key: 'c', label: '常数项 c', min: -6, max: 6, step: 0.1, initial: 0 }
		],
		window: { x: [-6, 6], y: [-10, 10] },
		note: 'a 决定开口与宽窄，c 改变纵截距；拖动参数，观察判别式与零点。',
		meta(p) {
			if (p.a === 0) {
				if (p.b === 0) return [p.c === 0 ? 'y = 0：所有实数都是零点' : `y = ${fmt(p.c)}：无零点`, 'a = b = 0：常函数，无顶点']
				return ['a = 0：退化为一次函数', `零点 x = ${fmt(-p.c / p.b)}`, '无顶点与对称轴']
			}
			const delta = p.b * p.b - 4 * p.a * p.c
			const vx = -p.b / (2 * p.a)
			const roots = delta < -1e-9 ? '无实数零点' : Math.abs(delta) < 1e-9
				? `重根 x = ${fmt(vx)}` : `零点 ${fmt((-p.b - Math.sqrt(delta)) / (2 * p.a))}、${fmt((-p.b + Math.sqrt(delta)) / (2 * p.a))}`
			return [`Δ = ${fmt(delta)}`, `顶点 (${fmt(vx)}, ${fmt(p.c - p.b * p.b / (4 * p.a))})`, `对称轴 x = ${fmt(vx)}`, roots]
		}
	},
	{
		id: 'exp', name: '指数函数', category: '指数与对数', kicker: 'EXP · 03',
		expression: 'y = aˣ', mode: 'cartesian', fx: 'a^x',
		params: [{ key: 'a', label: '底数 a', min: 0.2, max: 3, step: 0.05, initial: 2 }],
		window: { x: [-4, 4], y: [-1, 8] },
		compare: [{ fx: '(1/a)^x', dashed: true, label: 'y = (1/a)ˣ' }],
		note: '实线与虚线底数互为倒数，关于 y 轴对称。拖动 a 经过 1，观察增减性改变。',
		meta: p => ['过定点 (0, 1)', p.a === 1 ? 'a = 1：退化为常函数 y = 1' : p.a > 1 ? 'a > 1：严格递增' : '0 < a < 1：严格递减', '虚线：y = (1/a)ˣ', p.a === 1 ? '定义域 R，值域 {1}' : '定义域 R，值域 (0, +∞)']
	},
	{
		id: 'power', name: '幂函数', category: '幂函数与根式', kicker: 'POW · 04',
		expression: 'y = xⁿ', mode: 'cartesian', fx: 'x^n',
		params: [{ key: 'n', label: '整数指数 n', min: -2, max: 4, step: 1, initial: 2 }],
		window: { x: [-5, 5], y: [-8, 8] },
		note: '正整数幂、倒数与常函数共用一个滑块。负指数时，曲线在 x = 0 两侧断开。',
		meta: p => ['过定点 (1, 1)', p.n % 2 === 0 ? '偶函数：关于 y 轴对称' : '奇函数：关于原点对称', p.n > 0 ? '定义域 R' : '定义域 x ≠ 0', p.n === 0 ? 'n = 0：y = 1（排除 0⁰）' : p.n < 0 ? 'x = 0 为竖直渐近线' : `整数指数 n = ${p.n}`]
	}
]
