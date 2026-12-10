# 知序 · 笔记管理系统

uni-app（Vue 3）+ uniCloud，当前目标平台为 H5。笔记先写本机 IndexedDB，云账号下再进入同步队列。首次演示数据用于播种，日常编辑走统一笔记数据层。

现有功能包括笔记分类与搜索、Markdown 展示/导出、打印 PDF、回收站、分享与批注、附件管理、知识热力图、知识树和可嵌入正文的交互公式卡片。笔记仓库可批量导入 MD/PDF/PNG/JPG，也可分割源码并把选中片段保存成私有笔记。三维卡片支持独立剖线分析。

笔记仓库的「批量导入」支持选择文件、递归导入文件夹和导入预处理包，按相对目录保留笔记分类层级。[Go 离线工具与预生成演示包](tools/md-import/README.md)负责 Markdown 批量预处理与打包，前端沿用原有 JS 解析器与逐条保存流程；无需安装 Go 也能选择示例 JSON 演示导入。

## 本地运行与验证

使用 HBuilderX 导入本项目目录，运行到浏览器；也可复用本机 HBuilderX 工具链：

```sh
node scripts/h5.mjs serve --port 5173
node scripts/verify.mjs
node scripts/h5.mjs build
```

脚本无需安装项目依赖。工具链不在常见位置时设置 `HBUILDERX_HOME`。生产输出为 `unpackage/dist/build/h5`，不提交构建产物。

## 云端与协作

账号、笔记、社交、附件和批注已有云端代码，部署依赖与权限验收见 [uniCloud 部署说明](uniCloud-alipay/README.md)。CLI 构建不注入 HBuilderX 服务空间，编译或 mock 测试通过不能证明云端和跨浏览器同步已验收；本机旧笔记需显式迁移，附件需单独上传。

剩余需求与验收边界见 [待办事项](待办事项.md)、[阶段清单](指令集/stage.md)和[问题记录](指令集/problem.md)。协作关键词与 Git 规则见 [fast.md](指令集/fast.md)，修改记录及课程 AI 使用记录分别维护在 `指令集/log.md` 和 `AI_details/AI_LOG.md`。当前配色保持不变。
