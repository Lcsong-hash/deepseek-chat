# DeepSeek Chat — 全栈 AI 聊天应用

> 2601B 第一周周考技能试题「DeepSeek 的聊天页面」完整实现　｜　React 18 + FastAPI + MySQL 8 + SSE + Docker Compose

一个参考 DeepSeek 官网对话界面的全栈项目：支持**用户注册登录、SSE 流式对话、Markdown 流式渲染、深度思考、联网搜索、会话管理（新建 / 重命名 / 删除）、Flash / V4 Pro 模型切换**，并按 Gitflow 规范组织开发分支，使用 Docker Compose 完成前端、后端、数据库三容器编排。

---

## 1. 功能一览

| 功能 | 说明 |
| --- | --- |
| 用户注册 / 登录 | JWT 鉴权，PBKDF2 密码加盐哈希，刷新页面保持登录，数据按用户隔离 |
| SSE 流式对话 | `POST /api/chat/stream` 返回 `text/event-stream`，逐片推送，可随时停止生成 |
| Markdown 流式渲染 | `react-markdown` + `remark-gfm`，支持标题、列表、表格、引用、任务列表、代码块（带语言标签与复制按钮） |
| 深度思考 | 先推送 `reasoning` 事件，折叠面板实时展示思考过程，完成后显示用时并自动收起 |
| 联网搜索 | 先推送 `search` 事件，展示参考来源卡片，回答中引用并附「参考来源」 |
| 会话管理 | 侧栏列表、新建对话、行内重命名、删除确认、按更新时间排序、自动生成标题 |
| 模型切换 | 输入框右下角下拉切换 `DeepSeek-V4.1-Flash` / `DeepSeek-V4 Pro`，模型随消息落库 |
| 离线可用 | 未配置 `DEEPSEEK_API_KEY` 时使用内置离线模拟流（真实 SSE 协议、Markdown 示例回答），配置后自动切换真实 DeepSeek API |
| 容器化部署 | 前后端各自 `Dockerfile`（前端多阶段构建 + Nginx 反代并关闭缓冲），`docker-compose.yml` 编排 frontend / backend / mysql |

## 2. 技术栈

- **前端**：React 18、Vite 5、react-markdown 9、remark-gfm 4、原生 CSS（无 UI 框架）
- **后端**：Python 3.12、FastAPI 0.115、Uvicorn、SQLAlchemy 2.0、PyMySQL、PyJWT、httpx、pydantic-settings
- **数据库**：MySQL 8.0（`utf8mb4`）
- **部署**：Docker、Docker Compose、Nginx

## 3. 目录结构

```
text1/
├─ README.md
├─ docker-compose.yml          # 三容器编排：mysql + backend + frontend
├─ .env.example                # Compose 环境变量示例
├─ .gitignore
├─ docs/
│  ├─ SPEC.md                  # 规格设计文件（架构 / 数据库 / API / SSE 协议 / UI 设计）
│  ├─ PLAN.md                  # 开发计划文档（WBS、里程碑、验证清单、风险）
│  └─ GITFLOW.md               # Gitflow 规范与远程保护 / PR 流程
├─ backend/
│  ├─ Dockerfile
│  ├─ requirements.txt
│  ├─ .env.example
│  ├─ app/
│  │  ├─ main.py               # FastAPI 入口、CORS、启动建表
│  │  ├─ config.py             # 环境变量配置
│  │  ├─ database.py           # Engine / Session / 连接重试
│  │  ├─ models.py             # User / Conversation / Message
│  │  ├─ schemas.py            # Pydantic 模型
│  │  ├─ security.py           # PBKDF2 密码哈希 + JWT
│  │  ├─ deps.py               # get_current_user
│  │  ├─ routers/
│  │  │  ├─ auth.py            # 注册 / 登录 / 当前用户
│  │  │  ├─ conversations.py   # 会话 CRUD + 历史消息
│  │  │  └─ chat.py            # SSE 流式对话
│  │  └─ services/
│  │     ├─ llm.py             # DeepSeek API / 离线模拟流
│  │     └─ search.py          # Tavily / 离线模拟搜索
│  └─ tests/test_api.py        # pytest 自动化测试（8 个用例）
└─ frontend/
   ├─ Dockerfile               # node:20 构建 → nginx:alpine 运行
   ├─ nginx.conf               # 静态资源 + /api 反代（SSE 关闭缓冲）
   ├─ package.json
   ├─ vite.config.js           # 开发代理 /api → localhost:8000
   ├─ index.html
   └─ src/
      ├─ main.jsx
      ├─ App.jsx               # 登录态管理
      ├─ api.js                # REST 封装 + SSE 解析（fetch + ReadableStream）
      ├─ styles.css
      ├─ pages/LoginPage.jsx   # 登录 / 注册
      ├─ pages/ChatPage.jsx    # 聊天主页面状态机
      └─ components/
         ├─ Sidebar.jsx        # 会话列表 / 新建 / 重命名 / 删除 / 退出
         ├─ MessageList.jsx    # 消息流、搜索来源面板、思考面板、复制/重新生成
         ├─ Markdown.jsx       # Markdown 渲染 + 代码块
         ├─ Composer.jsx       # 输入框、深度思考/联网搜索开关、模型下拉、发送/停止
         └─ Icons.jsx          # 内联 SVG 图标
```

