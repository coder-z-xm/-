// Quadratic surfaces are rendered by the surface3d branch in formulaGraph.js.
// Standard forms: ellipsoid, one/two-sheet hyperboloids, elliptic paraboloid,
// hyperbolic paraboloid (saddle) and elliptic cone.
// Reference: https://mathworld.wolfram.com/QuadraticSurface.html
const pi = Math.PI
const p = (key, label, min, max, step, initial) => ({ key, label, min, max, step, initial })
const fmt = value => Number(value.toFixed(3)).toString()

function ellipsoidArea(a, b, c) {
	// Knud Thomsen's approximation, p = 1.6075.
	const power = 1.6075
	const ap = Math.pow(a, power), bp = Math.pow(b, power), cp = Math.pow(c, power)
	return 4 * pi * Math.pow((ap * bp + ap * cp + bp * cp) / 3, 1 / power)
}

export default [
	{
		id: 'q3d-ellipsoid', name: '椭球面', category: '二次曲面', kicker: 'Q3D · 01',
		expression: 'x²/a² + y²/b² + z²/c² = 1', mode: 'surface3d', surface: 'parametric',
		fx: 'a*sin(v)*cos(u)', fy: 'b*sin(v)*sin(u)', fz: 'c*cos(v)',
		// Keep the grid off the poles: coincident vertices would collapse the cap quads.
		domain: { u: [0, 2 * pi], v: [0.001, pi - 0.001] }, samples: { u: 32, v: 16 }, flipNormal: true,
		params: [p('a', '半轴 a', 0.5, 3, 0.1, 2), p('b', '半轴 b', 0.5, 3, 0.1, 1.5), p('c', '半轴 c', 0.5, 3, 0.1, 1.2)],
		window: { x: [-3.4, 3.4], y: [-3.4, 3.4], z: [-3.4, 3.4] },
		note: '三个半轴分别控制 x、y、z 方向的长度；三者相等时退化为球面，某一轴很小时压成扁椭球。',
		meta: v => [`体积 V = ${fmt(4 * pi * v.a * v.b * v.c / 3)}`, `表面积 ≈ ${fmt(ellipsoidArea(v.a, v.b, v.c))}`, v.a === v.b && v.b === v.c ? 'a = b = c：球面' : v.a === v.b ? 'a = b：旋转椭球面' : '三轴不等：一般椭球面']
	},
	{
		id: 'q3d-hyperboloid-one', name: '单叶双曲面', category: '二次曲面', kicker: 'Q3D · 02',
		expression: 'x²/a² + y²/b² − z²/c² = 1', mode: 'surface3d', surface: 'parametric', extend: { v: 'hyperbolic' },
		fx: 'a*cosh(v)*cos(u)', fy: 'b*cosh(v)*sin(u)', fz: 'c*sinh(v)',
		domain: { u: [0, 2 * pi], v: [-1.2, 1.2] }, samples: { u: 36, v: 16 }, flipNormal: false,
		params: [p('a', '腰部半轴 a', 0.5, 3, 0.1, 1.5), p('b', '腰部半轴 b', 0.5, 3, 0.1, 1.5), p('c', '高度尺度 c', 0.5, 3, 0.1, 1.2)],
		window: { x: [-3.6, 3.6], y: [-3.6, 3.6], z: [-3.6, 3.6] },
		note: 'z = 0 处是腰围最小的椭圆，向上下两侧张开；它也是直纹面，可以看作一族直线扫出的曲面。',
		meta: v => [`腰部椭圆半轴 (${fmt(v.a)}, ${fmt(v.b)})`, `z = ±${fmt(v.c)} 处截面半轴 (${fmt(v.a * Math.cosh(1))}, ${fmt(v.b * Math.cosh(1))})`, '连通：整个曲面只有一片']
	},
	{
		id: 'q3d-hyperboloid-two', name: '双叶双曲面', category: '二次曲面', kicker: 'Q3D · 03',
		expression: 'z²/c² − x²/a² − y²/b² = 1', mode: 'surface3d', surface: 'parametric', extend: { v: 'hyperbolic' },
		surfaces: [
			{ fx: 'a*sinh(v)*cos(u)', fy: 'b*sinh(v)*sin(u)', fz: 'c*cosh(v)', flipNormal: true },
			{ fx: 'a*sinh(v)*cos(u)', fy: 'b*sinh(v)*sin(u)', fz: '-c*cosh(v)', flipNormal: false }
		],
		domain: { u: [0, 2 * pi], v: [0.001, 1.2] }, samples: { u: 32, v: 10 },
		params: [p('a', '横向尺度 a', 0.5, 3, 0.1, 1.2), p('b', '横向尺度 b', 0.5, 3, 0.1, 1.2), p('c', '顶点距离 c', 0.5, 3, 0.1, 1.5)],
		window: { x: [-3.6, 3.6], y: [-3.6, 3.6], z: [-3.6, 3.6] },
		note: '被 z = ±c 两个顶点分成互不相连的两叶；与单叶双曲面只差一个符号，却从「连成一片」变成「上下分离」。',
		meta: v => [`顶点 (0, 0, ±${fmt(v.c)})`, `|z| ≥ ${fmt(v.c)}`, '两叶不连通：z ≥ c 与 z ≤ −c']
	},
	{
		id: 'q3d-elliptic-paraboloid', name: '椭圆抛物面', category: '二次曲面', kicker: 'Q3D · 04',
		expression: 'z = x²/a² + y²/b²', mode: 'surface3d', surface: 'height',
		fz: 'x^2/a^2 + y^2/b^2', sampleWindow: { x: [-2, 2], y: [-2, 2] }, zLimit: 18, showGrid: true,
		samples: { n: 22 },
		params: [p('a', 'x 方向尺度 a', 0.8, 3, 0.1, 1.5), p('b', 'y 方向尺度 b', 0.8, 3, 0.1, 1.2)],
		window: { x: [-3, 3], y: [-3, 3], z: [-1, 8] },
		note: '水平截面是椭圆，竖直截面是抛物线；a = b 时变成旋转抛物面，像一个开口向上的碗。',
		meta: v => [`顶点 (0, 0, 0)`, `z = 1 处截面半轴 (${fmt(v.a)}, ${fmt(v.b)})`, v.a === v.b ? 'a = b：旋转抛物面' : 'a ≠ b：截面为椭圆']
	},
	{
		id: 'q3d-hyperbolic-paraboloid', name: '双曲抛物面（马鞍面）', category: '二次曲面', kicker: 'Q3D · 05',
		expression: 'z = x²/a² − y²/b²', mode: 'surface3d', surface: 'height',
		fz: 'x^2/a^2 - y^2/b^2', sampleWindow: { x: [-2, 2], y: [-2, 2] }, zLimit: 16, showGrid: true,
		samples: { n: 22 },
		params: [p('a', 'x 方向尺度 a', 0.8, 3, 0.1, 1.5), p('b', 'y 方向尺度 b', 0.8, 3, 0.1, 1.2)],
		window: { x: [-3, 3], y: [-3, 3], z: [-6, 6] },
		note: '沿 x 轴向上弯、沿 y 轴向下弯，原点成为鞍点；它同样是直纹面，两根方向上的直线都完全落在曲面上。',
		meta: v => [`鞍点 (0, 0, 0)`, `沿 x 轴上升，沿 y 轴下降`, v.a === v.b ? 'a = b：旋转对称的鞍面' : 'a ≠ b：两个方向弯曲程度不同']
	},
	{
		id: 'q3d-elliptic-cone', name: '椭圆锥面', category: '二次曲面', kicker: 'Q3D · 06',
		expression: 'x²/a² + y²/b² = z²/c²', mode: 'surface3d', surface: 'parametric', extend: { v: 'linear' },
		surfaces: [
			{ fx: 'a*v*cos(u)', fy: 'b*v*sin(u)', fz: 'c*v', domain: { u: [0, 2 * pi], v: [0.001, 1.2] } },
			{ fx: 'a*v*cos(u)', fy: 'b*v*sin(u)', fz: 'c*v', domain: { u: [0, 2 * pi], v: [-1.2, -0.001] } }
		],
		domain: { u: [0, 2 * pi], v: [-1.2, 1.2] }, samples: { u: 36, v: 8 }, flipNormal: false,
		params: [p('a', 'x 方向尺度 a', 0.5, 3, 0.1, 1.4), p('b', 'y 方向尺度 b', 0.5, 3, 0.1, 1.4), p('c', '高度尺度 c', 0.5, 3, 0.1, 1.2)],
		window: { x: [-3.2, 3.2], y: [-3.2, 3.2], z: [-3.2, 3.2] },
		note: '过原点的上下两叶在顶点相接；水平截面是椭圆，a = b 时变成圆锥面。',
		meta: v => [`顶点 (0, 0, 0)`, `z = ±${fmt(1.2 * v.c)} 处截面半轴 (${fmt(1.2 * v.a)}, ${fmt(1.2 * v.b)})`, v.a === v.b ? 'a = b：圆锥面' : 'a ≠ b：椭圆锥面']
	}
]
