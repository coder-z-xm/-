# uniCloud 部署说明 · 知序

> 本文件只写「在 HBuilderX / uniCloud 控制台要做什么、怎么验收」。
> 代码与业务演进记录见 `指令集/log.md`；本文件不代替代码审查。
>
> **当前状态：代码已完成并通过本地 Node 测试，尚未在真实 uniCloud 空间部署验收。**
> 云函数 / schema / 索引 / 公共模块的上传、环境变量、云存储 ACL 必须由项目负责人在控制台执行，agent 不代操作。
> **CLI 构建成功、本地测试通过，都不等于云部署验收。**
>
> **Segplus 内置应用：** 前端在 `segplus-app/`，后端 3 个 `segplus-*` 云对象、`segplus-core` 公共模块和 4 个 `segplus-*` 集合 schema/索引已放入本目录；它与知序共用服务空间，但需要单独上传并配置 `SEGPLUS_TOKEN_SECRET`。

## 2026-12-15 自定义头像更新

- 在 HBuilderX 更新 `zhixu-users.schema.json`，保留现有数据；新增可选 `avatar` 字段，无需迁移或重建集合。
- 上传 `zhixu-auth-core` 公共模块，并重新上传部署引用它的 `zhixu-auth` 云对象。头像由本机居中裁切到最长 256px 的正方形并编码为最多 64 KiB 的 JPEG，云对象验证类型、大小、尺寸及当前 token 所属用户后保存。
- 验收：登录账号 → 编辑资料选择图片 → 保存 → 返回「我的」查看 → 刷新或在另一台设备登录确认头像；再测试「恢复默认」。未包含头像字段的旧资料更新请求会保留原头像。
- 本机身份的头像直接保存在本机身份资料内；云端账号只有云对象确认回传同一头像才显示保存成功，旧服务忽略头像时前端会保留草稿并提示未保存。本地回归不代表上述云端上传已经执行。

## 一、当前实现一览

| 类别 | 内容 |
| --- | --- |
| 云对象 | `zhixu-auth`、`zhixu-notes`、`zhixu-social`、`zhixu-files`、`zhixu-collab` |
| 公共模块 | `zhixu-auth-core`（密码哈希、HMAC token、参数校验、公共返回结构） |
| 数据库集合 | `notes`、`zhixu-users`、`zhixu-social`、`zhixu-files`、`zhixu-upload-parts`、`zhixu-note-grants`、`zhixu-comments` |
| Segplus 后端 | 前端 `segplus-app/`；云对象 `segplus-auth` / `segplus-lib` / `segplus-share`；公共模块 `segplus-core`；集合 `segplus-users` / `segplus-projects` / `segplus-files` / `segplus-shares` |
| 客户端调用方式 | 全部走 `uniCloud.importObject(...)`；客户端不直接读写数据库集合 |
| 认证方式 | 自建账号 + scrypt 密码哈希 + HMAC-SHA256 token（不是 uni-id，也不是控制台自带的用户体系） |
| 附件 | 本机原件仍存 IndexedDB；云端附件默认关闭，开启后只把文件写入私有云存储，服务端只返回元数据与临时访问 URL，不返回存储 `fileID` |

## 二、目录

```text
uniCloud-alipay/
├── database/
│   ├── notes.schema.json
│   ├── notes.index.json
│   ├── zhixu-users.schema.json
│   ├── zhixu-social.schema.json
│   ├── zhixu-social.index.json
│   ├── zhixu-files.schema.json
│   ├── zhixu-files.index.json
│   ├── zhixu-upload-parts.schema.json
│   ├── zhixu-upload-parts.index.json
│   ├── zhixu-note-grants.schema.json
│   ├── zhixu-note-grants.index.json
│   ├── zhixu-comments.schema.json
│   ├── zhixu-comments.index.json
│   ├── segplus-users.schema.json
│   ├── segplus-projects.schema.json
│   ├── segplus-projects.index.json
│   ├── segplus-files.schema.json
│   ├── segplus-files.index.json
│   ├── segplus-shares.schema.json
│   ├── segplus-shares.index.json
│   └── JQL查询.jql                 # 控制台管理员调试查询示例，不是业务代码
└── cloudfunctions/
    ├── common/zhixu-auth-core/    # 公共模块：密码 / token / 校验
    ├── common/segplus-core/       # Segplus 公共模块：密码 / token / 限额
    ├── zhixu-auth/                # 注册 / 登录 / 资料 / 退出
    ├── zhixu-notes/               # 笔记 CRUD / 公开广场 / 乐观锁
    ├── zhixu-social/              # 按账号隔离的点赞 / 收藏 / 关注 / 点赞计数
    ├── zhixu-files/               # 私有附件：分片续传 / 作者鉴权 / 临时 URL
    ├── zhixu-collab/              # 私有笔记 reader / commenter 授权与批注
    ├── segplus-auth/              # Segplus 账号：注册 / 登录 / 资料
    ├── segplus-lib/               # Segplus 云端代码库：项目 / 文件
    └── segplus-share/             # Segplus 只读分享
```

