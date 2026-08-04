"""Feature engineering for no-show risk.

The single most important rule in this module: **a feature may only use
information that exists at the moment the appointment is booked.**

Two places where that is easy to get wrong, and how they are handled:

1. ``sms_received`` describes whether a reminder has already been sent. It is
   knowable before the visit, so it stays — but it is a *state* flag, not a
   causal lever (see README "Limitations").
2. Patient history. A past appointment only tells us something if its
   *outcome was already known* when the new appointment was booked. So the
   history window is ``past_appointment.appointment_at < this.scheduled_at``,
   not ``past_appointment.scheduled_at < this.scheduled_at``. Using the
   latter would leak an outcome that had not happened yet.
"""

from __future__ import annotations

import numpy as np
import pandas as pd

from src.features.schema import (
    AGE_BAND_LABELS,
    AGE_BINS,
    CATEGORICAL_FEATURES,
    FEATURE_ORDER,
    MAX_PLAUSIBLE_AGE,
    RAW_COLUMN_MAP,
    TARGET,
)


# --------------------------------------------------------------------------
# Loading and cleaning
# --------------------------------------------------------------------------
def load_raw(path) -> pd.DataFrame:
    """Read the raw CSV and rename columns to the canonical schema."""
    df = pd.read_csv(path)
    missing = set(RAW_COLUMN_MAP) - set(df.columns)
    if missing:
        raise ValueError(f"Raw file is missing expected columns: {sorted(missing)}")
    return df.rename(columns=RAW_COLUMN_MAP)


def clean(df: pd.DataFrame) -> pd.DataFrame:
    """Fix the known data-quality problems and build the target.

    Returns a frame that still contains identifiers and timestamps — feature
    building happens separately so the same cleaning step can be reused for
    exploratory analysis.
    """
    df = df.copy()

    df["scheduled_at"] = pd.to_datetime(df["scheduled_at"], utc=True).dt.tz_localize(None)
    df["appointment_at"] = pd.to_datetime(df["appointment_at"], utc=True).dt.tz_localize(None)

    # Target. The raw label is the string "Yes"/"No" answering "did the
    # patient NOT show up?", so "Yes" is the POSITIVE class (= no-show).
    # This inversion is the most common bug on this dataset; it is asserted
    # in tests/test_features.py.
    df[TARGET] = (df["no_show_raw"].str.strip().str.lower() == "yes").astype(int)

    # Age: a single -1 and a handful of implausible values above 100.
    df = df[df["age"] >= 0].copy()
    df["age"] = df["age"].clip(upper=MAX_PLAUSIBLE_AGE)

    # Lead time. AppointmentDay has no clock time, so we compare it against
    # the *date* the booking was made; a handful of rows still come out
    # negative (data entry errors) and are dropped.
    lead = (df["appointment_at"] - df["scheduled_at"].dt.normalize()).dt.days
    df = df[lead >= 0].copy()

    df = df.drop_duplicates(subset=["appointment_id"])
    return df.sort_values("appointment_at").reset_index(drop=True)


# --------------------------------------------------------------------------
# Patient history (leakage-safe)
# --------------------------------------------------------------------------
def add_patient_history(df: pd.DataFrame) -> pd.DataFrame:
    """Attach prior-attendance counts using only outcomes known at booking.

    For each row we count the patient's earlier appointments whose
    ``appointment_at`` fell strictly before this row's ``scheduled_at``, and
    how many of those were missed.
    """
    df = df.copy()
    prior_n = np.zeros(len(df), dtype=np.int32)
    prior_ns = np.zeros(len(df), dtype=np.int32)

    for _, idx in df.groupby("patient_id", sort=False).indices.items():
        block = df.iloc[idx]
        order = np.argsort(block["appointment_at"].values, kind="stable")
        appt_sorted = block["appointment_at"].values[order]
        label_sorted = block[TARGET].values[order]
        cum = np.concatenate([[0], np.cumsum(label_sorted)])

        # k = how many of this patient's appointments had already happened
        # by the time each row was booked.
        k = np.searchsorted(appt_sorted, block["scheduled_at"].values, side="left")
        prior_n[idx] = k
        prior_ns[idx] = cum[k]

    df["prior_appointments"] = prior_n
    df["prior_no_shows"] = prior_ns
    return df


