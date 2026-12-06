import secrets
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Annotated, cast

from app.config import Settings, get_settings
from app.draft.models import GenerateDraftRequest, GenerateDraftResponse
from app.draft.service import DraftService
from app.predictor import PriorityPredictor, load_predictor
from app.schemas import PredictRequest, PredictResponse
from fastapi import Depends, FastAPI, Header, HTTPException, Request, status


@asynccontextmanager
async def lifespan(application: FastAPI) -> AsyncIterator[None]:
    settings_provider = application.dependency_overrides.get(get_settings, get_settings)
    settings = settings_provider()
    application.state.predictor = load_predictor(settings.MODEL_PATH)
    try:
        yield
    finally:
        application.state.predictor = None


app = FastAPI(title="Gymnasyum AI Service", version="0.1.0", lifespan=lifespan)
app.state.predictor = None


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


def get_draft_service(
    settings: Annotated[Settings, Depends(get_settings)],
) -> DraftService:
    return DraftService(settings=settings)


@app.get("/health")
def health(request: Request) -> dict[str, object]:
    predictor = cast(PriorityPredictor | None, getattr(request.app.state, "predictor", None))
    if predictor is None:
        return {
            "status": "ok",
            "model_loaded": False,
            "model_version": None,
        }
    return {
        "status": "ok",
        "model_loaded": True,
        "model_version": predictor.model_version,
    }


@app.post(
    "/predict",
    response_model=PredictResponse,
    response_model_exclude_none=True,
    dependencies=[Depends(require_api_key)],
)
def predict(request: Request, payload: PredictRequest) -> PredictResponse:
    predictor = cast(PriorityPredictor | None, getattr(request.app.state, "predictor", None))
    if predictor is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Model klasifikasi belum tersedia.",
        )
    predictions = predictor.predict(payload.customers, explain=payload.explain)
    return PredictResponse(
        model_version=predictor.model_version,
        predictions=predictions,
    )


@app.post(
    "/generate-draft",
    response_model=GenerateDraftResponse,
    dependencies=[Depends(require_api_key)],
)
def generate_draft(
    payload: GenerateDraftRequest,
    draft_service: Annotated[DraftService, Depends(get_draft_service)],
) -> GenerateDraftResponse:
    return draft_service.generate(payload)
