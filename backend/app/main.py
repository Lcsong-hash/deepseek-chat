"""FastAPI 应用入口。"""
from __future__ import annotations

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import settings
from .database import init_db, wait_for_database
from .routers import auth, chat, conversations

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    wait_for_database()
    init_db()
    logger.info(
        "应用启动完成：平台模型 Key %s；用户可在登录页用自己的 DeepSeek API Key 登录（BYOK，加密存储）",
        "已配置" if settings.deepseek_api_key else "未配置",
    )
    yield


app = FastAPI(
    title=settings.app_name,
    description="DeepSeek Chat 后端：登录注册、会话管理、SSE 流式对话（深度思考 / 联网搜索 / 模型切换）",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["X-Request-Id"],
)

app.include_router(auth.router)
app.include_router(conversations.router)
app.include_router(chat.router)


@app.get("/api/health", tags=["system"])
def health() -> dict:
    return {
        "status": "ok",
        "service": settings.app_name,
        "llm_mode": "deepseek" if settings.deepseek_api_key else "mock",
        "byok_enabled": True,  # 用户用自己 API Key 登录后，对话消耗的是用户自己的额度
    }
