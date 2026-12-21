"""RAG Evaluation, Regression Testing, and Human Calibration API routes."""

import json
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from app.api.deps import get_current_user
from app.evaluation.evaluators import (
    BASELINE_PATH,
    HISTORY_PATH,
    load_calibration_summary,
    save_human_calibration_rating,
)
from app.evaluation.runner import DEFAULT_RESULTS_PATH, run_evaluation
from app.models.user import User
from app.services.redis_service import (
    delete_cached_query,
    get_cached_query,
    set_cached_query,
)

router = APIRouter()
EVAL_RESULTS_CACHE_KEY = "eval:results:latest"


class CalibrationRequest(BaseModel):
    """Human evaluation rating for calibrating LLM-as-a-Judge scores."""

    question_id: str = Field(..., min_length=1)
    mode: str = Field(default="hybrid_rerank")
    human_score: int = Field(..., ge=1, le=5)
    judge_score: float = Field(..., ge=1.0, le=5.0)
    notes: str = Field(default="")


@router.get("/results", summary="Get latest RAG evaluation benchmark results")
async def get_evaluation_results() -> dict[str, Any]:
    """Return stored RAG ablation evaluation results (Redis-cached for 5 min)."""
    cached = await get_cached_query(EVAL_RESULTS_CACHE_KEY, as_json=True)
    if isinstance(cached, dict) and cached:
        return cached

    if DEFAULT_RESULTS_PATH.exists():
        data = json.loads(DEFAULT_RESULTS_PATH.read_text(encoding="utf-8"))
        # Backfill calibration & history if viewing an older results file
        data["calibration"] = load_calibration_summary()
        if HISTORY_PATH.exists():
            try:
                data["history"] = json.loads(HISTORY_PATH.read_text(encoding="utf-8"))
            except Exception:
                data["history"] = []
        await set_cached_query(EVAL_RESULTS_CACHE_KEY, data, expire_seconds=300)
        return data
    data = await run_evaluation(use_llm=False)
    await set_cached_query(EVAL_RESULTS_CACHE_KEY, data, expire_seconds=300)
    return data


@router.post("/run", summary="Run reproducible RAG evaluation across all 4 retrieval modes")
async def trigger_evaluation_run(
    top_k: int = 3,
    use_llm: bool = False,
    model_name: str = "",
    prompt_version: str = "v1.0",
    current_user: User = Depends(get_current_user),
) -> dict[str, Any]:
    """Execute the evaluation pipeline and persist updated results."""
    _ = current_user
    data = await run_evaluation(
        top_k=max(1, min(top_k, 10)),
        use_llm=use_llm,
        model_name=model_name,
        prompt_version=prompt_version,
    )
    await delete_cached_query(EVAL_RESULTS_CACHE_KEY)
    return data


@router.post("/calibrate", summary="Submit human evaluation score for LLM-as-a-Judge calibration")
async def submit_human_calibration(
    payload: CalibrationRequest,
    current_user: User = Depends(get_current_user),
) -> dict[str, Any]:
    """Record a 1-5 human rating and recompute agreement/MAE against LLM-as-a-Judge."""
    _ = current_user
    res = save_human_calibration_rating(
        question_id=payload.question_id,
        mode=payload.mode,
        human_score=payload.human_score,
        judge_score=payload.judge_score,
        notes=payload.notes,
    )
    await delete_cached_query(EVAL_RESULTS_CACHE_KEY)
    return res


@router.post("/baseline", summary="Promote latest evaluation run as regression baseline")
async def promote_baseline(
    current_user: User = Depends(get_current_user),
) -> dict[str, Any]:
    """Save the latest evaluation results as baseline.json for regression checks."""
    _ = current_user
    if not DEFAULT_RESULTS_PATH.exists():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No evaluation results found to promote as baseline.",
        )
    BASELINE_PATH.write_text(
        DEFAULT_RESULTS_PATH.read_text(encoding="utf-8"),
        encoding="utf-8",
    )
    await delete_cached_query(EVAL_RESULTS_CACHE_KEY)
    return {"status": "baseline_updated"}
