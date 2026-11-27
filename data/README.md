# StudyBuddy Data Pipeline

This directory contains the reproducible dataset acquisition, validation, preprocessing, and splitting pipeline for StudyBuddy.

## Directory Layout

- `data/raw/` — Untouched original dataset downloads (never modified by scripts).
- `data/processed/` — Cleaned, deduplicated, PII-screened, group-split datasets (`kb_{train,validation,test}.jsonl`, `interactions_{train,validation,test}.csv`, and `preprocessing_report.json`).
- `data/sample/` — Clearly labeled sample knowledge-base items and synthetic student interaction traces (`is_synthetic: true`) used for first-launch demos and offline testing.
- `data/scripts/` — Reproducible Python scripts:
  - `download_datasets.py`: Prints official legal download steps and optionally fetches a public RACE sample via Hugging Face.
  - `generate_sample_kb.py`: Generates clearly labeled sample/synthetic benchmark data.
  - `preprocess_datasets.py`: Validates answer keys, removes duplicates, normalizes topic names, checks PII, and performs leak-free group splitting.

## Quick Run

```bash
# 1. View official dataset URLs, licenses, and download instructions
python3 data/scripts/download_datasets.py --instructions-only

# 2. Generate clearly labeled sample & synthetic benchmark files
python3 data/scripts/generate_sample_kb.py

# 3. Run preprocessing & group-aware train/val/test splitting
python3 data/scripts/preprocess_datasets.py --include-sample
```

## Important Rules on Data Integrity

1. **No silent substitution:** When external datasets (RACE, ASSISTments, EdNet) are not present in `data/raw/`, `preprocess_datasets.py` logs the exact source file (`data/sample/synthetic_student_interactions.csv`) and marks `is_synthetic_source: true` in `preprocessing_report.json`.
2. **No student/passage leakage:** Splits are computed deterministically by `passage_id` (for Q&A) and `student_id` (for interaction sequences) so related items never appear in both training and test splits.
3. **PII protection:** Any text containing email or phone patterns is flagged and dropped during preprocessing per ASSISTments terms of use.