## 4. 快速开始

### 方式一：Docker Compose 一键启动（推荐）

前置要求：Docker Desktop 已启动。

```bash
cd text1
# 可选：复制环境变量并按需填写 DeepSeek API Key（不填也能以离线模拟模式运行）
cp .env.example .env

docker compose up -d --build
docker compose ps
```

启动完成后访问：

- 聊天页面：<http://localhost:5173>
- 后端接口文档（Swagger）：<http://localhost:8000/docs>
- 健康检查：<http://localhost:8000/api/health>

停止 / 清理：

```bash
docker compose down          # 停止并移除容器（保留数据库数据卷）
docker compose down -v       # 同时删除 MySQL 数据卷
```

> 首次启动 MySQL 初始化需要 20–40 秒，`backend` 会等待 `mysql` 健康检查通过后再启动；`frontend` 等待 `backend` 健康后再启动。

### 方式二：本地开发（前后端分别运行）

**后端**

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate            # Windows；macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
# 本地没有 MySQL 时可用 SQLite 调试：
#   PowerShell: $env:DATABASE_URL="sqlite:///./dev.db"
uvicorn app.main:app --reload --port 8000
```

**前端**

```bash
cd frontend
npm install
npm run dev                       # http://localhost:5173，/api 自动代理到 8000
```

## 5. 环境变量说明

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `DATABASE_URL` | `mysql+pymysql://deepseek:deepseek@localhost:3306/deepseek_chat?charset=utf8mb4` | Compose 中自动改为 `mysql` 主机名 |
| `SECRET_KEY` | 示例值 | JWT 签名密钥，生产环境务必替换 |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | `10080`（7 天） | Token 有效期 |
| `CORS_ORIGINS` | `*` | 允许跨域的来源，逗号分隔 |
| `DEEPSEEK_API_KEY` | 空 | 填写后调用真实 DeepSeek API；为空使用离线模拟流 |
| `DEEPSEEK_BASE_URL` | `https://api.deepseek.com` | OpenAI 兼容接口地址 |
| `MODEL_FLASH` / `MODEL_PRO` | `deepseek-chat` / `deepseek-reasoner` | Flash / Pro 对应的真实模型名 |
| `TAVILY_API_KEY` | 空 | 填写后接入 Tavily 真实搜索；为空使用离线模拟结果 |
| `MOCK_STREAM_DELAY` | `0.012` | 离线模拟流分片间隔（秒） |
| `FRONTEND_PORT` / `BACKEND_PORT` / `MYSQL_PORT` | `5173` / `8000` / `3306` | Compose 对外端口 |

## 6. 核心接口