> 所有云对象入口必须是 `index.obj.js`，不是 `index.js`。
> 若写成 `index.js`，HBuilderX 会按普通云函数部署，客户端 `uniCloud.importObject` 调用时报 `require(...).main is not a function`。

## 三、部署顺序（负责人按顺序执行）

### 1. 确认服务空间

在 HBuilderX 中确认 `uniCloud-alipay` 已关联目标服务空间。后续「运行到浏览器」也必须基于这个已关联空间，不能用命令行构建出的静态 H5 包代替。

### 2. 上传 DB Schema

在 HBuilderX 中逐个右键 `database/*.schema.json` → 上传 DB Schema：

- `notes.schema.json`
- `zhixu-users.schema.json`
- `zhixu-social.schema.json`
- `zhixu-files.schema.json`
- `zhixu-upload-parts.schema.json`
- `zhixu-note-grants.schema.json`
- `zhixu-comments.schema.json`

上传后在 uniCloud 控制台确认 7 个集合都存在。
`notes` 的 schema 只对 clientDB 生效；本项目业务读写统一走云对象，客户端不要直接 `db.collection(...)` 操作这些集合。`zhixu-users`、`zhixu-social`、`zhixu-files`、`zhixu-upload-parts`、`zhixu-note-grants`、`zhixu-comments` 对客户端全部关闭读写，只有云函数可访问。

### 3. 初始化云数据库与索引

HBuilderX 中右键 `database` 目录 → 初始化云数据库。当前 HBuilderX 会读取各集合的 `*.index.json`；不同版本行为可能不同，**以控制台里实际出现的结果为准**。`db_init.json` 已废弃，不要再用。

必须确认的索引如下（左到右为联合索引顺序）：

| 集合 | 索引名 | 字段 |
| --- | --- | --- |
| `notes` | `idx_owner_updated` | `owner_id` 升序 + `updated_at` 降序 |
| `notes` | `idx_shared_updated` | `shared` 升序 + `updated_at` 降序 |
| `zhixu-comments` | `idx_comments_note` | `note_id` 升序 + `_id` 降序 |
| `zhixu-comments` | `idx_comments_parent` | `note_id` 升序 + `parent_id` 升序 |
| `zhixu-files` | `idx_note_created` | `note_id` 升序 + `created_at` 升序 |
| `zhixu-files` | `idx_owner_note` | `owner_id` 升序 + `note_id` 升序 |
| `zhixu-files` | `idx_note_attachment` | `note_id` 升序 + `attachment_id` 升序 |
| `zhixu-note-grants` | `idx_grants_note` | `note_id` 升序 + `role` 升序 + `updated_at` 降序 |
| `zhixu-note-grants` | `idx_grants_grantee` | `grantee_id` 升序 + `role` 升序 |
| `zhixu-social` | `idx_social_owner_id` | `owner_id` 升序 + `_id` 升序 |
| `zhixu-social` | `idx_social_like_count` | `kind` 升序 + `target_id` 升序 + `active` 升序 |
| `zhixu-upload-parts` | `idx_upload_owner` | `upload_id` 升序 + `owner_id` 升序 |
| `zhixu-upload-parts` | `idx_owner_expires` | `owner_id` 升序 + `expires_at` 升序 |
| `zhixu-upload-parts` | `idx_owner_note_attachment` | `owner_id` 升序 + `note_id` 升序 + `attachment_id` 升序 |

说明：

- 集合的 `_id` 默认唯一，上传锁、幂等记录、授权记录、文件记录都靠服务端确定性 `_id` + 唯一性实现，不需要再建唯一索引。
- 索引只支持新建，不支持改删。若初始化失败或控制台没有出现索引，到「云数据库 → 集合 → 索引 → 新建」按上表手动补；建错时新建正确索引即可，旧索引保留不影响功能。
- `JQL查询.jql` 以管理员权限运行，不受 schema 权限限制，只用于控制台排查，不要复制到业务代码。

### 4. 上传公共模块

右键 `cloudfunctions/common/zhixu-auth-core` → 上传公共模块。

必须先上传公共模块，再上传 5 个云对象；它们的 `package.json` 都依赖 `file:../common/zhixu-auth-core`。

### 5. 上传 5 个云对象

分别右键以下目录 → 上传部署：

- `cloudfunctions/zhixu-auth`
- `cloudfunctions/zhixu-notes`
- `cloudfunctions/zhixu-social`
- `cloudfunctions/zhixu-files`
- `cloudfunctions/zhixu-collab`

确认每个目录的入口都是 `index.obj.js`。如果控制台里还留有旧的同名普通云函数，先确认新版已正确替换，再做验收。

### 6. 配置统一的 `ZHIXU_TOKEN_SECRET`

`zhixu-auth` 负责签发 token；`zhixu-notes`、`zhixu-social`、`zhixu-files`、`zhixu-collab` 都会用公共模块校验 token。因此：

> **5 个云对象必须配置同一个 `ZHIXU_TOKEN_SECRET`，值必须一致。**

