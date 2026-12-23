"""大模型服务：优先调用 DeepSeek 官方 API（OpenAI 兼容）。

Key 的优先级：用户自己绑定的 API Key（加密存于 users 表，用量计入该用户账号）
> 平台环境变量 DEEPSEEK_API_KEY；都没有时使用离线模拟流。

generate_stream() 是统一的异步生成器，产出 {"reasoning": str} 或 {"content": str}。
"""
from __future__ import annotations

import asyncio
import json
import logging
import re
from collections.abc import AsyncIterator
from datetime import date

import httpx

from ..config import settings

logger = logging.getLogger(__name__)


class DeepSeekApiError(RuntimeError):
    """DeepSeek 接口返回了非 2xx 状态。"""

    def __init__(self, status_code: int, body: str):
        self.status_code = status_code
        self.body = body
        super().__init__(f"DeepSeek API 返回 {status_code}: {body}")


def friendly_api_error(exc: Exception) -> str:
    """把接口异常转成可以直接展示给用户的提示。"""
    if isinstance(exc, DeepSeekApiError):
        if exc.status_code == 401:
            return "API Key 无效或已失效，请更换 API Key 后重试"
        if exc.status_code == 402:
            return "该 API Key 账户余额不足，请充值后再试"
        if exc.status_code == 429:
            return "请求过于频繁或并发超限，请稍后再试"
        if exc.status_code == 400:
            return f"请求被模型接口拒绝：{exc.body[:160]}"
        return f"模型接口暂时不可用（HTTP {exc.status_code}），请稍后重试"
    if isinstance(exc, httpx.TimeoutException):
        return "连接 DeepSeek 超时，请检查网络后重试"
    return f"调用 DeepSeek 失败：{str(exc)[:160]}"

MODEL_LABELS = {"flash": "DeepSeek-V4.1-Flash", "pro": "DeepSeek-V4 Pro"}
SYSTEM_PROMPT = (
    "你是 DeepSeek 智能助手，请用中文回答。回答使用 Markdown 排版（适当使用标题、列表、表格、代码块），"
    "内容准确、结构清晰。若消息中附带了联网搜索参考资料，请综合资料并在引用处标注 [编号]。"
)


def model_label(model: str) -> str:
    return MODEL_LABELS.get(model, MODEL_LABELS["flash"])


def _resolve_real_model(model: str, deep_thinking: bool) -> str:
    # deepseek-reasoner 才会返回 reasoning_content；因此开启深度思考时统一走 Pro/推理模型
    if model == "pro" or deep_thinking:
        return settings.model_pro
    return settings.model_flash


# ---------------------------------------------------------------------------
# 真实 DeepSeek API
# ---------------------------------------------------------------------------
async def _stream_deepseek(
    messages: list[dict], system_prompt: str, real_model: str, want_reasoning: bool, api_key: str
) -> AsyncIterator[dict]:
    url = f"{settings.deepseek_base_url.rstrip('/')}/chat/completions"
    payload = {
        "model": real_model,
        "messages": [{"role": "system", "content": system_prompt}] + messages,
        "stream": True,
        "temperature": 0.7,
    }
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }
    async with httpx.AsyncClient(timeout=httpx.Timeout(120.0, connect=15.0)) as client:
        async with client.stream("POST", url, json=payload, headers=headers) as resp:
            if resp.status_code >= 400:
                body = (await resp.aread()).decode("utf-8", "ignore")[:300]
                raise DeepSeekApiError(resp.status_code, body)
            async for line in resp.aiter_lines():
                if not line or not line.startswith("data:"):
                    continue
                data = line[5:].strip()
                if data == "[DONE]":
                    break
                try:
                    chunk = json.loads(data)
                except json.JSONDecodeError:
                    continue
                choices = chunk.get("choices") or []
                if not choices:
                    continue
                delta = choices[0].get("delta") or {}
                reasoning = delta.get("reasoning_content")
                content = delta.get("content")
                if reasoning:
                    if want_reasoning:
                        yield {"reasoning": reasoning}
                if content:
                    yield {"content": content}


# ---------------------------------------------------------------------------
# 离线模拟流（无需 API Key，保证开箱可演示）
# ---------------------------------------------------------------------------
def _extract_topic(query: str) -> str:
    text = re.sub(r"[\r\n]+", " ", query).strip()
    return text if len(text) <= 40 else text[:40] + "…"