所有鉴权接口需携带 `Authorization: Bearer <token>`。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/auth/register` | 注册（`{username, password}`），返回 token 与用户信息 |
| POST | `/api/auth/login` | 登录 |
| GET | `/api/auth/me` | 当前用户 |
| GET | `/api/conversations` | 当前用户的会话列表（按更新时间倒序） |
| POST | `/api/conversations` | 新建会话 |
| PATCH | `/api/conversations/{id}` | 重命名会话 |
| DELETE | `/api/conversations/{id}` | 删除会话（级联删除消息） |
| GET | `/api/conversations/{id}/messages` | 会话历史消息（含 reasoning / search_results） |
| POST | `/api/chat/stream` | SSE 流式对话 |

### SSE 事件

请求体：

```json
{
  "conversation_id": 1,
  "content": "帮我规划一份三天的昆明旅游攻略",
  "model": "pro",
  "deep_thinking": true,
  "web_search": true
}
```

事件流（`event: <name>` + `data: <json>`）：

| 事件 | 数据 | 说明 |
| --- | --- | --- |
| `meta` | `{conversation_id, title, assistant_message_id, model, model_label}` | 流开始；`conversation_id` 为空时自动新建会话并返回 |
| `search` | `{results: [{title, url, snippet}]}` | 开启联网搜索 |
| `reasoning` | `{delta}` | 深度思考片段（多次） |
| `delta` | `{delta}` | 回答正文片段（多次） |
| `done` | `{message_id, conversation_id}` | 完成，内容已落库 |
| `error` | `{message}` | 异常 |

命令行体验流式输出：

```bash
curl -N -X POST http://localhost:8000/api/chat/stream \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <你的token>" \
  -d '{"content":"你好，介绍一下你自己","model":"flash","deep_thinking":true,"web_search":true}'
```

## 7. 数据库表

- `users`：`id`、`username`（唯一）、`password_hash`、`created_at`
- `conversations`：`id`、`user_id`（FK，级联删除）、`title`、`model`、`created_at`、`updated_at`
- `messages`：`id`、`conversation_id`（FK，级联删除）、`role`、`content`、`reasoning`、`search_results`（JSON）、`model`、`created_at`

首次启动时由 SQLAlchemy 自动建表（`Base.metadata.create_all`）。

## 8. 测试与验证

```bash
# 后端：8 个用例覆盖注册登录、校验、越权隔离、会话 CRUD、SSE 事件顺序、落库一致性、深度思考与联网搜索
cd backend
.venv\Scripts\python -m pytest -q

# 前端：生产构建
cd frontend
npm run build

# Compose 配置校验
docker compose config -q
```

## 9. Gitflow 分支说明

详见 [`docs/GITFLOW.md`](docs/GITFLOW.md)。

**远程仓库**：<https://github.com/Lcsong-hash/deepseek-chat>

- `main`：受保护的生产分支，仅包含初始基线提交与经 PR 合入的发布合并，已开启分支保护（禁止直接推送 / Force push / 删除，所有变更必须走 Pull Request）。
- `dev`：集成分支，各功能分支 `--no-ff` 合并至此；功能齐备后推送并提交 PR 合入 `main`。
- `feature/*`：每个任务从 `dev` 切出，完成后合并回 `dev`；远程仓库保留了各功能分支的最终提交便于查看。
- 合并记录：PR [#1](https://github.com/Lcsong-hash/deepseek-chat/pull/1)（`dev` → `main`，发布 `v1.0.0`）。

查看分支图：

```bash
git log --graph --oneline --all --decorate
```

## 10. 常见问题

- **页面能打开但接口 401？** Token 过期或 `SECRET_KEY` 变更，退出重新登录即可。
- **Docker 构建 pip / npm 很慢？** Dockerfile 已默认使用清华 PyPI 与 npmmirror 镜像源。
- **流式输出变成一次性返回？** 检查 Nginx 配置是否保留 `proxy_buffering off`，且代理未改写 `text/event-stream`。
- **想用真实大模型？** 在 `.env` 填入 `DEEPSEEK_API_KEY=sk-xxx` 后 `docker compose up -d --build`（或重启 backend）。
- **端口冲突？** 修改 `.env` 中 `FRONTEND_PORT` / `BACKEND_PORT` / `MYSQL_PORT`。