- 在 uniCloud 控制台对应云对象的「环境变量 / 配置」中配置。
- 值由负责人自行生成一个足够长的随机字符串，只保存在控制台；不要写进仓库、文档、截图或聊天记录。
- 未配置时，代码会回退到仓库内的课程默认值。知道仓库内容的人可以伪造 token，正式演示前必须替换。
- 只配置一部分云对象会导致签发的 token 在其他云对象校验失败（`TOKEN_INVALID`）。
- 修改密钥后，已经签发的 token 全部失效，用户需要重新登录。token 有效期 7 天，没有服务端会话表。

### 7. 私有附件存储 ACL 与 `ZHIXU_PRIVATE_STORAGE_READY`（默认关闭）

附件功能有**两个独立的硬前置条件**，必须由负责人人工落实：

1. **先在 uniCloud 控制台把对象存储 / 云存储权限设为「仅云函数可读写」（或控制台等价的私有读写）。**
   这是安全边界。现有代码只根据环境变量决定是否放行，不会自动检测 ACL。
2. **确认 ACL 已生效后，再给 `zhixu-files` 这一个云对象配置 `ZHIXU_PRIVATE_STORAGE_READY=true`。**
   注意必须恰好是字符串 `true`；`1`、`TRUE`、`yes` 都视为未开启。

默认行为：

- 未配置、配置为其他值或配置为 `false` 时，`zhixu-files` 的 `beginUpload`、`uploadPart`、`completeUpload`、`listFiles`、`getFileAccess`、`removeFile`、`cancelUpload` 全部返回 `STORAGE_NOT_CONFIGURED`，不会上传、删除或签发 URL。
- 客户端会显示「云端附件暂未启用，本机文件不受影响。」，本机附件继续可用。
- **绝对不要在 ACL 未设为私有时开启这个开关。** 代码本身没有「默认公开存储」的降级路径，但 ACL 本身是控制台配置，代码无法替你兜底。
- 如果当前服务空间 / 套餐的控制台没有「仅云函数可读写」或等价的私有存储能力，就保持开关关闭，附件继续只存本机；不要引入其他 SDK，也不要为了附件购买新方案。
- 回滚：删除该环境变量或改为非 `true` 后，新请求立即被拒绝；已经签发出去的临时 URL 仍可能在存储服务自己的有效期内继续可访问，无法由本代码提前撤销。

### 8. 运行验证

在 HBuilderX 中「运行 → 运行到浏览器」，选择已关联的 uniCloud 服务空间：

- 注册 / 登录；
- 「云端同步」能拉取当前账号笔记与公开广场；
- 至少完成下面「最小验收流程」中的两账号 / 匿名 / 撤权 / 取消公开 / 取消上传 / 配额失败项。

不要用命令行 CLI 构建出的静态 H5 包测试云函数：静态包不注入服务空间，登录和附件会提示未连接；这是运行方式问题，不是代码问题。

**本地云函数运行需先安装依赖。** 当前 `.hbuilderx/launch.json` 为 `"launchtype": "local"`，HBuilderX 在本地 Node 进程里执行云对象，不会自动安装 `package.json` 中 `file:../common/*` 的公共模块依赖；每个云函数目录需先执行一次 `npm install`（或 HBuilderX 右键云函数 → 安装依赖），否则调用时报 `Cannot find module 'segplus-core'` / `'zhixu-auth-core'`，require stack 指向本机绝对路径。该命令只生成已被 git 忽略的 `node_modules`（符号链接到 `common/` 下的模块），不改变云端部署；走云端运行时仍按下面步骤上传公共模块和云对象。

### 9. Segplus 内置应用的后端（与知序共用空间）

前端位于 `segplus-app/`（`pages/index`、`pages/login`、`pages/share`、`common/*`），通过 `uniCloud.importObject` 调用 3 个云对象。后端源码已放入本目录，但**上传部署仍需负责人在 HBuilderX 手动执行**：

1. 确认仍是同一个 `cnncck` 服务空间；`segplus-*` 与 `zhixu-*` 名字不同，互不覆盖。
2. 上传公共模块 `cloudfunctions/common/segplus-core`；`segplus-auth` 现在同时依赖 `zhixu-auth-core`，若该模块已随知序部署过，确认线上版本可用即可。
3. 上传 DB Schema：`database/segplus-users.schema.json`、`segplus-projects.schema.json`、`segplus-files.schema.json`、`segplus-shares.schema.json`，并按 `segplus-*.index.json` 初始化索引；4 个集合对客户端读写全部关闭。
4. 上传云对象 `cloudfunctions/segplus-auth`、`segplus-lib`、`segplus-share`，入口均为 `index.obj.js`。`segplus-auth` 新增了 `loginWithZhixu`，**必须重新上传新版**才会自动关联知序账号。
5. 在控制台给 **3 个云对象**配置同一个环境变量 `SEGPLUS_TOKEN_SECRET`（32 位以上随机串）；不要用代码里的开发默认值上线。
6. **`segplus-auth` 还必须与 5 个 `zhixu-*` 云对象配置同一个 `ZHIXU_TOKEN_SECRET`**，否则它无法校验知序 token，自动关联会失败并退回手动登录。
7. **不要**从本目录上传 `uni-config-center` / `uni-id-common`，它们被空间内其它项目共用。
8. 验收：HBuilderX 运行到浏览器 → 先在知序登录 → 打开 segplus 应直接显示同一账号，无需注册/登录 → 保存云端项目 → 生成分享 → 无痕窗口打开分享；命令行静态 H5 不注入服务空间，不能用来验收。

