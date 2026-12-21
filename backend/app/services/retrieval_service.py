"""Modular Hybrid RAG Retrieval Service: Semantic, Keyword (FTS), RRF, and Cross-Encoder Reranking."""

import asyncio
import logging
import re
from typing import Any, Literal, Optional

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.chunk import PaperChunk
from app.models.paper import Paper
from app.services.vector_service import generate_embedding

logger = logging.getLogger(__name__)

RetrievalMode = Literal["vector", "keyword", "hybrid", "hybrid_rerank"]

_CROSS_ENCODER = None


def _get_cross_encoder():
    """Lazy-load CrossEncoder reranker model."""
    global _CROSS_ENCODER
    if _CROSS_ENCODER is None:
        try:
            from sentence_transformers import CrossEncoder

            _CROSS_ENCODER = CrossEncoder("cross-encoder/ms-marco-MiniLM-L-6-v2")
            logger.info("Loaded CrossEncoder reranker: cross-encoder/ms-marco-MiniLM-L-6-v2")
        except Exception as err:
            logger.warning("Could not load CrossEncoder model (%s); using lexical fallback.", err)
            _CROSS_ENCODER = False
    return _CROSS_ENCODER


def _apply_scope_filters(
    stmt: Any,
    review_id: Optional[int] = None,
    paper_id: Optional[int] = None,
    paper_ids: Optional[list[int]] = None,
    user_id: Optional[int] = None,
) -> Any:
    """Apply paper/review/user filters consistently across retrieval queries."""
    stmt = stmt.join(Paper, PaperChunk.paper_id == Paper.id)
    if review_id is not None:
        stmt = stmt.where(Paper.review_id == review_id)
    if paper_id is not None:
        stmt = stmt.where(PaperChunk.paper_id == paper_id)
    if paper_ids:
        stmt = stmt.where(PaperChunk.paper_id.in_(paper_ids))
    if user_id is not None:
        stmt = stmt.where(Paper.user_id == user_id)
    return stmt


def _format_chunk_row(
    chunk_obj: PaperChunk,
    paper_title: Optional[str] = None,
    semantic_score: Optional[float] = None,
    keyword_score: Optional[float] = None,
) -> dict[str, Any]:
    """Normalize retrieved chunk dictionary with metadata."""
    return {
        "chunk_id": chunk_obj.id,
        "paper_id": chunk_obj.paper_id,
        "paper_title": paper_title or f"Paper #{chunk_obj.paper_id}",
        "section_name": chunk_obj.section_name,
        "page_number": getattr(chunk_obj, "page_number", None),
        "chunk_index": chunk_obj.chunk_index,
        "content": chunk_obj.content,
        "similarity": round(semantic_score, 4) if semantic_score is not None else 0.0,
        "keyword_score": round(keyword_score, 4) if keyword_score is not None else 0.0,
    }


async def semantic_search(
    db: AsyncSession,
    query_text: str,
    review_id: Optional[int] = None,
    paper_id: Optional[int] = None,
    paper_ids: Optional[list[int]] = None,
    user_id: Optional[int] = None,
    top_k: int = 15,
) -> list[dict[str, Any]]:
    """Retrieve candidate passages using pgvector cosine similarity."""
    if not query_text or not query_text.strip():
        return []

    query_vector = await generate_embedding(query_text)
    distance_expr = PaperChunk.embedding.cosine_distance(query_vector).label("distance")

    stmt = select(PaperChunk, Paper.title, distance_expr)
    stmt = _apply_scope_filters(stmt, review_id, paper_id, paper_ids, user_id)
    stmt = stmt.order_by("distance").limit(top_k)

    result = await db.execute(stmt)
    matches: list[dict[str, Any]] = []
    for chunk_obj, paper_title, distance in result.all():
        sim = max(0.0, 1.0 - float(distance))
        matches.append(_format_chunk_row(chunk_obj, paper_title=paper_title, semantic_score=sim))
    return matches


def _lexical_score(query_text: str, content: str) -> float:
    """Deterministic term-frequency overlap score for fallback keyword ranking."""
    q_tokens = set(re.findall(r"[a-z0-9]{2,}", query_text.lower()))
    if not q_tokens:
        return 0.0
    c_tokens = re.findall(r"[a-z0-9]{2,}", content.lower())
    if not c_tokens:
        return 0.0
    hits = sum(1 for t in c_tokens if t in q_tokens)
    unique_hits = len(q_tokens.intersection(c_tokens))
    return (unique_hits / len(q_tokens)) + (hits / (len(c_tokens) + 10.0))


