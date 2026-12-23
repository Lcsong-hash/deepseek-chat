"""联网搜索服务：配置 TAVILY_API_KEY 时走真实搜索，否则返回离线模拟结果。"""
from __future__ import annotations

import logging
import re
from urllib.parse import quote

import httpx

from ..config import settings

logger = logging.getLogger(__name__)

_TAVILY_URL = "https://api.tavily.com/search"


def _topic_of(query: str) -> str:
    cleaned = re.sub(r"[？?。，,！!、\s]+", " ", query).strip()
    return cleaned[:24] if cleaned else "相关话题"


def _mock_results(query: str) -> list[dict]:
    topic = _topic_of(query)
    return [
        {
            "title": f"{topic}：核心概念与最新进展综述",
            "url": f"https://example.com/search/overview?q={quote(topic)}",
            "snippet": f"围绕「{topic}」梳理定义、发展脉络与关键结论，给出适合入门到进阶的阅读路径。",
            "source": "mock",
        },
        {
            "title": f"{topic} 实践指南：步骤、工具与常见问题",
            "url": f"https://example.com/search/guide?q={quote(topic)}",
            "snippet": f"以可操作步骤拆解「{topic}」，总结常见方案对比、成本与注意事项。",
            "source": "mock",
        },
        {
            "title": f"{topic} 社区讨论与用户反馈汇总",
            "url": f"https://example.com/search/discussion?q={quote(topic)}",
            "snippet": f"整理社区中对「{topic}」的典型提问与高赞回答，补充不同场景下的经验。",
            "source": "mock",
        },
    ]


async def search_web(query: str) -> list[dict]:
    """返回 [{title, url, snippet, source}]，异常时降级为离线模拟结果。"""
    if settings.tavily_api_key:
        try:
            async with httpx.AsyncClient(timeout=15.0) as client:
                resp = await client.post(
                    _TAVILY_URL,
                    json={
                        "api_key": settings.tavily_api_key,
                        "query": query,
                        "max_results": 5,
                        "search_depth": "basic",
                    },
                )
                resp.raise_for_status()
                data = resp.json()
            results = [
                {
                    "title": item.get("title", "未命名来源"),
                    "url": item.get("url", ""),
                    "snippet": (item.get("content") or "")[:300],
                    "source": "tavily",
                }
                for item in data.get("results", [])[:5]
                if item.get("url")
            ]
            if results:
                return results
        except Exception as exc:  # noqa: BLE001
            logger.warning("Tavily 搜索失败，降级为离线模拟结果: %s", exc)
    return _mock_results(query)
