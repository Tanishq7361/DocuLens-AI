"""Retrieval and Answer Reliability Metrics for RAG Evaluation."""

import math
import re
from typing import Any, Iterable

_STOPWORDS = {
    "a",
    "an",
    "and",
    "are",
    "as",
    "at",
    "be",
    "by",
    "for",
    "from",
    "has",
    "how",
    "in",
    "is",
    "it",
    "of",
    "on",
    "or",
    "that",
    "the",
    "to",
    "was",
    "what",
    "when",
    "where",
    "which",
    "who",
    "why",
    "with",
}


def _tokenize(text: str) -> list[str]:
    return [t for t in re.findall(r"[a-z0-9]{2,}", text.lower()) if t not in _STOPWORDS]


def context_precision_at_k(retrieved_ids: list[str], relevant_ids: set[str], k: int = 5) -> float:
    """Fraction of top-k retrieved passages that are relevant."""
    top = retrieved_ids[:k]
    if not top:
        return 0.0
    hits = sum(1 for cid in top if cid in relevant_ids)
    return round(hits / len(top), 4)


def context_recall_at_k(retrieved_ids: list[str], relevant_ids: set[str], k: int = 5) -> float:
    """Fraction of ground-truth relevant passages retrieved in top-k."""
    if not relevant_ids:
        return 0.0
    top = set(retrieved_ids[:k])
    hits = len(top.intersection(relevant_ids))
    return round(hits / len(relevant_ids), 4)


def mean_reciprocal_rank(retrieved_ids: list[str], relevant_ids: set[str]) -> float:
    """Reciprocal rank of the first relevant passage."""
    for rank, cid in enumerate(retrieved_ids, start=1):
        if cid in relevant_ids:
            return round(1.0 / rank, 4)
    return 0.0


def ndcg_at_k(retrieved_ids: list[str], relevant_ids: set[str], k: int = 5) -> float:
    """Normalized Discounted Cumulative Gain at K with binary relevance."""
    top = retrieved_ids[:k]
    dcg = sum(
        1.0 / math.log2(rank + 1) for rank, cid in enumerate(top, start=1) if cid in relevant_ids
    )
    ideal_hits = min(len(relevant_ids), k)
    idcg = sum(1.0 / math.log2(rank + 1) for rank in range(1, ideal_hits + 1))
    if idcg == 0.0:
        return 0.0
    return round(dcg / idcg, 4)


def compute_faithfulness(answer: str, context_texts: Iterable[str]) -> float:
    """Estimate grounding/faithfulness of answer tokens against retrieved context."""
    ans_tokens = set(_tokenize(answer))
    if not ans_tokens:
        return 0.0
    ctx_tokens = set()
    for ctx in context_texts:
        ctx_tokens.update(_tokenize(ctx))
    if not ctx_tokens:
        return 0.0
    supported = len(ans_tokens.intersection(ctx_tokens))
    return round(supported / len(ans_tokens), 4)


def compute_answer_relevancy(question: str, answer: str, expected_answer: str = "") -> float:
    """Estimate answer relevancy against the question and reference answer."""
    q_tokens = set(_tokenize(question))
    a_tokens = set(_tokenize(answer))
    if not a_tokens:
        return 0.0
    q_overlap = len(q_tokens.intersection(a_tokens)) / max(1, len(q_tokens))
    if expected_answer:
        e_tokens = set(_tokenize(expected_answer))
        e_overlap = len(e_tokens.intersection(a_tokens)) / max(1, len(e_tokens))
        return round(0.4 * q_overlap + 0.6 * e_overlap, 4)
    return round(q_overlap, 4)


def compute_citation_correctness(
    citations: list[dict[str, Any]],
    retrieved_chunk_ids: set[Any],
) -> float:
    """Verify that every returned citation maps to an actually retrieved chunk."""
    if not citations:
        return 0.0
    valid = sum(
        1
        for c in citations
        if c.get("chunk_index") in retrieved_chunk_ids or c.get("paper_id") in retrieved_chunk_ids
    )
    return round(valid / len(citations), 4)