**知序账号自动关联（2026-12-09）**

- 知序已登录时，`segplus-app` 用本地知序 token 调 `segplus-auth.loginWithZhixu` 换 Segplus 会话，不再要求单独注册/登录；浏览器 localStorage 里需要存在的知序会话键是 `zhixu:cloud-session:v1`。
- 首次关联会创建 `zx_` 前缀的影子账号（`source: 'zhixu'`，无密码），昵称跟随知序资料；影子账号不能走用户名密码登录，也不会顶替同名的手动 Segplus 账号。
- 知序退出或换成另一个知序账号后，由知序关联出的 Segplus 会话会自动失效；手动登录的 Segplus 会话保持原样。
- 该联动依赖 `segplus-auth` 与 `zhixu-*` 的 `ZHIXU_TOKEN_SECRET` 一致；两边都未配置时使用仓库内课程默认值，正式演示前必须统一替换。

> Segplus 原项目 README 记录其 3 个云对象、4 个集合与索引已于 2026-12-07 上传到共享空间 `cnncck`；本次只把后端源码并入知序，没有重新部署。线上是否已是最新版本、`SEGPLUS_TOKEN_SECRET` 是否已配置，以控制台为准。`pages.json` 子包、页面组件和 `common/cloud.js` 已接入，但没有冒称云验收通过。

## 四、集合、字段与权限

### 4.1 `notes`

| 字段 | 说明 |
| --- | --- |
| `_id` | 客户端生成的笔记 ID（UUID / `n_xxx`，必须满足 6–64 位 `[A-Za-z0-9_-]`） |
| `title` / `content` / `summary` / `category` / `tags` | 笔记内容；上限分别为 120 / 100000 / 500 / 40 字符，标签最多 10 个、单个 20 字符 |
| `cards` | 交互知识卡片，最多 20 张；服务端按白名单校验 |
| `owner_id` | 作者 UID |
| `author_name` | 作者昵称快照 |
| `shared` / `status` | 是否公开；公开即 `published`，私有即 `draft` |
| `version` | 云端版本号，每次更新 +1，用于乐观锁 |
| `created_at` / `updated_at` | 时间戳 |

- 云端 `notes` 不存附件二进制，也不存 `images` / `watermark`；附件走独立集合与私有存储。
- 匿名只能读 `shared === true`；登录用户可读自己的全部笔记；只有 `owner_id === 当前 uid` 才能改 / 删。
- `update` 带 `baseVersion` 时做乐观锁；服务端把版本条件放进同一条 `where().update()`，避免并发请求同时通过校验。
- 公开状态由服务端决定：`shared === true` 时 `status` 必为 `published`，反之 `draft`。

### 4.2 `zhixu-users`

| 字段 | 说明 |
| --- | --- |
| `_id` | `u_` + 用户名 sha256 前 24 位（天然去重，不需要额外唯一索引） |
| `username` / `nickname` / `bio` | 账号、昵称、简介 |
| `password_hash` / `password_salt` | scrypt 哈希与随机盐，绝不明文 |
| `created_at` / `updated_at` | 时间戳 |

客户端对 `zhixu-users` 完全不可读写；只有云对象可访问。公开资料只输出 `uid / username / nickname / bio / createdAt`，不返回密码字段。

### 4.3 其余集合

| 集合 | 用途 | 客户端权限 |
| --- | --- | --- |
| `zhixu-social` | 每人每个目标的点赞 / 收藏 / 关注状态，`active` 表示当前是否有效 | 全关闭 |
| `zhixu-files` | 云端附件元数据；含仅服务端可读的 `file_id` / `storage_path` | 全关闭 |
| `zhixu-upload-parts` | 上传会话、分片、单上传锁、清理任务 | 全关闭 |
| `zhixu-note-grants` | 私有笔记的 `reader` / `commenter` / `none` 授权记录 | 全关闭 |
| `zhixu-comments` | 评论、一层回复、正文锚点 | 全关闭 |

## 五、权限与访问再鉴权

### 5.1 权限矩阵（服务端为准）

| 场景 | 匿名 | 登录非作者 | 作者 |
| --- | --- | --- | --- |
| 读公开笔记 | 可 | 可 | 可 |
| 读私有笔记 | 不可 | 仅 `reader` / `commenter` 授权 | 可 |
| 改 / 删笔记 | 不可 | 不可 | 可 |
| 读公开笔记评论 | 可 | 可 | 可 |
| 发公开笔记评论 | 不可 | 可 | 可 |
| 发私有笔记评论 | 不可 | 仅 `commenter` | 可 |
| 删除评论 | 不可 | 仅本人评论 | 任意评论 |
| 管理授权 | 不可 | 不可 | 可 |
| 列 / 打开公开笔记附件 | 可 | 可 | 可 |
| 列 / 打开私有笔记附件 | 不可 | 仅 `reader` / `commenter` | 可 |
| 上传 / 删除附件 | 不可 | 不可 | 可 |

