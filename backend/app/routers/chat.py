"""SSE 流式对话接口：POST /api/chat/stream"""
from __future__ import annotations

import asyncio
import json
import logging
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import SessionLocal, get_db
from ..deps import get_current_user
from ..models import Conversation, Message, User, utcnow
from ..schemas import ChatRequest
from ..services import api_keys, llm, search
from .conversations import get_owned_conversation

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/chat", tags=["chat"])

HISTORY_LIMIT = 20


def _sse(event: str, data: dict[str, Any]) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


def _derive_title(content: str) -> str:
    title = " ".join(content.split())
    return title[:30] if title else "新对话"


@router.post("/stream")
async def chat_stream(
    payload: ChatRequest,
    request: Request,
    current: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> StreamingResponse:
    # 1) 鉴权与归属校验、准备历史上下文（在进入流之前完成，避免响应开始后无法再抛 HTTP 错误）
    conversation_id = payload.conversation_id
    if conversation_id is not None:
        conv = get_owned_conversation(db, current, conversation_id)
        history_rows = list(
            db.scalars(
                select(Message)
                .where(Message.conversation_id == conv.id)
                .order_by(Message.id.desc())
                .limit(HISTORY_LIMIT)
            ).all()
        )
        history_rows.reverse()
        history = [{"role": m.role, "content": m.content} for m in history_rows if m.content]
        has_messages = bool(history_rows)
    else:
        history = []
        has_messages = False

    history.append({"role": "user", "content": payload.content})
    user_id = current.id
    # 用户自己绑定的 DeepSeek Key（若无则为空，由 llm 回退到平台 Key 或离线模拟）
    user_api_key = api_keys.decrypt_stored_key(current.api_key_encrypted)

    async def event_generator():
        session = SessionLocal()
        assistant_msg: Message | None = None
        content_parts: list[str] = []
        reasoning_parts: list[str] = []
        sources: list[dict] = []
        error_message: str | None = None
        completed = False
        try:
            # 2) 会话：不存在则新建；已存在则更新模型与时间
            conv: Conversation | None = None
            if conversation_id is not None:
                conv = session.get(Conversation, conversation_id)
                if conv is None or conv.user_id != user_id:
                    yield _sse("error", {"message": "会话不存在"})
                    return
                if conv.title == "新对话" and not has_messages:
                    conv.title = _derive_title(payload.content)
                conv.model = payload.model
            else:
                conv = Conversation(
                    user_id=user_id,
                    title=_derive_title(payload.content),
                    model=payload.model,
                )
                session.add(conv)
                session.flush()

            user_msg = Message(conversation_id=conv.id, role="user", content=payload.content)
            session.add(user_msg)
            session.flush()

            assistant_msg = Message(
                conversation_id=conv.id,
                role="assistant",
                content="",
                reasoning=None,
                search_results=None,
                model=payload.model,
            )
            session.add(assistant_msg)
            conv.updated_at = utcnow()
            session.commit()
            session.refresh(assistant_msg)

            yield _sse(
                "meta",
                {
                    "conversation_id": conv.id,
                    "title": conv.title,
                    "user_message_id": user_msg.id,
                    "assistant_message_id": assistant_msg.id,
                    "model": payload.model,
                    "model_label": llm.model_label(payload.model),
                },
            )

            # 3) 联网搜索
            if payload.web_search:
                sources = await search.search_web(payload.content)
                yield _sse("search", {"results": sources})

            # 4) 流式生成（reasoning / content）
            async for chunk in llm.generate_stream(
                history,
                model=payload.model,
                deep_thinking=payload.deep_thinking,
                web_search=payload.web_search,
                sources=sources,
                api_key=user_api_key,
            ):
                if await request.is_disconnected():
                    logger.info("客户端已断开，停止生成并保存已输出内容")
                    break
                if "reasoning" in chunk:
                    reasoning_parts.append(chunk["reasoning"])
                    yield _sse("reasoning", {"delta": chunk["reasoning"]})
                if "content" in chunk:
                    content_parts.append(chunk["content"])
                    yield _sse("delta", {"delta": chunk["content"]})

            completed = True

        except asyncio.CancelledError:
            logger.info("生成被取消，保存已生成内容")
            raise
        except Exception as exc:  # noqa: BLE001
            logger.exception("对话流处理失败")
            error_message = f"生成失败：{exc}"
        finally:
            # 5) 落库（包含中断/异常时的部分内容）
            try:
                if assistant_msg is not None and assistant_msg.id is not None:
                    fresh = session.get(Message, assistant_msg.id)
                    if fresh is not None:
                        fresh.content = "".join(content_parts)
                        fresh.reasoning = "".join(reasoning_parts) or None
                        fresh.search_results = (
                            json.dumps(sources, ensure_ascii=False) if sources else None
                        )
                        fresh.model = payload.model
                        conv_row = session.get(Conversation, assistant_msg.conversation_id)
                        if conv_row is not None:
                            conv_row.updated_at = utcnow()
                        # 一个字都没生成就失败（如 Key 无效 / 余额不足）：不留下空气泡
                        if error_message and not content_parts and not reasoning_parts and fresh.content == "":
                            session.delete(fresh)
                        session.commit()
            except Exception:  # noqa: BLE001
                logger.exception("保存助手消息失败")
                session.rollback()
            finally:
                session.close()

        if error_message:
            yield _sse("error", {"message": error_message})
            return
        if completed and assistant_msg is not None:
            yield _sse(
                "done",
                {
                    "message_id": assistant_msg.id,
                    "conversation_id": assistant_msg.conversation_id,
                },
            )

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
