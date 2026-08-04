"""Tests for cleaning and feature engineering.

The leakage tests are the important ones: everything else is a convenience,
but a leak silently inflates every metric in the report.
"""

from __future__ import annotations

import pandas as pd
import pytest

from src.features import engineering as fe
from src.features.schema import FEATURE_ORDER, RAW_COLUMN_MAP, TARGET


def _raw_row(**overrides):
    row = {
        "PatientId": 1,
        "AppointmentID": 100,
        "Gender": "F",
        "ScheduledDay": "2016-04-29T18:38:08Z",
        "AppointmentDay": "2016-05-05T00:00:00Z",
        "Age": 40,
        "Neighbourhood": "JARDIM DA PENHA",
        "Scholarship": 0,
        "Hipertension": 0,
        "Diabetes": 0,
        "Alcoholism": 0,
        "Handcap": 0,
        "SMS_received": 0,
        "No-show": "No",
    }
    row.update(overrides)
    return row


def _clean(rows):
    """Raw dicts -> the cleaned frame, going through the real rename step."""
    return fe.clean(pd.DataFrame(rows).rename(columns=RAW_COLUMN_MAP))


# --------------------------------------------------------------------------
# Target polarity — the classic bug on this dataset
# --------------------------------------------------------------------------
def test_no_show_yes_is_the_positive_class():
    df = _clean([_raw_row(**{"No-show": "Yes"}), _raw_row(AppointmentID=101)])
    assert df.loc[df["no_show_raw"] == "Yes", TARGET].iloc[0] == 1
    assert df.loc[df["no_show_raw"] == "No", TARGET].iloc[0] == 0


def test_target_is_case_insensitive():
    df = _clean([_raw_row(**{"No-show": "  yes "})])
    assert df[TARGET].iloc[0] == 1


# --------------------------------------------------------------------------
# Cleaning
# --------------------------------------------------------------------------
def test_negative_age_row_is_dropped():
    df = _clean([_raw_row(Age=-1), _raw_row(AppointmentID=101, Age=30)])
    assert len(df) == 1
    assert df["age"].iloc[0] == 30


def test_implausible_age_is_capped_not_dropped():
    df = _clean([_raw_row(Age=115)])
    assert df["age"].iloc[0] == 100


def test_appointment_before_booking_is_dropped():
    df = _clean([
        _raw_row(ScheduledDay="2016-05-10T10:00:00Z", AppointmentDay="2016-05-05T00:00:00Z"),
        _raw_row(AppointmentID=101),
    ])
    assert len(df) == 1


def test_duplicate_appointment_ids_are_removed():
    df = _clean([_raw_row(), _raw_row()])
    assert len(df) == 1


# --------------------------------------------------------------------------
# Patient history: the leakage guarantee
# --------------------------------------------------------------------------
def test_history_only_counts_appointments_already_concluded():
    """The second appointment is BOOKED before the first one HAPPENS, so the
    first one's outcome must not be visible to it."""
    rows = [
        _raw_row(AppointmentID=1, ScheduledDay="2016-05-01T09:00:00Z",
                 AppointmentDay="2016-05-20T00:00:00Z", **{"No-show": "Yes"}),
        _raw_row(AppointmentID=2, ScheduledDay="2016-05-02T09:00:00Z",
                 AppointmentDay="2016-05-25T00:00:00Z"),
    ]
    df = fe.add_patient_history(_clean(rows))
    second = df[df["appointment_id"] == 2].iloc[0]
    assert second["prior_appointments"] == 0
    assert second["prior_no_shows"] == 0


def test_history_counts_a_concluded_appointment():
    rows = [
        _raw_row(AppointmentID=1, ScheduledDay="2016-05-01T09:00:00Z",
                 AppointmentDay="2016-05-05T00:00:00Z", **{"No-show": "Yes"}),
        _raw_row(AppointmentID=2, ScheduledDay="2016-05-10T09:00:00Z",
                 AppointmentDay="2016-05-25T00:00:00Z"),
    ]
    df = fe.add_patient_history(_clean(rows))
    second = df[df["appointment_id"] == 2].iloc[0]
    assert second["prior_appointments"] == 1
    assert second["prior_no_shows"] == 1


def test_history_does_not_cross_between_patients():
    rows = [
        _raw_row(PatientId=1, AppointmentID=1, ScheduledDay="2016-05-01T09:00:00Z",
                 AppointmentDay="2016-05-05T00:00:00Z", **{"No-show": "Yes"}),
        _raw_row(PatientId=2, AppointmentID=2, ScheduledDay="2016-05-10T09:00:00Z",
                 AppointmentDay="2016-05-25T00:00:00Z"),
    ]
    df = fe.add_patient_history(_clean(rows))
    other = df[df["patient_id"] == 2].iloc[0]
    assert other["prior_appointments"] == 0


def test_first_ever_appointment_has_no_history():
    df = fe.add_patient_history(_clean([_raw_row()]))
    assert df["prior_appointments"].iloc[0] == 0
    assert df["prior_no_shows"].iloc[0] == 0


# --------------------------------------------------------------------------
# Feature frame
# --------------------------------------------------------------------------
def test_feature_frame_has_exactly_the_expected_columns():
    df = fe.add_patient_history(_clean([_raw_row()]))
    features = fe.build_features(df, base_rate=0.2)
    assert list(features.columns) == FEATURE_ORDER


def test_lead_days_and_same_day_flag():
    df = fe.add_patient_history(_clean([
        _raw_row(ScheduledDay="2016-05-05T08:00:00Z", AppointmentDay="2016-05-05T00:00:00Z"),
        _raw_row(AppointmentID=101, ScheduledDay="2016-05-01T08:00:00Z",
                 AppointmentDay="2016-05-08T00:00:00Z"),
    ]))
    features = fe.build_features(df, base_rate=0.2)
    same_day = features[features["is_same_day"] == 1]
    assert len(same_day) == 1
    assert same_day["lead_days"].iloc[0] == 0
    assert features["lead_days"].max() == 7


def test_smoothed_history_rate_pulls_towards_base_rate():
    """One missed visit out of one should not read as a 100% risk patient."""
    rate, is_new = fe.derive_history_features([1], [1], base_rate=0.2)
    assert 0.2 < rate.iloc[0] < 1.0
    assert is_new.iloc[0] == 0


def test_new_patient_rate_equals_base_rate():
    rate, is_new = fe.derive_history_features([0], [0], base_rate=0.2)
    assert rate.iloc[0] == pytest.approx(0.2)
    assert is_new.iloc[0] == 1


def test_unseen_neighbourhood_becomes_missing_not_a_shifted_code():
    df = fe.add_patient_history(_clean([_raw_row(Neighbourhood="NOWHERE")]))
    features = fe.build_features(df, base_rate=0.2)
    frame = fe.as_model_frame(features, categories={
        "neighbourhood": ["JARDIM DA PENHA"],
        "appointment_dow": ["Thursday"],
        "scheduled_dow": ["Friday"],
        "age_band": ["26-40"],
    })
    assert pd.isna(frame["neighbourhood"].iloc[0])
