#!/usr/bin/env python3
"""
Reproducible preprocessing and validation pipeline for StudyBuddy datasets.

- Preserves data/raw/ untouched; writes cleaned, split outputs to data/processed/.
- Inspects for missing values, duplicates, invalid answer keys, corrupted records, and accidental PII.
- Normalizes topic names.
- Prevents data leakage by grouping splits by passage/example_id (for Q&A) and student_id (for interactions).
"""

import argparse
import csv
import hashlib
import json
import re
from pathlib import Path
from typing import Any, Dict, List, Tuple

ROOT_DIR = Path(__file__).resolve().parents[2]
RAW_DIR = ROOT_DIR / "data" / "raw"
SAMPLE_DIR = ROOT_DIR / "data" / "sample"
PROCESSED_DIR = ROOT_DIR / "data" / "processed"

EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
PHONE_RE = re.compile(r"\b\d{3}[-.\s]?\d{3}[-.\s]?\d{4}\b")

TOPIC_SYNONYMS = {
    "chain rule": "Calculus: Chain Rule & Derivatives",
    "derivatives": "Calculus: Chain Rule & Derivatives",
    "calculus": "Calculus: Chain Rule & Derivatives",
    "binary search": "Algorithms & Complexity",
    "algorithms": "Algorithms & Complexity",
    "bayes": "Probability & Bayes Theorem",
    "probability": "Probability & Bayes Theorem",
    "reading comprehension": "Reading Comprehension & Inference",
    "cellular respiration": "Cellular Respiration",
    "fractions": "Fractions & Rational Arithmetic",
    "linear equations": "Linear Equations & Algebra",
}


def normalize_topic(raw_topic: str) -> str:
    cleaned = re.sub(r"\s+", " ", (raw_topic or "General").strip())
    low = cleaned.lower()
    for key, canonical in TOPIC_SYNONYMS.items():
        if key in low:
            return canonical
    return cleaned.title() if cleaned.islower() else cleaned


def contains_pii(text: str) -> bool:
    if not text:
        return False
    return bool(EMAIL_RE.search(text) or PHONE_RE.search(text))


def deterministic_split(group_key: str) -> str:
    """Deterministic 70/15/15 group split so passages or students never leak across splits."""
    h = int(hashlib.sha256(group_key.encode("utf-8")).hexdigest()[:8], 16) % 100
    if h < 70:
        return "train"
    if h < 85:
        return "validation"
    return "test"