def _mock_reasoning(query: str, deep_thinking: bool, web_search: bool, sources: list[dict]) -> str:
    topic = _extract_topic(query)
    lines = [
        f"用户在问：「{topic}」。",
        "先明确需求：需要一份结构清晰、可直接落地、使用 Markdown 排版的中文回答。",
    ]
    if web_search:
        lines.append(
            f"已启用联网搜索，共获取 {len(sources)} 条参考资料。"
            "需要先提炼各来源的共同结论，再在正文中按 [1][2][3] 标注引用，避免直接照搬原文。"
        )
    lines += [
        "拆解回答框架：先给出核心结论，再分点展开关键信息，然后补充对比或示例，最后给出可执行的建议。",
        "检查细节：语言简洁、层级不超过三级标题、列表与表格搭配使用，确保在流式输出时也易于阅读。",
        "如果不确定的地方要明确说明假设条件，避免编造具体数据与来源。",
        "好，思路已经清晰，开始组织最终答案。",
    ]
    if not deep_thinking:
        return ""
    return "\n".join(lines)


def _mock_answer(query: str, model: str, deep_thinking: bool, web_search: bool, sources: list[dict]) -> str:
    topic = _extract_topic(query)
    label = model_label(model)
    is_code = bool(re.search(r"代码|python|java|函数|接口|api|报错|bug|实现|写一个|sql|算法", query, re.I))
    is_travel = bool(re.search(r"旅游|旅行|攻略|行程|几天|去哪|景点", query, re.I))

    if is_travel:
        body = [
            f"## {topic} · 行程建议",
            "",
            "> 以下方案按「节奏舒适、少走回头路」的原则安排，可根据到达时间灵活调整。",
            "",
            "### Day 1：抵达 + 城市漫步",
            "- 上午：抵达后先办理入住，放下行李轻装出发。",
            "- 下午：老城区步行街，感受本地生活气息。",
            "- 晚上：夜市或江边夜景，尝试 2–3 样当地小吃。",
            "",
            "### Day 2：核心景点一日游",
            "- 建议 7:30 前出发，避开人流高峰。",
            "- 上午：主景区深度游览（预留 3–4 小时）。",
            "- 下午：博物馆 / 公园，注意周一闭馆。",
            "",
            "### Day 3：周边 + 返程",
            "- 上午：周边古镇或自然风光。",
            "- 下午：购买伴手礼，返回车站 / 机场。",
            "",
            "### 预算与贴士",
            "| 项目 | 参考预算（人均/天） | 说明 |",
            "| --- | --- | --- |",
            "| 住宿 | ¥200–500 | 提前 1 周预订更划算 |",
            "| 餐饮 | ¥80–150 | 小吃 + 正餐搭配 |",
            "| 交通 | ¥50–100 | 公共交通优先 |",
            "",
            "- 提前预约热门景点门票，带好身份证件。",
            "- 早晚温差较大，备一件薄外套。",
        ]
    elif is_code:
        body = [
            f"## {topic}",
            "",
            f"下面用 **{label}** 给出一个可直接运行的示例与说明。",
            "",
            "### 核心思路",
            "1. **明确输入与输出**：先确定函数签名与边界条件。",
            "2. **拆分步骤**：把逻辑拆成可单独测试的小函数。",
            "3. **异常处理**：对非法输入给出明确提示。",
            "",
            "### 示例代码",
            "```python",
            "def solve(items: list[int], target: int) -> list[int]:",
            '    """返回和为 target 的两个下标（假设唯一解）。"""',
            "    seen: dict[int, int] = {}",
            "    for i, value in enumerate(items):",
            "        need = target - value",
            "        if need in seen:",
            "            return [seen[need], i]",
            "        seen[value] = i",
            '    raise ValueError("no valid pair")',
            "```",
            "",
            "### 复杂度分析",
            "| 指标 | 复杂度 | 说明 |",
            "| --- | --- | --- |",
            "| 时间复杂度 | O(n) | 一次遍历，哈希表 O(1) 查询 |",
            "| 空间复杂度 | O(n) | 最坏情况下存储全部元素 |",
            "",
            "> 提示：如需处理重复元素或返回全部解，可在哈希表中存储下标列表。",
        ]
    else:
        body = [
            f"## {topic}",
            "",
            "### 核心结论",
            f"- 这个问题可以拆成「是什么 → 为什么 → 怎么做」三层来理解。",
            f"- 当前使用的是 **{label}**{'，并已开启深度思考' if deep_thinking else ''}"
            f"{'与联网搜索' if web_search else ''}，以下回答已结合相应能力生成。",
            "",
            "### 关键要点",
            "1. **明确目标**：先确认最终想要的结果和使用场景，避免在无关细节上消耗时间。",
            "2. **收集信息**：列出已知条件与约束，必要时借助搜索补充最新资料。",
            "3. **形成方案**：给出 2–3 个可选路径，从成本、效果、风险三个维度比较。",
            "4. **小步验证**：先用最小可行方案验证，再逐步完善细节。",
            "",
            "### 方案对比",
            "| 维度 | 快速方案 | 完整方案 |",
            "| --- | --- | --- |",
            "| 上手难度 | 低，立即可用 | 中，需要前期准备 |",
            "| 效果上限 | 满足日常需求 | 更稳定、可扩展 |",
            "| 适用场景 | 临时任务、快速验证 | 长期使用、团队协作 |",
            "",
            "### 可执行步骤",
            "- [ ] 写下你最在意的 2–3 个目标",
            "- [ ] 选择一个最小方案先跑通",
            "- [ ] 记录结果并迭代优化",
            "",
            f"> 总结：先抓住主要矛盾，再逐步打磨细节，就能高效解决「{topic}」。",
        ]

    if web_search and sources:
        body += ["", "### 参考来源"]
        for idx, item in enumerate(sources, start=1):
            title = item.get("title", "来源")
            body.append(f"{idx}. [{title}]({item.get('url', '#')})")

    body += ["", f"*—— 由 {label} 生成*"]
    return "\n".join(body)


