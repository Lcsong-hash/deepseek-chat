"""Pydantic 请求 / 响应模型。"""
from __future__ import annotations

import json
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


# ---------- 鉴权 ----------
class RegisterRequest(BaseModel):
    username: str = Field(min_length=3, max_length=20)
    password: str = Field(min_length=6, max_length=64)

    @field_validator("username")
    @classmethod
    def validate_username(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("用户名不能为空")
        if not all(ch.isalnum() or ch in "_-" for ch in v):
            raise ValueError("用户名只能包含字母、数字、下划线、短横线和中文")
        return v


class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=20)
    password: str = Field(min_length=1, max_length=64)


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    username: str
    created_at: datetime


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


# ---------- 会话 ----------
class ConversationCreate(BaseModel):
    title: str = Field(default="新对话", min_length=1, max_length=120)
    model: Literal["flash", "pro"] = "flash"


class ConversationUpdate(BaseModel):
    title: str = Field(min_length=1, max_length=120)

    @field_validator("title")
    @classmethod
    def strip_title(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("标题不能为空")
        return v


class ConversationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    model: str
    created_at: datetime
    updated_at: datetime


# ---------- 消息 ----------
class MessageOut(BaseModel):
    id: int
    role: str
    content: str
    reasoning: str | None = None
    search_results: list[dict] | None = None
    model: str | None = None
    created_at: datetime

    @classmethod
    def from_orm_obj(cls, obj) -> "MessageOut":
        results = None
        if obj.search_results:
            try:
                results = json.loads(obj.search_results)
            except (ValueError, TypeError):
                results = None
        return cls(
            id=obj.id,
            role=obj.role,
            content=obj.content or "",
            reasoning=obj.reasoning,
            search_results=results,
            model=obj.model,
            created_at=obj.created_at,
        )


# ---------- 对话 ----------
class ChatRequest(BaseModel):
    conversation_id: int | None = None
    content: str = Field(min_length=1, max_length=8000)
    model: Literal["flash", "pro"] = "flash"
    deep_thinking: bool = False
    web_search: bool = False

    @field_validator("content")
    @classmethod
    def strip_content(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("消息内容不能为空")
        return v
