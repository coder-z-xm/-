// Saddle-shaped and minimal surfaces. The quadric hyperbolic paraboloid and the
// one-sheet hyperboloid already live in quadrics.js; this file adds the rest of
// the saddle family: hyperbolic cylinder, general quadratic saddle, monkey saddle,
// catenoid, helicoid and Enneper surface.
const pi = Math.PI
const p = (key, label, min, max, step, initial) => ({ key, label, min, max, step, initial })
const fmt = value => Number(value.toFixed(3)).toString()

export default [
	{
		id: 'saddle-hyperbolic-cylinder', name: '双曲柱面', category: '鞍面系列', kicker: 'SAD · 01',
		expression: 'x²/a² − y²/b² = 1', mode: 'surface3d', surface: 'parametric', extend: { u: 'linear', v: 'hyperbolic' },
		surfaces: [
			{ fx: 'a*cosh(v)', fy: 'b*sinh(v)', fz: 'h*u' },
			{ fx: '-a*cosh(v)', fy: 'b*sinh(v)', fz: 'h*u' }
		],
		domain: { u: [-1, 1], v: [-1.2, 1.2] }, samples: { u: 10, v: 24 }, cull: false,
		params: [p('a', '横向尺度 a', 0.8, 3, 0.1, 1.8), p('b', '纵向尺度 b', 0.8, 3, 0.1, 1.8), p('h', '半高 h', 1, 3, 0.1, 2)],
		window: { x: [-4.5, 4.5], y: [-4.5, 4.5], z: [-3, 3] },
		note: '把双曲线沿 z 轴平移扫出的柱面；横截面是双曲线，沿 z 方向没有弯曲，因此属于零曲率的鞍形柱面。',
		meta: v => [`两支 x = ±${fmt(v.a)} cosh(v)`, `腰部半轴 (${fmt(v.a)}, ${fmt(v.b)})`, `高度 ±${fmt(v.h)}，沿 z 轴平移不变`]
	},
	{
		id: 'saddle-quadratic-general', name: '一般二次鞍面', category: '鞍面系列', kicker: 'SAD · 02',
		expression: 'z = a x² + b y² + c x y', mode: 'surface3d', surface: 'height',
		fz: 'a*x^2 + b*y^2 + c*x*y', sampleWindow: { x: [-1.8, 1.8], y: [-1.8, 1.8] }, zLimit: 16, showGrid: true,
		samples: { n: 24 },
		params: [p('a', 'x² 系数 a', 0.2, 2, 0.1, 1), p('b', 'y² 系数 b', -2, -0.2, 0.1, -1), p('c', '交叉项 c', -2, 2, 0.1, 0)],
		window: { x: [-3, 3], y: [-3, 3], z: [-8, 8] },
		note: 'a 与 b 异号，Hessian 行列式 4ab − c² 恒小于 0，原点始终是鞍点。c 项让鞍面的主轴绕 z 轴旋转；c = 0 时就是标准双曲抛物面。',
		meta: v => [`判别式 4ab − c² = ${fmt(4 * v.a * v.b - v.c * v.c)}`, `主轴旋转 ${fmt(Math.atan2(v.c, v.a - v.b) / 2)} rad`, v.c === 0 ? 'c = 0：主轴对齐坐标轴' : 'c ≠ 0：鞍面绕 z 轴旋转']
	},
	{
		id: 'saddle-monkey', name: '猴鞍面', category: '鞍面系列', kicker: 'SAD · 03',
		expression: 'z = a(x³ − 3x y²)', mode: 'surface3d', surface: 'height',
		fz: 'a*(x^3 - 3*x*y^2)', sampleWindow: { x: [-2, 2], y: [-2, 2] }, zLimit: 20, showGrid: true,
		samples: { n: 26 },
		params: [p('a', '整体尺度 a', 0.1, 1, 0.05, 0.4)],
		window: { x: [-3, 3], y: [-3, 3], z: [-8, 8] },
		note: '三次鞍点：原点附近有三个上坡和三个下坡方向，旋转 120° 后与自身重合，因此不是二次曲面。',
		meta: v => [`鞍点 (0, 0, 0)`, `极值约 ±${fmt(8 * v.a)}`, '三重对称：旋转 120° 后重合']
	},
	{
		id: 'saddle-catenoid', name: '悬链面', category: '鞍面系列', kicker: 'SAD · 04',
		expression: 'x² + y² = a² cosh²(z/a)', mode: 'surface3d', surface: 'parametric', extend: { v: 'hyperbolic' },
		fx: 'a*cosh(v)*cos(u)', fy: 'a*cosh(v)*sin(u)', fz: 'a*v',
		domain: { u: [0, 2 * pi], v: [-1.6, 1.6] }, samples: { u: 32, v: 18 }, cull: false,
		params: [p('a', '腰部半径 a', 0.5, 2, 0.1, 1)],
		window: { x: [-4.5, 4.5], y: [-4.5, 4.5], z: [-2.5, 2.5] },
		note: '把悬链线绕 z 轴旋转得到的极小曲面；腰部半径最小，向两端张开，高斯曲率处处为负。',
		meta: v => [`腰部半径 ${fmt(v.a)}`, `端点半径 ${fmt(v.a * Math.cosh(1.6))}`, `高度 ${fmt(3.2 * v.a)}`]
	},
	{
		id: 'saddle-helicoid', name: '螺旋面', category: '鞍面系列', kicker: 'SAD · 05',
		expression: 'x = u cos v，y = u sin v，z = c v', mode: 'surface3d', surface: 'parametric', extend: { u: 'symmetric', v: 'linear' },
		fx: 'u*cos(v)', fy: 'u*sin(v)', fz: 'c*v',
		domain: { u: [0, 1.8], v: [-3 * pi, 3 * pi] }, samples: { u: 12, v: 48 }, cull: false,
		params: [p('c', '螺距系数 c', 0.2, 1, 0.1, 0.5)],
		window: { x: [-2.2, 2.2], y: [-2.2, 2.2], z: [-5, 5] },
		note: '直线沿螺旋线扫出的极小曲面，也是直纹面；与悬链面可以通过连续形变互相转换。',
		meta: v => [`螺距 ${fmt(2 * pi * v.c)}`, '径向与高度随视野延伸', `每周上升 ${fmt(2 * pi * v.c)}`]
	},
	{
		id: 'saddle-xy', name: '旋转马鞍面', category: '鞍面系列', kicker: 'SAD · 07',
		expression: 'z = a x y', mode: 'surface3d', surface: 'height',
		fz: 'a*x*y', sampleWindow: { x: [-2, 2], y: [-2, 2] }, zLimit: 16, showGrid: true,
		samples: { n: 24 },
		params: [p('a', '整体系数 a', -2, 2, 0.1, 1)],
		window: { x: [-3, 3], y: [-3, 3], z: [-6, 6] },
		note: '由标准马鞍面 z = x² − y² 绕 z 轴旋转 45° 得到；沿 y = x 上升、沿 y = −x 下降，a 控制整体高度与方向。',
		meta: v => [`鞍点 (0, 0, 0)`, '沿 y = x 上升，沿 y = −x 下降', `a = ${fmt(v.a)}，|a| 越大越陡`]
	},
	{
		id: 'saddle-enneper', name: '恩尼佩尔曲面', category: '鞍面系列', kicker: 'SAD · 06',
		expression: 'x = u − u³/3 + u v²，y = v − v³/3 + v u²，z = u² − v²', mode: 'surface3d', surface: 'parametric', extend: { u: 'cubic', v: 'cubic' },
		fx: 'a*(u - u^3/3 + u*v^2)', fy: 'a*(v - v^3/3 + v*u^2)', fz: 'a*(u^2 - v^2)',
		domain: { u: [-1.6, 1.6], v: [-1.6, 1.6] }, samples: { u: 24, v: 24 }, cull: false,
		params: [p('a', '整体尺度 a', 0.3, 1.5, 0.1, 1)],
		window: { x: [-4.5, 4.5], y: [-4.5, 4.5], z: [-3, 3] },
		note: '经典极小曲面之一，鞍形自交；缩放和平移视野，可以继续观察外围更大的自交片。',
		meta: v => [`尺度 a = ${fmt(v.a)}`, '极小曲面：平均曲率为 0', '中心附近负曲率，边缘出现自交']
	}
]
