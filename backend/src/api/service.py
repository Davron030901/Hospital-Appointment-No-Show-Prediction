"""Service layer between the HTTP schema and the model artifact.

Keeping this separate from ``main.py`` means the prediction logic is
testable without spinning up a server, and the model is loaded exactly once
per process rather than per request.
"""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path

import joblib
import pandas as pd

from src import config
from src.api.schemas import AppointmentIn, PredictionOut
from src.models.pipeline import NoShowPipeline


class ModelNotLoaded(RuntimeError):
    """Raised when the API is asked to predict before a model exists."""


@lru_cache(maxsize=1)
def load_pipeline(path: str | None = None) -> NoShowPipeline:
    model_path = Path(path or config.MODEL_FILE)
    if not model_path.exists():
        raise ModelNotLoaded(
            f"No trained model at {model_path}. Run `python -m src.models.train` first."
        )
    return joblib.load(model_path)


def to_frame(appointments: list[AppointmentIn]) -> pd.DataFrame:
    """API payload -> the cleaned-row shape that the pipeline expects.

    The pipeline's own ``transform`` does the feature building; this function
    only bridges naming and types, so there is one definition of a feature.
    """
    rows = []
    for a in appointments:
        rows.append(
            {
                "gender": a.gender.upper(),
                "age": a.age,
                "scheduled_at": pd.Timestamp(a.scheduled_at),
                "appointment_at": pd.Timestamp(a.appointment_at),
                "neighbourhood": a.neighbourhood,
                "scholarship": int(a.scholarship),
                "hypertension": int(a.hypertension),
                "diabetes": int(a.diabetes),
                "alcoholism": int(a.alcoholism),
                "handicap": a.handicap,
                "sms_received": int(a.sms_received),
                "prior_appointments": a.prior_appointments,
                "prior_no_shows": a.prior_no_shows,
            }
        )
    return pd.DataFrame(rows)


def predict(appointments: list[AppointmentIn], pipeline: NoShowPipeline) -> list[PredictionOut]:
    frame = to_frame(appointments)
    probabilities = pipeline.predict_proba(frame)
    explanations = pipeline.explain(frame)

    out = []
    for appointment, probability, factors in zip(appointments, probabilities, explanations):
        out.append(
            PredictionOut(
                appointment_ref=appointment.appointment_ref,
                probability=round(float(probability), 4),
                risk_score=int(round(float(probability) * 100)),
                risk_tier=pipeline.risk_tier(float(probability)),
                top_factors=factors,
                threshold_high=round(pipeline.threshold_high, 4),
                threshold_medium=round(pipeline.threshold_medium, 4),
                model_version=pipeline.model_version,
            )
        )
    return out


def summarise(predictions: list[PredictionOut]) -> dict:
    """Day-level roll-up so the dashboard does not have to recompute it."""
    total = len(predictions)
    tiers = {config.TIER_HIGH: 0, config.TIER_MEDIUM: 0, config.TIER_LOW: 0}
    for p in predictions:
        tiers[p.risk_tier] += 1
    return {
        "total": total,
        "high": tiers[config.TIER_HIGH],
        "medium": tiers[config.TIER_MEDIUM],
        "low": tiers[config.TIER_LOW],
        "expected_no_shows": round(sum(p.probability for p in predictions), 1),
        "mean_risk": round(sum(p.probability for p in predictions) / total, 4) if total else 0.0,
    }
