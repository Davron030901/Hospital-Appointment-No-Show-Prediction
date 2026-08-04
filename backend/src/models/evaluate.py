"""Evaluation: headline metrics, threshold selection and fairness slices."""

from __future__ import annotations

import numpy as np
import pandas as pd
from sklearn.metrics import (
    average_precision_score,
    brier_score_loss,
    confusion_matrix,
    precision_recall_curve,
    precision_score,
    recall_score,
    roc_auc_score,
)

from src import config
from src.features.schema import AGE_BAND_LABELS, AGE_BINS


def pick_threshold(y_true: np.ndarray, y_prob: np.ndarray, beta: float) -> float:
    """Choose the operating point that maximises F-beta.

    beta > 1 weights recall over precision. For this client a missed no-show
    costs an empty slot, while a false alarm costs one reminder contact, so
    recall is the more valuable side of the trade.
    """
    precision, recall, thresholds = precision_recall_curve(y_true, y_prob)
    precision, recall = precision[:-1], recall[:-1]
    denom = (beta**2 * precision) + recall
    with np.errstate(divide="ignore", invalid="ignore"):
        fbeta = np.where(denom > 0, (1 + beta**2) * precision * recall / denom, 0.0)
    return float(thresholds[int(np.argmax(fbeta))])


def score_at_threshold(y_true: np.ndarray, y_prob: np.ndarray, threshold: float) -> dict:
    y_pred = (y_prob >= threshold).astype(int)
    tn, fp, fn, tp = confusion_matrix(y_true, y_pred, labels=[0, 1]).ravel()
    return {
        "threshold": round(float(threshold), 4),
        "precision": round(float(precision_score(y_true, y_pred, zero_division=0)), 4),
        "recall": round(float(recall_score(y_true, y_pred, zero_division=0)), 4),
        "flagged_share": round(float(y_pred.mean()), 4),
        "true_positives": int(tp),
        "false_positives": int(fp),
        "false_negatives": int(fn),
        "true_negatives": int(tn),
    }


def headline_metrics(y_true: np.ndarray, y_prob: np.ndarray, threshold: float) -> dict:
    """PR-AUC first: with a ~20% positive class, accuracy is uninformative
    (predicting 'everyone attends' already scores ~80%)."""
    base_rate = float(np.mean(y_true))
    return {
        "n": int(len(y_true)),
        "base_rate": round(base_rate, 4),
        "pr_auc": round(float(average_precision_score(y_true, y_prob)), 4),
        "pr_auc_lift_over_baseline": round(
            float(average_precision_score(y_true, y_prob)) / base_rate, 3
        ),
        "roc_auc": round(float(roc_auc_score(y_true, y_prob)), 4),
        "brier": round(float(brier_score_loss(y_true, y_prob)), 4),
        "accuracy_note": "Reported for reference only; the majority-class "
        "baseline reaches ~%.1f%% accuracy without finding a single no-show."
        % ((1 - base_rate) * 100),
        **score_at_threshold(y_true, y_prob, threshold),
    }


def tier_breakdown(y_true: np.ndarray, y_prob: np.ndarray, t_med: float, t_high: float) -> list[dict]:
    """How the three operational tiers actually behave on unseen data.

    This is the table staff care about: 'if I only call the High tier, what
    share of them really do miss the appointment?'
    """
    tiers = np.where(y_prob >= t_high, config.TIER_HIGH,
                     np.where(y_prob >= t_med, config.TIER_MEDIUM, config.TIER_LOW))
    rows = []
    for tier in [config.TIER_HIGH, config.TIER_MEDIUM, config.TIER_LOW]:
        mask = tiers == tier
        if mask.sum() == 0:
            continue
        rows.append(
            {
                "tier": tier,
                "appointments": int(mask.sum()),
                "share_of_all": round(float(mask.mean()), 4),
                "actual_no_show_rate": round(float(y_true[mask].mean()), 4),
                "captured_share_of_no_shows": round(
                    float(y_true[mask].sum() / max(y_true.sum(), 1)), 4
                ),
            }
        )
    return rows


def calibration_table(y_true: np.ndarray, y_prob: np.ndarray, bins: int = 10) -> list[dict]:
    """Does a predicted 40% actually mean 40%? Staff read the number as a
    percentage, so it has to be honest."""
    edges = np.linspace(0, 1, bins + 1)
    idx = np.clip(np.digitize(y_prob, edges) - 1, 0, bins - 1)
    rows = []
    for b in range(bins):
        mask = idx == b
        if mask.sum() < 30:
            continue
        rows.append(
            {
                "bucket": f"{edges[b]:.0%}-{edges[b + 1]:.0%}",
                "n": int(mask.sum()),
                "mean_predicted": round(float(y_prob[mask].mean()), 4),
                "actual": round(float(y_true[mask].mean()), 4),
            }
        )
    return rows


def fairness_slices(
    y_true: np.ndarray, y_prob: np.ndarray, meta: pd.DataFrame, threshold: float
) -> dict:
    """Performance broken out by group.

    Reported, not optimised away: the point is that a reviewer can see where
    the model is weaker before it is used to allocate staff attention.
    """
    meta = meta.reset_index(drop=True)
    slices: dict[str, list[dict]] = {}

    groups = {
        "gender": meta["gender"].astype(str),
        "age_band": pd.cut(meta["age"], bins=AGE_BINS, labels=AGE_BAND_LABELS).astype(str),
        "scholarship": meta["scholarship"].map({0: "no", 1: "yes"}).astype(str),
    }

    for name, series in groups.items():
        rows = []
        for value in sorted(series.dropna().unique()):
            mask = (series == value).values
            if mask.sum() < 100 or len(np.unique(y_true[mask])) < 2:
                continue
            rows.append(
                {
                    "group": value,
                    "n": int(mask.sum()),
                    "base_rate": round(float(y_true[mask].mean()), 4),
                    "pr_auc": round(float(average_precision_score(y_true[mask], y_prob[mask])), 4),
                    "roc_auc": round(float(roc_auc_score(y_true[mask], y_prob[mask])), 4),
                    "recall": round(
                        float(recall_score(y_true[mask], (y_prob[mask] >= threshold).astype(int),
                                           zero_division=0)), 4),
                    "flagged_share": round(float((y_prob[mask] >= threshold).mean()), 4),
                }
            )
        slices[name] = rows
    return slices
