# DeepSeek Chat — 规格设计文档（SPEC）

> 版本：v1.0　｜　对应考题：2601B 第一周周考技能试题「DeepSeek 的聊天页面」　｜　开发方式：Vibe Coding

## 1. 项目概述

构建一套类 DeepSeek 官网的 AI 聊天应用：用户注册登录后，在会话中与模型进行 SSE 流式对话；支持 Markdown 实时渲染、深度思考（展示思考过程）、联网搜索（展示参考来源）以及 Flash / V4 Pro 模型切换；会话支持列表、新建、重命名、删除。

## 2. 技术栈与选型

| 层次 | 技术 | 说明 |
| --- | --- | --- |
| 前端 | React 18 + Vite 5 + react-markdown + remark-gfm | 单页应用；`fetch` + `ReadableStream` 消费 SSE；由 Nginx 托管并反向代理 `/api` |
| 后端 | Python 3.12 + FastAPI + Uvicorn | 分层结构：routers / services / models / schemas；`StreamingResponse` 输出 SSE |
| ORM / 数据库 | SQLAlchemy 2.x + PyMySQL + MySQL 8.0 | 字符集 `utf8mb4`；表 `users` / `conversations` / `messages` |
| 鉴权 | JWT（PyJWT，HS256）+ PBKDF2-SHA256 密码摘要 | 密码加盐哈希，不落明文；Bearer Token |
| 大模型 | DeepSeek 官方 API（OpenAI 兼容协议） | 配置 `DEEPSEEK_API_KEY` 走真实接口；未配置时自动降级为**本地模拟流**，便于离线演示与自动评测 |
| 部署 | Docker + Docker Compose | frontend（Nginx）、backend（Uvicorn）、mysql 三容器编排 |

### 2.1 模型映射

| 前端展示名 | 后端标识 | 真实模型（默认） | 说明 |
| --- | --- | --- | --- |
| DeepSeek-V4.1-Flash | `flash` | `deepseek-chat` | 快速、低成本，响应简洁 |
| DeepSeek-V4 Pro | `pro` | `deepseek-reasoner` | 高质量推理，配合「深度思考」效果更佳 |

环境变量 `MODEL_FLASH`、`MODEL_PRO` 可覆盖真实模型名。

## 3. 功能清单与验收标准

| 编号 | 功能 | 验收标准 |
| --- | --- | --- |
| F1 | 用户注册 | 用户名 3–20 位、密码 ≥6 位；重复用户名返回 409；成功后返回 token 并自动登录 |
| F2 | 用户登录 | 错误凭据返回 401；成功返回 JWT，刷新页面仍保持登录 |
| F3 | SSE 流式输出 | `POST /api/chat/stream` 返回 `text/event-stream`，逐 token 推送 `delta` 事件，结束推送 `done` |
| F4 | Markdown 流式渲染 | 流式过程中实时渲染标题、列表、表格、代码块、引用；支持 GFM 表格与代码高亮样式 |
| F5 | 深度思考 | 开启后先流式输出 `reasoning` 事件，前端折叠面板展示思考过程，结束后可展开/收起 |
| F6 | 联网搜索 | 开启后服务端先检索并推送 `search` 事件（标题/摘要/链接），回答正文引用来源编号 |
| F7 | 会话管理 | 侧栏展示当前用户会话；新建会话后自动选中；重命名（行内输入/接口）；删除有确认；数据按用户隔离 |
| F8 | 模型切换 | 输入框右下角下拉切换 Flash / Pro；当前选择随消息落库，流式过程展示模型名 |

## 4. 系统架构

```
Browser (React SPA)
   │  HTTP /api/*  (Bearer JWT)        SSE (text/event-stream)
   ▼
Nginx (frontend container, :80) ──反向代理──▶ FastAPI (backend container, :8000)
                                                 │
                                                 ├─▶ MySQL 8.0 (mysql container, :3306)
                                                 ├─▶ DeepSeek API（配置 Key 时）
                                                 └─▶ Mock LLM / Mock Search（离线降级）
```

后端分层：

