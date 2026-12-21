"""Pydantic schemas for RAG Literature Review Chat endpoint."""

from typing import List, Literal, Optional

from pydantic import BaseModel, Field


class ChatMessage(BaseModel):
    """Single chat turn in conversation history."""

    role: Literal["user", "assistant"]
    content: str = Field(..., min_length=1)


class CitationSource(BaseModel):
    """Source paper chunk citation retrieved via hybrid RAG."""

    paper_id: int
    title: Optional[str] = None
    section_name: str
    page_number: Optional[int] = None
    chunk_index: int
    snippet: str


class ChatRequest(BaseModel):
    """Incoming user chat query."""

    question: str = Field(..., min_length=1, description="User question about the review")
    history: List[ChatMessage] = Field(
        default_factory=list, description="Previous conversation turns"
    )
    paper_ids: Optional[List[int]] = Field(
        default=None, description="Optional list of paper IDs to scope retrieval"
    )


class ChatResponse(BaseModel):
    """RAG chat answer generated from paper contexts."""

    answer: str
    citations: List[CitationSource] = Field(default_factory=list)
    cached: bool = False
    latency_ms: Optional[float] = None
