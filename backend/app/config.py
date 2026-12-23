"""应用配置：全部通过环境变量 / .env 注入。"""
from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "DeepSeek Chat API"
    debug: bool = False

    # 安全
    secret_key: str = "change-me-in-production-please-use-a-long-random-string"
    access_token_expire_minutes: int = 60 * 24 * 7  # 7 天
    jwt_algorithm: str = "HS256"

    # 数据库：默认指向 compose 中的 MySQL；本地调试可用 sqlite:///./dev.db
    database_url: str = "mysql+pymysql://deepseek:deepseek@localhost:3306/deepseek_chat?charset=utf8mb4"
    db_connect_retries: int = 30
    db_connect_interval: float = 2.0

    # CORS，逗号分隔；* 表示全部放行
    cors_origins: str = "*"

    # 大模型（OpenAI 兼容协议）
    deepseek_api_key: str = ""
    deepseek_base_url: str = "https://api.deepseek.com"
    # 与 DeepSeek 平台当前模型列表一致（GET /models）
    model_flash: str = "deepseek-flash"
    model_pro: str = "deepseek-v4-pro"

    # 联网搜索（Tavily，可选；不配置则使用离线模拟结果）
    tavily_api_key: str = ""

    # 离线模拟流的每片间隔（秒），测试时可设为 0
    mock_stream_delay: float = 0.012

    @property
    def cors_origin_list(self) -> list[str]:
        raw = self.cors_origins.strip()
        if raw == "*" or not raw:
            return ["*"]
        return [item.strip() for item in raw.split(",") if item.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
