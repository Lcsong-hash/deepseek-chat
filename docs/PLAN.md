# DeepSeek Chat — 开发计划文档（PLAN）

> 配套文档：`docs/SPEC.md`、`docs/GITFLOW.md`　｜　分支策略：Gitflow（main / dev / feature/*）

## 1. 目标与范围

交付一个可一键运行的全栈 AI 聊天应用：React 前端 + FastAPI 后端 + MySQL 8，支持登录注册、SSE 流式对话、Markdown 流式渲染、深度思考、联网搜索、会话管理与 Flash/Pro 模型切换，并通过 Docker Compose 完成三容器编排。

v1.1 追加（BYOK）：用户用自己的 DeepSeek API Key 注册 / 登录，Key 校验后加密入库；之后该用户的所有对话都用他自己的 Key 调模型，token 计入用户自己的账户。

## 2. 工作分解（WBS）与分支映射

| 任务 | 内容 | 产出 | 对应分支 |
| --- | --- | --- | --- |
| T0 | 需求拆解、规格设计与计划、Gitflow 规范 | `docs/SPEC.md`、`docs/PLAN.md`、`docs/GITFLOW.md` | `main`（初始化基线） |
| T1 | 后端工程初始化：配置、数据库、模型、鉴权 | `backend/app/{config,database,models,schemas,security,deps}.py`、`routers/auth.py` | `feature/backend-auth` |
| T2 | 会话管理 API | `routers/conversations.py` | `feature/backend-conversations` |
| T3 | SSE 流式对话 + 深度思考 + 联网搜索 + 模型切换 | `routers/chat.py`、`services/llm.py`、`services/search.py` | `feature/backend-chat-stream` |
| T4 | 后端自动化测试 | `backend/tests/test_api.py` | 同上 |
| T5 | 前端工程初始化与登录注册 | `frontend/` 骨架、`LoginPage.jsx`、`api.js` | `feature/frontend-auth` |
| T6 | 聊天主界面：侧栏会话管理、消息流、Markdown 渲染 | `ChatPage.jsx`、`Sidebar.jsx`、`MessageList.jsx`、`Markdown.jsx` | `feature/frontend-chat-ui` |
| T7 | 输入区：深度思考/联网搜索开关、模型切换、停止生成 | `Composer.jsx` | `feature/frontend-chat-ui` |
| T8 | 容器化：前后端 Dockerfile、Nginx 配置 | `backend/Dockerfile`、`frontend/Dockerfile`、`frontend/nginx.conf` | `feature/docker-deploy` |
| T9 | Compose 三容器编排与联调 | `docker-compose.yml`、`.env.example`、`README.md` | `feature/docker-deploy` |
| T10 | 集成验证、PR 合并到 main | 测试报告、合并记录 | `dev` → `main`（PR） |
| T11 | BYOK：API Key 注册/登录、校验、加密存储、按用户 Key 调用模型、更换 Key 弹窗、真实 Key 联调与新增测试 | `services/api_keys.py`、`routers/auth.py`、`routers/chat.py`、`services/llm.py`、`LoginPage.jsx`、`Sidebar.jsx`、`ChatPage.jsx`、`tests/test_api.py` | `feature/byok-login` → `dev` → `main`（PR） |

## 3. 里程碑

| 阶段 | 内容 | 完成标志 |
| --- | --- | --- |
| M1 设计 | 规格 + 计划 + 分支规范 | 三份文档评审通过，main 建立基线 |
| M2 后端 | T1–T4 | `pytest` 全绿；SSE 可用 curl 观察到 `meta/search/reasoning/delta/done` |
| M3 前端 | T5–T7 | `npm run build` 成功；页面可登录、发消息、流式渲染、管理会话 |
| M4 部署 | T8–T9 | `docker compose up -d --build` 后 3 容器 healthy，浏览器全流程可用 |
| M5 收尾 | T10 | dev 经 PR 合并 main，打 tag `v1.0.0` |

## 4. 详细实施步骤

### 4.1 后端
1. 初始化 `backend/`：`requirements.txt`、`app/config.py`（pydantic-settings）、`app/database.py`（SQLAlchemy Engine + 会话工厂，启动时对 MySQL 做连接重试）。
2. 定义模型：`User`、`Conversation`、`Message`；开启 `ON DELETE CASCADE`。
3. 鉴权：PBKDF2 密码哈希 + JWT（PyJWT），`/api/auth/register|login|me`。
4. 会话：CRUD 全部带 `user_id` 归属校验；`GET /{id}/messages` 返回消息历史含 reasoning 与搜索结果。
5. SSE：`POST /api/chat/stream`，`StreamingResponse(media_type="text/event-stream")`；首事件 `meta`；按是否开启 `web_search` / `deep_thinking` 依次推送 `search` / `reasoning`；正文 `delta`；结束落库并推 `done`。客户端断开时捕获 `asyncio.CancelledError` 并保存已生成内容。
6. LLM 服务：`generate_stream()` 异步生成器；有 `DEEPSEEK_API_KEY` 调用 `https://api.deepseek.com/chat/completions`（`stream=True`），解析 `reasoning_content` 与 `content`；无 Key 使用内置模拟生成器（包含 Markdown 示例、依据搜索词组织的回答）。
7. 搜索服务：`search_web(query)`；有 `TAVILY_API_KEY` 调用 Tavily，否则基于查询生成 3 条离线参考来源。
8. 测试：使用 SQLite 临时库 + 依赖覆盖，覆盖注册/登录/越权/会话 CRUD/SSE 事件顺序与落库检查。

### 4.2 前端
1. `npm create vite` 等价手工初始化：`package.json`、`vite.config.js`（`/api` 代理到 `http://localhost:8000`）。
2. `api.js`：封装 `request()` 与 `streamChat()`（POST + ReadableStream 逐行解析 SSE 帧，回调 onMeta/onSearch/onReasoning/onDelta/onDone/onError，返回 abort 控制器）。
3. `LoginPage`：登录/注册切换，表单校验，loading 与错误提示。
4. `ChatPage`：状态机管理 `conversations / activeId / messages / streaming / model / deepThinking / webSearch`；自动滚动到底部（用户上滑时暂停）。
5. `Sidebar`：新建、选择、行内重命名、删除确认、退出登录。
6. `MessageList` + `Markdown`：react-markdown + remark-gfm；思考折叠面板、来源卡片、复制与重新生成；流式光标。
7. `Composer`：自适应高度输入框、Enter 发送/Shift+Enter 换行、两个开关、模型下拉、发送/停止按钮。
8. 样式：纯 CSS 变量实现，浅色主题贴近参考图，细节含滚动条、过渡、响应式抽屉。

### 4.3 部署
1. `backend/Dockerfile`：`python:3.12-slim`，非 root 用户运行，`uvicorn app.main:app --host 0.0.0.0 --port 8000`。
2. `frontend/Dockerfile`：`node:20-alpine` 两阶段构建，产物交给 `nginx:alpine`；`nginx.conf` 托管静态资源、`/api` 反代到 `backend:8000`、关闭 SSE 缓冲。
3. `docker-compose.yml`：`mysql`（8.0，utf8mb4，健康检查，命名卷持久化）、`backend`（依赖 mysql healthy）、`frontend`（映射 5173:80）；通过 `env_file` / `environment` 注入配置。

## 5. 质量与验证清单

- [ ] 后端 `pytest -q` 全部通过
- [ ] 前端 `npm run build` 零错误
- [ ] `docker compose config` 校验通过
- [ ] `docker compose up -d --build` 三容器运行正常
- [ ] 浏览器/接口联调：注册 → 登录 → 新建会话 → 开启深度思考+联网搜索 → 流式回答 → 重命名 → 切换模型 → 删除会话
- [ ] `git log --graph` 可见 dev 与 feature 分支合并记录，main 仅含基线提交与发布合并
- [ ] BYOK：真实 Key 注册/API Key 登录成功；Flash 流式真实回答；Pro + 深度思考返回 reasoning；余额不足/失效 Key 明确报错且不产生模拟内容；数据库无明文 Key

## 6. 风险与应对

| 风险 | 应对 |
| --- | --- |
| 考试环境无外网 / 无 API Key | 后端内置离线模拟流与模拟搜索；用户可在登录页填入自己的 DeepSeek Key 走真实接口；配置平台 Key 作为兜底 |
| 用户 API Key 泄露 | 数据库只存 Fernet 密文 + 脱敏尾号，接口不回传完整 Key，日志不打印；生产环境更换 `SECRET_KEY`；登录时必须与绑定 Key 一致，不能借用他人 Key |
| MySQL 启动慢导致后端连接失败 | 启动时带重试等待连接；compose 使用 healthcheck + depends_on condition |
| 浏览器对 POST SSE 的兼容性 | 使用 `fetch` + `ReadableStream` 手动解析，不依赖 `EventSource`（仅支持 GET） |
| Nginx 缓冲导致流式输出被攒包 | `proxy_buffering off; proxy_cache off; proxy_http_version 1.1; chunked_transfer_encoding on` |
| 会话越权访问 | 所有查询附加 `user_id` 条件 |

## 7. 时间参考（考试 3.5 小时）

| 时段 | 内容 |
| --- | --- |
| 0:00–0:20 | 读题、规格设计、计划文档、初始化仓库与分支 |
| 0:20–1:20 | 后端：鉴权、会话、SSE、模型/搜索、测试 |
| 1:20–2:20 | 前端：登录注册、聊天界面、流式渲染、交互 |
| 2:20–2:50 | Dockerfile、Nginx、Compose 编排与联调 |
| 2:50–3:20 | 端到端验收、修复、截图/录屏 |
| 3:20–3:30 | 合并 PR、打 tag、整理提交 |

## 8. v1.1 BYOK 追加说明

- 后端：`security.py` 增加 Fernet 加解密；`services/api_keys.py` 负责格式校验、调用 `GET {DEEPSEEK_BASE_URL}/models` 校验 Key（不耗 token）、脱敏；`User` 增加 `api_key_encrypted` / `api_key_hint`，`password_hash` 允许为空；`auth.py` 的注册/登录改为 `async`，新增 `PUT /api/auth/api-key`；`chat.py` 解密当前用户 Key 传给 `llm.generate_stream(api_key=...)`。
- 模型：默认模型名改为真实 API 可用的 `deepseek-flash` / `deepseek-v4-pro`；有 Key 时调用失败直接抛错（401 / 402 / 429 映射为友好提示），不再降级为模拟内容。
- 前端：登录页默认 API Key 登录、可切换密码登录；注册表单要求 Key；侧栏显示 `个人 Key sk-…xxxx` 与「更换 Key」弹窗；收到 `error` 事件时展示错误气泡与 toast。
- 数据库变更：`users` 新增两列并放开 `password_hash` 非空约束（已有库执行 `ALTER TABLE`，新库由 `init_db()` 自动创建）。
