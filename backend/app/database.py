"""数据库引擎与会话管理。"""
from __future__ import annotations

import logging
import time
from typing import Generator

from sqlalchemy import create_engine, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from .config import settings

logger = logging.getLogger(__name__)

connect_args: dict = {}
if settings.database_url.startswith("sqlite"):
    connect_args = {"check_same_thread": False}

engine = create_engine(
    settings.database_url,
    pool_pre_ping=True,
    pool_recycle=1800,
    connect_args=connect_args,
    echo=False,
)

SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


def wait_for_database() -> None:
    """等待数据库就绪（容器启动顺序 / MySQL 初始化需要时间）。"""
    last_err: Exception | None = None
    for attempt in range(1, settings.db_connect_retries + 1):
        try:
            with engine.connect() as conn:
                conn.execute(text("SELECT 1"))
            logger.info("数据库连接成功")
            return
        except Exception as exc:  # noqa: BLE001
            last_err = exc
            logger.warning("等待数据库连接 (%s/%s): %s", attempt, settings.db_connect_retries, exc)
            time.sleep(settings.db_connect_interval)
    raise RuntimeError(f"无法连接数据库: {last_err}")


def init_db() -> None:
    """初始化数据表（本地开发/首次启动使用；生产可改用迁移工具）。"""
    from . import models  # noqa: F401  确保模型已注册

    Base.metadata.create_all(bind=engine)


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
