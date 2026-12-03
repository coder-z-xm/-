# uniCloud 部署说明 · 知序

> 本文件只写「在 HBuilderX / uniCloud 控制台要做什么」。代码与业务说明见 `指令集/log.md`。
> 云函数与 schema 的「上传部署」由项目负责人在 HBuilderX 中执行，agent 不代操作。

## 目录

```text
uniCloud-alipay/
├── database/
│   ├── notes.schema.json          # 笔记集合
│   ├── zhixu-users.schema.json    # 账号集合（客户端不可直读）
│   ├── notes.index.json           # notes 复合索引（HBuilderX 3.97+ 规范）
│   └── JQL查询.jql                 # 控制台调试查询示例
└── cloudfunctions/
    ├── common/zhixu-auth-core/    # 密码哈希、token、参数校验
    ├── zhixu-auth/                # 注册 / 登录 / 资料
    └── zhixu-notes/               # 笔记 CRUD / 公开广场 / 乐观锁
```

## 部署顺序

1. **确认服务空间**：HBuilderX 中 `uniCloud-alipay` 已关联目标服务空间。
2. **上传 schema**：
   - 右键 `database/notes.schema.json` → 上传 DB Schema；
   - 右键 `database/zhixu-users.schema.json` → 上传 DB Schema；
   - 在 uniCloud 控制台确认出现 `notes` 与 `zhixu-users` 两个集合。
3. **初始化云数据库（含索引）**：右键 `database` 目录 → 初始化云数据库。HBuilderX 3.97+ 会读取 `notes.index.json` 创建以下两个复合索引（`db_init.json` 已废弃，不要再用）：
   - `notes`：`owner_id` 升序 + `updated_at` 降序（服务「我的笔记」）；
   - `notes`：`shared` 升序 + `updated_at` 降序（服务共享广场）；
   - `zhixu-users`：`_id` 默认索引即可（账号 `_id` 由用户名哈希派生，不需要额外唯一索引）。
   - **兜底**：若初始化失败或控制台没出现索引，再到 uniCloud 控制台 → 云数据库 → 集合 → 索引 → 新建，按上面的字段手动建。索引只支持新建，不支持改删。
4. **上传公共模块**：右键 `cloudfunctions/common/zhixu-auth-core` → 上传公共模块。
5. **上传云对象**（HBuilderX 里同样右键上传部署）：
   - 右键 `cloudfunctions/zhixu-auth` → 上传部署；
   - 右键 `cloudfunctions/zhixu-notes` → 上传部署。
   - 两个目录是**云对象**，入口文件必须是 `index.obj.js`（不是 `index.js`）；写成 `index.js` 会被当成普通云函数，`uniCloud.importObject` 调用时报 `require(...).main is not a function`。
6. **配置 token 密钥（建议）**：
   - 在云函数控制台给 `zhixu-auth` 与 `zhixu-notes` 配置**同一个**环境变量 `ZHIXU_TOKEN_SECRET`（随机长字符串）；
   - 未配置时会使用 `zhixu-auth-core/index.js` 里的课程默认值，知道仓库内容的人可以伪造 token，正式演示前请替换。
7. **运行验证**：HBuilderX → 运行 → 运行到浏览器，打开「我的 → 登录 / 注册」注册账号，登录后点「云端同步」。
   - 不要用命令行 CLI 构建出的静态 H5 包测试云函数：CLI 构建不注入服务空间，登录会提示未关联服务空间；这是运行方式问题，不是代码问题。

## 数据与权限

### notes

| 字段 | 说明 |
| --- | --- |
| `_id` | 客户端生成的笔记 ID（UUID / `n_xxx`） |
| `title` / `content` / `summary` / `category` / `tags` | 笔记内容 |
| `owner_id` | 作者 uid |
| `author_name` | 作者昵称快照 |
| `shared` / `status` | 是否公开；公开即 `published` |
| `version` | 云端版本号，每次更新 +1，用于乐观锁 |
| `created_at` / `updated_at` | 时间戳 |

- 云端不存 `images` / `watermark`：附件仍只在本机，分享水印尚未接入云端；schema、云对象白名单与客户端 `toCloudPayload` 三处保持一致。
- 匿名只能读 `shared === true`；
- 登录用户可读自己的全部笔记；
- 只有 `owner_id === 当前 uid` 才能改 / 删；
- 客户端直接访问数据库时 `auth.uid` 为空（项目使用自定义 token），写操作会被 schema 拒绝；实际读写统一走 `zhixu-notes` 云对象。

### zhixu-users

| 字段 | 说明 |
| --- | --- |
| `_id` | `u_` + 用户名 sha256 前 24 位 |
| `username` / `nickname` / `bio` | 账号、昵称、简介 |
| `password_hash` / `password_salt` | scrypt 哈希与随机盐，绝不明文 |
| `created_at` / `updated_at` | 时间戳 |

- schema 对客户端全部关闭读写，只允许云函数访问。

## 客户端同步策略

- 写入顺序：IndexedDB 先落库 → outbox（localStorage）→ 后台推送；
- 登录后拉取「我的笔记 + 公开笔记」，按 `updatedAt` + `cloudVersion` 合并；
- 首次用云端账号登录时，本机 `ownerId === 'local'` 的笔记会补传到云端；
- 更新带 `baseVersion`，冲突时远端时间更晚则采用远端，否则用服务端最新版本号重试（最多 2 次）；
- 断网 / 未登录 / 云函数未部署时，推送保留在 outbox，本地功能不受影响。

## 已知限制

- 附件（PDF / 图片）仍只存本机 IndexedDB，不上传云存储；
- 公开笔记被取消公开或删除后，本机不会自动删除已拉取的副本；
- 没有短信 / 邮箱验证、找回密码、登录频率限制；
- token 有效期 7 天，过期需重新登录；token 存在 localStorage，受 XSS 风险；
- 修改昵称会更新笔记里的 `author_name`，但不会改 `updated_at`，其他设备要等下一次云端刷新才看到新名字。
