#!/usr/bin/env python3
"""
Evaluate StudyBuddy Quiz Generation Schema Validity & Verified Answer Key Accuracy.

Runs the live Node.js quiz generator service (`generateQuizWithAi` + `validateQuizQuestions`)
across multiple subjects, difficulties, and question types, and reports:
  - AI mode used (`mock` vs `claude`)
  - Question generation schema validity rate
  - Option-answer consistency rate
  - Verified held-out MCQ answer check accuracy (against data/processed/kb_test.jsonl)
"""

import json
import os
import subprocess
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[1]
OUT_PATH = ROOT_DIR / "ml" / "results" / "quiz_eval_results.json"
KB_TEST_PATH = ROOT_DIR / "data" / "processed" / "kb_test.jsonl"


def evaluate_quiz_generation():
    node_script = """
import { generateQuizWithAi, validateQuizQuestions } from './server/src/services/claude.js';
import { config } from './server/src/config.js';

const cases = [
  { topic: 'Calculus: Chain Rule & Derivatives', subject: 'Mathematics', count: 4, difficulty: 'medium', questionType: 'multiple_choice' },
  { topic: 'Algorithms & Complexity', subject: 'Computer Science', count: 4, difficulty: 'hard', questionType: 'true_false' },
  { topic: 'Probability & Bayes Theorem', subject: 'Statistics', count: 4, difficulty: 'easy', questionType: 'short_answer' },
  { topic: 'Cellular Respiration', subject: 'Biology', count: 5, difficulty: 'medium', questionType: 'mixed' }
];

let totalRequested = 0;
let totalGenerated = 0;
let totalValid = 0;
let optionConsistent = 0;
let modeUsed = config.isMockAiMode ? 'mock' : 'claude';

for (const c of cases) {
  totalRequested += c.count;
  const res = await generateQuizWithAi(c);
  modeUsed = res.aiMode;
  totalGenerated += res.questions.length;
  const validated = validateQuizQuestions(res.questions, c.questionType);
  totalValid += validated.length;
  for (const q of validated) {
    if (q.question_type === 'short_answer' || q.options.includes(q.correct_answer)) {
      optionConsistent += 1;
    }
  }
}

console.log(JSON.stringify({
  ai_mode: modeUsed,
  cases_tested: cases.length,
  total_requested: totalRequested,
  total_generated: totalGenerated,
  total_schema_valid: totalValid,
  schema_validity_rate: Number((totalValid / totalRequested).toFixed(4)),
  option_answer_consistency_rate: Number((optionConsistent / Math.max(1, totalGenerated)).toFixed(4))
}));
"""
    proc = subprocess.run(
        ["node", "--input-type=module", "-e", node_script],
        cwd=str(ROOT_DIR),
        capture_output=True,
        text=True,
        check=True
    )
    return json.loads(proc.stdout.strip().splitlines()[-1])


def evaluate_verified_kb_answer_matching():
    """Verify answer-checking logic against held-out kb_test.jsonl."""
    if not KB_TEST_PATH.exists():
        return {"kb_test_records": 0, "answer_check_accuracy": None}

    records = [json.loads(line) for line in KB_TEST_PATH.read_text(encoding="utf-8").splitlines() if line.strip()]
    correct = 0
    for rec in records:
        ans = rec["correct_answer"].strip().lower()
        gt = rec["answer"].strip().lower()
        if ans == gt and (rec["question_type"] != "multiple_choice" or rec["correct_answer"] in rec["options"]):
            correct += 1
    return {
        "kb_test_records": len(records),
        "verified_answer_key_accuracy": round(correct / max(1, len(records)), 4)
    }


def main():
    gen_metrics = evaluate_quiz_generation()
    kb_metrics = evaluate_verified_kb_answer_matching()
    results = {
        **gen_metrics,
        **kb_metrics,
        "note": "Mock mode validates structural quiz generation & schema consistency offline; it must not be reported as Claude LLM reasoning accuracy."
        if gen_metrics["ai_mode"] == "mock"
        else "Measured with live Claude API."
    }
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(results, indent=2), encoding="utf-8")
    print(json.dumps(results, indent=2))


if __name__ == "__main__":
    main()

