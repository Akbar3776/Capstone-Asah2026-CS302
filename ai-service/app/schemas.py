from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

PriorityLabel = Literal["LOW", "MEDIUM", "HIGH"]
FactorDirection = Literal["up", "down"]

PRIORITY_LABELS: tuple[PriorityLabel, ...] = ("LOW", "MEDIUM", "HIGH")

FEATURE_ORDER: tuple[str, ...] = (
    "days_since_last_visit",
    "visits_30d",
    "visits_90d",
    "no_show_rate_90d",
    "cancel_rate_90d",
    "reminders_sent_90d",
    "response_rate_90d",
    "consecutive_no_response",
    "tenure_days",
)


class Features(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    days_since_last_visit: int = Field(ge=0, le=365)
    visits_30d: int = Field(ge=0)
    visits_90d: int = Field(ge=0)
    no_show_rate_90d: float = Field(ge=0.0, le=1.0)
    cancel_rate_90d: float = Field(ge=0.0, le=1.0)
    reminders_sent_90d: int = Field(ge=0)
    response_rate_90d: float = Field(ge=0.0, le=1.0)
    consecutive_no_response: int = Field(ge=0)
    tenure_days: int = Field(ge=0)


class CustomerFeatures(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    customer_id: str = Field(min_length=1, max_length=64)
    features: Features


class PredictRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    customers: list[CustomerFeatures] = Field(min_length=1, max_length=500)
    explain: bool = False


class TopFactor(BaseModel):
    feature: str
    value: int | float
    direction: FactorDirection
    text: str


class PredictionItem(BaseModel):
    customer_id: str
    label: PriorityLabel
    probabilities: dict[PriorityLabel, float]
    top_factors: list[TopFactor] | None = None


class PredictResponse(BaseModel):
    model_version: str
    predictions: list[PredictionItem]
