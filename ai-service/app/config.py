from pathlib import Path
from typing import Literal

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

AI_SERVICE_DIR = Path(__file__).resolve().parents[1]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=AI_SERVICE_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    ENV: Literal["development", "production"] = "development"
    AI_SERVICE_API_KEY: str = ""
    MODEL_PATH: Path = Path("models/model.joblib")
    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-3.5-flash-lite"
    GEMINI_TIMEOUT_S: float = 6.0
    DRAFT_TOTAL_BUDGET_S: float = 15.0
    DRAFT_ENABLE_GEMINI: bool = True

    @field_validator("MODEL_PATH", mode="after")
    @classmethod
    def resolve_model_path(cls, value: Path) -> Path:
        if not value.is_absolute():
            return (AI_SERVICE_DIR / value).resolve()
        return value.resolve()


def get_settings() -> Settings:
    return Settings()
