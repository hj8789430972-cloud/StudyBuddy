#!/usr/bin/env python3
"""
Evaluate Baseline (Recency-Weighted Topic Accuracy) vs. Advanced (EM/Grid-Fitted BKT)
on held-out student interaction sequences.

Strict leakage prevention:
  - Train and Test splits are disjoint by `student_id`.
  - BKT parameters (p_init, p_transit, p_guess, p_slip) are fitted on `train` split ONLY.
  - Metrics reported on held-out `test` split:
      * Next-attempt prediction: AUC-ROC, Log-Loss, Brier Score, Accuracy (+ 95% bootstrap CI)
      * Weak-topic recommendation ranking: Precision@2, Precision@3, NDCG@2, NDCG@3
"""

import csv
import json
import math
from collections import defaultdict
from pathlib import Path
import numpy as np
from sklearn.metrics import accuracy_score, brier_score_loss, log_loss, roc_auc_score

ROOT_DIR = Path(__file__).resolve().parents[1]
PROC_DIR = ROOT_DIR / "data" / "processed"
OUT_PATH = ROOT_DIR / "ml" / "results" / "kt_eval_results.json"


def load_interactions(csv_path: Path):
    rows = []
    with csv_path.open("r", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            rows.append({
                "student_id": row["student_id"],
                "question_id": row["question_id"],
                "topic_id": row["topic_id"],
                "attempt_timestamp": row["attempt_timestamp"],
                "correct": int(row["response_correctness"]),
                "response_time": float(row["response_time"]),
                "attempt_number": int(row["attempt_number"]),
                "is_synthetic": str(row.get("is_synthetic", "false")).lower() == "true"
            })
    return rows


def bkt_step(p_mastered: float, correct: int, p_transit: float, p_guess: float, p_slip: float):
    p_l = min(0.999, max(0.001, p_mastered))
    p_obs_correct = p_l * (1.0 - p_slip) + (1.0 - p_l) * p_guess

    if correct == 1:
        num = p_l * (1.0 - p_slip)
        den = num + (1.0 - p_l) * p_guess
        post = num / den if den > 0 else p_l
    else:
        num = p_l * p_slip
        den = num + (1.0 - p_l) * (1.0 - p_guess)
        post = num / den if den > 0 else p_l

    next_p = post + (1.0 - post) * p_transit
    return p_obs_correct, min(0.995, max(0.005, next_p))


def fit_bkt_params_per_topic(train_rows):
    """Grid-search BKT parameters per topic minimizing log-loss on training students only."""
    by_topic_student = defaultdict(lambda: defaultdict(list))
    for r in train_rows:
        by_topic_student[r["topic_id"]][r["student_id"]].append(r)

    fitted = {}
    for topic, stu_map in by_topic_student.items():
        best_loss = float("inf")
        best_params = (0.25, 0.18, 0.20, 0.10)

        for p_init in (0.15, 0.25, 0.35, 0.45):
            for p_transit in (0.10, 0.16, 0.22, 0.28):
                for p_guess in (0.15, 0.22, 0.28):
                    for p_slip in (0.06, 0.10, 0.15):
                        total_loss = 0.0
                        count = 0
                        for seq in stu_map.values():
                            seq_sorted = sorted(seq, key=lambda x: x["attempt_number"])
                            p_l = p_init
                            for item in seq_sorted:
                                p_corr, p_l = bkt_step(p_l, item["correct"], p_transit, p_guess, p_slip)
                                p_c = min(0.999, max(0.001, p_corr))
                                total_loss -= item["correct"] * math.log(p_c) + (1 - item["correct"]) * math.log(1 - p_c)
                                count += 1
                        avg_loss = total_loss / max(1, count)
                        if avg_loss < best_loss:
                            best_loss = avg_loss
                            best_params = (p_init, p_transit, p_guess, p_slip)

        fitted[topic] = {
            "p_init": best_params[0],
            "p_transit": best_params[1],
            "p_guess": best_params[2],
            "p_slip": best_params[3],
            "train_log_loss": round(best_loss, 4)
        }
    return fitted


def fit_baseline_topic_priors(train_rows):
    by_topic = defaultdict(list)
    for r in train_rows:
        by_topic[r["topic_id"]].append(r["correct"])
    return {t: float(np.mean(vals)) for t, vals in by_topic.items()}


def bootstrap_ci(y_true, y_pred, metric_fn, n_boot=300, seed=42):
    rng = np.random.default_rng(seed)
    y_true = np.asarray(y_true)
    y_pred = np.asarray(y_pred)
    scores = []
    n = len(y_true)
    for _ in range(n_boot):
        idx = rng.integers(0, n, size=n)
        if len(np.unique(y_true[idx])) < 2:
            continue
        scores.append(metric_fn(y_true[idx], y_pred[idx]))
    lo, hi = np.percentile(scores, [2.5, 97.5])
    return [round(float(lo), 4), round(float(hi), 4)]


def ndcg_at_k(relevances, k):
    dcg = sum(rel / math.log2(idx + 2) for idx, rel in enumerate(relevances[:k]))
    ideal = sorted(relevances, reverse=True)
    idcg = sum(rel / math.log2(idx + 2) for idx, rel in enumerate(ideal[:k]))
    return dcg / idcg if idcg > 0 else 1.0


def evaluate_models(test_rows, topic_priors, bkt_params):
    by_stu_topic = defaultdict(lambda: defaultdict(list))
    for r in test_rows:
        by_stu_topic[r["student_id"]][r["topic_id"]].append(r)

    y_true, pred_base, pred_bkt = [], [], []

    # Recommendation evaluation: observe first 50% of attempts per topic, predict which topics have high future error rate
    rec_base_p2, rec_base_p3, rec_base_ndcg2, rec_base_ndcg3 = [], [], [], []
    rec_bkt_p2, rec_bkt_p3, rec_bkt_ndcg2, rec_bkt_ndcg3 = [], [], [], []

    for stu_id, topic_map in by_stu_topic.items():
        topic_scores_base = []
        topic_scores_bkt = []

        for topic, seq in topic_map.items():
            seq_sorted = sorted(seq, key=lambda x: x["attempt_number"])
            prior = topic_priors.get(topic, 0.5)
            params = bkt_params.get(topic, {"p_init": 0.25, "p_transit": 0.18, "p_guess": 0.2, "p_slip": 0.1})

            w_acc = prior
            p_l = params["p_init"]

            split_pt = max(1, len(seq_sorted) // 2)
            base_mid_weakness = 0.5
            bkt_mid_weakness = 0.5

            for idx, item in enumerate(seq_sorted):
                p_bkt_corr, next_p_l = bkt_step(
                    p_l, item["correct"], params["p_transit"], params["p_guess"], params["p_slip"]
                )
                y_true.append(item["correct"])
                pred_base.append(min(0.999, max(0.001, w_acc)))
                pred_bkt.append(min(0.999, max(0.001, p_bkt_corr)))

                # Update state after observing attempt
                w_acc = 0.7 * w_acc + 0.3 * item["correct"]
                p_l = next_p_l

                if idx + 1 == split_pt:
                    base_mid_weakness = 1.0 - w_acc
                    bkt_mid_weakness = 1.0 - p_l

            future = seq_sorted[split_pt:]
            if future:
                future_err_rate = 1.0 - (sum(x["correct"] for x in future) / len(future))
                is_weak_future = 1 if future_err_rate >= 0.4 else 0
                topic_scores_base.append((base_mid_weakness, future_err_rate, is_weak_future))
                topic_scores_bkt.append((bkt_mid_weakness, future_err_rate, is_weak_future))

        if len(topic_scores_base) >= 3:
            ranked_base = sorted(topic_scores_base, key=lambda x: -x[0])
            ranked_bkt = sorted(topic_scores_bkt, key=lambda x: -x[0])

            rec_base_p2.append(sum(x[2] for x in ranked_base[:2]) / 2.0)
            rec_base_p3.append(sum(x[2] for x in ranked_base[:3]) / 3.0)
            rec_base_ndcg2.append(ndcg_at_k([x[1] for x in ranked_base], 2))
            rec_base_ndcg3.append(ndcg_at_k([x[1] for x in ranked_base], 3))

            rec_bkt_p2.append(sum(x[2] for x in ranked_bkt[:2]) / 2.0)
            rec_bkt_p3.append(sum(x[2] for x in ranked_bkt[:3]) / 3.0)
            rec_bkt_ndcg2.append(ndcg_at_k([x[1] for x in ranked_bkt], 2))
            rec_bkt_ndcg3.append(ndcg_at_k([x[1] for x in ranked_bkt], 3))

    return {
        "test_attempts": len(y_true),
        "test_students": len(by_stu_topic),
        "baseline_weighted_accuracy": {
            "auc_roc": round(float(roc_auc_score(y_true, pred_base)), 4),
            "auc_95_ci": bootstrap_ci(y_true, pred_base, roc_auc_score),
            "log_loss": round(float(log_loss(y_true, pred_base)), 4),
            "brier_score": round(float(brier_score_loss(y_true, pred_base)), 4),
            "accuracy": round(float(accuracy_score(y_true, [1 if p >= 0.5 else 0 for p in pred_base])), 4),
            "rec_precision_at_2": round(float(np.mean(rec_base_p2)), 4),
            "rec_precision_at_3": round(float(np.mean(rec_base_p3)), 4),
            "rec_ndcg_at_2": round(float(np.mean(rec_base_ndcg2)), 4),
            "rec_ndcg_at_3": round(float(np.mean(rec_base_ndcg3)), 4),
        },
        "advanced_bkt": {
            "auc_roc": round(float(roc_auc_score(y_true, pred_bkt)), 4),
            "auc_95_ci": bootstrap_ci(y_true, pred_bkt, roc_auc_score),
            "log_loss": round(float(log_loss(y_true, pred_bkt)), 4),
            "brier_score": round(float(brier_score_loss(y_true, pred_bkt)), 4),
            "accuracy": round(float(accuracy_score(y_true, [1 if p >= 0.5 else 0 for p in pred_bkt])), 4),
            "rec_precision_at_2": round(float(np.mean(rec_bkt_p2)), 4),
            "rec_precision_at_3": round(float(np.mean(rec_bkt_p3)), 4),
            "rec_ndcg_at_2": round(float(np.mean(rec_bkt_ndcg2)), 4),
            "rec_ndcg_at_3": round(float(np.mean(rec_bkt_ndcg3)), 4),
        }
    }


def main():
    train_path = PROC_DIR / "interactions_train.csv"
    test_path = PROC_DIR / "interactions_test.csv"
    if not train_path.exists() or not test_path.exists():
        raise FileNotFoundError("Run preprocess_datasets.py first to generate train/test interaction splits.")

    train_rows = load_interactions(train_path)
    test_rows = load_interactions(test_path)

    is_synth = any(r["is_synthetic"] for r in train_rows) or any(r["is_synthetic"] for r in test_rows)
    topic_priors = fit_baseline_topic_priors(train_rows)
    bkt_params = fit_bkt_params_per_topic(train_rows)
    metrics = evaluate_models(test_rows, topic_priors, bkt_params)

    output = {
        "dataset_origin": "synthetic_benchmark (data/sample/synthetic_student_interactions.csv)"
        if is_synth
        else "real_student_dataset",
        "is_synthetic": is_synth,
        "train_attempts": len(train_rows),
        "fitted_bkt_params_per_topic": bkt_params,
        "evaluation": metrics
    }

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(output, indent=2), encoding="utf-8")
    print(json.dumps(output, indent=2))


if __name__ == "__main__":
    main()

