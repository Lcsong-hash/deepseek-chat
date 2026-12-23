"""用户自带 DeepSeek API Key 的校验、加密与脱敏（BYOK：Bring Your Own Key）。"""
from __future__ import annotations

import hmac
import logging
import re

import httpx

from ..config import settings
from ..security import decrypt_secret, encrypt_secret

logger = logging.getLogger(__name__)

_KEY_PATTERN = re.compile(r"^sk-[A-Za-z0-9_-]{16,}$")


class InvalidApiKeyError(ValueError):
    """Key 格式不合法，或被 DeepSeek 判定为无效。"""


class KeyVerifyUnavailableError(RuntimeError):
    """暂时无法连接 DeepSeek 校验服务（网络 / 超时）。"""


def normalize_api_key(raw: str | None) -> str:
    key = (raw or "").strip()
    if not key:
        raise InvalidApiKeyError("请输入 DeepSeek API Key")
    if not _KEY_PATTERN.match(key):
        raise InvalidApiKeyError("API Key 格式不正确（应为 sk- 开头的密钥，可在 platform.deepseek.com 创建）")
    return key


async def verify_deepseek_key(key: str) -> None:
    """调用 DeepSeek /models 接口校验 Key 是否有效（该接口不消耗 token）。"""
    url = f"{settings.deepseek_base_url.rstrip('/')}/models"
    headers = {"Authorization": f"Bearer {key}"}
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(12.0, connect=8.0)) as client:
            resp = await client.get(url, headers=headers)
    except httpx.HTTPError as exc:
        logger.warning("校验 DeepSeek API Key 失败（网络）: %s", exc)
        raise KeyVerifyUnavailableError("无法连接 DeepSeek 校验服务，请检查网络后重试") from exc

    if resp.status_code == 200:
        return
    if resp.status_code in (401, 403):
        raise InvalidApiKeyError("API Key 无效或已失效，请检查后重新输入")
    if resp.status_code == 402:
        raise InvalidApiKeyError("该 API Key 账户余额不足，请先充值")
    raise KeyVerifyUnavailableError(f"DeepSeek 校验服务暂时不可用（HTTP {resp.status_code}），请稍后重试")


def mask_api_key(key: str) -> str:
    """仅保留前缀和末 4 位，例如 sk-…8093。"""
    tail = key[-4:] if len(key) >= 4 else ""
    return f"sk-…{tail}"


def store_api_key(key: str) -> tuple[str, str]:
    """返回 (密文, 脱敏提示)。数据库中只保存密文，不保存明文 Key。"""
    return encrypt_secret(key), mask_api_key(key)


def decrypt_stored_key(token: str | None) -> str | None:
    if not token:
        return None
    try:
        return decrypt_secret(token)
    except InvalidToken:
        logger.warning("已保存的 API Key 无法解密（SECRET_KEY 可能已变更）")
        return None


def same_api_key(a: str, b: str) -> bool:
    return hmac.compare_digest(a.encode("utf-8"), b.encode("utf-8"))
