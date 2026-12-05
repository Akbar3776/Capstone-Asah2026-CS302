import secrets
from typing import Annotated

from app.config import Settings, get_settings
from fastapi import Depends, FastAPI, Header, HTTPException, status

app = FastAPI(title="Gymnasyum AI Service", version="0.1.0")


def require_api_key(
    settings: Annotated[Settings, Depends(get_settings)],
    x_api_key: Annotated[str | None, Header(alias="X-API-Key")] = None,
) -> None:
    if settings.ENV == "development" and settings.AI_SERVICE_API_KEY == "":
        return
    if (
        settings.AI_SERVICE_API_KEY == ""
        or x_api_key is None
        or not secrets.compare_digest(x_api_key, settings.AI_SERVICE_API_KEY)
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="API key tidak valid atau tidak ditemukan.",
        )


@app.get("/health")
def health() -> dict[str, object]:
    return {
        "status": "ok",
        "model_loaded": False,
        "model_version": None,
    }
