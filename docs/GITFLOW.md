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

## 3. 远程仓库（GitHub）与 main 分支保护配置

远程仓库：<https://github.com/Lcsong-hash/deepseek-chat>（SSH：`git@github.com:Lcsong-hash/deepseek-chat.git`）

`main` 分支已通过 GitHub Branch Protection 实际配置并生效，规则如下：

| 规则 | 配置值 | 作用 |
| --- | --- | --- |
| Require a pull request before merging | 开启 | 任何改动必须经 PR 合入，**禁止直接推送 / 修改** |
| Dismiss stale pull request approvals when new commits are pushed | 开启 | 新提交后旧的批准失效 |
| Require conversation resolution before merging | 开启 | 评审意见全部解决才可合并 |
| Do not allow bypassing the above settings（enforce admins） | 开启 | 管理员同样不能绕过 |
| Allow force pushes | 关闭 | 禁止强推改写历史 |
| Allow deletions | 关闭 | **禁止删除 main 分支** |
| Allow specified actors to bypass / Lock branch | 默认关闭 | 无白名单豁免 |

> 说明：批准人数设为 0，因为单人项目无法给自己的 PR 点 Approve；若要更严格，可在仓库 Settings → Branches 中把 “Require approvals” 设为 1，并邀请同学/老师作为 Reviewer。

已实际验证保护规则生效（直接推送 `dev` 到 `main` 被拒绝）：

```text
remote: error: GH006: Protected branch update failed for refs/heads/main.
remote: - Changes must be made through a pull request.
 ! [remote rejected] ... -> main (protected branch hook declined)
```

## 4. 提交信息规范（Conventional Commits）

- `feat(scope): 新功能`
- `fix(scope): 修复缺陷`
- `docs(scope): 文档`
- `test(scope): 测试`
- `chore(scope): 构建/依赖/配置`
- `merge: <source> into <target>`（合并提交）

## 5. 本仓库的实际分支与合并记录

远程仓库 <https://github.com/Lcsong-hash/deepseek-chat> 完整记录了以下流程，`git log --graph --oneline --all --decorate` 与 GitHub 的 Network 图均可查看：

- `main`：初始基线提交 `f2ecd63`（`chore: initialize project with specs, plan and gitflow docs`，仅含文档与配置）→ 合并 PR #1（`d41252d`，`Merge pull request #1 from Lcsong-hash/dev`），并打标签 `v1.0.0`。基线之后 `main` 上没有任何直接提交。
- `dev`：由 `main` 基线创建，依次以 `--no-ff` 合并以下分支：
  `feature/backend-auth` → `feature/backend-conversations` → `feature/backend-chat-stream` → `feature/frontend-auth` → `feature/frontend-chat-ui` → `feature/docker-deploy`。
- `hotfix/model-sync`、`hotfix/rename-select`：联调阶段在 `dev` 上发现的缺陷，从 `dev` 切出修复后 `--no-ff` 合并回 `dev`。
- 功能全部完成且验证通过后：`git push origin dev` → 在 GitHub 创建 [PR #1: release: merge dev into main for v1.0.0](https://github.com/Lcsong-hash/deepseek-chat/pull/1) → 以 Merge commit 方式合并进 `main` → `git tag -a v1.0.0` 并推送标签。
- 远程仓库保留了 `dev` 与各 `feature/*`、`hotfix/*` 分支，便于核对每个任务独立分支开发的记录（本地合并后按要求删除了已合并的功能分支）。
- **v1.1 迭代（BYOK：用户自带 DeepSeek API Key 登录与计费）**：从 `dev` 切出 `feature/byok-login` 完成后续改动并推送，`--no-ff` 合并回 `dev` 后提交 [PR #3](https://github.com/Lcsong-hash/deepseek-chat/pull/3) 合入 `main`，打标签 `v1.1.0`。

常用核对命令：

```bash
git remote -v                       # origin 指向 GitHub
git branch -r                       # 远程分支列表
git log --graph --oneline --all --decorate
gh pr view 1 -R Lcsong-hash/deepseek-chat
gh api repos/Lcsong-hash/deepseek-chat/branches/main/protection   # 查看 main 保护规则
```
