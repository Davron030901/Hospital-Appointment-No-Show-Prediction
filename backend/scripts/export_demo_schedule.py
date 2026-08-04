"""Export a scored sample schedule for the dashboard's offline demo mode.

Run with:  python scripts/export_demo_schedule.py

The frontend can run against the live API, but reviewers should be able to
open it with no backend running. This script scores a sample of real
held-out appointments and writes them to the frontend as fixtures, so the
demo shows genuine model output rather than invented numbers.

Patient identifiers are never exported: rows carry a synthetic reference and
initials only.
"""

from __future__ import annotations

import hashlib
import json
import random
import sys
from datetime import timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import joblib  # noqa: E402
import pandas as pd  # noqa: E402

from src import config  # noqa: E402
from src.features import engineering as fe  # noqa: E402
from src.models.train import chronological_split  # noqa: E402

OUT_FILE = Path(__file__).resolve().parents[2] / "frontend" / "public" / "demo-schedule.json"

SPECIALTIES = [
    "General practice", "Cardiology", "Dermatology", "Paediatrics",
    "Orthopaedics", "Ophthalmology", "Physiotherapy", "Endocrinology",
]
CLINICS = ["Riverside Clinic", "Northgate Clinic", "Old Town Clinic", "Harbour Clinic"]
DOCTORS = [
    "Dr. A. Moreira", "Dr. L. Fontana", "Dr. S. Okafor", "Dr. R. Vieira",
    "Dr. M. Haidari", "Dr. C. Lindqvist", "Dr. T. Alvarez", "Dr. N. Baptista",
]
INITIALS = "ABCDEFGHIJKLMNOPRSTVW"
SAMPLE_SIZE = 320


def _initials(patient_id, rng: random.Random) -> str:
    """Stable two-letter initials derived from a hash, never from a real name."""
    digest = hashlib.sha256(str(patient_id).encode()).digest()
    return f"{INITIALS[digest[0] % len(INITIALS)]}.{INITIALS[digest[1] % len(INITIALS)]}."


def main() -> int:
    if not config.MODEL_FILE.exists():
        print("No trained model. Run `python -m src.models.train` first.", file=sys.stderr)
        return 1

    pipeline = joblib.load(config.MODEL_FILE)
    rng = random.Random(config.RANDOM_STATE)

    df = fe.add_patient_history(fe.clean(fe.load_raw(config.RAW_DATA_FILE)))
    _, _, test = chronological_split(df)

    # Take a stratified-ish sample across the test window so the demo shows a
    # realistic mix of days and risk levels.
    sample = test.sample(n=min(SAMPLE_SIZE, len(test)), random_state=config.RANDOM_STATE)
    sample = sample.sort_values("appointment_at").reset_index(drop=True)

    probabilities = pipeline.predict_proba(sample)
    explanations = pipeline.explain(sample)

    # Shift the 2016 dates onto a rolling "today" window so the dashboard has
    # something plausible to show. The shift is uniform, so ordering and
    # lead times are untouched.
    origin = sample["appointment_at"].min().normalize()
    today = pd.Timestamp.today().normalize()
    shift = today - origin

    records = []
    for i, row in sample.iterrows():
        appointment_at = row["appointment_at"] + shift
        hour, minute = rng.choice([8, 9, 10, 11, 13, 14, 15, 16]), rng.choice([0, 15, 30, 45])
        appointment_at = appointment_at + timedelta(hours=int(hour), minutes=int(minute))

        records.append(
            {
                "id": f"APT-{int(row['appointment_id'])}",
                "patientInitials": _initials(row["patient_id"], rng),
                "patientRef": f"PT-{abs(hash(row['patient_id'])) % 900000 + 100000}",
                "appointmentAt": appointment_at.isoformat(),
                "scheduledAt": (row["scheduled_at"] + shift).isoformat(),
                "leadDays": int((row["appointment_at"] - row["scheduled_at"].normalize()).days),
                "clinic": rng.choice(CLINICS),
                "specialty": rng.choice(SPECIALTIES),
                "doctor": rng.choice(DOCTORS),
                "age": int(row["age"]),
                "gender": row["gender"],
                "neighbourhood": row["neighbourhood"].title(),
                "smsReceived": bool(row["sms_received"]),
                "priorAppointments": int(row["prior_appointments"]),
                "priorNoShows": int(row["prior_no_shows"]),
                "scholarship": bool(row["scholarship"]),
                "hypertension": bool(row["hypertension"]),
                "diabetes": bool(row["diabetes"]),
                "alcoholism": bool(row["alcoholism"]),
                "probability": round(float(probabilities[i]), 4),
                "riskScore": int(round(float(probabilities[i]) * 100)),
                "riskTier": pipeline.risk_tier(float(probabilities[i])),
                "topFactors": explanations[i],
                "outcome": "missed" if int(row["no_show"]) == 1 else "attended",
                "contactStatus": "none",
            }
        )

    payload = {
        "generatedAt": pd.Timestamp.now().isoformat(timespec="seconds"),
        "modelVersion": pipeline.model_version,
        "thresholds": {
            "medium": round(pipeline.threshold_medium, 4),
            "high": round(pipeline.threshold_high, 4),
        },
        "disclaimer": config.DISCLAIMER,
        "note": "Real model output on held-out 2016 appointments, with dates "
        "shifted to the current week. No patient identifiers are included.",
        "appointments": records,
    }

    OUT_FILE.parent.mkdir(parents=True, exist_ok=True)
    OUT_FILE.write_text(json.dumps(payload, indent=1))
    print(f"Wrote {len(records)} scored appointments to {OUT_FILE}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
