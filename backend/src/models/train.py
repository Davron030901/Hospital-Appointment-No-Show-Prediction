"""Train, evaluate and persist the no-show risk model.

Run with:  python -m src.models.train

Pipeline of the script itself:
  1. load + clean raw appointments
  2. attach leakage-safe patient history
  3. split CHRONOLOGICALLY into train / calibration / test
  4. fit a majority baseline, a logistic-regression baseline and LightGBM
  5. calibrate probabilities and pick the operating threshold on the
     calibration slice — never on the test set
  6. evaluate once on the untouched test set, including fairness slices
  7. save one artifact + a metrics JSON, and log the run to MLflow
"""

from __future__ import annotations

import argparse
import json
import warnings

import joblib
import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.isotonic import IsotonicRegression
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

from src import config
from src.features import engineering as fe
from src.features.schema import (
    BINARY_FEATURES,
    CATEGORICAL_FEATURES,
    NUMERIC_FEATURES,
    TARGET,
)
from src.models import evaluate as ev
from src.models.pipeline import NoShowPipeline

warnings.filterwarnings("ignore", category=UserWarning)


# --------------------------------------------------------------------------
# Splitting
# --------------------------------------------------------------------------
def chronological_split(df: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """Split on the appointment-day timeline.

    A random split would let the model see appointments from the same days
    (and the same patients' later visits) that it is then tested on, which is
    not the situation it faces in production: it always predicts forward in
    time. The chronological split reproduces that.
    """
    days = np.sort(df["appointment_at"].dt.normalize().unique())
    test_cut = days[int(len(days) * (1 - config.TEST_TIME_FRACTION))]

    is_test = df["appointment_at"].dt.normalize() >= test_cut
    train_all = df[~is_test]

    train_days = np.sort(train_all["appointment_at"].dt.normalize().unique())
    calib_cut = train_days[int(len(train_days) * (1 - config.CALIBRATION_TIME_FRACTION))]
    is_calib = train_all["appointment_at"].dt.normalize() >= calib_cut

    return (
        train_all[~is_calib].copy(),
        train_all[is_calib].copy(),
        df[is_test].copy(),
    )


# --------------------------------------------------------------------------
# Models
# --------------------------------------------------------------------------
def fit_logistic_baseline(X: pd.DataFrame, y: np.ndarray) -> Pipeline:
    """Interpretable floor to beat."""
    pre = ColumnTransformer(
        [
            ("num", StandardScaler(), NUMERIC_FEATURES),
            ("bin", "passthrough", BINARY_FEATURES),
            ("cat", OneHotEncoder(handle_unknown="ignore", min_frequency=50),
             CATEGORICAL_FEATURES),
        ]
    )
    model = Pipeline(
        [("pre", pre),
         ("clf", LogisticRegression(max_iter=2000, class_weight="balanced",
                                    random_state=config.RANDOM_STATE))]
    )
    return model.fit(X.astype({c: str for c in CATEGORICAL_FEATURES}), y)


def fit_lightgbm(X: pd.DataFrame, y: np.ndarray, X_val: pd.DataFrame, y_val: np.ndarray):
    """Main model.

    Gradient-boosted trees handle the mixed numeric/categorical input, the
    non-linear effect of lead time and the 81-level neighbourhood field
    natively, without hand-built interactions.

    ``class_weight="balanced"`` (rather than resampling) keeps every real row
    in the training set and leaves the ranking untouched — the calibration
    step afterwards is what restores honest probabilities.
    """
    import lightgbm as lgb

    model = lgb.LGBMClassifier(
        objective="binary",
        n_estimators=1200,
        learning_rate=0.03,
        num_leaves=48,
        min_child_samples=80,
        subsample=0.85,
        subsample_freq=1,
        colsample_bytree=0.85,
        reg_lambda=1.0,
        class_weight="balanced",
        random_state=config.RANDOM_STATE,
        n_jobs=-1,
        verbose=-1,
    )
    fit_kwargs = dict(
        eval_metric="average_precision",
        callbacks=[lgb.early_stopping(80, verbose=False), lgb.log_evaluation(0)],
    )
    try:  # LightGBM >= 4.7 renamed the validation arguments
        model.fit(X, y, eval_X=[X_val], eval_y=[y_val], **fit_kwargs)
    except TypeError:
        model.fit(X, y, eval_set=[(X_val, y_val)], **fit_kwargs)
    return model


# --------------------------------------------------------------------------
# Main
# --------------------------------------------------------------------------
def main(args=None) -> dict:
    parser = argparse.ArgumentParser(description="Train the no-show risk model")
    parser.add_argument("--data", default=str(config.RAW_DATA_FILE))
    parser.add_argument("--out", default=str(config.MODEL_FILE))
    parser.add_argument("--no-mlflow", action="store_true")
    args = parser.parse_args(args)

    print("1/6  loading and cleaning")
    raw = fe.load_raw(args.data)
    df = fe.clean(raw)
    print(f"     {len(raw):,} raw rows -> {len(df):,} usable rows")

    print("2/6  attaching leakage-safe patient history")
    df = fe.add_patient_history(df)

    print("3/6  chronological split")
    train, calib, test = chronological_split(df)
    print(f"     train {len(train):,} | calibration {len(calib):,} | test {len(test):,}")
    print(f"     train ends {train['appointment_at'].max().date()}, "
          f"test starts {test['appointment_at'].min().date()}")

    base_rate = float(train[TARGET].mean())

    X_tr = fe.as_model_frame(fe.build_features(train, base_rate))
    categories = fe.extract_categories(X_tr)
    X_ca = fe.as_model_frame(fe.build_features(calib, base_rate), categories)
    X_te = fe.as_model_frame(fe.build_features(test, base_rate), categories)
    y_tr, y_ca, y_te = train[TARGET].values, calib[TARGET].values, test[TARGET].values

    print("4/6  fitting baselines and main model")
    majority_pr = float(y_te.mean())  # PR-AUC of a constant predictor == base rate

    logit = fit_logistic_baseline(X_tr, y_tr)
    logit_te = logit.predict_proba(
        X_te.astype({c: str for c in CATEGORICAL_FEATURES}))[:, 1]
    from sklearn.metrics import average_precision_score
    logit_pr = float(average_precision_score(y_te, logit_te))

    model = fit_lightgbm(X_tr, y_tr, X_ca, y_ca)

    print("5/6  calibrating and choosing the operating threshold")
    raw_ca = model.predict_proba(X_ca)[:, 1]
    calibrator = IsotonicRegression(out_of_bounds="clip", y_min=0.0, y_max=1.0)
    calibrator.fit(raw_ca, y_ca)

    cal_ca = calibrator.predict(raw_ca)

    # Capacity-constrained operating point: the top CONTACT_CAPACITY_SHARE of
    # the schedule becomes "High", the next MEDIUM_TIER_SHARE becomes
    # "Medium". Both cut points come from the calibration slice, never from
    # the test set.
    threshold_high = float(np.quantile(cal_ca, 1 - config.CONTACT_CAPACITY_SHARE))
    threshold_medium = float(
        np.quantile(cal_ca, 1 - config.CONTACT_CAPACITY_SHARE - config.MEDIUM_TIER_SHARE)
    )

    # Sensitivity check: what a pure recall-weighted threshold would pick.
    fbeta_threshold = ev.pick_threshold(y_ca, cal_ca, beta=config.DECISION_BETA)

    print("6/6  evaluating on the held-out test set")
    cal_te = calibrator.predict(model.predict_proba(X_te)[:, 1])

    metrics = {
        "test_window": {
            "start": str(test["appointment_at"].min().date()),
            "end": str(test["appointment_at"].max().date()),
        },
        "baselines": {
            "majority_class_pr_auc": round(majority_pr, 4),
            "logistic_regression_pr_auc": round(logit_pr, 4),
        },
        "threshold_policy": {
            "rule": "capacity-constrained: top %.0f%% of the schedule flagged High"
            % (config.CONTACT_CAPACITY_SHARE * 100),
            "threshold_high": round(threshold_high, 4),
            "threshold_medium": round(threshold_medium, 4),
            "fbeta_alternative": {
                "beta": config.DECISION_BETA,
                "threshold": round(fbeta_threshold, 4),
                **ev.score_at_threshold(y_te, cal_te, fbeta_threshold),
                "note": "Maximises recall but flags most of the schedule; "
                "kept as a sensitivity check, not used in production.",
            },
        },
        "model": ev.headline_metrics(y_te, cal_te, threshold_high),
        "tiers": ev.tier_breakdown(y_te, cal_te, threshold_medium, threshold_high),
        "calibration": ev.calibration_table(y_te, cal_te),
        "fairness": ev.fairness_slices(y_te, cal_te, test, threshold_high),
    }

    pipeline = NoShowPipeline(
        model=model,
        calibrator=calibrator,
        categories=categories,
        base_rate=base_rate,
        threshold_high=threshold_high,
        threshold_medium=threshold_medium,
        metrics={
            "pr_auc": metrics["model"]["pr_auc"],
            "roc_auc": metrics["model"]["roc_auc"],
            "recall": metrics["model"]["recall"],
            "precision": metrics["model"]["precision"],
            "brier": metrics["model"]["brier"],
        },
        training_rows=len(train),
    )

    config.MODEL_DIR.mkdir(parents=True, exist_ok=True)
    joblib.dump(pipeline, args.out)
    config.METRICS_FILE.write_text(json.dumps(metrics, indent=2))

    if not args.no_mlflow:
        _log_mlflow(model, metrics, pipeline)

    _print_report(metrics)
    print(f"\nsaved model    -> {args.out}")
    print(f"saved metrics  -> {config.METRICS_FILE}")
    return metrics


def _log_mlflow(model, metrics: dict, pipeline: NoShowPipeline) -> None:
    import os

    # The local file store is in maintenance mode in MLflow 3.x but remains
    # the right choice for a single-developer capstone: no server to run and
    # the run history is a folder that ships with the repo.
    os.environ.setdefault("MLFLOW_ALLOW_FILE_STORE", "true")
    try:
        import mlflow
    except ImportError:
        print("     (mlflow not installed, skipping tracking)")
        return

    try:
        config.RUNS_DIR.mkdir(parents=True, exist_ok=True)
        mlflow.set_tracking_uri(config.RUNS_DIR.resolve().as_uri())
        mlflow.set_experiment("noshow-risk")
    except Exception as exc:  # tracking must never break a training run
        print(f"     (mlflow tracking unavailable: {type(exc).__name__}, skipping)")
        return
    with mlflow.start_run():
        mlflow.log_params({k: v for k, v in model.get_params().items()
                           if isinstance(v, (int, float, str, bool)) or v is None})
        mlflow.log_params({
            "split": "chronological",
            "decision_beta": config.DECISION_BETA,
            "calibration": "isotonic",
        })
        mlflow.log_metrics({
            "pr_auc": metrics["model"]["pr_auc"],
            "roc_auc": metrics["model"]["roc_auc"],
            "precision": metrics["model"]["precision"],
            "recall": metrics["model"]["recall"],
            "brier": metrics["model"]["brier"],
            "baseline_pr_auc": metrics["baselines"]["majority_class_pr_auc"],
            "logistic_pr_auc": metrics["baselines"]["logistic_regression_pr_auc"],
            "threshold_high": pipeline.threshold_high,
        })
        mlflow.log_dict(metrics, "evaluation.json")


def _print_report(m: dict) -> None:
    mm = m["model"]
    print("\n" + "=" * 62)
    print(f"HELD-OUT TEST SET  ({m['test_window']['start']} to {m['test_window']['end']})")
    print("=" * 62)
    print(f"  rows                     {mm['n']:,}   no-show rate {mm['base_rate']:.1%}")
    print(f"  PR-AUC                   {mm['pr_auc']:.4f}"
          f"   ({mm['pr_auc_lift_over_baseline']}x the majority baseline)")
    print(f"  ROC-AUC                  {mm['roc_auc']:.4f}")
    print(f"  Brier score              {mm['brier']:.4f}")
    print(f"  logistic baseline PR-AUC {m['baselines']['logistic_regression_pr_auc']:.4f}")
    print(f"\n  operating point ({m['threshold_policy']['rule']}):")
    print(f"    threshold  {mm['threshold']:.3f}")
    print(f"    flagged    {mm['flagged_share']:.1%}  of all appointments")
    print(f"    recall     {mm['recall']:.1%}  (of real no-shows, caught)")
    print(f"    precision  {mm['precision']:.1%}  (of flagged, really miss)"
          f"  = {mm['precision'] / mm['base_rate']:.2f}x base rate")
    print("\n  operational tiers:")
    for t in m["tiers"]:
        print(f"    {t['tier']:<7} {t['appointments']:>6,} appts "
              f"({t['share_of_all']:.0%})  actual no-show {t['actual_no_show_rate']:.1%}"
              f"  catches {t['captured_share_of_no_shows']:.0%} of all misses")
    print("\n  fairness slices  (recall / share flagged High):")
    for name, rows in m["fairness"].items():
        cells = "  ".join(
            f"{r['group']}={r['recall']:.2f}/{r['flagged_share']:.2f}" for r in rows
        )
        print(f"    {name:<12} {cells}")
    print("    -> see README 'Fairness': coverage is far from uniform across "
          "age bands.")


if __name__ == "__main__":
    main()
