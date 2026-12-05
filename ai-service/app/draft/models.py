import re
from datetime import date as dt_date
from typing import Literal

from app.schemas import PriorityLabel
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from pydantic_core import PydanticCustomError

Segment = Literal["LANSIA", "IBU", "MENENGAH_ATAS", "UMUM"]
MessageType = Literal["REMINDER", "FOLLOW_UP"]
DraftSource = Literal["gemini", "template"]
FallbackReason = Literal["invalid_key", "quota", "timeout", "api_error", "check_failed", "disabled"]

INCOMPLETE_SCHEDULE_MSG = "Data jadwal belum lengkap: lengkapi nama kelas, tanggal, dan jam."

_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_TIME_RE = re.compile(r"^(?:[01]\d|2[0-3]):[0-5]\d$")


def _strip_non_blank(value: str, field_label: str) -> str:
    stripped = value.strip()
    if not stripped:
        raise ValueError(f"{field_label} tidak boleh kosong.")
    return stripped


class CustomerInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=100)
    segment: Segment

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        return _strip_non_blank(value, "Nama customer")


class ScheduleInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    class_name: str = Field(min_length=1, max_length=100)
    date: str
    time: str
    location: str | None = Field(default=None, max_length=100)
    coach_name: str | None = Field(default=None, max_length=100)

    @field_validator("class_name")
    @classmethod
    def validate_class_name(cls, value: str) -> str:
        return _strip_non_blank(value, "Nama kelas")

    @field_validator("date")
    @classmethod
    def validate_date(cls, value: str) -> str:
        if not _DATE_RE.fullmatch(value):
            raise ValueError("Tanggal harus berformat YYYY-MM-DD.")
        dt_date.fromisoformat(value)
        return value

    @field_validator("time")
    @classmethod
    def validate_time(cls, value: str) -> str:
        if not _TIME_RE.fullmatch(value):
            raise ValueError("Jam harus berformat HH:MM (24 jam).")
        return value

    @field_validator("location", "coach_name")
    @classmethod
    def normalize_optional_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        stripped = value.strip()
        return stripped if stripped else None


class GenerateDraftRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    customer: CustomerInput
    schedule: ScheduleInput
    priority: PriorityLabel
    message_type: MessageType

    @model_validator(mode="before")
    @classmethod
    def validate_schedule_completeness(cls, data: object) -> object:
        if isinstance(data, dict):
            schedule = data.get("schedule")
            if not isinstance(schedule, dict):
                raise PydanticCustomError("incomplete_schedule", INCOMPLETE_SCHEDULE_MSG)
            for key in ("class_name", "date", "time"):
                val = schedule.get(key)
                if val is None or (isinstance(val, str) and not val.strip()):
                    raise PydanticCustomError("incomplete_schedule", INCOMPLETE_SCHEDULE_MSG)
        return data


class GenerateDraftResponse(BaseModel):
    draft: str
    source: DraftSource
    fallback_reason: FallbackReason | None = None