async def _mock_stream(
    query: str, model: str, deep_thinking: bool, web_search: bool, sources: list[dict]
) -> AsyncIterator[dict]:
    delay = max(settings.mock_stream_delay, 0.0)

    reasoning = _mock_reasoning(query, deep_thinking, web_search, sources)
    if deep_thinking and reasoning:
        for i in range(0, len(reasoning), 4):
            if delay:
                await asyncio.sleep(delay)
            yield {"reasoning": reasoning[i : i + 4]}

    answer = _mock_answer(query, model, deep_thinking, web_search, sources)
    # 按 2~6 个字符切片，模拟 token 流
    step = 2 if len(answer) < 400 else 3
    for i in range(0, len(answer), step):
        if delay:
            await asyncio.sleep(delay)
        yield {"content": answer[i : i + step]}


# ---------------------------------------------------------------------------
# 统一入口
# ---------------------------------------------------------------------------
async def generate_stream(
    messages: list[dict],
    *,
    model: str,
    deep_thinking: bool,
    web_search: bool,
    sources: list[dict] | None = None,
    api_key: str | None = None,
) -> AsyncIterator[dict]:
    """messages 为不含 system 的历史对话；最后一条应为当前用户消息。

    api_key 为当前登录用户自己的 DeepSeek Key（BYOK）；为空时回退到平台 Key，再没有则用离线模拟流。
    """
    sources = sources or []
    query = next((m["content"] for m in reversed(messages) if m["role"] == "user"), "")

    # 把联网搜索结果作为上下文补充给模型（仅真实 API 需要）
    llm_messages = [dict(m) for m in messages]
    if web_search and sources:
        refs = "\n".join(
            f"[{i}] {s.get('title')} - {s.get('snippet')} ({s.get('url')})" for i, s in enumerate(sources, 1)
        )
        for m in reversed(llm_messages):
            if m["role"] == "user":
                m["content"] = (
                    f"{m['content']}\n\n[联网搜索参考资料]\n{refs}\n\n"
                    "请综合以上资料回答，并在引用处标注 [编号]。"
                )
                break

    effective_key = (api_key or "").strip() or settings.deepseek_api_key
    if effective_key:
        real_model = _resolve_real_model(model, deep_thinking)
        system_prompt = f"{SYSTEM_PROMPT}\n今天是 {date.today().isoformat()}。"
        yielded = False
        try:
            async for chunk in _stream_deepseek(llm_messages, system_prompt, real_model, deep_thinking, effective_key):
                yielded = True
                yield chunk
            return
        except asyncio.CancelledError:
            raise
        except Exception as exc:  # noqa: BLE001
            logger.warning("DeepSeek API 调用失败: %s", exc)
            if not yielded:
                # 有 Key 时不再悄悄降级为模拟内容，直接抛出友好错误，避免用户误以为在消耗自己的额度
                raise RuntimeError(friendly_api_error(exc)) from exc
            yield {"content": f"\n\n> 模型接口中断：{friendly_api_error(exc)}"}
            return

    async for chunk in _mock_stream(query, model, deep_thinking, web_search, sources):
        yield chunk