补充：

- `reader` 只能读，不能发评论，也不能上传 / 删除附件。
- `commenter` 能读、能发评论，但不能编辑笔记，也不能上传 / 删除附件。
- 授权只影响该篇私有笔记，不改变笔记编辑权；编辑权仍然只属于 `notes.owner_id === 当前 uid` 的作者。
- 通知 / @ / 实时共同编辑都没有实现；评论是页面可见时 10 秒轮询，不是 WebSocket / CRDT。

### 5.2 附件访问再鉴权（重点）

- `listFiles` / `getFileAccess` 使用可选 token：公开笔记匿名可读；私有笔记只有作者或有效授权可读；不存在与无权统一返回 `NOT_AVAILABLE`，避免枚举私有笔记。
- `getFileAccess` 在拿到临时 URL 后，会再次读取笔记、文件与当前 token，重新校验：存储开关、笔记归属、当前 uid 未变、`canReadNote` 仍成立、文件仍为 `ready` 且 `file_id` 未变。签名期间若取消公开或撤权，返回 `NOT_AVAILABLE`，不会把 URL 交给客户端。
- 上传的每个分片都会重新确认笔记仍属于当前用户且仍在云端；`completeUpload` 用带租约的 CAS 状态和确定性文件 ID，避免并发重复写。
- `removeFile` 只允许作者；先删除存储对象，删除成功后才把元数据标为 `removed`；存储删除失败返回 `STORAGE_DELETE_FAILED`，绝不假成功。
- **临时 URL 一旦签发，无法由本代码提前撤销。** 撤权 / 取消公开后，新请求立即拒绝；已经拿到的 URL 可能继续有效到存储服务自己的过期时间。

### 5.3 云端附件只返回元数据

`zhixu-files` 的 `toFileMeta` 对每个附件只向客户端返回：

```text
id（服务端派生的附件 ID）、noteId、attachmentId、name、type、size、kind、sha256、cloud、createdAt
```

外层分页字段只有 `hasMore` / `nextSkip`。**不返回存储 `fileID`，也不返回 `storage_path`。** 客户端要打开文件时，先调用 `getFileAccess` 换取短期 URL；临时 URL 只放在组件内存，不写 localStorage。集合里的 `file_id` / `storage_path` 仅服务端可读，schema 对客户端全部关闭。

## 六、客户端同步与本机笔记迁移

### 6.1 同步策略

- 写入顺序：IndexedDB 先落库 → outbox（localStorage）→ 后台推送。
- 登录后拉取「我的笔记 + 公开笔记」，按 `updatedAt` + `cloudVersion` 合并；远端更新才覆盖内容，本机附件与配色保留。
- 更新带 `baseVersion`；冲突时远端时间更晚则采用远端，否则用服务端最新版本号重试（最多 2 次）。
- 断网 / 未登录 / 云函数未部署时，推送保留在 outbox，本地功能不受影响。
- 拉取成功不代表推送成功；outbox 还有失败项时，同步结果会返回失败，不刷新「最后同步时间」。
- 读者侧缓存的公开笔记被取消公开或删除后，下一次同步若服务端明确返回 `NOT_FOUND` / `FORBIDDEN`，客户端会移除本机缓存的这条云笔记；若本机有未提交修改且当前账号仍有编辑权，会先另存为私有恢复副本；无编辑权时保留草稿但不替别人清内容。断网时保留缓存。分享页 `share-view` 每次打开会重新拉云端，取消公开后应显示「分享已取消或笔记已删除」。

### 6.2 本机笔记不再自动认领

**登录云端账号时，不会再把 `ownerId === 'local'` 的本机笔记自动补传到当前账号。** 这是有意的安全行为：共享设备上换账号时，新账号不能无提示地把上一个人的私有笔记上传到自己名下。

需要迁移时，走明确入口：

- 迁移页面：`pages/local-migration/local-migration`
- 迁移接口：`src/core/notesStore.js` 的 `migrateLocalNoteToCloud(id)`

行为：

- 只接受 `ownerId === 'local'` 的本机笔记；其他云账号的笔记、`demo-other` 演示笔记直接拒绝。
- **不改原笔记**：用新的合法云端 ID 创建一条当前账号的私有副本，原笔记完整保留。
- 副本默认 `published: false`，即使原笔记曾经公开。
- 复制正文 / 摘要 / 分类 / 标签 / 附件引用 / 卡片，并尽量复制本机历史检查点。
- 状态含义：`none` 未迁移；`local` 本地副本已建但当前没有可靠排队（含只在内存的失败状态）；`queued` 待同步记录已可靠保存、等待云端确认；`cloud` 云端已确认（有 `cloudVersion`）。
- **`queued` 不等于 `cloud`**；只有服务端回写成功、`synced === true` 且 `cloudVersion > 0` 才算云端确认。
- 重复点击复用同一副本；账号切换会取消/隔离归属不明的副本，不会把副本算到新账号名下。

> 迁移页路由和迁移接口在当前源码中存在；「我的」页入口及最终交互由并行任务接入。本文件不代其宣布入口已完成或已通过云端验收，部署时以实际构建和真云实测为准。

