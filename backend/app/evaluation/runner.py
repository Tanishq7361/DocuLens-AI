"""Reproducible RAG Evaluation Runner comparing Vector, Keyword, Hybrid (RRF), and Hybrid + Rerank."""

import asyncio
import json
import logging
import math
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from app.core.config import settings
from app.evaluation.evaluators import (
    BASELINE_PATH,
    EVALUATION_RUBRIC,
    check_regression,
    compute_rubric_score,
    evaluate_tool_calls,
    llm_as_a_judge,
    load_calibration_summary,
    record_run_history,
    run_deterministic_checks,
)
from app.evaluation.metrics import (
    compute_answer_relevancy,
    compute_citation_correctness,
    compute_faithfulness,
    context_precision_at_k,
    context_recall_at_k,
    mean_reciprocal_rank,
    ndcg_at_k,
)
from app.services.chat_service import generate_rag_chat_response
from app.services.retrieval_service import (
    _lexical_score,
    cross_encoder_rerank,
    reciprocal_rank_fusion,
)
from app.services.vector_service import generate_embedding, generate_embeddings_batch

logger = logging.getLogger(__name__)

EVAL_DIR = Path(__file__).resolve().parent
DEFAULT_DATASET_PATH = EVAL_DIR / "dataset.json"
DEFAULT_RESULTS_PATH = EVAL_DIR / "results.json"


def _cosine_similarity(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b, strict=True))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    if na == 0.0 or nb == 0.0:
        return 0.0
    return dot / (na * nb)


