"""Unit and API tests for DocuLens AI core features (Phases 2-5)."""

from unittest.mock import AsyncMock

import pytest
from app.evaluation.metrics import (
    compute_citation_correctness,
    compute_faithfulness,
    context_precision_at_k,
    context_recall_at_k,
    mean_reciprocal_rank,
    ndcg_at_k,
)
from app.main import app
from app.schemas.agent_outputs import PaperStructuredInsights, validate_structured_insights
from app.services.chat_service import _build_bounded_history
from app.services.retrieval_service import (
    cross_encoder_rerank,
    reciprocal_rank_fusion,
)
from app.services.vector_service import chunk_pdf_pages
from fastapi.testclient import TestClient


def test_validate_structured_insights_handles_malformed_and_fenced_json():
    fenced = '```json\n{"title": "Test Paper", "keywords": ["RAG", "RRF"]}\n```'
    parsed = validate_structured_insights(fenced, fallback_title="Fallback")
    assert isinstance(parsed, PaperStructuredInsights)
    assert parsed.title == "Test Paper"
    assert parsed.keywords == ["RAG", "RRF"]
    assert parsed.limitations == []

    malformed = validate_structured_insights("not valid json {{{", fallback_title="Fallback Title")
    assert malformed.title == "Fallback Title"
    assert malformed.research_objectives == []


def test_chunk_pdf_pages_preserves_page_numbers():
    pages = [
        {
            "page_number": 1,
            "text": "Introduction text on page one.",
            "section_spans": [
                {"section_name": "introduction", "text": "Introduction text on page one."}
            ],
        },
        {
            "page_number": 2,
            "text": "Methods text on page two.",
            "section_spans": [{"section_name": "methods", "text": "Methods text on page two."}],
        },
    ]
    chunks = chunk_pdf_pages(pages, chunk_size=500, overlap=50)
    assert len(chunks) == 2
    assert chunks[0]["page_number"] == 1
    assert chunks[0]["section_name"] == "Introduction"
    assert chunks[1]["page_number"] == 2
    assert chunks[1]["section_name"] == "Methods"


def test_reciprocal_rank_fusion_combines_semantic_and_keyword():
    sem = [
        {"chunk_id": 10, "paper_id": 1, "chunk_index": 0, "content": "alpha", "similarity": 0.9},
        {"chunk_id": 20, "paper_id": 1, "chunk_index": 1, "content": "beta", "similarity": 0.8},
    ]
    kw = [
        {"chunk_id": 20, "paper_id": 1, "chunk_index": 1, "content": "beta", "keyword_score": 0.7},
        {"chunk_id": 30, "paper_id": 1, "chunk_index": 2, "content": "gamma", "keyword_score": 0.5},
    ]
    fused = reciprocal_rank_fusion(sem, kw, k=60, top_n=5)
    assert fused[0]["chunk_id"] == 20  # Appears in both lists -> highest RRF
    assert len(fused) == 3


@pytest.mark.asyncio
async def test_cross_encoder_rerank_scores_and_truncates(monkeypatch):
    monkeypatch.setattr("app.services.retrieval_service._get_cross_encoder", lambda: False)
    candidates = [
        {"chunk_id": 1, "content": "Unrelated weather forecast text.", "rrf_score": 0.03},
        {
            "chunk_id": 2,
            "content": "Reciprocal Rank Fusion combines keyword and vector search.",
            "rrf_score": 0.02,
        },
    ]
    reranked = await cross_encoder_rerank(
        "Reciprocal Rank Fusion keyword vector", candidates, top_k=1
    )
    assert len(reranked) == 1
    assert reranked[0]["chunk_id"] == 2
    assert "rerank_score" in reranked[0]


def test_bounded_history_condenses_older_turns():
    history = [
        {"role": "user" if i % 2 == 0 else "assistant", "content": f"Turn {i}"} for i in range(10)
    ]
    bounded = _build_bounded_history(history, max_recent_turns=4)
    assert "EARLIER CONTEXT SUMMARY:" in bounded
    assert "RECENT TURNS:" in bounded
    assert "Turn 9" in bounded


def test_evaluation_metrics():
    retrieved = ["c2", "c1", "c3"]
    relevant = {"c1", "c4"}
    assert context_precision_at_k(retrieved, relevant, k=3) == pytest.approx(0.3333, abs=1e-3)
    assert context_recall_at_k(retrieved, relevant, k=3) == 0.5
    assert mean_reciprocal_rank(retrieved, relevant) == 0.5
    assert 0.0 < ndcg_at_k(retrieved, relevant, k=3) < 1.0
    assert (
        compute_faithfulness(
            "RRF combines keyword search", ["RRF combines keyword and vector search"]
        )
        == 1.0
    )
    assert compute_citation_correctness([{"chunk_index": 0}], {0, 1}) == 1.0


def test_evaluation_results_endpoint():
    client = TestClient(app)
    res = client.get("/api/v1/evaluation/results")
    assert res.status_code == 200
    data = res.json()
    assert "modes" in data
    assert "hybrid_rerank" in data["modes"]


def test_paper_upload_rejects_non_pdf(monkeypatch):
    from app.api.deps import get_current_user
    from app.db.session import get_db
    from app.models.user import User

    fake_user = User(id=1, email="test@doculens.ai", hashed_password="x")
    app.dependency_overrides[get_current_user] = lambda: fake_user
    app.dependency_overrides[get_db] = lambda: AsyncMock()

    try:
        client = TestClient(app)
        res = client.post(
            "/api/v1/papers/upload",
            files={"file": ("notes.txt", b"not a pdf", "text/plain")},
        )
        assert res.status_code == 400
    finally:
        app.dependency_overrides.clear()


def test_deterministic_checkers_tool_calls_and_regression(tmp_path):
    import json
    from app.evaluation.evaluators import (
        check_regression,
        compute_rubric_score,
        evaluate_tool_calls,
        run_deterministic_checks,
        save_human_calibration_rating,
    )

    retrieved = [{"paper_id": 1, "chunk_index": 0, "content": "Hybrid RRF improves recall."}]
    citations = [{"paper_id": 1, "chunk_index": 0, "section_name": "Results", "snippet": "..."}]
    det = run_deterministic_checks(
        answer="Hybrid RRF improves recall significantly [1]. The formula is $1/(k+r)$.",
        retrieved=retrieved,
        citations=citations,
        expected_answer="Hybrid RRF improves recall.",
    )
    assert det["pass_rate"] == 1.0
    assert det["checks"]["balanced_latex"] is True

    tc = evaluate_tool_calls()
    assert tc["overall_tool_accuracy"] == 1.0

    rubric = compute_rubric_score(4.5, 5.0, 5.0, 1.0)
    assert 0.9 <= rubric <= 1.0

    baseline_file = tmp_path / "baseline.json"
    baseline_file.write_text(
        json.dumps({"evaluated_at": "2026-01-01", "modes": {"hybrid_rerank": {"metrics": {"ndcg": 1.0}}}}),
        encoding="utf-8",
    )
    reg_fail = check_regression(
        {"hybrid_rerank": {"metrics": {"ndcg": 0.85}}},
        baseline_path=baseline_file,
        max_drop=0.05,
    )
    assert reg_fail["status"] == "regression_detected"
    assert reg_fail["regressions"][0]["metric"] == "ndcg"

    cal_file = tmp_path / "calibration.json"
    cal = save_human_calibration_rating("q1", "hybrid_rerank", 5, 4.0, "Accurate", cal_file)
    assert cal["total_ratings"] == 1
    assert cal["within_one_agreement"] == 1.0
    assert cal["mean_absolute_error"] == 1.0