```
app/
├─ main.py            FastAPI 实例、CORS、路由挂载、启动建表与重试
├─ config.py          pydantic-settings 读取环境变量
├─ database.py        Engine / SessionLocal / Base / get_db
├─ models.py          User / Conversation / Message
├─ schemas.py         Pydantic 请求响应模型
├─ security.py        PBKDF2 密码哈希、JWT 签发与校验
├─ deps.py            get_current_user
├─ routers/
│  ├─ auth.py         /api/auth/register /login /me
│  ├─ conversations.py /api/conversations CRUD + messages
│  └─ chat.py         /api/chat/stream (SSE)
└─ services/
   ├─ llm.py          DeepSeek 流式调用 + 离线模拟流
   └─ search.py       联网搜索结果（Tavily 可选 / 离线模拟）
```

## 5. 数据库设计

### 5.1 `users`
| 字段 | 类型 | 约束 | 说明 |
| --- | --- | --- | --- |
| id | INT | PK, AUTO_INCREMENT | 用户 ID |
| username | VARCHAR(50) | UNIQUE, NOT NULL | 登录名 |
| password_hash | VARCHAR(255) | NOT NULL | `pbkdf2_sha256$迭代$盐$摘要` |
| created_at | DATETIME | NOT NULL | 创建时间 |

### 5.2 `conversations`
| 字段 | 类型 | 约束 | 说明 |
| --- | --- | --- | --- |
| id | INT | PK | |
| user_id | INT | FK→users.id, ON DELETE CASCADE | 归属用户 |
| title | VARCHAR(120) | NOT NULL, 默认「新对话」 | 取首条用户消息前 30 字 |
| model | VARCHAR(20) | 默认 flash | 最近使用的模型 |
| created_at / updated_at | DATETIME | | 删除/新建按 updated_at 倒序 |

### 5.3 `messages`
| 字段 | 类型 | 约束 | 说明 |
| --- | --- | --- | --- |
| id | INT | PK | |
| conversation_id | INT | FK→conversations.id, ON DELETE CASCADE | |
| role | VARCHAR(16) | user / assistant | |
| content | MEDIUMTEXT | NOT NULL | Markdown 正文 |
| reasoning | MEDIUMTEXT | NULL | 深度思考内容 |
| search_results | TEXT(JSON) | NULL | `[{title,url,snippet}]` |
| model | VARCHAR(20) | NULL | 生成该回复的模型 |
| created_at | DATETIME | | |

## 6. API 设计

统一返回 JSON；鉴权接口需 `Authorization: Bearer <token>`。

| 方法 | 路径 | 请求体 | 响应 |
| --- | --- | --- | --- |
| POST | `/api/auth/register` | `{username, password}` | `{access_token, token_type, user}` |
| POST | `/api/auth/login` | `{username, password}` | 同上 |
| GET | `/api/auth/me` | — | `{id, username}` |
| GET | `/api/conversations` | — | `[{id, title, model, created_at, updated_at}]` |
| POST | `/api/conversations` | `{title?, model?}` | 会话对象 |
| PATCH | `/api/conversations/{id}` | `{title}` | 会话对象 |
| DELETE | `/api/conversations/{id}` | — | `204` |
| GET | `/api/conversations/{id}/messages` | — | `[{id, role, content, reasoning, search_results, model, created_at}]` |
| POST | `/api/chat/stream` | `{conversation_id?, content, model, deep_thinking, web_search}` | `text/event-stream` |

### 6.1 SSE 事件协议

`conversation_id` 为空时服务端自动新建会话，并在首个 `meta` 事件中返回。

| event | data | 触发时机 |
| --- | --- | --- |
| `meta` | `{conversation_id, user_message_id, assistant_message_id, title, model}` | 流开始 |
| `search` | `{results: [{title, url, snippet}]}` | 开启联网搜索 |
| `reasoning` | `{delta: "..."}` | 深度思考片段（可多次） |
| `delta` | `{delta: "..."}` | 正文片段（可多次） |
| `done` | `{message_id, conversation_id}` | 正常结束（完整内容已落库） |
| `error` | `{message: "..."}` | 异常 |

事件帧格式：`event: <name>\ndata: <json>\n\n`。前端使用 `fetch` + `getReader()` 解析，支持 `AbortController` 中断。

