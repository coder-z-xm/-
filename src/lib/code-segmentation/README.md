# 代码分割库

从用户指定的本地 `segplus/common/auto-split.js` 与 `languages.js` 提取，保留原 MIT 许可，只复用功能代码。入口为 `index.js`，不依赖 Vue、DOM、云服务或页面样式。

```js
import { segmentSource, segmentToMarkdown } from './index.js'
const { language, segments } = segmentSource(sourceText, 'main.py')
const markdown = segmentToMarkdown(segments[0], 'main.py', language)
```

- C 系语言按顶层块/声明、Python 按顶层函数/类、SQL 按语句、其余文本按空行块分割。属于启发式分析，不提供完整语法树，也不执行源码。
- 返回片段含标题、说明、1 起始行号、结束行号、行数、代码。入口补齐原分割器省略的行间空白，全部片段用换行拼接后等于原文的 LF 归一化版本；空白文件返回空数组。
- 最多 512K 字符、20000 行、300 片段，超过时明确拒绝，不截断。
- Markdown 导出自动增长代码围栏长度，片段中的代码围栏和 HTML 作为代码保留。
- 界面入口：笔记仓库 → 代码分割。选中片段通过现有 saveNote 保存为私有笔记，受账号隔离和原同步队列约束。