## 七、本地已经验证了什么

以下结果来自本机 Node 测试，**不是真实 uniCloud 验收**：

```bash
node --test tests/*.test.mjs
# tests 437 / pass 437 / fail 0

node --test tests/attachment-cloud-server.test.mjs tests/attachment-cloud-client.test.mjs \
  tests/collaboration.test.mjs tests/social-cloud.test.mjs \
  tests/sync-adversarial.test.mjs tests/notes-sync.test.mjs \
  tests/sync-recovery.test.mjs tests/note-attachments.test.mjs
# tests 130 / pass 130 / fail 0

node scripts/verify.mjs --syntax-only
# Vue script/template/style: 27 components, 0 failures
# JSON/JSONC: 24 files, 0 failures
# JavaScript syntax: 88 files, 0 failures
```

已覆盖的行为包括：

- 账号注册 / 登录 / token 校验、密码哈希；
- 笔记权限、乐观锁、并发创建、字段上限；
- 公开 / 私有笔记、reader / commenter 授权、撤权即时生效；
- 评论匿名读、登录发言、一层回复、删除权限、分页与锚点；
- 附件 192 KiB 分片、断点续传、暂停 / 取消、哈希 / magic 校验、并发完成、配额、私有存储开关、撤权 / 取消公开后的访问拒绝；
- 社交点赞 / 收藏 / 关注的幂等、账号隔离、待同步队列；
- 同步 outbox 的断网、切账号、冲突、删除代次、导出迁移副本等；
- Vue SFC 编译与附件 UI 的未登录 / 未同步 / 非作者 / 存储未启用等状态。

**测试使用 Node `vm` + mockDB / mockStorage 加载真实云对象源码，不能证明真实 uniCloud SDK 的返回值、控制台 ACL、索引和网络行为。** 尤其以下假设必须在真云确认：

- `where().update()` 返回的 `updated` 字段名与并发行为；
- `add` 允许指定自定义 `_id`，重复 `_id` 抛出可识别的重复键错误；
- `uniCloud.uploadFile` / `deleteFile` / `getTempFileURL` 的真实返回结构与状态字段；
- 环境变量确实以字符串 `'true'` 到达 `process.env`；
- 控制台私有存储 ACL 已生效，且临时 URL 的过期时间符合预期；
- 索引实际创建成功，跨设备分页、排序与查询性能符合预期。

## 八、最小验收流程（负责人执行）

以下流程至少需要 **账号 A、账号 B、一个匿名浏览器**。建议 A 用普通窗口，B 用另一个浏览器或隐身窗口，避免 localStorage token 互相覆盖。

### 8.0 前置确认

- [ ] 7 个集合已存在，14 个索引已出现（或按表手动补齐）。
- [ ] 公共模块与 5 个云对象已上传，入口均为 `index.obj.js`。
- [ ] 5 个云对象配置了同一个 `ZHIXU_TOKEN_SECRET`。
- [ ] 若验收附件：控制台私有存储 ACL 已设置，且 `zhixu-files` 已配置 `ZHIXU_PRIVATE_STORAGE_READY=true`；未做 ACL 则保持关闭。
- [ ] 使用 HBuilderX 运行到浏览器，而不是静态 CLI 包。

### 8.1 匿名 / 两账号 / 公开与私有

1. A 注册并登录，新建笔记，保存后执行「云端同步」，确认笔记已同步（后续附件上传要求 `cloudVersion > 0`）。
2. A 生成并复制两种链接：
   - **公开分享链接**（`/pages/share-view/share-view?id=...`，由公开分享 / 二维码页生成）；
   - **详情链接**（`/pages/detail/detail?id=...`，讨论区只挂在详情页）。
3. 匿名窗口分别打开：
   - [ ] 打开公开分享链接：能读正文；附件已启用时能列出 / 打开公开附件；`share-view` **不含评论区**；
   - [ ] 打开详情链接：能读正文与公开评论；不能发评论。
4. B 注册并登录后分别打开：
   - [ ] 打开公开分享链接：能读正文与附件；
   - [ ] 打开详情链接：能读正文、能发评论；
   - [ ] 评论在 A 页面刷新或 10 秒轮询后出现；
   - [ ] B 不是作者，不能编辑 / 删除 A 的笔记，也不能上传 / 删除 A 的附件。
5. A 取消公开（分享管理 → 取消公开），保持 B 未获授权：
   - [ ] 匿名打开 share-view 显示「分享已取消或笔记已删除」；
   - [ ] 匿名打开详情链接也读不到正文 / 评论；
   - [ ] 公开广场不再出现该笔记；
   - [ ] 匿名 `getFileAccess` 返回不可访问；
   - [ ] A 自己仍能读、能管理附件。

> `share-view` 只接受公开笔记，且不显示评论区；私有授权分享、评论阅读 / 发言都请用详情链接 `/pages/detail/detail?id=...` 打开。

### 8.2 reader / commenter / 撤权

