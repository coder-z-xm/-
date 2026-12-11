# Markdown 离线预处理

**Go 实现 Markdown 批量预处理与打包，前端完成导入保存。** Vue/JS 仍是应用主体；Go CLI 只使用标准库，独立离线运行。Markdown、`zhixu-card` 和正文卡片标记全部按原文交给现有 JS 解析器。

## 无需安装 Go 的演示

1. 启动知序 H5，打开「笔记仓库 → 批量导入 → 导入预处理包」。
2. 选择本目录的 [`examples/demo.import.json`](examples/demo.import.json)。
3. 包内有普通中文笔记、重复副本和二次函数交互卡片，共 3 个文件；重复内容保留并提示。
4. 查看逐条处理记录和保存结果，打开「二次函数」查看交互卡片。「批量导入 → 选择文件」保留原来的文件导入功能。

「批量导入 → 选择文件夹」可直接选择原资料目录，递归导入 MD / PDF / PNG / JPG，其他格式数量会显示在结果中。按相对路径建立分类，例如 `离散数学/第1章/例题.md` 保存到 `离散数学/第1章`；仓库自动显示层级目录，选择父目录可浏览其全部子目录，按目录/文件名自然排序，同名文件分开保存。目录从已保存的分类路径重建，刷新和正常同步后仍可恢复；Go 包中的相对目录也采用相同规则。文件夹最多扫描 1000 个文件，单批最多导入 100 个支持的文件，原文件大小限制继续生效；较大的资料集请选择子目录分批导入。分类路径不截断，超过既有云端分类 40 字符上限时保留本机并由原同步逻辑提示。

真实用例采用用户指定的 `C:\Users\15704\Desktop\离散数学`，递归读取 12 个 MD（包括 `_work` 内的校对报告和笔记目录），12 个通过，0 个拒绝，0 个重复。生成包保存在项目本地 `.codex_tmp/md-import/离散数学.import.json`，原资料保持只读；该包不纳入源码。

## 运行（Go 1.22 或更新版本）

从项目根目录执行：

```powershell
cd tools/md-import
go test -v ./...
go run . -input examples/input -output examples/demo.import.json
```

处理自己的资料，或编译独立 CLI：

```powershell
New-Item -ItemType Directory -Force ../../.codex_tmp/md-import
go build -o ../../.codex_tmp/md-import/md-import.exe .
../../.codex_tmp/md-import/md-import.exe -input 'C:\Users\15704\Desktop\离散数学' -output '../../.codex_tmp/md-import/离散数学.import.json'
```

`-input` 必须是目录，递归扫描 `.md`（大小写均可），不跟随符号链接。输出目录需预先存在。CLI 退出码：`0` 全部通过（允许重复），`2` 部分文件拒绝但仍生成包，`1` 扫描/写入等整体失败；`go run` 会另行包装非零退出状态。超过 1000 个 MD 时明确失败，请分目录运行。

## schemaVersion 1 和限制

顶层字段为 `schemaVersion`、`files`、`results`、`summary`：

- `files`：每项包含 `filename`、`relativePath`（正斜线）、`markdown`、`sourceSize`、`size`、`sha256`。不包含绝对路径、账号、权限或笔记 ID。
- `sourceSize` 是原文件字节数，`size` 是移除开头 BOM、将 CRLF/CR 改为 LF 后的 UTF-8 字节数；SHA-256 对规范化正文的 UTF-8 字节计算。正文不截断，不解析，不修改卡片。
- `results`：每个文件都有 `ready` 或 `rejected` 状态；错误原因见 `code/message`，重复项的 `duplicateOf` 指向首次出现的相对路径，重复正文仍在 `files` 中。
- `summary`：扫描、可导入、拒绝和重复数量。编码只支持 UTF-8；空白正文、NUL、错误编码、符号链接、文件/总量超限会明确记录。目录读取失败、危险文件名及扫描数量超限会整体报错。
- 每个原 MD ≤ **512 KiB**；每包可导入 ≤ **100 文件**，规范化正文合计 ≤ **4 MiB**；最终 JSON ≤ **8 MiB**（含转义和处理记录）；处理记录 ≤ **1000 项**。超过总 JSON 上限会整体失败，已有输出不会被部分内容覆盖。

前端重新校验版本、字段、相对路径、数量、实际 UTF-8 字节数、SHA-256 和结果统计；整包校验通过后才构造文件，交给原有 `importFilesAsNotes`。每篇新建笔记的 ID 和权限由前端当前账号与原有保存逻辑决定，默认私有；进度、取消、切号中止、单条保存失败反馈继续复用。包内容无法指定账号、权限或已有笔记 ID。相对图片链接按原 Markdown 保留，本工具不打包图片/PDF；需要附件时仍用原直接导入入口。

## 前端验证

从项目根目录执行：

```powershell
node --test tests/md-import-package.test.mjs tests/import-folders.test.mjs tests/batch-import.test.mjs tests/file-import.test.mjs
node scripts/verify.mjs
node scripts/h5.mjs build
```

测试覆盖 Go 生成包与直接导入的正文/卡片一致性、中文路径、BOM/换行、重复保留、空文件、字节/数量限制、错误包/编码/哈希、取消与账号切换。Go 的符号链接测试在系统禁止创建测试链接时会标记跳过。

最新前端验证（2026-12-11）：全量 714 项 JS 行为测试及 H5 构建通过。此前 Go 测试与 `go vet` 通过，Windows 未授权创建测试符号链接的一项测试跳过；本轮 Go 实现未改。

独立 Chrome 中，预生成 demo 包三篇全部私有保存，交互公式与重复提示正常；用户指定资料的 12 篇 Go 包实际写入隔离测试 IndexedDB，逐篇正文/卡片与同一 JS 解析器结果一致，目录也完整保留。资料子目录 `_work/review` 的 5 个 MD 和 14 个 PNG 通过「选择文件夹」保存，刷新后 `review` / `review/img` 层级和私有状态保留。原资料保持只读，用户日常浏览器数据库未改。完整「离散数学」目录有 307 文件，其中 259 个支持的文件超过单批 100 上限，会明确拒绝，请分子目录选择；只导入 Markdown 时可直接使用对应 Go 包。

代码量按最终文件的物理行统计：`main.go` **224 行**（含 11 空行、3 注释行；非空非注释 210 行），`main_test.go` **162 行**。核心统计不包含测试、说明、示例和生成包。