async def keyword_search(
    db: AsyncSession,
    query_text: str,
    review_id: Optional[int] = None,
    paper_id: Optional[int] = None,
    paper_ids: Optional[list[int]] = None,
    user_id: Optional[int] = None,
    top_k: int = 15,
) -> list[dict[str, Any]]:
    """Retrieve candidate passages using PostgreSQL full-text search (tsvector/ts_rank_cd)."""
    if not query_text or not query_text.strip():
        return []

    dialect_name = getattr(getattr(db, "bind", None), "dialect", None)
    dialect = getattr(dialect_name, "name", "postgresql")

    if dialect == "postgresql":
        try:
            ts_vec = func.to_tsvector("english", PaperChunk.content)
            ts_query = func.plainto_tsquery("english", query_text)
            rank_expr = func.ts_rank_cd(ts_vec, ts_query).label("rank")

            stmt = select(PaperChunk, Paper.title, rank_expr)
            stmt = _apply_scope_filters(stmt, review_id, paper_id, paper_ids, user_id)
            stmt = stmt.where(ts_vec.op("@@")(ts_query)).order_by(rank_expr.desc()).limit(top_k)

            result = await db.execute(stmt)
            return [
                _format_chunk_row(chunk_obj, paper_title=paper_title, keyword_score=float(rank))
                for chunk_obj, paper_title, rank in result.all()
            ]
        except Exception as exc:
            logger.warning("PostgreSQL FTS query failed (%s); falling back to lexical scan.", exc)

    # Portable fallback (e.g., SQLite in unit tests)
    stmt = select(PaperChunk, Paper.title)
    stmt = _apply_scope_filters(stmt, review_id, paper_id, paper_ids, user_id)
    result = await db.execute(stmt)
    scored: list[tuple[float, PaperChunk, Optional[str]]] = []
    for chunk_obj, paper_title in result.all():
        score = _lexical_score(query_text, chunk_obj.content)
        if score > 0:
            scored.append((score, chunk_obj, paper_title))
    scored.sort(key=lambda item: item[0], reverse=True)
    return [
        _format_chunk_row(chunk_obj, paper_title=paper_title, keyword_score=score)
        for score, chunk_obj, paper_title in scored[:top_k]
    ]


def reciprocal_rank_fusion(
    semantic_results: list[dict[str, Any]],
    keyword_results: list[dict[str, Any]],
    k: int = 60,
    top_n: int = 20,
) -> list[dict[str, Any]]:
    """Combine semantic and keyword rankings using Reciprocal Rank Fusion (RRF)."""
    fused: dict[tuple[Any, ...], dict[str, Any]] = {}

    def _chunk_key(item: dict[str, Any]) -> tuple[Any, ...]:
        if item.get("chunk_id") is not None:
            return ("id", item["chunk_id"])
        return ("pos", item.get("paper_id"), item.get("chunk_index"), item.get("content", "")[:64])

    for rank, item in enumerate(semantic_results, start=1):
        key = _chunk_key(item)
        entry = fused.setdefault(key, dict(item))
        entry["similarity"] = item.get("similarity", 0.0)
        entry["rrf_score"] = entry.get("rrf_score", 0.0) + (1.0 / (k + rank))

    for rank, item in enumerate(keyword_results, start=1):
        key = _chunk_key(item)
        entry = fused.setdefault(key, dict(item))
        entry["keyword_score"] = item.get("keyword_score", 0.0)
        entry["rrf_score"] = entry.get("rrf_score", 0.0) + (1.0 / (k + rank))

    ranked = sorted(fused.values(), key=lambda x: x.get("rrf_score", 0.0), reverse=True)
    for item in ranked:
        item["rrf_score"] = round(float(item.get("rrf_score", 0.0)), 6)
    return ranked[:top_n]


async def cross_encoder_rerank(
    query_text: str,
    candidates: list[dict[str, Any]],
    top_k: int = 5,
) -> list[dict[str, Any]]:
    """Rerank candidate passages against query_text using a Cross-Encoder model."""
    if not candidates:
        return []

    model = _get_cross_encoder()
    reranked = [dict(c) for c in candidates]

    if model:
        try:
            pairs = [(query_text, c["content"]) for c in reranked]
            scores = await asyncio.to_thread(model.predict, pairs)
            for c, score in zip(reranked, scores, strict=True):
                c["rerank_score"] = round(float(score), 6)
            reranked.sort(key=lambda x: x["rerank_score"], reverse=True)
            return reranked[:top_k]
        except Exception as exc:
            logger.warning("CrossEncoder prediction failed (%s); using RRF/lexical fallback.", exc)

    for c in reranked:
        lex = _lexical_score(query_text, c.get("content", ""))
        base = float(c.get("rrf_score") or c.get("similarity") or 0.0)
        c["rerank_score"] = round(base + 0.25 * lex, 6)
    reranked.sort(key=lambda x: x["rerank_score"], reverse=True)
    return reranked[:top_k]


async def hybrid_retrieve(
    db: AsyncSession,
    query_text: str,
    review_id: Optional[int] = None,
    paper_id: Optional[int] = None,
    paper_ids: Optional[list[int]] = None,
    user_id: Optional[int] = None,
    mode: RetrievalMode = "hybrid_rerank",
    candidate_k: int = 15,
    top_k: int = 5,
    rrf_k: int = 60,
) -> list[dict[str, Any]]:
    """Execute configurable retrieval stage(s): vector, keyword, hybrid (RRF), or hybrid_rerank."""
    if mode == "vector":
        return await semantic_search(
            db,
            query_text,
            review_id=review_id,
            paper_id=paper_id,
            paper_ids=paper_ids,
            user_id=user_id,
            top_k=top_k,
        )

    if mode == "keyword":
        return await keyword_search(
            db,
            query_text,
            review_id=review_id,
            paper_id=paper_id,
            paper_ids=paper_ids,
            user_id=user_id,
            top_k=top_k,
        )

    # Run sequentially on the shared AsyncSession to avoid asyncpg concurrent-operation errors
    sem_results = await semantic_search(
        db,
        query_text,
        review_id=review_id,
        paper_id=paper_id,
        paper_ids=paper_ids,
        user_id=user_id,
        top_k=candidate_k,
    )
    kw_results = await keyword_search(
        db,
        query_text,
        review_id=review_id,
        paper_id=paper_id,
        paper_ids=paper_ids,
        user_id=user_id,
        top_k=candidate_k,
    )

    fused = reciprocal_rank_fusion(sem_results, kw_results, k=rrf_k, top_n=max(candidate_k, top_k))
    if mode == "hybrid":
        return fused[:top_k]

    return await cross_encoder_rerank(query_text, fused, top_k=top_k)