def preprocess_kb_records(records: List[Dict[str, Any]]) -> Tuple[Dict[str, List[Dict[str, Any]]], Dict[str, Any]]:
    stats = {
        "input_records": len(records),
        "dropped_missing_fields": 0,
        "dropped_duplicates": 0,
        "dropped_invalid_answer_key": 0,
        "dropped_pii": 0,
        "valid_records": 0,
        "splits": {"train": 0, "validation": 0, "test": 0}
    }
    seen_questions = set()
    splits: Dict[str, List[Dict[str, Any]]] = {"train": [], "validation": [], "test": []}

    required = ["question_id", "question", "correct_answer", "question_type"]
    for rec in records:
        if any(not str(rec.get(k, "")).strip() for k in required):
            stats["dropped_missing_fields"] += 1
            continue

        q_text = re.sub(r"\s+", " ", str(rec["question"]).strip())
        if contains_pii(q_text) or contains_pii(str(rec.get("explanation", ""))):
            stats["dropped_pii"] += 1
            continue

        dedup_key = q_text.lower()
        if dedup_key in seen_questions:
            stats["dropped_duplicates"] += 1
            continue
        seen_questions.add(dedup_key)

        q_type = str(rec["question_type"]).strip().lower()
        options = rec.get("options") or []
        if isinstance(options, str):
            try:
                options = json.loads(options)
            except json.JSONDecodeError:
                options = [o.strip() for o in options.split("|") if o.strip()]

        correct_ans = str(rec["correct_answer"]).strip()
        if q_type == "multiple_choice":
            if len(options) < 2 or correct_ans not in options:
                stats["dropped_invalid_answer_key"] += 1
                continue
        elif q_type == "true_false":
            options = ["True", "False"]
            if correct_ans not in ("True", "False"):
                stats["dropped_invalid_answer_key"] += 1
                continue

        group_key = str(rec.get("passage_id") or rec.get("source_reference") or rec["question_id"])
        split_name = deterministic_split(group_key)

        normalized = {
            "question_id": str(rec["question_id"]).strip(),
            "subject": str(rec.get("subject", "General")).strip(),
            "topic": normalize_topic(str(rec.get("topic", "General"))),
            "subtopic": str(rec.get("subtopic", "Core Concepts")).strip(),
            "question": q_text,
            "answer": str(rec.get("answer") or correct_ans).strip(),
            "explanation": str(rec.get("explanation", "")).strip(),
            "difficulty": str(rec.get("difficulty", "medium")).strip().lower(),
            "source": str(rec.get("source", "unknown")).strip(),
            "source_reference": str(rec.get("source_reference", "")).strip(),
            "license": str(rec.get("license", "unspecified")).strip(),
            "question_type": q_type,
            "options": options,
            "correct_answer": correct_ans,
            "is_synthetic": bool(rec.get("is_synthetic", False)),
            "split": split_name
        }
        splits[split_name].append(normalized)
        stats["valid_records"] += 1
        stats["splits"][split_name] += 1

    return splits, stats


def load_raw_race_if_present() -> List[Dict[str, Any]]:
    race_dir = RAW_DIR / "race"
    if not race_dir.exists():
        return []
    records = []
    letter_map = {"A": 0, "B": 1, "C": 2, "D": 3}
    for path in sorted(race_dir.glob("*.json")):
        payload = json.loads(path.read_text(encoding="utf-8"))
        for row_wrap in payload.get("rows", []):
            row = row_wrap.get("row", row_wrap)
            opts = row.get("options", [])
            ans_letter = str(row.get("answer", "")).strip().upper()
            if ans_letter not in letter_map or letter_map[ans_letter] >= len(opts):
                continue
            correct_text = opts[letter_map[ans_letter]]
            article = row.get("article", "")
            records.append({
                "question_id": f"race_{row.get('example_id', len(records))}",
                "passage_id": str(row.get("example_id", "")).rsplit("_", 1)[0],
                "subject": "English & Critical Reading",
                "topic": "Reading Comprehension & Inference",
                "subtopic": "Passage Comprehension",
                "question": f"Passage: {article[:600]}...\n\nQuestion: {row.get('question', '')}",
                "answer": correct_text,
                "explanation": f"Derived from RACE passage ({row.get('example_id', 'unknown')}).",
                "difficulty": "medium",
                "source": "RACE",
                "source_reference": str(row.get("example_id", "ehovy/race")),
                "license": "Non-commercial research purposes only (CMU)",
                "question_type": "multiple_choice",
                "options": opts,
                "correct_answer": correct_text,
                "is_synthetic": False
            })
    return records