def derive_history_features(
    prior_appointments: np.ndarray | pd.Series,
    prior_no_shows: np.ndarray | pd.Series,
    base_rate: float,
) -> tuple[pd.Series, pd.Series]:
    """Smoothed no-show rate + new-patient flag.

    A patient with one past visit should not read as 0% or 100% reliable, so
    the rate is shrunk towards the population base rate with a pseudo-count
    (additive smoothing, strength 2).
    """
    prior_appointments = pd.Series(prior_appointments).astype(float).reset_index(drop=True)
    prior_no_shows = pd.Series(prior_no_shows).astype(float).reset_index(drop=True)
    alpha = 2.0
    rate = (prior_no_shows + alpha * base_rate) / (prior_appointments + alpha)
    is_new = (prior_appointments == 0).astype(int)
    return rate, is_new


# --------------------------------------------------------------------------
# Feature frame
# --------------------------------------------------------------------------
def build_features(df: pd.DataFrame, base_rate: float) -> pd.DataFrame:
    """Turn a cleaned frame into the exact model input matrix.

    Used by both training and inference, which is what keeps the two from
    drifting apart.
    """
    out = pd.DataFrame(index=df.index)

    lead = (df["appointment_at"] - df["scheduled_at"].dt.normalize()).dt.days
    out["lead_days"] = lead.astype(int)
    out["is_same_day"] = (lead == 0).astype(int)

    out["age"] = df["age"].clip(0, MAX_PLAUSIBLE_AGE).astype(int)
    out["age_band"] = pd.cut(out["age"], bins=AGE_BINS, labels=AGE_BAND_LABELS)

    out["is_female"] = (df["gender"].astype(str).str.upper().str[0] == "F").astype(int)

    for col in ["scholarship", "hypertension", "diabetes", "alcoholism", "sms_received"]:
        out[col] = df[col].astype(int)

    out["handicap"] = df["handicap"].astype(int)
    out["chronic_condition_count"] = (
        out["hypertension"] + out["diabetes"] + out["alcoholism"]
    )

    out["prior_appointments"] = df["prior_appointments"].astype(int)
    out["prior_no_shows"] = df["prior_no_shows"].astype(int)
    rate, is_new = derive_history_features(
        df["prior_appointments"], df["prior_no_shows"], base_rate
    )
    out["prior_no_show_rate"] = rate.values
    out["is_new_patient"] = is_new.values

    out["neighbourhood"] = df["neighbourhood"].astype(str).str.strip().str.upper()
    out["appointment_dow"] = df["appointment_at"].dt.day_name()
    out["scheduled_dow"] = df["scheduled_at"].dt.day_name()

    return out[FEATURE_ORDER]


def as_model_frame(
    features: pd.DataFrame, categories: dict[str, list[str]] | None = None
) -> pd.DataFrame:
    """Apply consistent categorical dtypes.

    LightGBM handles categoricals natively, but only if the category *levels*
    are identical between training and inference. At inference the levels come
    from the fitted model, so an unseen neighbourhood becomes NaN (handled)
    rather than shifting every other code by one.
    """
    frame = features.copy()
    for col in CATEGORICAL_FEATURES:
        if categories is not None:
            frame[col] = pd.Categorical(frame[col], categories=categories[col])
        else:
            frame[col] = pd.Categorical(frame[col])
    return frame


def extract_categories(frame: pd.DataFrame) -> dict[str, list[str]]:
    return {col: list(frame[col].cat.categories) for col in CATEGORICAL_FEATURES}
