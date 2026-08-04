"""Central configuration for the no-show risk project.

Everything that a reviewer might want to change (paths, split ratio, the
cost ratio that drives the decision threshold) lives here rather than being
scattered through the code.
"""

from __future__ import annotations

from pathlib import Path

# --------------------------------------------------------------------------
# Paths
# --------------------------------------------------------------------------
BACKEND_ROOT = Path(__file__).resolve().parents[1]

DATA_DIR = BACKEND_ROOT / "data"
RAW_DATA_DIR = DATA_DIR / "raw"
PROCESSED_DATA_DIR = DATA_DIR / "processed"
MODEL_DIR = BACKEND_ROOT / "models"
RUNS_DIR = BACKEND_ROOT / "mlruns"

RAW_DATA_FILE = RAW_DATA_DIR / "noshow_appointments.csv"
MODEL_FILE = MODEL_DIR / "noshow_pipeline.joblib"
METRICS_FILE = MODEL_DIR / "evaluation.json"

# Public mirror of the Kaggle "Medical Appointment No Shows" dataset
# (kaggle.com/datasets/joniarroba/noshowappointments). Used because Kaggle
# itself requires an authenticated API token.
DATA_SOURCE_URL = (
    "https://raw.githubusercontent.com/kb22/"
    "Medical-Appointment-No-Show-Prediction/master/data/dataset.csv"
)

# --------------------------------------------------------------------------
# Splitting
# --------------------------------------------------------------------------
# Fraction of the *appointment-day* timeline kept for the held-out test set.
# The split is chronological, never random: see README section "Validation".
TEST_TIME_FRACTION = 0.20
# Fraction of the training window held back (also chronologically) to fit the
# probability calibrator and to pick the decision threshold.
CALIBRATION_TIME_FRACTION = 0.20

RANDOM_STATE = 42

# --------------------------------------------------------------------------
# Operational decision policy
# --------------------------------------------------------------------------
# A missed no-show costs an empty consultation slot; a false alarm costs one
# reminder contact. Recall is therefore the more valuable side of the trade,
# and a pure F-beta threshold reflects that -- but taken literally it flags
# ~70% of the schedule, which no front desk can actually work through.
#
# So the operating point is CAPACITY-CONSTRAINED instead: the clinic states
# how much of the daily schedule it can proactively contact, and the model
# fills that budget with the highest-risk appointments. The F-beta threshold
# is still computed and reported as a sensitivity check.
CONTACT_CAPACITY_SHARE = 0.20  # top 20% of appointments -> "High"
MEDIUM_TIER_SHARE = 0.25  # next 25% -> "Medium" (lighter touch, e.g. SMS)
DECISION_BETA = 2.0  # reported for comparison only

# Risk tiers shown to staff. Thresholds are fitted at training time and
# stored inside the model artifact, so the API never re-derives them.
TIER_LOW = "Low"
TIER_MEDIUM = "Medium"
TIER_HIGH = "High"

DISCLAIMER = (
    "Decision-support estimate only. This score does not make a clinical or "
    "scheduling decision and must not be used to cancel or deny care."
)

MODEL_NAME = "noshow-risk"
