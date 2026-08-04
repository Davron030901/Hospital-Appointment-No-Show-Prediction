"""Canonical field names and the mapping from the raw Kaggle columns.

The raw file ships with misspellings (``Hipertension``, ``Handcap``) and a
mixture of naming styles. Everything downstream — training, the API, the
frontend — speaks the canonical snake_case names defined here, so the raw
file's quirks are contained in exactly one place.
"""

from __future__ import annotations

# Raw CSV column -> canonical name
RAW_COLUMN_MAP = {
    "PatientId": "patient_id",
    "AppointmentID": "appointment_id",
    "Gender": "gender",
    "ScheduledDay": "scheduled_at",
    "AppointmentDay": "appointment_at",
    "Age": "age",
    "Neighbourhood": "neighbourhood",
    "Scholarship": "scholarship",
    "Hipertension": "hypertension",  # misspelled in the raw file
    "Diabetes": "diabetes",
    "Alcoholism": "alcoholism",
    "Handcap": "handicap",  # misspelled in the raw file; 0-4, not boolean
    "SMS_received": "sms_received",
    "No-show": "no_show_raw",
}

TARGET = "no_show"

# Features the model consumes. Every one of these is knowable at the moment
# the appointment is booked — see README "Leakage".
NUMERIC_FEATURES = [
    "lead_days",
    "age",
    "prior_appointments",
    "prior_no_shows",
    "prior_no_show_rate",
    "handicap",
    "chronic_condition_count",
]

BINARY_FEATURES = [
    "is_same_day",
    "is_female",
    "scholarship",
    "hypertension",
    "diabetes",
    "alcoholism",
    "sms_received",
    "is_new_patient",
]

CATEGORICAL_FEATURES = [
    "neighbourhood",
    "appointment_dow",
    "scheduled_dow",
    "age_band",
]

FEATURE_ORDER = NUMERIC_FEATURES + BINARY_FEATURES + CATEGORICAL_FEATURES

# Plain-language labels shown to front-desk staff instead of raw feature
# names. The UI never displays a bare column name.
FEATURE_LABELS = {
    "lead_days": "Days between booking and appointment",
    "age": "Patient age",
    "prior_appointments": "Number of past appointments",
    "prior_no_shows": "Past missed appointments",
    "prior_no_show_rate": "Past attendance record",
    "handicap": "Registered disability support level",
    "chronic_condition_count": "Number of chronic conditions on file",
    "is_same_day": "Booked for the same day",
    "is_female": "Patient sex on file",
    "scholarship": "Enrolled in welfare programme",
    "hypertension": "Hypertension on file",
    "diabetes": "Diabetes on file",
    "alcoholism": "Alcohol dependency on file",
    "sms_received": "Reminder already sent",
    "is_new_patient": "First appointment at the network",
    "neighbourhood": "Patient neighbourhood",
    "appointment_dow": "Appointment weekday",
    "scheduled_dow": "Booking weekday",
    "age_band": "Age group",
}

# Slices reported separately in the fairness section of the evaluation.
FAIRNESS_SLICES = ["gender", "age_band", "scholarship"]

AGE_BINS = [-1, 12, 25, 40, 60, 75, 200]
AGE_BAND_LABELS = ["0-12", "13-25", "26-40", "41-60", "61-75", "76+"]

MAX_PLAUSIBLE_AGE = 100
