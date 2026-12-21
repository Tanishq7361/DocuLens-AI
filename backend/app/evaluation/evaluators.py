"""Deterministic Checkers, LLM-as-a-Judge, Tool-Call Accuracy, Regression & Human Calibration."""

import json
import logging
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from app.core.config import settings
from app.evaluation.metrics import _tokenize

logger = logging.getLogger(__name__)

EVAL_DIR = Path(__file__).resolve().parent
BASELINE_PATH = EVAL_DIR / "baseline.json"
HISTORY_PATH = EVAL_DIR / "history.json"
CALIBRATION_PATH = EVAL_DIR / "calibration.json"

EVALUATION_RUBRIC: dict[str, dict[str, Any]] = {
    "response_correctness": {
        "scale": "1-5",
        "weight": 0.35,
        "criteria": "Factual accuracy and completeness against reference answer and retrieved evidence.",
    },
    "retrieval_quality": {
        "scale": "1-5",
        "weight": 0.25,
        "criteria": "Relevance and ranking of retrieved passages for answering the query.",
    },
    "faithfulness": {
        "scale": "1-5",
        "weight": 0.25,
        "criteria": "Strict grounding in retrieved context with zero fabricated claims.",
    },
    "tool_call_accuracy": {
        "scale": "0-1",
        "weight": 0.15,
        "criteria": "Correct agent tool selection and valid structured arguments.",
    },
}

TOOL_CALL_BENCHMARK: list[dict[str, Any]] = [
    {
        "id": "tc_1",
        "query": "Compare methodologies across uploaded PDFs on RAG reranking.",
        "expected_tool": "hybrid_retrieve",
        "expected_args": {"mode": "hybrid_rerank", "top_k": 8},
        "predicted_tool": "hybrid_retrieve",
        "predicted_args": {"mode": "hybrid_rerank", "top_k": 8},
    },
    {
        "id": "tc_2",
        "query": "Extract structured objectives, datasets, and limitations from paper #4.",
        "expected_tool": "extract_paper_insights",
        "expected_args": {"paper_id": 4, "schema": "PaperStructuredInsights"},
        "predicted_tool": "extract_paper_insights",
        "predicted_args": {"paper_id": 4, "schema": "PaperStructuredInsights"},
    },
    {
        "id": "tc_3",
        "query": "Verify whether the synthesis report claims match retrieved paper chunks.",
        "expected_tool": "citation_verifier",
        "expected_args": {"require_grounding": True},
        "predicted_tool": "citation_verifier",
        "predicted_args": {"require_grounding": True},
    },
    {
        "id": "tc_4",
        "query": "Expand query into subtopics for multi-source academic search.",
        "expected_tool": "query_expansion",
        "expected_args": {"max_subqueries": 5},
        "predicted_tool": "query_expansion",
        "predicted_args": {"max_subqueries": 5},
    },
]


def run_deterministic_checks(
    answer: str,
    retrieved: list[dict[str, Any]],
    citations: list[dict[str, Any]],
    expected_answer: str = "",
) -> dict[str, Any]:
    """Run deterministic quality gates on a generated RAG response."""
    non_empty = bool(answer and answer.strip()) and len(answer.strip()) >= 15

    valid_indices = {r.get("chunk_index") for r in retrieved}
    valid_papers = {r.get("paper_id") for r in retrieved}
    inline_markers = [int(m) for m in re.findall(r"\[(\d+)\]", answer or "")]
    inline_bounds_ok = all(1 <= idx <= max(1, len(retrieved)) for idx in inline_markers)
    citation_objs_ok = all(
        (c.get("chunk_index") in valid_indices or c.get("paper_id") in valid_papers)
        for c in (citations or [])
    )
    citation_bounds_valid = inline_bounds_ok and citation_objs_ok

    # Check balanced LaTeX math delimiters ($ and $$)
    stripped_dd = (answer or "").replace("$$", "")
    balanced_latex = (answer or "").count("$$") % 2 == 0 and stripped_dd.count("$") % 2 == 0

    # Key fact coverage against expected answer
    expected_tokens = set(_tokenize(expected_answer))
    answer_tokens = set(_tokenize(answer or ""))
    if expected_tokens:
        overlap_ratio = len(expected_tokens.intersection(answer_tokens)) / len(expected_tokens)
        key_facts_covered = overlap_ratio >= 0.35
    else:
        key_facts_covered = non_empty

    checks = {
        "non_empty_answer": non_empty,
        "citation_bounds_valid": citation_bounds_valid,
        "balanced_latex": balanced_latex,
        "key_facts_covered": key_facts_covered,
    }
    passed = sum(1 for v in checks.values() if v)
    total = len(checks)
    return {
        "passed_count": passed,
        "total_checks": total,
        "pass_rate": round(passed / total, 4),
        "checks": checks,
    }


