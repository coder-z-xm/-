// Solid figures share the same surface3d renderer as the quadric surfaces.
// Parametric domains use u for the revolution angle and v for the profile.
const pi = Math.PI
const p = (key, label, min, max, step, initial) => ({ key, label, min, max, step, initial })
const fmt = value => Number(value.toFixed(3)).toString()

export default [
	{
		id: 'solid-sphere', name: '球体', category: '立体几何', kicker: 'SOL · 01',
		expression: 'x² + y² + z² = R²', mode: 'surface3d', surface: 'parametric',
		fx: 'R*sin(v)*cos(u)', fy: 'R*sin(v)*sin(u)', fz: 'R*cos(v)',
		// Stay just off the poles so the cap quads do not collapse to a point.
		domain: { u: [0, 2 * pi], v: [0.001, pi - 0.001] }, samples: { u: 32, v: 16 }, flipNormal: true,
		params: [p('R', '半径 R', 0.8, 3, 0.1, 2)],
		window: { x: [-3.4, 3.4], y: [-3.4, 3.4], z: [-3.4, 3.4] },
		note: '球面上每一点到球心距离都等于 R；任意过球心的平面截出的都是半径为 R 的大圆。',
		meta: v => [`体积 V = ${fmt(4 * pi * v.R ** 3 / 3)}`, `表面积 S = ${fmt(4 * pi * v.R * v.R)}`, `大圆面积 ${fmt(pi * v.R * v.R)}`]
	},
	{
		id: 'solid-cylinder', name: '圆柱体', category: '立体几何', kicker: 'SOL · 02',
		expression: 'x² + y² = R²，0 ≤ z ≤ h', mode: 'surface3d', surface: 'parametric',
		fx: 'R*cos(u)', fy: 'R*sin(u)', fz: 'h*v',
		domain: { u: [0, 2 * pi], v: [0, 1] }, samples: { u: 36, v: 8 }, flipNormal: false,
		params: [p('R', '底面半径 R', 0.5, 2.5, 0.1, 1.5), p('h', '高 h', 1, 5, 0.1, 3)],
		window: { x: [-3, 3], y: [-3, 3], z: [0, 5] },
		note: '侧面展开是一个矩形：宽为底面周长 2πR，高为 h；上下两个底面是半径为 R 的圆。',
		meta: v => [`体积 V = ${fmt(pi * v.R * v.R * v.h)}`, `侧面积 ${fmt(2 * pi * v.R * v.h)}`, `全面积 ${fmt(2 * pi * v.R * (v.R + v.h))}`]
	},
	{
		id: 'solid-cone', name: '圆锥体', category: '立体几何', kicker: 'SOL · 03',
		expression: 'x² + y² = R²(1 − z/h)²，0 ≤ z ≤ h', mode: 'surface3d', surface: 'parametric',
		fx: 'R*(1-v)*cos(u)', fy: 'R*(1-v)*sin(u)', fz: 'h*v',
		domain: { u: [0, 2 * pi], v: [0, 0.999] }, samples: { u: 36, v: 8 }, flipNormal: false,
		params: [p('R', '底面半径 R', 0.5, 2.5, 0.1, 1.5), p('h', '高 h', 1, 5, 0.1, 3)],
		window: { x: [-3, 3], y: [-3, 3], z: [0, 5] },
		note: '侧面母线长 l = √(R²+h²)；把侧面展开成扇形，半径是 l，弧长是底面周长 2πR。',
		meta: v => [`母线 l = ${fmt(Math.hypot(v.R, v.h))}`, `体积 V = ${fmt(pi * v.R * v.R * v.h / 3)}`, `侧面积 ${fmt(pi * v.R * Math.hypot(v.R, v.h))}`]
	},
	{
		id: 'solid-torus', name: '圆环体', category: '立体几何', kicker: 'SOL · 04',
		expression: '(√(x²+y²) − R)² + z² = r²', mode: 'surface3d', surface: 'parametric',
		fx: '(R+r*cos(v))*cos(u)', fy: '(R+r*cos(v))*sin(u)', fz: 'r*sin(v)',
		domain: { u: [0, 2 * pi], v: [0, 2 * pi] }, samples: { u: 36, v: 18 }, flipNormal: false,
		params: [p('R', '环半径 R', 1.2, 3, 0.1, 2), p('r', '管半径 r', 0.2, 1, 0.05, 0.6)],
		window: { x: [-3.4, 3.4], y: [-3.4, 3.4], z: [-2, 2] },
		note: '圆环由半径为 r 的小圆绕距离为 R 的轴旋转而成；R 必须大于 r，中间才会留出孔。',
		meta: v => [`体积 V = ${fmt(2 * pi * pi * v.R * v.r * v.r)}`, `表面积 S = ${fmt(4 * pi * pi * v.R * v.r)}`, `内径 ${fmt(v.R - v.r)}，外径 ${fmt(v.R + v.r)}`]
	}
]
