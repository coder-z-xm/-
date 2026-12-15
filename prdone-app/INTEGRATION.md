# PRdone Flow 接入与后端交接

入口：知序首页“功能一览”第 08 张、知识功能窗口第 09 页 → `/prdone-app/pages/index/index`。

## 已接入

- 沿用知序子包、app-header / app-footer、Söhne 字体、四套皮肤和深浅模式，不覆盖根 manifest。
- 待办增删改、完成 / 筛选、P0–P2 优先级、PRD 实施顺序及验收清单、Mermaid 高亮 / 预览 / PNG / SVG 导出。
- 清单、PRD 选项、Mermaid 草稿按知序云账号 UID 隔离；退出后回到原有本机键。没有自动认领或清空旧清单。
- 载入示例前保护已有清单，下载不支持的平台给出提示，复制提供原生 uni 回退。Mermaid 源码长度有上限。
- “存为私有笔记”使用 `src/core/notesStore.js` 的 `saveNote`，复用权限、IndexedDB、后台同步队列、失败重试与身份竞态校验。默认私有，分类 PRdone Flow；重复点击在保存期间被拦截。

## 云端与 schema

原桌面 PRdone 只有本地存储，没有独立后端。此次复用知序笔记协议，**不新增平行账号、PRdone 云对象或重复集合**。

生成的 PRD 与普通笔记共用：

- `uniCloud-alipay/cloudfunctions/zhixu-notes/index.obj.js`
- `uniCloud-alipay/cloudfunctions/common/zhixu-auth-core/`
- `uniCloud-alipay/database/zhixu-notes.schema.json`
- 现有 `zhixu-users` / `zhixu-auth` 鉴权。头像修改另需新版 users schema 与 auth，按根后端 README 上传。

待办、工坊草稿仍是本机工作区；只有明确“存为私有笔记”的 PRD 进入现有云同步。不要把清单标成本身已经跨设备同步。

后端由负责人手动同步：在 HBuilderX 检查关联服务空间，核对现有 notes / users schema，增量上传公共鉴权与云对象，勿初始化或清空已有数据。步骤与安全边界见 `../uniCloud-alipay/README.md`。本次没有执行上传、部署或发布。

## 手动验收

1. 云账号 A 添加待办、改优先级、生成 PRD，保存为私有笔记；仓库可打开并编辑，公开开关保持关闭。
2. 等待同步，在另一设备以 A 登录，确认该 PRD 可以读取；直接访问其他账号的私有 PRD 应被拒绝。
3. 切换 B / 退出，确认本机待办和工坊草稿不混入 A；再回 A，数据恢复。
4. H5 预览 Mermaid，下载 PNG / SVG 与 Markdown；不支持 DOM / Canvas 的平台使用复制或存为笔记入口。

本地测试与构建不能替代上述真实云端和真机验收。保留上游 Mermaid MIT 许可证 `static/mermaid.LICENSE.txt`。