1. A 把笔记设为私有，在详情页讨论区按 B 的用户名授权 `reader`。
2. B 登录后打开同一详情链接：
   - [ ] 能读正文；
   - [ ] 评论输入框不显示，发送也会被服务端拒绝；
   - [ ] 若附件已启用，能列出 / 打开附件，但没有上传 / 删除按钮。
3. A 把 B 改为 `commenter`：
   - [ ] B 能发评论、回复；
   - [ ] B 仍不能编辑笔记、不能上传 / 删除附件。
4. A 撤销 B 的授权（`none`）：
   - [ ] B 下一次刷新 / 轮询后，正文与私有评论不再显示，返回 `NOT_AVAILABLE`；
   - [ ] B 再次打开附件被拒绝；
   - [ ] 若 B 之前已拿到临时 URL，该 URL 可能继续有效到存储过期时间，这是已知限制。

### 8.3 取消公开 / 删除后的附件

1. A 在公开笔记上传附件，匿名打开并拿到临时 URL。
2. A 取消公开：
   - [ ] 匿名新请求 list / access 均被拒绝；
   - [ ] 已签发的临时 URL 仍可能有效到过期时间；
   - [ ] B 若仅因公开可读，现在也不能再读；若 B 有 `reader` / `commenter` 授权，则仍可按私有授权读取。
3. A 删除整篇笔记：
   - [ ] 任何账号再访问该笔记均失败；
   - [ ] 附件访问因笔记不存在而失败；
   - [ ] **当前实现不会级联删除 `zhixu-files` 元数据和云存储对象**；如需彻底清理，需后续人工在控制台处理。这是已知限制，不要把它说成已自动清理。

### 8.4 取消上传与断点续传

1. A 在已同步的笔记中选择一个大于 192 KiB 的 PDF / PNG / JPEG，开始上传。
2. 上传到一半点击「暂停」，再点击「取消上传」：
   - [ ] 客户端显示已取消 / 已暂停；
   - [ ] 再次上传同一附件可以从头发起，不会因旧会话卡死；
   - [ ] 取消后可以上传另一个附件（单笔记上传锁已释放）。
3. 上传中断网或关闭页面后重新进入：
   - [ ] 已收到的分片会被 `beginUpload` 识别并续传；
   - [ ] 进度与云端返回的 `received` 一致；
   - [ ] 完成后云端列表出现该附件，本机原件仍保留。
4. 对已完成的附件再次点取消不会被误删；只有「删除」按钮才会删除云端对象。

5. 特别验证初始化在途取消：延迟 `beginUpload` 响应，点取消后应等待服务端确认；确认后同笔记另一文件可以上传。初始化响应丢失/刷新后应从纯元数据恢复会话再取消，不能报成功却遗留锁。
6. 已取消后重复取消不应再次新建会话；更换同 ID 文件内容时，旧预留即使丢过响应也应先恢复并释放。完成抢先成功时刷新显示成品，取消不能删除成品。

客户端持久化不可用时会说明进度仅在本次打开期间保留；这不代表跨刷新恢复已可靠保存。

### 8.5 配额失败

附件限制：单个 ≤ 2 MiB，单笔记合计 ≤ 4 MiB（包含正在上传的会话预留），单笔记最多 20 个，单文件最多 11 个 192 KiB 分片。至少验证一项：

- **单文件超限**：选择 > 2 MiB 的文件 → 客户端本地直接拒绝，或服务端返回 `FILE_TOO_LARGE`。
- **单笔记总量超限**：先上传两个约 1.5 MiB 的文件（合计约 3 MiB），再上传一个约 2 MiB 的文件 → 返回 `NOTE_QUOTA_EXCEEDED`；取消/删除其中一个后可继续。
- **附件数量超限**：同一笔记已有 20 个 ready 附件后再传 → `ATTACHMENT_LIMIT`。
- **并发上传**：同一笔记两个标签页同时开始上传 → 一个成功，另一个返回 `UPLOAD_IN_PROGRESS`（或同内容幂等返回同一会话），不能绕过 4 MiB 预留。
- **类型 / 内容不符**：改扩展名或伪造文件头 → `INVALID_FILE_TYPE` / `INVALID_PARAM`。

失败时客户端应显示服务端返回的原因，**不得静默截断正文或假装成功**；本机原件必须保留。

### 8.6 存储未启用时的安全降级

在 ACL 未设置或 `ZHIXU_PRIVATE_STORAGE_READY` 未开启时：

- [ ] 打开附件区域显示「云端附件暂未启用，本机文件不受影响。」；
- [ ] 上传 / 删除 / 打开云端附件均不产生存储调用；
- [ ] 本机附件仍可查看、导出；
- [ ] 不要把 `STORAGE_NOT_CONFIGURED` 误判成网络错误或代码崩溃。

## 九、已知限制与边界