async def run_evaluation(
    dataset_path: Path = DEFAULT_DATASET_PATH,
    results_path: Path = DEFAULT_RESULTS_PATH,
    top_k: int = 3,
    use_llm: bool = True,
    model_name: str = "",
    prompt_version: str = "v1.0",
) -> dict[str, Any]:
    """Execute reproducible ablation evaluation across all 4 retrieval modes."""
    dataset = json.loads(dataset_path.read_text(encoding="utf-8"))
    documents = dataset.get("documents", [])
    questions = dataset.get("questions", [])

    # Flatten corpus chunks and compute real embeddings
    corpus_chunks: list[dict[str, Any]] = []
    for doc_idx, doc in enumerate(documents, start=1):
        for chunk_idx, chunk in enumerate(doc.get("chunks", [])):
            corpus_chunks.append(
                {
                    "chunk_id": chunk["id"],
                    "paper_id": doc_idx,
                    "paper_title": doc["title"],
                    "page_number": chunk.get("page_number"),
                    "section_name": chunk.get("section_name", "Main Body"),
                    "chunk_index": chunk_idx,
                    "content": chunk["content"],
                }
            )

    embeddings = await generate_embeddings_batch([c["content"] for c in corpus_chunks])
    for chunk, emb in zip(corpus_chunks, embeddings, strict=True):
        chunk["_embedding"] = emb

    modes = ["vector", "keyword", "hybrid", "hybrid_rerank"]
    can_call_llm = bool(use_llm and getattr(settings, "GEMINI_API_KEY", ""))
    llm_mode = "gemini" if can_call_llm else "extractive_grounded"
    resolved_model = model_name.strip() or (
        settings.gemini_model_candidates[0] if can_call_llm else "extractive-grounded-v1"
    )
    tool_call_eval = evaluate_tool_calls()

    mode_summaries: dict[str, Any] = {}

    for mode in modes:
        per_question: list[dict[str, Any]] = []
        for q_item in questions:
            q_text = q_item["question"]
            relevant_ids = set(q_item["relevant_chunk_ids"])
            expected_answer = q_item.get("expected_answer", "")

            q_emb = await generate_embedding(q_text)

            # 1. Semantic ranking
            sem_ranked = []
            for c in corpus_chunks:
                sim = _cosine_similarity(q_emb, c["_embedding"])
                row = {k: v for k, v in c.items() if k != "_embedding"}
                row["similarity"] = round(sim, 4)
                sem_ranked.append(row)
            sem_ranked.sort(key=lambda x: x["similarity"], reverse=True)

            # 2. Keyword ranking
            kw_ranked = []
            for c in corpus_chunks:
                score = _lexical_score(q_text, c["content"])
                if score > 0:
                    row = {k: v for k, v in c.items() if k != "_embedding"}
                    row["keyword_score"] = round(score, 4)
                    kw_ranked.append(row)
            kw_ranked.sort(key=lambda x: x["keyword_score"], reverse=True)

            if mode == "vector":
                retrieved = sem_ranked[:top_k]
            elif mode == "keyword":
                retrieved = kw_ranked[:top_k]
            elif mode == "hybrid":
                retrieved = reciprocal_rank_fusion(sem_ranked[:6], kw_ranked[:6], k=60, top_n=top_k)
            else:
                fused = reciprocal_rank_fusion(sem_ranked[:6], kw_ranked[:6], k=60, top_n=6)
                retrieved = await cross_encoder_rerank(q_text, fused, top_k=top_k)

            retrieved_ids = [r["chunk_id"] for r in retrieved]
            cp = context_precision_at_k(retrieved_ids, relevant_ids, k=top_k)
            cr = context_recall_at_k(retrieved_ids, relevant_ids, k=top_k)
            mrr = mean_reciprocal_rank(retrieved_ids, relevant_ids)
            ndcg = ndcg_at_k(retrieved_ids, relevant_ids, k=top_k)

            # Answer generation & reliability assessment
            if can_call_llm:
                try:
                    rag_res = await generate_rag_chat_response(q_text, retrieved, [])
                    answer = rag_res["answer"]
                    citations = rag_res.get("citations", [])
                except Exception as exc:
                    logger.warning(
                        "LLM eval call failed (%s); using extractive grounded answer.", exc
                    )
                    answer = " ".join(r["content"] for r in retrieved[:2])
                    citations = [
                        {
                            "paper_id": r["paper_id"],
                            "chunk_index": r["chunk_index"],
                            "section_name": r["section_name"],
                        }
                        for r in retrieved[:1]
                    ]
            else:
                answer = " ".join(r["content"] for r in retrieved[:2])
                citations = [
                    {
                        "paper_id": r["paper_id"],
                        "chunk_index": r["chunk_index"],
                        "section_name": r["section_name"],
                    }
                    for r in retrieved[:1]
                ]

            faith = compute_faithfulness(answer, [r["content"] for r in retrieved])
            relevancy = compute_answer_relevancy(q_text, answer, expected_answer)
            valid_keys = {r["chunk_index"] for r in retrieved}
            cite_acc = compute_citation_correctness(citations, valid_keys)

            det_checks = run_deterministic_checks(
                answer=answer,
                retrieved=retrieved,
                citations=citations,
                expected_answer=expected_answer,
            )
            judge = await llm_as_a_judge(
                question=q_text,
                answer=answer,
                expected_answer=expected_answer,
                contexts=[r["content"] for r in retrieved],
                retrieval_score_hint=ndcg,
                faithfulness_hint=faith,
                relevancy_hint=relevancy,
                use_llm=can_call_llm,
            )
            q_rubric = compute_rubric_score(
                judge["response_correctness"],
                judge["retrieval_quality"],
                judge["faithfulness"],
                tool_call_eval["overall_tool_accuracy"],
            )

            per_question.append(
                {
                    "question_id": q_item["id"],
                    "question": q_text,
                    "answer_preview": answer[:220],
                    "retrieved_ids": retrieved_ids,
                    "relevant_ids": list(relevant_ids),
                    "context_precision": cp,
                    "context_recall": cr,
                    "mrr": mrr,
                    "ndcg": ndcg,
                    "faithfulness": faith,
                    "answer_relevancy": relevancy,
                    "citation_correctness": cite_acc,
                    "deterministic_pass_rate": det_checks["pass_rate"],
                    "deterministic_checks": det_checks["checks"],
                    "judge": judge,
                    "rubric_score": q_rubric,
                }
            )

        n = max(1, len(per_question))
        avg_jc = round(sum(x["judge"]["response_correctness"] for x in per_question) / n, 2)
        avg_jr = round(sum(x["judge"]["retrieval_quality"] for x in per_question) / n, 2)
        avg_jf = round(sum(x["judge"]["faithfulness"] for x in per_question) / n, 2)
        mode_summaries[mode] = {
            "metrics": {
                "context_precision": round(
                    sum(x["context_precision"] for x in per_question) / n, 4
                ),
                "context_recall": round(sum(x["context_recall"] for x in per_question) / n, 4),
                "mrr": round(sum(x["mrr"] for x in per_question) / n, 4),
                "ndcg": round(sum(x["ndcg"] for x in per_question) / n, 4),
                "faithfulness": round(sum(x["faithfulness"] for x in per_question) / n, 4),
                "answer_relevancy": round(sum(x["answer_relevancy"] for x in per_question) / n, 4),
                "citation_correctness": round(
                    sum(x["citation_correctness"] for x in per_question) / n, 4
                ),
                "deterministic_pass_rate": round(
                    sum(x["deterministic_pass_rate"] for x in per_question) / n, 4
                ),
                "judge_correctness": avg_jc,
                "judge_retrieval_quality": avg_jr,
                "judge_faithfulness": avg_jf,
                "rubric_score": compute_rubric_score(
                    avg_jc,
                    avg_jr,
                    avg_jf,
                    tool_call_eval["overall_tool_accuracy"],
                ),
            },
            "questions": per_question,
        }

    regression = check_regression(mode_summaries)
    report = {
        "dataset": dataset.get("name", "doculens-rag-eval-v1"),
        "num_documents": len(documents),
        "num_chunks": len(corpus_chunks),
        "num_questions": len(questions),
        "top_k": top_k,
        "llm_mode": llm_mode,
        "model_name": resolved_model,
        "prompt_version": prompt_version,
        "evaluated_at": datetime.now(timezone.utc).isoformat(),
        "rubric": EVALUATION_RUBRIC,
        "tool_call_eval": tool_call_eval,
        "regression": regression,
        "calibration": load_calibration_summary(),
        "modes": mode_summaries,
    }
    report_json = json.dumps(report, indent=2)
    results_path.write_text(report_json, encoding="utf-8")
    if not BASELINE_PATH.exists():
        BASELINE_PATH.write_text(report_json, encoding="utf-8")
    report["history"] = record_run_history(report)
    return report


if __name__ == "__main__":
    result = asyncio.run(run_evaluation(use_llm=False))
    print(json.dumps({m: d["metrics"] for m, d in result["modes"].items()}, indent=2))
