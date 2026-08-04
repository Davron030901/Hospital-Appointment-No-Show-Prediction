"""The single artifact that goes to production.

One object holds the feature builder, the categorical levels, the fitted
booster, the probability calibrator and the operating thresholds. Nothing at
inference time re-derives any of these, so the API physically cannot drift
away from what was trained and evaluated.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone

import numpy as np
import pandas as pd

from src import config
from src.features import engineering as fe
from src.features.schema import FEATURE_LABELS, FEATURE_ORDER


@dataclass
class NoShowPipeline:
    """Preprocessing + model + decision policy, serialised together."""

    model: object  # fitted lightgbm.LGBMClassifier
    calibrator: object | None  # fitted sklearn isotonic/sigmoid calibrator
    categories: dict[str, list[str]]
    base_rate: float
    threshold_high: float
    threshold_medium: float
    metrics: dict = field(default_factory=dict)
    model_version: str = "0.1.0"
    trained_at: str = field(
        default_factory=lambda: datetime.now(timezone.utc).isoformat(timespec="seconds")
    )
    training_rows: int = 0

    # ------------------------------------------------------------------
    # Inference
    # ------------------------------------------------------------------
    def transform(self, records: pd.DataFrame) -> pd.DataFrame:
        """Cleaned appointment rows -> the exact matrix the booster expects."""
        features = fe.build_features(records, base_rate=self.base_rate)
        return fe.as_model_frame(features, categories=self.categories)

    def predict_proba(self, records: pd.DataFrame) -> np.ndarray:
        """Calibrated probability that each appointment becomes a no-show."""
        frame = self.transform(records)
        raw = self.model.predict_proba(frame)[:, 1]
        if self.calibrator is None:
            return raw
        return self.calibrator.predict(raw)

    def risk_tier(self, probability: float) -> str:
        if probability >= self.threshold_high:
            return config.TIER_HIGH
        if probability >= self.threshold_medium:
            return config.TIER_MEDIUM
        return config.TIER_LOW

    # ------------------------------------------------------------------
    # Explanation
    # ------------------------------------------------------------------
    def explain(self, records: pd.DataFrame, top_k: int = 4) -> list[list[dict]]:
        """Per-prediction drivers, using LightGBM's built-in SHAP values.

        Returned in plain language because the consumer is a front-desk
        clerk, not a data scientist. ``contribution`` is on the log-odds
        scale; only its sign and relative size are meaningful, which is all
        the UI shows.
        """
        frame = self.transform(records)
        contribs = self.model.predict(frame, pred_contrib=True)
        contribs = np.asarray(contribs)[:, : len(FEATURE_ORDER)]  # drop bias term

        results = []
        for row_idx in range(contribs.shape[0]):
            row = contribs[row_idx]
            order = np.argsort(np.abs(row))[::-1][:top_k]
            factors = []
            for j in order:
                name = FEATURE_ORDER[j]
                value = frame.iloc[row_idx][name]
                factors.append(
                    {
                        "feature": name,
                        "label": FEATURE_LABELS.get(name, name),
                        "value": _readable_value(name, value),
                        "contribution": round(float(row[j]), 4),
                        "direction": "increases" if row[j] > 0 else "decreases",
                    }
                )
            results.append(factors)
        return results

    def info(self) -> dict:
        return {
            "name": config.MODEL_NAME,
            "version": self.model_version,
            "trained_at": self.trained_at,
            "training_rows": self.training_rows,
            "base_rate": round(self.base_rate, 4),
            "threshold_medium": round(self.threshold_medium, 4),
            "threshold_high": round(self.threshold_high, 4),
            "metrics": self.metrics,
        }


def _readable_value(name: str, value) -> str:
    """Format a feature value the way a clerk would say it out loud."""
    if pd.isna(value):
        return "not recorded"
    if name == "prior_no_show_rate":
        return f"{float(value) * 100:.0f}% missed"
    if name == "lead_days":
        return "same day" if int(value) == 0 else f"{int(value)} days ahead"
    if name in {"is_same_day", "is_new_patient", "scholarship", "hypertension",
                "diabetes", "alcoholism", "sms_received"}:
        return "yes" if int(value) == 1 else "no"
    if name == "is_female":
        return "female" if int(value) == 1 else "male"
    if isinstance(value, (int, np.integer)):
        return str(int(value))
    if isinstance(value, (float, np.floating)):
        return f"{float(value):.2f}"
    return str(value)
