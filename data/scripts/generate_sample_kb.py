#!/usr/bin/env python3
"""
Generate clearly labeled sample knowledge-base items and synthetic student interaction traces
for StudyBuddy first-launch demos and offline BKT/recommendation pipeline testing.

IMPORTANT:
- Every record is explicitly labeled `is_synthetic: true`.
- Synthetic student interactions MUST NOT be presented as real student behavior.
- Held-out RAG evaluation items live separately in ml/eval_data/verified_qa_eval.json.
"""

import csv
import datetime
import json
import math
import random
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[2]
SAMPLE_DIR = ROOT_DIR / "data" / "sample"

SAMPLE_KB = [
    {
        "question_id": "sb_calc_001",
        "subject": "Mathematics",
        "topic": "Calculus: Chain Rule & Derivatives",
        "subtopic": "Composite Functions",
        "question": "What is the derivative of f(x) = (3x^2 + 1)^4 with respect to x?",
        "answer": "24x(3x^2 + 1)^3",
        "explanation": "Apply the Chain Rule: outer derivative 4(3x^2 + 1)^3 multiplied by inner derivative 6x gives 24x(3x^2 + 1)^3.",
        "difficulty": "medium",
        "source": "StudyBuddy_Curated_Sample",
        "source_reference": "Math-101 Sample Bank (Synthetic)",
        "license": "CC-BY-4.0",
        "question_type": "multiple_choice",
        "options": ["24x(3x^2 + 1)^3", "4(3x^2 + 1)^3", "6x(3x^2 + 1)^4", "12x(3x^2 + 1)^3"],
        "correct_answer": "24x(3x^2 + 1)^3",
        "passage_id": "calc_chain_01",
        "is_synthetic": True
    },
    {
        "question_id": "sb_calc_002",
        "subject": "Mathematics",
        "topic": "Calculus: Chain Rule & Derivatives",
        "subtopic": "Product Rule",
        "question": "Which rule differentiates a product of two differentiable functions u(x)*v(x)?",
        "answer": "u'(x)v(x) + u(x)v'(x)",
        "explanation": "The Product Rule states d/dx[u*v] = u'*v + u*v'.",
        "difficulty": "easy",
        "source": "StudyBuddy_Curated_Sample",
        "source_reference": "Math-101 Sample Bank (Synthetic)",
        "license": "CC-BY-4.0",
        "question_type": "multiple_choice",
        "options": ["u'(x)v(x) + u(x)v'(x)", "u'(x)v'(x)", "u(x)/v'(x)", "u'(v(x))v'(x)"],
        "correct_answer": "u'(x)v(x) + u(x)v'(x)",
        "passage_id": "calc_prod_01",
        "is_synthetic": True
    },
    {
        "question_id": "sb_cs_001",
        "subject": "Computer Science",
        "topic": "Algorithms & Complexity",
        "subtopic": "Binary Search",
        "question": "What is the worst-case time complexity of iterative binary search on a sorted array of length n?",
        "answer": "O(log n)",
        "explanation": "Each comparison halves the search space, yielding O(log n) worst-case time and O(1) space.",
        "difficulty": "easy",
        "source": "StudyBuddy_Curated_Sample",
        "source_reference": "CS-201 Sample Bank (Synthetic)",
        "license": "CC-BY-4.0",
        "question_type": "multiple_choice",
        "options": ["O(log n)", "O(n)", "O(n log n)", "O(1)"],
        "correct_answer": "O(log n)",
        "passage_id": "cs_binsearch_01",
        "is_synthetic": True
    },
    {
        "question_id": "sb_cs_002",
        "subject": "Computer Science",
        "topic": "Algorithms & Complexity",
        "subtopic": "Sorting",
        "question": "True or False: Merge Sort guarantees O(n log n) worst-case time complexity.",
        "answer": "True",
        "explanation": "Merge Sort recursively splits arrays in half and merges in linear time across log n levels.",
        "difficulty": "medium",
        "source": "StudyBuddy_Curated_Sample",
        "source_reference": "CS-201 Sample Bank (Synthetic)",
        "license": "CC-BY-4.0",
        "question_type": "true_false",
        "options": ["True", "False"],
        "correct_answer": "True",
        "passage_id": "cs_sort_01",
        "is_synthetic": True
    },
    {
        "question_id": "sb_stat_001",
        "subject": "Statistics",
        "topic": "Probability & Bayes Theorem",
        "subtopic": "Conditional Probability",
        "question": "In Bayes' Theorem P(A|B) = P(B|A)P(A)/P(B), what does P(B|A) represent?",
        "answer": "The likelihood of observing B given A is true",
        "explanation": "P(B|A) is the likelihood term updating prior P(A) into posterior P(A|B).",
        "difficulty": "medium",
        "source": "StudyBuddy_Curated_Sample",
        "source_reference": "Stat-110 Sample Bank (Synthetic)",
        "license": "CC-BY-4.0",
        "question_type": "multiple_choice",
        "options": [
          "The likelihood of observing B given A is true",
          "The prior probability of A",
          "The posterior probability of B",
          "The marginal probability of A"
        ],
        "correct_answer": "The likelihood of observing B given A is true",
        "passage_id": "stat_bayes_01",
        "is_synthetic": True
    },
    {
        "question_id": "sb_bio_001",
        "subject": "Biology",
        "topic": "Cellular Respiration",
        "subtopic": "Glycolysis",
        "question": "Where does glycolysis occur within a eukaryotic cell?",
        "answer": "Cytosol",
        "explanation": "Glycolysis breaks glucose into two pyruvate molecules inside the cytosol.",
        "difficulty": "easy",
        "source": "StudyBuddy_Curated_Sample",
        "source_reference": "Bio-105 Sample Bank (Synthetic)",
        "license": "CC-BY-4.0",
        "question_type": "multiple_choice",
        "options": ["Cytosol", "Mitochondrial matrix", "Nucleolus", "Lysosome"],
        "correct_answer": "Cytosol",
        "passage_id": "bio_resp_01",
        "is_synthetic": True
    }
]