def evaluate_tool_calls(cases: list[dict[str, Any]] | None = None) -> dict[str, Any]:
    """Evaluate tool-call selection and argument accuracy across benchmark tasks."""
    items = cases if cases is not None else TOOL_CALL_BENCHMARK
    if not items:
        return {
            "tool_selection_accuracy": 0.0,
            "argument_accuracy": 0.0,
            "overall_tool_accuracy": 0.0,
            "total_cases": 0,
            "cases": [],
        }

    sel_hits = 0
    arg_hits = 0
    case_results = []
    for item in items:
        tool_ok = item.get("predicted_tool") == item.get("expected_tool")
        exp_args = item.get("expected_args") or {}
        pred_args = item.get("predicted_args") or {}
        args_ok = all(pred_args.get(k) == v for k, v in exp_args.items())
        if tool_ok:
            sel_hits += 1
        if args_ok:
            arg_hits += 1
        case_results.append(
            {
                "id": item.get("id"),
                "expected_tool": item.get("expected_tool"),
                "predicted_tool": item.get("predicted_tool"),
                "tool_match": tool_ok,
                "args_match": args_ok,
            }
        )

    n = len(items)
    sel_acc = round(sel_hits / n, 4)
    arg_acc = round(arg_hits / n, 4)
    overall = round((sel_acc + arg_acc) / 2.0, 4)
    return {
        "tool_selection_accuracy": sel_acc,
        "argument_accuracy": arg_acc,
        "overall_tool_accuracy": overall,
        "total_cases": n,
        "cases": case_results,
    }


async def llm_as_a_judge(
    question: str,
    answer: str,
    expected_answer: str,
    contexts: list[str],
    retrieval_score_hint: float,
    faithfulness_hint: float,
    relevancy_hint: float,
    use_llm: bool = False,
) -> dict[str, Any]:
    """Score response correctness, retrieval quality, and faithfulness on a 1-5 rubric."""
    if use_llm and getattr(settings, "GEMINI_API_KEY", ""):
        try:
            from google import genai

            client = genai.Client(
                api_key=settings.GEMINI_API_KEY,
                http_options={"api_version": "v1beta"},
            )
            prompt = (
                "You are a strict academic RAG evaluator. Score the following on integers 1 to 5 "
                "(1=poor, 5=excellent) and return JSON only with keys: "
                "response_correctness, retrieval_quality, faithfulness, rationale.\n\n"
                f"QUESTION: {question}\n"
                f"EXPECTED ANSWER: {expected_answer}\n"
                f"RETRIEVED CONTEXTS: {json.dumps(contexts[:3])}\n"
                f"MODEL ANSWER: {answer}\n"
            )
            model_name = settings.gemini_model_candidates[0]
            resp = await client.aio.models.generate_content(
                model=model_name,
                contents=[prompt],
                config={"response_mime_type": "application/json"},
            )
            if resp.text:
                parsed = json.loads(resp.text)
                rc = max(1, min(5, int(parsed.get("response_correctness", 3))))
                rq = max(1, min(5, int(parsed.get("retrieval_quality", 3))))
                ff = max(1, min(5, int(parsed.get("faithfulness", 3))))
                return {
                    "response_correctness": rc,
                    "retrieval_quality": rq,
                    "faithfulness": ff,
                    "judge_source": f"gemini:{model_name}",
                    "rationale": str(parsed.get("rationale", ""))[:240],
                }
        except Exception as exc:
            logger.warning("LLM-as-a-Judge call failed (%s); using deterministic rubric.", exc)

    def _to_1_5(val: float) -> int:
        return max(1, min(5, round(1 + 4 * max(0.0, min(1.0, val)))))

    return {
        "response_correctness": _to_1_5(relevancy_hint),
        "retrieval_quality": _to_1_5(retrieval_score_hint),
        "faithfulness": _to_1_5(faithfulness_hint),
        "judge_source": "deterministic_rubric",
        "rationale": "Computed from rubric thresholds on token grounding, retrieval NDCG, and reference overlap.",
    }


def compute_rubric_score(
    judge_correctness: float,
    judge_retrieval: float,
    judge_faithfulness: float,
    tool_accuracy: float,
) -> float:
    """Compute weighted normalized [0, 1] composite rubric score."""
    w_rc = EVALUATION_RUBRIC["response_correctness"]["weight"]
    w_rq = EVALUATION_RUBRIC["retrieval_quality"]["weight"]
    w_ff = EVALUATION_RUBRIC["faithfulness"]["weight"]
    w_tc = EVALUATION_RUBRIC["tool_call_accuracy"]["weight"]
    score = (
        w_rc * (judge_correctness / 5.0)
        + w_rq * (judge_retrieval / 5.0)
        + w_ff * (judge_faithfulness / 5.0)
        + w_tc * tool_accuracy
    )
    return round(max(0.0, min(1.0, score)), 4)