## 7. 前端页面与交互设计

参考界面（试题附图）：

- **登录/注册页**：居中卡片，品牌标题「DeepSeek」，登录/注册切换，错误提示，成功后进入聊天页并持久化 token（`localStorage`）。
- **整体布局**：左侧会话栏（240px 左右浅灰底）+ 右侧主区。
  - 侧栏顶部「＋ 新建对话」按钮；下方会话列表（当前项高亮），每项悬浮显示「重命名 / 删除」图标；重命名为行内输入框（Enter 保存、Esc 取消）；删除弹出确认。
  - 侧栏底部显示当前用户与退出登录。
- **消息区**：居中内容列（约 760px）。用户消息右对齐气泡；AI 消息展示：
  - 联网搜索开启时：顶部可展开的「已搜索 N 个来源」列表（标题 + 域名 + 摘要 + 链接）；
  - 深度思考开启时：折叠面板「已深度思考 / 正在思考…」，展示 reasoning；
  - 正文：Markdown 流式渲染（GPT 风格排版、代码块深色底、表格边框、引用条）；
  - 底部操作：复制、重新生成。
  - 生成中显示闪烁光标与「停止生成」按钮。
- **输入区**：圆角卡片，自适应高度 textarea（Enter 发送，Shift+Enter 换行）；底部工具栏左侧为「深度思考」「联网搜索」胶囊开关（激活为蓝色描边/浅蓝底）；右侧为模型下拉（DeepSeek-V4.1-Flash / DeepSeek-V4 Pro）与圆形发送按钮（流式时为停止按钮）。
- **空状态**：无消息时展示欢迎语与示例问题快捷卡片。
- **响应式**：窄屏（<768px）侧栏可收起为抽屉。

## 8. 安全设计

- 密码 PBKDF2-HMAC-SHA256，随机 16 字节盐，迭代 120,000 次，恒定时间比较。
- JWT HS256，默认有效期 7 天，密钥由 `SECRET_KEY` 注入。
- 会话、消息接口全部校验归属：`conversation.user_id == current_user.id`，越权返回 404。
- ORM 参数化查询防注入；CORS 白名单来自 `CORS_ORIGINS`。
- 密钥仅走环境变量，`.env` 不入库（`.gitignore` 忽略）。

## 9. 非功能与非考点说明

- 未配置 `DEEPSEEK_API_KEY` 时后端使用**离线模拟模型**（确定性模板 + 分片流式），保证任何机器开箱即可演示全部交互；配置后自动切换为真实 DeepSeek API。
- 联网搜索默认使用离线模拟结果；配置 `TAVILY_API_KEY` 后可接入真实搜索。
- 会话标题自动取首条消息前 30 个字符，可手动重命名。

## 10. 验收对照

| 考点 | 分值 | 落点 |
| --- | --- | --- |
| 前后端初始化（React/FastAPI/MySQL） | 5 | `frontend/`、`backend/`、`docker-compose.yml` mysql 服务 |
| 规格设计与计划文档 | 5 | `docs/SPEC.md`、`docs/PLAN.md` |
| Gitflow 规范 | 10 | `docs/GITFLOW.md` + 仓库真实分支与合并记录 |
| 远程仓库保护 + PR | 5 | `docs/GITFLOW.md` 中 main 保护与 PR 流程 |
| Docker 容器化（Dockerfile×2） | 10 | `backend/Dockerfile`、`frontend/Dockerfile` |
| Docker Compose 三容器编排 | 5 | `docker-compose.yml` |
| 功能运行正常 | 5 | 后端 pytest + 前端构建 + compose 实测 |
| 登录注册 | 10 | `/api/auth/*` + 登录注册页 |
| Markdown 流式渲染 | 5 | `Markdown.jsx` + SSE `delta` |
| 深度思考 | 10 | `reasoning` 事件 + 折叠面板 |
| 联网搜索 | 10 | `search` 事件 + 来源卡片 |
| 会话管理 | 5 | 侧栏新建/重命名/删除 |
| 模型切换 | 5 | Composer 下拉 + `model` 参数 |
