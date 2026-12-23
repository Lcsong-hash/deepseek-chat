"""认证接口：注册、登录（密码 / API Key）、当前用户、绑定或更换 API Key。"""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import get_current_user
from ..models import User
from ..schemas import ApiKeyUpdate, LoginRequest, RegisterRequest, TokenResponse, UserOut
from ..security import create_access_token, hash_password, verify_password
from ..services import api_keys

router = APIRouter(prefix="/api/auth", tags=["auth"])


def _token_response(user: User) -> TokenResponse:
    return TokenResponse(access_token=create_access_token(user.id), user=UserOut.model_validate(user))


async def _verified_key(raw_key: str) -> str:
    """规范化并向 DeepSeek 校验 Key；失败时抛出对应的 HTTP 错误。"""
    try:
        key = api_keys.normalize_api_key(raw_key)
        await api_keys.verify_deepseek_key(key)
    except api_keys.InvalidApiKeyError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except api_keys.KeyVerifyUnavailableError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    return key


@router.post("/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
async def register(payload: RegisterRequest, db: Session = Depends(get_db)) -> TokenResponse:
    exists = db.scalar(select(User).where(User.username == payload.username))
    if exists:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="用户名已被注册")

    encrypted = hint = None
    if payload.api_key:
        key = await _verified_key(payload.api_key)
        encrypted, hint = api_keys.store_api_key(key)

    user = User(
        username=payload.username,
        password_hash=hash_password(payload.password) if payload.password else None,
        api_key_encrypted=encrypted,
        api_key_hint=hint,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return _token_response(user)


@router.post("/login", response_model=TokenResponse)
async def login(payload: LoginRequest, db: Session = Depends(get_db)) -> TokenResponse:
    user = db.scalar(select(User).where(User.username == payload.username))

    # 方式一：用户名 + DeepSeek API Key（必须是该账号注册/绑定时验证过的同一把 Key）
    if payload.api_key:
        try:
            key = api_keys.normalize_api_key(payload.api_key)
        except api_keys.InvalidApiKeyError as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
        stored = api_keys.decrypt_stored_key(user.api_key_encrypted) if user is not None else None
        if not stored or not api_keys.same_api_key(key, stored):
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="用户名或 API Key 错误")
        return _token_response(user)

    # 方式二：用户名 + 密码（兼容未绑定 Key 的账号）
    if not user or not user.password_hash or not verify_password(payload.password or "", user.password_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="用户名或密码错误")
    return _token_response(user)


@router.put("/api-key", response_model=UserOut)
async def update_api_key(
    payload: ApiKeyUpdate,
    current: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserOut:
    """为当前账号绑定 / 更换自己的 DeepSeek API Key（校验通过后加密保存）。"""
    key = await _verified_key(payload.api_key)
    current.api_key_encrypted, current.api_key_hint = api_keys.store_api_key(key)
    db.add(current)
    db.commit()
    db.refresh(current)
    return UserOut.model_validate(current)


@router.get("/me", response_model=UserOut)
def me(current: User = Depends(get_current_user)) -> UserOut:
    return UserOut.model_validate(current)