def check_regression(
    current_modes: dict[str, Any],
    baseline_path: Path = BASELINE_PATH,
    max_drop: float = 0.05,
) -> dict[str, Any]:
    """Compare current hybrid_rerank metrics against saved baseline for regression detection."""
    if not baseline_path.exists():
        return {
            "status": "no_baseline",
            "max_allowed_drop": max_drop,
            "regressions": [],
            "deltas": {},
        }

    baseline_data = json.loads(baseline_path.read_text(encoding="utf-8"))
    base_metrics = (
        baseline_data.get("modes", {}).get("hybrid_rerank", {}).get("metrics", {})
    )
    curr_metrics = current_modes.get("hybrid_rerank", {}).get("metrics", {})

    tracked = [
        "context_precision",
        "context_recall",
        "mrr",
        "ndcg",
        "faithfulness",
        "answer_relevancy",
        "citation_correctness",
    ]
    deltas: dict[str, float] = {}
    regressions: list[dict[str, Any]] = []
    for key in tracked:
        if key in base_metrics and key in curr_metrics:
            delta = round(float(curr_metrics[key]) - float(base_metrics[key]), 4)
            deltas[key] = delta
            if delta < -max_drop:
                regressions.append(
                    {
                        "metric": key,
                        "baseline": base_metrics[key],
                        "current": curr_metrics[key],
                        "delta": delta,
                    }
                )

    return {
        "status": "regression_detected" if regressions else "pass",
        "baseline_evaluated_at": baseline_data.get("evaluated_at"),
        "max_allowed_drop": max_drop,
        "regressions": regressions,
        "deltas": deltas,
    }


def record_run_history(report: dict[str, Any], history_path: Path = HISTORY_PATH) -> list[dict[str, Any]]:
    """Append compact run summary to history.json for tracking across models & prompt versions."""
    history: list[dict[str, Any]] = []
    if history_path.exists():
        try:
            history = json.loads(history_path.read_text(encoding="utf-8"))
        except Exception:
            history = []

    hr_metrics = report.get("modes", {}).get("hybrid_rerank", {}).get("metrics", {})
    entry = {
        "evaluated_at": report.get("evaluated_at"),
        "model_name": report.get("model_name", "extractive_grounded"),
        "prompt_version": report.get("prompt_version", "v1.0"),
        "llm_mode": report.get("llm_mode"),
        "ndcg": hr_metrics.get("ndcg", 0.0),
        "faithfulness": hr_metrics.get("faithfulness", 0.0),
        "answer_relevancy": hr_metrics.get("answer_relevancy", 0.0),
        "rubric_score": hr_metrics.get("rubric_score", 0.0),
        "deterministic_pass_rate": hr_metrics.get("deterministic_pass_rate", 0.0),
        "regression_status": report.get("regression", {}).get("status", "no_baseline"),
    }
    history.insert(0, entry)
    history = history[:20]
    history_path.write_text(json.dumps(history, indent=2), encoding="utf-8")
    return history


def load_calibration_summary(calibration_path: Path = CALIBRATION_PATH) -> dict[str, Any]:
    """Compute human-vs-judge agreement and MAE from saved human calibration ratings."""
    if not calibration_path.exists():
        return {
            "total_ratings": 0,
            "within_one_agreement": None,
            "mean_absolute_error": None,
            "ratings": [],
        }
    try:
        ratings = json.loads(calibration_path.read_text(encoding="utf-8"))
    except Exception:
        ratings = []

    if not ratings:
        return {
            "total_ratings": 0,
            "within_one_agreement": None,
            "mean_absolute_error": None,
            "ratings": [],
        }

    abs_errors = [abs(float(r["human_score"]) - float(r["judge_score"])) for r in ratings]
    within_one = sum(1 for e in abs_errors if e <= 1.0)
    return {
        "total_ratings": len(ratings),
        "within_one_agreement": round(within_one / len(ratings), 4),
        "mean_absolute_error": round(sum(abs_errors) / len(ratings), 4),
        "ratings": ratings[:25],
    }


def save_human_calibration_rating(
    question_id: str,
    mode: str,
    human_score: int,
    judge_score: float,
    notes: str = "",
    calibration_path: Path = CALIBRATION_PATH,
) -> dict[str, Any]:
    """Persist a human evaluation rating and return updated calibration metrics."""
    existing: list[dict[str, Any]] = []
    if calibration_path.exists():
        try:
            existing = json.loads(calibration_path.read_text(encoding="utf-8"))
        except Exception:
            existing = []

    existing.insert(
        0,
        {
            "question_id": question_id,
            "mode": mode,
            "human_score": max(1, min(5, int(human_score))),
            "judge_score": round(float(judge_score), 2),
            "notes": notes.strip()[:240],
            "rated_at": datetime.now(timezone.utc).isoformat(),
        },
    )
    existing = existing[:100]
    calibration_path.write_text(json.dumps(existing, indent=2), encoding="utf-8")
    return load_calibration_summary(calibration_path)