TOPIC_TRUE_PARAMS = {
    "Calculus: Chain Rule & Derivatives": {"p_init": 0.22, "p_transit": 0.16, "p_guess": 0.22, "p_slip": 0.10},
    "Algorithms & Complexity": {"p_init": 0.35, "p_transit": 0.22, "p_guess": 0.20, "p_slip": 0.08},
    "Probability & Bayes Theorem": {"p_init": 0.18, "p_transit": 0.14, "p_guess": 0.20, "p_slip": 0.12},
    "Cellular Respiration": {"p_init": 0.42, "p_transit": 0.25, "p_guess": 0.25, "p_slip": 0.08},
    "Reading Comprehension & Inference": {"p_init": 0.38, "p_transit": 0.20, "p_guess": 0.24, "p_slip": 0.09},
}


def generate_synthetic_interactions(num_students: int = 80, seed: int = 42):
    """
    Simulate anonymized student learning trajectories via latent Markov knowledge state
    so BKT vs. Baseline models can be benchmarked reproducibly without claiming real student data.
    """
    rng = random.Random(seed)
    rows = []
    base_time = datetime.datetime(2026, 10, 1, 9, 0, tzinfo=datetime.timezone.utc)

    topics = list(TOPIC_TRUE_PARAMS.keys())
    for s_idx in range(1, num_students + 1):
        student_id = f"synth_stu_{s_idx:03d}"
        # Each student has varying aptitude scaling
        student_aptitude = rng.uniform(0.75, 1.25)
        t_offset_hours = 0

        for topic in topics:
            params = TOPIC_TRUE_PARAMS[topic]
            mastered = rng.random() < min(0.85, params["p_init"] * student_aptitude)
            n_attempts = rng.randint(6, 12)

            for attempt_num in range(1, n_attempts + 1):
                t_offset_hours += rng.randint(1, 36)
                ts = (base_time + datetime.timedelta(hours=t_offset_hours)).isoformat()

                p_correct = (1 - params["p_slip"]) if mastered else params["p_guess"]
                correct = 1 if rng.random() < p_correct else 0
                resp_time = round(max(4.0, rng.gauss(18.0 if correct else 27.0, 6.0)), 2)

                rows.append({
                    "student_id": student_id,
                    "question_id": f"{topic[:4].lower().replace(' ', '')}_q{(attempt_num % 6) + 1}",
                    "topic_id": topic,
                    "attempt_timestamp": ts,
                    "response_correctness": correct,
                    "response_time": resp_time,
                    "attempt_number": attempt_num,
                    "is_synthetic": True
                })

                if not mastered:
                    if rng.random() < min(0.45, params["p_transit"] * student_aptitude):
                        mastered = True

    return rows


def main():
    SAMPLE_DIR.mkdir(parents=True, exist_ok=True)
    kb_path = SAMPLE_DIR / "sample_knowledge_base.jsonl"
    kb_path.write_text("\n".join(json.dumps(item) for item in SAMPLE_KB) + "\n", encoding="utf-8")

    interactions = generate_synthetic_interactions()
    inter_path = SAMPLE_DIR / "synthetic_student_interactions.csv"
    fieldnames = [
        "student_id", "question_id", "topic_id", "attempt_timestamp",
        "response_correctness", "response_time", "attempt_number", "is_synthetic"
    ]
    with inter_path.open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(interactions)

    print(f"Wrote {len(SAMPLE_KB)} labeled sample KB records to {kb_path}")
    print(f"Wrote {len(interactions)} labeled synthetic interaction rows to {inter_path}")


if __name__ == "__main__":
    main()

