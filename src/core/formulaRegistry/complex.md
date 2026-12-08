# 复平面卡片约定

新增六个可保存参数、播放扫描、嵌入正文及导出分享的注册模板。横轴是输出复数的实部 Re(w)，纵轴是虚部 Im(w)；轨迹按数值采样绘制，点标记显示当前扫描参数值。

| 模板 | 输入与约定 | 输出 |
| --- | --- | --- |
| 单边指数傅里叶变换 | t≥0时 e⁻ᵃᵗ，角频率ω，积分核e⁻ⁱωᵗ | 1/(a+iω) |
| 指数拉普拉斯变换 | 固定σ，沿s=σ+iω竖线扫描；Re(s)>−a | 1/(s+a) |
| 几何序列Z变换 | n≥0时aⁿ，z=ρeⁱθ；ρ=a+gap，|z|>a | z/(z−a) |
| 平方映射 | 输入圆 cₓ+i cᵧ+r eⁱθ | z² |
| 指数映射 | 输入竖线u+iθ | exp(z) |
| 倒数映射 | 输入竖线a+iω，a>0 | 1/z |

当前参数范围始终避开极点，并位于变换示例的收敛域内。傅里叶与拉普拉斯模板在σ=0时一致；Z示例通过收敛几何级数验证。它们用于这些指定信号/映射，不进行任意输入信号的符号变换或复积分求解。

定义核对：[Wolfram 拉普拉斯变换定义](https://mathworld.wolfram.com/LaplaceTransform.html)、[MathWorks 单边Z变换定义](https://www.mathworks.com/help/symbolic/sym.ztrans.html)、[傅里叶变换约定与变换对](https://en.wikipedia.org/wiki/Fourier_transform)。公式在tests/formula-complex.test.mjs中另以数值积分、级数与复数恒等式核验。
