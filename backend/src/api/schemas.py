"""Request and response models for the risk API.

Validation lives here so that a malformed appointment produces a readable
422 with the offending field named, never a 500 from deep inside pandas.
"""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator

from src.config import DISCLAIMER


class AppointmentIn(BaseModel):
    """One scheduled appointment, described with what is known at booking."""

    model_config = {
        "json_schema_extra": {
            "example": {
                "appointment_ref": "APT-10432",
                "gender": "F",
                "age": 34,
                "scheduled_at": "2016-05-02T09:15:00",
                "appointment_at": "2016-05-23T00:00:00",
                "neighbourhood": "JARDIM DA PENHA",
                "scholarship": False,
                "hypertension": False,
                "diabetes": False,
                "alcoholism": False,
                "handicap": 0,
                "sms_received": False,
                "prior_appointments": 4,
                "prior_no_shows": 2,
            }
        }
    }

    appointment_ref: str | None = Field(
        default=None,
        max_length=64,
        description="Your own reference for this appointment. Never a patient name.",
    )
    gender: Literal["F", "M", "f", "m"] = Field(description="Patient sex on file")
    age: int = Field(ge=0, le=120)
    scheduled_at: datetime = Field(description="When the appointment was booked")
    appointment_at: datetime = Field(description="When the appointment is due")
    neighbourhood: str = Field(min_length=1, max_length=120)

    scholarship: bool = False
    hypertension: bool = False
    diabetes: bool = False
    alcoholism: bool = False
    handicap: int = Field(default=0, ge=0, le=4)
    sms_received: bool = Field(
        default=False, description="A reminder has already been sent for this visit"
    )

    prior_appointments: int = Field(
        default=0, ge=0, le=200, description="Past appointments already concluded"
    )
    prior_no_shows: int = Field(
        default=0, ge=0, le=200, description="How many of those were missed"
    )

    @field_validator("scheduled_at", "appointment_at")
    @classmethod
    def _strip_timezone(cls, value: datetime) -> datetime:
        return value.replace(tzinfo=None) if value.tzinfo else value

    @model_validator(mode="after")
    def _check_consistency(self):
        if self.appointment_at.date() < self.scheduled_at.date():
            raise ValueError(
                "appointment_at is before scheduled_at: an appointment cannot be "
                "booked after it takes place"
            )
        if self.prior_no_shows > self.prior_appointments:
            raise ValueError(
                "prior_no_shows cannot exceed prior_appointments"
            )
        if (self.appointment_at - self.scheduled_at).days > 365:
            raise ValueError(
                "appointment_at is more than a year after booking, which is "
                "outside the range the model was trained on"
            )
        return self


class BatchIn(BaseModel):
    appointments: list[AppointmentIn] = Field(min_length=1, max_length=1000)


class Factor(BaseModel):
    feature: str
    label: str
    value: str
    contribution: float
    direction: Literal["increases", "decreases"]


class PredictionOut(BaseModel):
    appointment_ref: str | None
    probability: float = Field(description="Calibrated probability of a no-show, 0-1")
    risk_score: int = Field(description="Probability as a 0-100 integer, for display")
    risk_tier: Literal["Low", "Medium", "High"]
    top_factors: list[Factor]
    threshold_high: float
    threshold_medium: float
    model_version: str
    disclaimer: str = DISCLAIMER


class BatchOut(BaseModel):
    count: int
    predictions: list[PredictionOut]
    summary: dict


class ModelInfoOut(BaseModel):
    name: str
    version: str
    trained_at: str
    training_rows: int
    base_rate: float
    threshold_medium: float
    threshold_high: float
    metrics: dict


class HealthOut(BaseModel):
    status: Literal["ok", "degraded"]
    model_loaded: bool
    model_version: str | None = None


class ErrorOut(BaseModel):
    error: str
    detail: str
