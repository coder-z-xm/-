# CLAUDE.md — 知序·笔记管理系统

面向 Claude Code 的项目级说明。**先读 `指令集/fast.md`**——本项目协作规则以 `指令集/` 为准，本文件只做「桥接 + 补充边界」，不与指令集重复。

## 项目是什么
- 知序·笔记管理系统：uni-app（Vue 3）+ uniCloud（支付宝云 `uniCloud-alipay`），目标平台 H5。
- 课程期末大作业，多人协作。前端以 `src/core/notesStore.js`（IndexedDB）为主，`src/data/demo.js` 仅首次播种；本地编辑、登录、权限、文件导入、知识换肤已完成，云端 CRUD、真实账号与文件上传未接入。

## 每次任务必读的协作文档
- `指令集/fast.md` —— 关键词 `UP` / `AILOG` / `PUSH` / `PRB` / `GIT` 的定义与执行顺序（`UP → PUSH → PRB → GIT`）。
- `指令集/log.md` —— **唯一的修改日志**（不要再建 CHANGELOG.md）。
- `指令集/stage.md` —— 阶段清单。
- `指令集/problem.md` —— 问题记录。
- `AI_details/AI_LOG.md` —— 作业要求的 AI 使用日志（六要素），由 `UP` / `AILOG` 维护。

## 修改日志
- 每次实际改动后按 `UP` 约定更新 `指令集/log.md`：顶部新增一条（时间戳 / 修改概括 / 涉及文件 / 代码部分 / 思路与决策）。
- 只记录必要信息，不整段复制代码或提示词原文。

## 编辑路线（路线 A：agent 改代码，HBuilderX 只运行）
- agent 直接修改代码文件；不在 HBuilderX 里手改代码。
- HBuilderX 只用于「运行到浏览器 / 真机调试 / 发布」。

## 高风险文件（改动前先 diff，未经确认不覆盖）
- `manifest.json` —— 含 appid 与云端关联配置，HBuilderX 会回写，谨防丢失。
- `pages.json` —— 页面路由与 tabBar。
- `uni_modules/**` —— 第三方插件，勿手改。
- `uniCloud-alipay/database/*.schema.json` —— 数据库结构，线上变更需谨慎。

## 部署边界（重要）
- 云函数 / schema 的「上传部署」、发布、任何可能计费的操作，**默认由用户在 HBuilderX 里执行**，agent 不擅自部署。
- agent 只负责：改代码文件、commit、更新日志。

## git 约定
- 只有用户明确指示或 `GIT` 关键词时才 `commit` / `push`；其余关键词不碰 git。
- push 前先 `git fetch`，发现冲突立即停下询问，**禁止 force push**。
- 不提交：`unpackage/`、`.hbuilderx/`、`node_modules/`、`.env`、密钥。

## 当前状态
- 阶段 1（前端页面框架 + 本地持久化 / 权限 / 导入 / 首页功能一览 8 卡 / 20 秒连续轮播换肤 / 知识树）已完成；笔记搜索、删除、Markdown / 打印 PDF 导出、分享管理、设置与帮助、关于、关注列表均已接入。
- 目标 1 部分完成：短内容二维码 + 只读分享页（内容随 URL 传入，不写本机）、长内容系统分享 / 复制全文；短链与云端分享页未做。
- 已按根目录 `gpt协作.md` 报告修复本地可靠性问题：阅读隔离、创建竞态、长度上限拒绝、公开状态、原子版本锁、兜底写入失败、队列删除保留、分页、详情按 ID 拉取等；云端行为仍需部署后验证。`gpt协作.md` 已在 `.gitignore` 中，永不提交。
- 阶段 2：服务空间已关联（2026-12-01 用户确认）；自建账号 `zhixu-auth`、笔记 `zhixu-notes` 云对象、`zhixu-users` / `notes` schema 与客户端 outbox 同步已编写并通过本地测试，**schema、索引与云函数尚未上传部署，真实云端未联调**。部署步骤见 `uniCloud-alipay/README.md`。
- 云同步目前是「本地优先 + 后台推送」，不是实时协同；附件仍只存本机。

## 作业硬性要求（期末大作业 2026）
- 必须提交 `AI_details/AI_LOG.md`，逐条记录六要素：任务 → 用的工具 → 提示要点 → AI 给出的方案 → 哪里错了 / 哪里不可靠 → 最终怎么改。
- 最终打包四项：演示文稿 PPT + 完整源码 + 项目报告 PDF + AI-Log；截止 2027-01-03。
- 严禁提交自己看不懂的代码；AI_LOG 条目提交前须由组员核对。
