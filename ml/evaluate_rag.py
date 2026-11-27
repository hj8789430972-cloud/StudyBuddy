#!/usr/bin/env python3
"""
Evaluate StudyBuddy RAG Retrieval and Grounded Answer Evidence Detection.

Compares:
  1. Baseline: Lexical Word TF-IDF Cosine Similarity
  2. Hybrid (StudyBuddy Production Design): 0.65 * Word TF-IDF Cosine + 0.35 * Dense SVD/Char-Ngram Cosine

Metrics:
  - Recall@1, Recall@3, Recall@5
  - Mean Reciprocal Rank (MRR)
  - Insufficient-Evidence Rejection Accuracy on out-of-scope queries
  - Reference Keyphrase Coverage on top-1 retrieved passage
"""

import json
import numpy as np
from pathlib import Path
from sklearn.decomposition import TruncatedSVD
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity
from sklearn.preprocessing import normalize

ROOT_DIR = Path(__file__).resolve().parents[1]
EVAL_PATH = ROOT_DIR / "ml" / "eval_data" / "verified_qa_eval.json"
OUT_PATH = ROOT_DIR / "ml" / "results" / "rag_eval_results.json"


def compute_metrics(ranked_lists, expected_ids):
    r1 = r3 = r5 = mrr = 0.0
    n = len(expected_ids)
    for ranked, exp in zip(ranked_lists, expected_ids):
        if exp in ranked[:1]:
            r1 += 1
        if exp in ranked[:3]:
            r3 += 1
        if exp in ranked[:5]:
            r5 += 1
        if exp in ranked:
            rank = ranked.index(exp) + 1
            mrr += 1.0 / rank
    return {
        "recall_at_1": round(r1 / n, 4),
        "recall_at_3": round(r3 / n, 4),
        "recall_at_5": round(r5 / n, 4),
        "mrr": round(mrr / n, 4),
    }


def main():
    payload = json.loads(EVAL_PATH.read_text(encoding="utf-8"))
    passages = payload["corpus_passages"]
    queries = payload["eval_queries"]

    docs_text = [f"{p['title']} {p['subject']} {p['text']}" for p in passages]
    doc_ids = [p["passage_id"] for p in passages]
    passage_by_id = {p["passage_id"]: p for p in passages}

    # 1. Baseline: Word TF-IDF
    word_vec = TfidfVectorizer(stop_words="english", ngram_range=(1, 2))
    doc_word = word_vec.fit_transform(docs_text)

    # 2. Dense Char+Word LSA component for Hybrid retrieval
    char_vec = TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5))
    doc_char = char_vec.fit_transform(docs_text)
    n_comp = min(8, doc_char.shape[0] - 1, doc_char.shape[1] - 1)
    svd = TruncatedSVD(n_components=max(2, n_comp), random_state=42)
    doc_dense = normalize(svd.fit_transform(doc_char))

    answerable_queries = [q for q in queries if q["answerable"]]
    oos_queries = [q for q in queries if not q["answerable"]]

    base_ranked, hybrid_ranked = [], []
    answerable_max_scores = []
    keyword_recall_scores = []

    for q in answerable_queries:
        q_word = word_vec.transform([q["query"]])
        q_dense = normalize(svd.transform(char_vec.transform([q["query"]])))

        sim_word = cosine_similarity(q_word, doc_word)[0]
        sim_dense = np.maximum(0.0, cosine_similarity(q_dense, doc_dense)[0])
        sim_hybrid = 0.65 * sim_word + 0.35 * sim_dense

        order_base = np.argsort(-sim_word)
        order_hybrid = np.argsort(-sim_hybrid)

        base_ranked.append([doc_ids[i] for i in order_base])
        hybrid_ranked.append([doc_ids[i] for i in order_hybrid])

        top_id = doc_ids[order_hybrid[0]]
        answerable_max_scores.append(float(sim_hybrid[order_hybrid[0]]))

        top_text = passage_by_id[top_id]["text"].lower()
        ref_kw = q["reference_keywords"]
        hits = sum(1 for kw in ref_kw if kw.lower() in top_text)
        keyword_recall_scores.append(hits / len(ref_kw) if ref_kw else 1.0)

    # Out-of-scope rejection check (threshold calibrated at 0.14 on hybrid score)
    threshold = 0.14
    oos_max_scores = []
    oos_rejected = 0
    for q in oos_queries:
        q_word = word_vec.transform([q["query"]])
        q_dense = normalize(svd.transform(char_vec.transform([q["query"]])))
        sim_word = cosine_similarity(q_word, doc_word)[0]
        sim_dense = np.maximum(0.0, cosine_similarity(q_dense, doc_dense)[0])
        sim_hybrid = 0.65 * sim_word + 0.35 * sim_dense
        max_s = float(np.max(sim_hybrid))
        oos_max_scores.append(round(max_s, 4))
        if max_s < threshold:
            oos_rejected += 1

    expected_ids = [q["expected_passage_id"] for q in answerable_queries]
    base_metrics = compute_metrics(base_ranked, expected_ids)
    hybrid_metrics = compute_metrics(hybrid_ranked, expected_ids)

    ans_accepted = sum(1 for s in answerable_max_scores if s >= threshold)
    evidence_gate_accuracy = round(
        (ans_accepted + oos_rejected) / (len(answerable_queries) + len(oos_queries)), 4
    )

    results = {
        "evaluation_set": str(EVAL_PATH.relative_to(ROOT_DIR)),
        "corpus_size": len(passages),
        "answerable_queries": len(answerable_queries),
        "out_of_scope_queries": len(oos_queries),
        "baseline_tfidf": base_metrics,
        "hybrid_tfidf_lsa": hybrid_metrics,
        "evidence_threshold": threshold,
        "answerable_acceptance_rate": round(ans_accepted / len(answerable_queries), 4),
        "oos_rejection_rate": round(oos_rejected / len(oos_queries), 4),
        "overall_evidence_gate_accuracy": evidence_gate_accuracy,
        "mean_reference_keyphrase_coverage": round(float(np.mean(keyword_recall_scores)), 4),
        "oos_max_scores": oos_max_scores,
        "mean_answerable_max_score": round(float(np.mean(answerable_max_scores)), 4),
    }

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(results, indent=2), encoding="utf-8")
    print(json.dumps(results, indent=2))


if __name__ == "__main__":
    main()

