# Gitflow 协作规范

本项目严格使用 Gitflow 分支模型，任何开发行为都遵守以下规则。

## 1. 分支模型

| 分支 | 用途 | 规则 |
| --- | --- | --- |
| `main` | 生产分支，永远保持可发布 | **禁止直接提交/推送/修改**；禁止删除；只能通过 `dev` 的 Pull Request 合并进入 |
| `dev` | 集成分支 | 各 `feature/*` 完成后合并到此；功能齐备后由 dev 向 main 提交 PR |
| `feature/<name>` | 功能分支 | 所有任务必须基于 `dev` 新建；开发完成后合并回 `dev` 并删除 |
| `hotfix/<name>`（预留） | 紧急修复 | 基于 main 创建，修复后同时合并回 main 与 dev |

## 2. 标准流程

```bash
# 1. 从 dev 切出功能分支
git checkout dev
git pull origin dev
git checkout -b feature/backend-chat-stream

# 2. 小步提交（Conventional Commits）
git add .
git commit -m "feat(chat): add SSE stream endpoint"

# 3. 推送并合并回 dev（本地用 --no-ff 保留分支历史，对应远程 PR）
git push -u origin feature/backend-chat-stream
git checkout dev
git merge --no-ff feature/backend-chat-stream -m "merge: feature/backend-chat-stream into dev"
git branch -d feature/backend-chat-stream

# 4. 功能完成后，dev 推送并提交 PR 合并到 main
git push origin dev
# 在代码托管平台从 dev -> main 创建 Pull Request，评审通过后 Merge
```

## 3. 远程仓库保护配置（main）

在 GitHub / Gitee / GitLab 的仓库设置中：

1. **Protected branches**：将 `main` 设为受保护分支，禁止 Force push、禁止删除。
2. **不允许直接推送**：勾选 “Restrict pushes that create matching branches / 不允许直接 push”，仅允许通过 Pull Request 合入。
3. **PR 合并条件**：至少 1 人 Review 通过；状态检查（前端 `npm run build`、后端 `pytest`）通过后才允许合并。
4. `dev` 同样禁止 force push，日常开发只能通过 feature 分支合并进入。
5. 合并策略：使用 **Create a merge commit**（保留 `--no-ff` 历史），与本地 Gitflow 保持一致。

## 4. 提交信息规范（Conventional Commits）

- `feat(scope): 新功能`
- `fix(scope): 修复缺陷`
- `docs(scope): 文档`
- `test(scope): 测试`
- `chore(scope): 构建/依赖/配置`
- `merge: <source> into <target>`（合并提交）

## 5. 本仓库的实际分支与合并记录

本仓库在本地完整复现了上述流程：

- `main`：仅初始基线提交（`chore: initialize project docs`）+ 最终合并提交（`merge: release v1.0.0 from dev to main`，对应 PR #1），并打标签 `v1.0.0`。
- `dev`：由 main 创建，依次合并各 feature 分支。
- `feature/backend-auth`、`feature/backend-conversations`、`feature/backend-chat-stream`、`feature/frontend-auth`、`feature/frontend-chat-ui`、`feature/docker-deploy`：每个任务独立分支开发，`--no-ff` 合并入 dev 后删除。

查看历史：`git log --graph --oneline --all --decorate`。

> 说明：考试/离线环境下没有真实远程仓库，远程保护策略与 PR 流程按上文配置；如需推送，执行 `git remote add origin <url> && git push -u origin main dev --tags` 后按第 3 节在平台设置保护规则与 PR。