- **尚未真云验收**：上述“通过”均为本地测试；控制台 ACL、环境变量、索引、真实 SDK 返回、跨设备网络都未由本文件验证。
- 自建 token 存在 localStorage，受 XSS 风险；有效期 7 天；没有刷新 token、找回密码、短信 / 邮箱验证、登录频率限制。
- 没有实时共同编辑：没有 WebSocket、CRDT、协同光标或编辑锁；评论靠 10 秒轮询。
- 评论是 offset 分页，极端并发插入时可能短暂重复 / 漏项；客户端按 id 去重并在下一次轮询刷新。
- 删除父评论后，回复会作为 orphan 顶级节点显示，不丢内容。
- 附件只支持 PDF / PNG / JPEG；没有预览、OCR、压缩、病毒扫描；单文件 2 MiB、单笔记 4 MiB、20 个上限。
- 临时 URL 一旦签发无法提前撤销；撤权 / 取消公开只保证新请求被拒绝。
- 新客户端删除笔记后保留一个可重试的附件清理阶段；需部署带 `purgeDeletedNoteFiles` 的新版 `zhixu-files` 并启用私有存储。接口缺失 / 未就绪 / 网络错误时，笔记可能已删除，但清理任务会保留并报告未完成，下一次同步继续；不会阻塞其他笔记保存。评论、授权、社交记录及 `removed` 墓碑尚不做完整级联清除。
- 本机 `ownerId === 'local'` 笔记在登录云端后不再可编辑、不再自动上云；必须由用户主动迁移成私有副本。迁移入口的最终接线和云端验收以并行任务 / 实际构建为准。
- 社交状态、点赞计数依赖云对象；云对象未部署时保留本机待同步队列，不等于云端已保存。
- Segplus 云端功能同样依赖 HBuilderX 注入服务空间；3 个云对象、4 个集合和 `SEGPLUS_TOKEN_SECRET` 未部署时，`segplus-app` 只能本地导入/分割，登录与云端代码库会提示未连接。
- 修改昵称会同步更新笔记里的 `author_name`，但不会推进笔记 `updated_at`；其他设备要等下一次云端刷新才看到新名字。

### 已删除笔记附件回收（2026-12-06，新增接口需重新部署）

- 接口：`zhixu-files.purgeDeletedNoteFiles({ token, noteId, limit: 20 })`。只清当前账号与目标笔记关联的数据，先确认笔记已不存在；本人的存活笔记拒绝清理。他人存活目标且没有本人关联数据时返回与空目标一致的零统计，不提供私有笔记存在性探测。
- 删除存储对象确认成功后，才将对应 ready 元数据标为 removed；失败、活跃完成租约或数据库分片删除失败都会保留重试线索。单次顶层候选尝试受 limit 限制，`pending` / `hasMore` 表示仍有未完成工作。
- 客户端 outbox 在笔记删除成功后持久化 `cleanupPhase: 'files'`；重启后只继续附件清理，不再次删除笔记。服务未部署、私有存储未就绪、网络失败时保留任务并显示清理待完成，不刷新虚假的整轮成功时间。
- 如目标笔记在清理期间重新出现，停止后续操作并返回 aborted。没有跨集合事务，存在性复查不能消除“存储删除与同 ID 重建”之间的窄窗口；正常回收站恢复使用新 ID。永久失败可能持续保持 pending，不能声称一定自动收敛。
- 最小部署复验：删除带附件笔记→分批清理→刷新后继续；初始化在途/丢响应后取消释放锁；存储删除失败恢复重试；活跃完成租约不误删；其他账号/存活笔记不可破坏性清理。上述仍需负责人用真实 SDK、私有 ACL 和账号环境验收。

## 十、代码来源（便于核对）

- 认证：`cloudfunctions/common/zhixu-auth-core/index.js`、`cloudfunctions/zhixu-auth/index.obj.js`
- 笔记：`cloudfunctions/zhixu-notes/index.obj.js`
- 社交：`cloudfunctions/zhixu-social/index.obj.js`
- 附件：`cloudfunctions/zhixu-files/index.obj.js`、`src/core/attachmentCloud.js`、`components/note-attachments/note-attachments.vue`
- 授权与评论：`cloudfunctions/zhixu-collab/index.obj.js`、`src/core/collabCloud.js`
- 同步与迁移：`src/core/sync.js`、`src/core/notesStore.js`、`src/core/cloudModel.js`、`src/core/permissions.js`
- Segplus：`cloudfunctions/common/segplus-core/index.js`、`cloudfunctions/segplus-auth|segplus-lib|segplus-share/index.obj.js`、`segplus-app/common/cloud.js`
- 数据库：`database/*.schema.json`、`database/*.index.json`
# 2026-12-08 新增浏览与下载统计部署项

- 新增集合 `zhixu-note-metrics`，上传其 `.schema.json` 和 `.index.json`，客户端读写权限全部关闭；再部署新版 `zhixu-social`，新增 `recordMetric` / `metricCounts`。
- 匿名只统计公开笔记；私有笔记仅作者有效token可读写指标。重复事件ID不增加记录，不修改notes正文或版本。`target_id + kind` 索引用于聚合计数。
- 浏览在同一浏览器/身份30分钟内去重；下载仅指成功发起Markdown导出，不证明文件落盘，打印和复制不计。离线事件按身份保留，本机数字不等于全球统计。
- 本批仅本地mock/编译验证，尚未部署，需验证匿名/作者/其他账号、公开撤回、重复请求/掉线重试和两个浏览器的相同云总数。未做反作弊/服务端限流；部署前应按实际访问量评估配额与滥用风险。
