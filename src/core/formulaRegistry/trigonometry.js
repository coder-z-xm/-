const p = (key, label, min, max, step, initial) => ({ key, label, min, max, step, initial })
const trigWindow = { x: [-2 * Math.PI, 2 * Math.PI], y: [-4, 4] }

export default [
	{
		id: 'sine-transform', name: '正弦函数的四种变换', category: '三角函数及组合', kicker: 'TRIG · 01',
		expression: 'y = A·sin(Bx + φ) + D', mode: 'cartesian', fx: 'a*sin(b*x+c)+d',
		params: [p('a', '振幅 A', 0.5, 3, 0.1, 1), p('b', '频率系数 B', 0.5, 3, 0.1, 1), p('c', '相位 φ（rad）', -3.2, 3.2, 0.1, 0), p('d', '中线 D', -1, 1, 0.1, 0)],
		window: trigWindow,
		note: '振幅为 A，周期为 2π/B，中线为 y = D；横向位移是 −φ/B，不能直接把 φ 当作位移。'
	},
	{
		id: 'cosine-transform', name: '余弦函数的相位', category: '三角函数及组合', kicker: 'TRIG · 02',
		expression: 'y = A·cos(Bx + φ)', mode: 'cartesian', fx: 'a*cos(b*x+c)',
		params: [p('a', '振幅 A', 0.5, 3, 0.1, 1), p('b', '频率系数 B', 0.5, 3, 0.1, 1), p('c', '相位 φ（rad）', -3.2, 3.2, 0.1, 0)],
		window: trigWindow,
		compare: [{ fx: 'a*sin(b*x+c)', dashed: true, label: '同参数正弦' }],
		note: '同频率的余弦与正弦相差 π/2 相位；相位为 0 时，余弦在原点达到峰值，正弦通过原点。'
	},
	{
		id: 'tangent', name: '正切函数与周期断点', category: '三角函数及组合', kicker: 'TRIG · 03',
		expression: 'y = A·tan(Bx)', mode: 'cartesian', fx: 'a*tan(b*x)',
		params: [p('a', '纵向伸缩 A', 0.5, 2, 0.1, 1), p('b', '频率系数 B', 0.5, 2, 0.1, 1)],
		window: trigWindow,
		note: '周期为 π/B；当 Bx = π/2 + nπ 时无定义。每一支曲线单独递增，渐近线两侧不能连接。'
	},
	{
		id: 'cotangent', name: '余切函数与反向变化', category: '三角函数及组合', kicker: 'TRIG · 04',
		expression: 'y = A·cot(Bx) = A·cos(Bx)/sin(Bx)', mode: 'cartesian', fx: 'a*cos(b*x)/sin(b*x)',
		params: [p('a', '纵向伸缩 A', 0.5, 2, 0.1, 1), p('b', '频率系数 B', 0.5, 2, 0.1, 1)],
		window: trigWindow,
		note: '周期为 π/B；Bx = nπ 时无定义。与正切不同，在 A、B 为正时，每一支余切曲线递减。'
	},
	{
		id: 'rectified-sine', name: '正弦绝对值与周期减半', category: '三角函数及组合', kicker: 'TRIG · 05',
		expression: 'y = A|sin(Bx)|', mode: 'cartesian', fx: 'a*abs(sin(b*x))',
		params: [p('a', '峰值 A', 0.5, 3, 0.1, 1), p('b', '频率系数 B', 0.5, 3, 0.1, 1)],
		window: { x: trigWindow.x, y: [-0.5, 3.5] },
		note: '绝对值把负半波翻到 x 轴上方，周期从 2π/B 变为 π/B，零点处形成折角。'
	},
	{
		id: 'sine-cosine-sum', name: '同频正弦余弦的合成', category: '三角函数及组合', kicker: 'TRIG · 06',
		expression: 'y = a·sin(x) + b·cos(x)', mode: 'cartesian', fx: 'a*sin(x)+b*cos(x)',
		params: [p('a', '正弦权重 a', -2, 2, 0.1, 1), p('b', '余弦权重 b', -2, 2, 0.1, 1)],
		window: trigWindow,
		note: '两个同频函数的和仍是同频正弦型函数，振幅为 √(a²+b²)；调整权重会同时改变振幅和相位。'
	},
	{
		id: 'two-frequency-sum', name: '双频函数叠加', category: '三角函数及组合', kicker: 'TRIG · 07',
		expression: 'y = sin(x) + a·sin(nx)', mode: 'cartesian', fx: 'sin(x)+a*sin(n*x)',
		params: [p('a', '第二项权重 a', 0, 1, 0.1, 0.5), p('n', '整数频率倍数 n', 2, 6, 1, 3)],
		window: { x: trigWindow.x, y: [-2.5, 2.5] },
		note: '第二项在一个基础周期内振动 n 次；整数频率比让总图像以 2π 为一个周期，a 控制细节的强弱。'
	},
	{
		id: 'beat-envelope', name: '相近频率与拍形包络', category: '三角函数及组合', kicker: 'TRIG · 08',
		expression: 'y = sin((1+d)x) + sin((1−d)x)', mode: 'cartesian', fx: 'sin((1+d)*x)+sin((1-d)*x)',
		params: [p('d', '半频率差 d', 0.05, 0.5, 0.05, 0.2)],
		window: { x: [-20, 20], y: [-2.5, 2.5] },
		compare: [{ fx: '2*cos(d*x)', dashed: true, label: '有符号包络 2cos(dx)' }, { fx: '-2*cos(d*x)', dashed: true, label: '另一侧包络' }],
		note: '和差化积给出 y = 2sin(x)cos(dx)；d 越小，外层包络变化越慢，曲线始终位于两条包络之间。'
	},
	{
		id: 'amplitude-modulation', name: '振幅调制与包络', category: '三角函数及组合', kicker: 'TRIG · 09',
		expression: 'y = (1 + m·cos(x))·sin(kx)', mode: 'cartesian', fx: '(1+m*cos(x))*sin(k*x)',
		params: [p('m', '包络深度 m', 0, 1, 0.1, 0.6), p('k', '整数频率 k', 2, 6, 1, 4)],
		window: { x: trigWindow.x, y: [-2.5, 2.5] },
		compare: [{ fx: '1+m*cos(x)', dashed: true, label: '上包络' }, { fx: '-(1+m*cos(x))', dashed: true, label: '下包络' }],
		note: '快速正弦项的振幅由缓慢余弦项控制；m = 0 时包络为常数，m = 1 时包络会触及零。'
	},
	{
		id: 'frequency-modulation', name: '非匀速相位与疏密变化', category: '三角函数及组合', kicker: 'TRIG · 10',
		expression: 'y = sin(kx + m·sin(x))', mode: 'cartesian', fx: 'sin(k*x+m*sin(x))',
		params: [p('k', '基础频率 k', 2, 5, 1, 3), p('m', '相位扰动 m', 0, 2, 0.1, 1)],
		window: { x: trigWindow.x, y: [-1.5, 1.5] },
		note: '振幅始终为 1；相位的变化速度为 k + mcos(x)，因此波峰疏密随位置变化，而非振幅变化。'
	},
	{
		id: 'sine-squared', name: '正弦平方与倍角关系', category: '三角函数及组合', kicker: 'TRIG · 11',
		expression: 'y = sin²(Bx) = (1 − cos(2Bx))/2', mode: 'cartesian', fx: 'sin(b*x)^2',
		params: [p('b', '频率系数 B', 0.5, 3, 0.1, 1)],
		window: { x: trigWindow.x, y: [-0.25, 1.25] },
		compare: [{ fx: '(1-cos(2*b*x))/2', dashed: true, label: '倍角恒等式右侧' }],
		note: '平方使函数值落在 [0, 1]，周期减半为 π/B；实线与虚线重合，验证降幂恒等式。'
	},
	{
		id: 'sine-cosine-product', name: '正弦余弦积与倍角', category: '三角函数及组合', kicker: 'TRIG · 12',
		expression: 'y = sin(Bx)cos(Bx) = sin(2Bx)/2', mode: 'cartesian', fx: 'sin(b*x)*cos(b*x)',
		params: [p('b', '频率系数 B', 0.5, 3, 0.1, 1)],
		window: { x: trigWindow.x, y: [-0.8, 0.8] },
		compare: [{ fx: 'sin(2*b*x)/2', dashed: true, label: '正弦倍角公式右侧' }],
		note: '两个同频函数相乘后得到二倍频，振幅为 1/2；与函数相加时的合成规律不同。'
	},
	{
		id: 'damped-sine-function', name: '指数包络下的正弦函数', category: '三角函数及组合', kicker: 'TRIG · 13',
		expression: 'y = exp(−kx)·sin(Bx)，x ≥ 0', mode: 'cartesian', fx: 'exp(-k*x)*sin(b*x)',
		params: [p('k', '包络衰减率 k', 0.1, 0.8, 0.1, 0.3), p('b', '频率系数 B', 1, 5, 0.1, 3)],
		window: { x: [0, 12], y: [-1.2, 1.2] },
		compare: [{ fx: 'exp(-k*x)', dashed: true, label: '上包络' }, { fx: '-exp(-k*x)', dashed: true, label: '下包络' }],
		note: '仅观察 x ≥ 0；正弦项保持等间隔的零点，指数项让峰值逐渐减小，曲线被两条包络夹住。'
	}
]
