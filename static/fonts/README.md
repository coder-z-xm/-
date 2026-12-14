# 界面字体

最新要求：**全站英文统一使用用户桌面「英文字体」目录提供的 Söhne，中文保留原 JetBrains / Inter 界面的无衬线字体回退**。英文标题、正文、标签、源码和打印使用同一字体，数学排版继续由 KaTeX 字库负责。

- `src/assets/fonts/Sohne.woff2`：原始可变字体，wght 轴 1–1000，默认 280.8。
- `src/assets/fonts/Sohne-BuchKursiv.woff2`：原始斜体，字重 400。
- 使用 `Sohne` 名称注册，限制为拉丁字符与常见英文标点，不覆盖中文。
- 字体文件原样复制，不改变字形；原目录的来源及授权说明保存在 `Sohne-source.txt`。
- 运行时加载本地构建资源，打印复制同一组字体声明并等待字体加载完成。

下面的 LaTeX 与 Merriweather 记录属于此前方案，其普通界面和打印声明已停用；保留历史资源和原许可证。

JetBrains Sans / Inter 没有在项目中内置；中文实际使用设备支持的 PingFang SC、Microsoft YaHei 或系统无衬线字体。这是原界面的字体回退方式，并非另行安装了 OpenAI 中文字体。

英文正文复用 `src/vendor/katex/fonts/KaTeX_Main-*.woff2`，通过独立 `Zhixu LaTeX` 字体名注册正常、斜体、粗体和粗斜体；这是 Computer Modern 风格的字形，并非将普通英文送入数学公式渲染。声明仅用于拉丁字符，中文保持系统回退。原字体与许可证说明见 `src/vendor/katex/README.md`。LaTeX 是排版系统的名称，这里按用户意图使用其常见字体风格。

英文大标题 Merriweather 以本地 WOFF 加载，运行时不请求 Google Fonts：

- `src/assets/fonts/Merriweather-Variable.woff`：正常体，字重 300–900。
- `src/assets/fonts/Merriweather-Italic-Variable.woff`：斜体，字重 300–900。
- 字体保留原始可变轴与字形；只将官方 TTF 用 fontTools 4.69.1 转为 WOFF 容器，未改绘字形。
- `Merriweather-OFL.txt`：随字体保留的 SIL Open Font License。

字体二进制放在 `src/assets/fonts/` 由构建器输出一次，避免 `static/` 复制和 CSS 资源处理产生双份文件。许可证保留在本目录。

当前 `--font-body`、`--font-display`、`--font-mono` 和 `--font-code` 均优先使用 Söhne；中文回退列表保持各处此前的设置。

首页最大标题的字效改编自用户桌面 `openai字效/index.html`：逐字轮廓、节点圆点、实心填充与悬停恢复时序。固定文案「让每个想法 / 都有自己的位置。」使用本机 Microsoft YaHei 的矢量轮廓，保存为 `src/data/heroWordmark.json`；仅为这 13 字的标题图形，不分发系统字体文件，不影响正文回退。`components/hero-wordmark/hero-wordmark.vue` 提供可读的标题标签、触摸点按效果和减少动态效果支持。

官方来源：

- [Merriweather 元数据](https://github.com/google/fonts/blob/main/ofl/merriweather/METADATA.pb)
- [Merriweather 正常体](https://github.com/google/fonts/blob/main/ofl/merriweather/Merriweather%5Bopsz%2Cwdth%2Cwght%5D.ttf)
- [Merriweather 斜体](https://github.com/google/fonts/blob/main/ofl/merriweather/Merriweather-Italic%5Bopsz%2Cwdth%2Cwght%5D.ttf)
- [Merriweather 许可证](https://github.com/google/fonts/blob/main/ofl/merriweather/OFL.txt)
- [Caveat 元数据](https://github.com/google/fonts/blob/main/ofl/caveat/METADATA.pb)
