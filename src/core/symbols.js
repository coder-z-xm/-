// Unicode characters only. Insertion leaves Markdown and formula references intact.
const table = (id, name, entries) => ({ id, name, symbols: entries.split(' ').map(entry => {
	const [value, label] = entry.split(':')
	return { value, name: label, code: [...value].map(ch => 'U+' + ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')).join(' ') }
}) })
export const symbolTables = [
	table('math', '数学运算', '±:正负 ∓:负正 ×:乘 ÷:除 ·:点乘 √:平方根 ∛:立方根 ∞:无穷 ≈:约等于 ≠:不等于 ≡:恒等于 ≤:小于等于 ≥:大于等于 ∝:正比 ∑:求和 ∏:连乘 ∫:积分 ∬:二重积分 ∭:三重积分 ∮:闭合积分 ∂:偏导 ∇:梯度 ∆:增量 !:阶乘 ′:一阶导 ″:二阶导'),
	table('sets', '集合与逻辑', '∈:属于 ∉:不属于 ∋:包含元素 ⊂:真子集 ⊆:子集 ⊃:真超集 ⊇:超集 ∪:并集 ∩:交集 ∅:空集 ℕ:自然数 ℤ:整数 ℚ:有理数 ℝ:实数 ℂ:复数 ∀:任意 ∃:存在 ¬:非 ∧:且 ∨:或 ⊕:异或 ⇒:推出 ⇔:等价 ∴:所以 ∵:因为'),
	table('physics', '物理与单位', 'ℏ:约化普朗克常量 ℎ:普朗克常量 ℓ:长度 ℃:摄氏度 ℉:华氏度 °:角度 Å:埃 Ω:欧姆 µ:微 ε:介电常数 μ:磁导率 ρ:密度 σ:电导率 Φ:磁通量 Ψ:波函数 λ:波长 ν:频率 ω:角频率 Δ:变化量 ⊥:垂直 ∥:平行 ⊗:垂直向内 ⊙:垂直向外 ⟨:左角括号 ⟩:右角括号'),
	table('greek-lower', '希腊小写', 'α:alpha β:beta γ:gamma δ:delta ε:epsilon ζ:zeta η:eta θ:theta ι:iota κ:kappa λ:lambda μ:mu ν:nu ξ:xi ο:omicron π:pi ρ:rho σ:sigma τ:tau υ:upsilon φ:phi χ:chi ψ:psi ω:omega ϑ:theta变体 ϕ:phi变体 ς:词尾sigma'),
	table('greek-upper', '希腊大写', 'Α:Alpha Β:Beta Γ:Gamma Δ:Delta Ε:Epsilon Ζ:Zeta Η:Eta Θ:Theta Ι:Iota Κ:Kappa Λ:Lambda Μ:Mu Ν:Nu Ξ:Xi Ο:Omicron Π:Pi Ρ:Rho Σ:Sigma Τ:Tau Υ:Upsilon Φ:Phi Χ:Chi Ψ:Psi Ω:Omega'),
	table('arrows', '箭头与上下标', '←:左箭头 →:右箭头 ↑:上箭头 ↓:下箭头 ↔:双向箭头 ↦:映射 ⇀:向量 ⇌:可逆反应 ⇋:平衡反应 ⁰:上标0 ¹:上标1 ²:平方 ³:立方 ⁴:上标4 ⁵:上标5 ⁶:上标6 ⁷:上标7 ⁸:上标8 ⁹:上标9 ⁿ:上标n ₀:下标0 ₁:下标1 ₂:下标2 ₃:下标3 ₄:下标4 ₅:下标5 ₆:下标6 ₇:下标7 ₈:下标8 ₉:下标9')
]

export function insertCharacter(content, character, cursor) {
	const source = String(content || '')
	let at = Number.isFinite(cursor) ? Math.max(0, Math.min(source.length, Math.floor(cursor))) : source.length
	if (at && /[\uD800-\uDBFF]/.test(source[at - 1]) && /[\uDC00-\uDFFF]/.test(source[at] || '')) at--
	return { content: source.slice(0, at) + character + source.slice(at), cursor: at + character.length }
}
