#!/usr/bin/env python3
"""
Download script for verifiable public educational datasets used by StudyBuddy:
  1. RACE Reading Comprehension Dataset (CMU / Hugging Face mirror)
  2. ASSISTments Student Interaction Datasets (WPI - manual terms acceptance)
  3. EdNet Student Interaction Dataset (Riiid - CC BY-NC 4.0)

Usage:
  python3 data/scripts/download_datasets.py --dataset race --limit 200
  python3 data/scripts/download_datasets.py --instructions-only
"""

import argparse
import datetime
import json
import os
import urllib.error
import urllib.request
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[2]
RAW_DIR = ROOT_DIR / "data" / "raw"

MANUAL_INSTRUCTIONS = {
    "race": {
        "name": "RACE (ReAding Comprehension Dataset From Examinations)",
        "official_url": "https://www.cs.cmu.edu/~glai1/data/race/",
        "hf_mirror": "https://huggingface.co/datasets/ehovy/race",
        "license": "Non-commercial research purposes only (CMU Terms of Use)",
        "steps": [
            "1. Review CMU non-commercial research terms at https://www.cs.cmu.edu/~glai1/data/race/",
            "2. Download RACE.tar.gz from the official CMU page or fetch splits via Hugging Face (`ehovy/race`).",
            "3. Place extracted files under data/raw/race/ (preserving original files unmodified)."
        ]
    },
    "assistments": {
        "name": "ASSISTments Skill-Builder / Interaction Datasets (2009-2010, 2012-2013, 2017)",
        "official_url": "https://sites.google.com/site/assistmentsdata/home",
        "license": "Free for research & educational use; strict PII non-use/reporting terms (WPI)",
        "steps": [
            "1. Visit https://sites.google.com/site/assistmentsdata/home and read the PII Terms of Use.",
            "2. Download the desired CSV (e.g., skill_builder_data_corrected_collapsed.csv or 2012-2013/2017).",
            "3. Save the untouched CSV to data/raw/assistments/assistments.csv."
        ]
    },
    "ednet": {
        "name": "EdNet (Riiid AIEd 2020 / KT1-KT4)",
        "official_url": "https://github.com/riiid/ednet",
        "license": "CC BY-NC 4.0 (Attribution-NonCommercial 4.0 International)",
        "steps": [
            "1. Review CC BY-NC 4.0 license terms at https://github.com/riiid/ednet.",
            "2. Follow the official repository links to download EdNet-KT1.zip and contents/questions.csv.",
            "3. Place extracted files under data/raw/ednet/ without modifying raw archives."
        ]
    }
}


def fetch_race_sample_hf(limit: int = 200) -> dict:
    """Fetch a verifiable slice of RACE from Hugging Face datasets-server API."""
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    race_dir = RAW_DIR / "race"
    race_dir.mkdir(parents=True, exist_ok=True)

    splits = [("train", min(limit, 100)), ("validation", min(limit // 4 or 25, 100)), ("test", min(limit // 4 or 25, 100))]
    counts = {}

    for split_name, length in splits:
        url = (
            "https://datasets-server.huggingface.co/rows"
            f"?dataset=ehovy%2Frace&config=all&split={split_name}&offset=0&length={length}"
        )
        req = urllib.request.Request(url, headers={"User-Agent": "StudyBuddy-DatasetFetcher/1.0"})
        with urllib.request.urlopen(req, timeout=20) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
        out_path = race_dir / f"race_{split_name}.json"
        out_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
        counts[split_name] = len(payload.get("rows", []))

    return counts


def main():
    parser = argparse.ArgumentParser(description="StudyBuddy educational dataset downloader")
    parser.add_argument("--dataset", choices=["race", "all", "none"], default="none")
    parser.add_argument("--limit", type=int, default=100, help="Max rows per RACE split if downloading")
    parser.add_argument("--instructions-only", action="store_true", help="Print legal manual download instructions")
    args = parser.parse_args()

    RAW_DIR.mkdir(parents=True, exist_ok=True)
    print("=== StudyBuddy Dataset Sources & Legal Download Guide ===\n")
    for key, info in MANUAL_INSTRUCTIONS.items():
        print(f"[{key.upper()}] {info['name']}")
        print(f"  Official URL : {info['official_url']}")
        print(f"  License      : {info['license']}")
        for step in info["steps"]:
            print(f"  {step}")
        print()

    if args.instructions_only or args.dataset == "none":
        print("Tip: Run with `--dataset race` when online to fetch a public RACE sample via Hugging Face API.")
        return

    if args.dataset in ("race", "all"):
        try:
            counts = fetch_race_sample_hf(limit=args.limit)
            meta = {
                "dataset": "RACE (ehovy/race)",
                "downloaded_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
                "license": MANUAL_INSTRUCTIONS["race"]["license"],
                "counts": counts
            }
            (RAW_DIR / "download_metadata.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
            print(f"Downloaded RACE sample splits: {counts}")
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            print(f"[Network unavailable or blocked]: Could not download RACE automatically ({exc}).")
            print("Please download manually using the official instructions above; no fabricated data was substituted.")


if __name__ == "__main__":
    main()