def preprocess_student_interactions(csv_path: Path, is_synthetic_source: bool) -> Tuple[Dict[str, List[Dict[str, Any]]], Dict[str, Any]]:
    stats = {
        "source_file": str(csv_path.relative_to(ROOT_DIR)),
        "is_synthetic_source": is_synthetic_source,
        "input_rows": 0,
        "dropped_invalid": 0,
        "valid_rows": 0,
        "unique_students": 0,
        "splits": {"train": 0, "validation": 0, "test": 0}
    }
    splits: Dict[str, List[Dict[str, Any]]] = {"train": [], "validation": [], "test": []}
    students = set()

    if not csv_path.exists():
        return splits, stats

    with csv_path.open("r", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        for row in reader:
            stats["input_rows"] += 1
            sid = str(row.get("student_id") or row.get("user_id") or "").strip()
            qid = str(row.get("question_id") or row.get("problem_id") or "").strip()
            tid = str(row.get("topic_id") or row.get("skill_name") or "").strip()
            corr_raw = str(row.get("response_correctness") or row.get("correct") or "").strip()
            if not sid or not qid or not tid or corr_raw not in ("0", "1", "0.0", "1.0"):
                stats["dropped_invalid"] += 1
                continue

            try:
                resp_time = float(row.get("response_time") or row.get("ms_first_response") or 15.0)
                attempt_num = int(float(row.get("attempt_number") or row.get("attempt_count") or 1))
            except ValueError:
                stats["dropped_invalid"] += 1
                continue

            if resp_time < 0 or attempt_num < 1:
                stats["dropped_invalid"] += 1
                continue

            students.add(sid)
            split_name = deterministic_split(f"student:{sid}")
            cleaned = {
                "student_id": sid,
                "question_id": qid,
                "topic_id": normalize_topic(tid),
                "attempt_timestamp": str(row.get("attempt_timestamp") or "").strip(),
                "response_correctness": int(float(corr_raw)),
                "response_time": round(resp_time, 2),
                "attempt_number": attempt_num,
                "is_synthetic": str(row.get("is_synthetic", is_synthetic_source)).lower() == "true"
            }
            splits[split_name].append(cleaned)
            stats["valid_rows"] += 1
            stats["splits"][split_name] += 1

    stats["unique_students"] = len(students)
    return splits, stats


def main():
    parser = argparse.ArgumentParser(description="Preprocess StudyBuddy educational datasets")
    parser.add_argument("--include-sample", action="store_true", help="Include clearly labeled sample KB & synthetic benchmark logs")
    args = parser.parse_args()

    PROCESSED_DIR.mkdir(parents=True, exist_ok=True)
    report: Dict[str, Any] = {"knowledge_base": {}, "student_interactions": {}}

    # 1. Knowledge Base (Raw RACE if present, plus optional labeled sample KB)
    raw_race = load_raw_race_if_present()
    kb_input = list(raw_race)
    sample_kb_path = SAMPLE_DIR / "sample_knowledge_base.jsonl"
    if (args.include_sample or not kb_input) and sample_kb_path.exists():
        for line in sample_kb_path.read_text(encoding="utf-8").splitlines():
            if line.strip():
                kb_input.append(json.loads(line))

    kb_splits, kb_stats = preprocess_kb_records(kb_input)
    report["knowledge_base"] = kb_stats
    for split_name, rows in kb_splits.items():
        out_file = PROCESSED_DIR / f"kb_{split_name}.jsonl"
        out_file.write_text("\n".join(json.dumps(r) for r in rows) + ("\n" if rows else ""), encoding="utf-8")

    # 2. Student Interactions (Real ASSISTments if placed in data/raw/assistments/assistments.csv, else labeled synthetic benchmark)
    real_assist = RAW_DIR / "assistments" / "assistments.csv"
    synth_csv = SAMPLE_DIR / "synthetic_student_interactions.csv"

    target_csv = real_assist if real_assist.exists() else synth_csv
    is_synth = not real_assist.exists()

    inter_splits, inter_stats = preprocess_student_interactions(target_csv, is_synthetic_source=is_synth)
    report["student_interactions"] = inter_stats
    for split_name, rows in inter_splits.items():
        out_file = PROCESSED_DIR / f"interactions_{split_name}.csv"
        fieldnames = [
            "student_id", "question_id", "topic_id", "attempt_timestamp",
            "response_correctness", "response_time", "attempt_number", "is_synthetic"
        ]
        with out_file.open("w", encoding="utf-8", newline="") as f:
            writer = csv.DictWriter(f, fieldnames=fieldnames)
            writer.writeheader()
            writer.writerows(rows)

    (PROCESSED_DIR / "preprocessing_report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    print("Preprocessing complete. Summary:")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()

