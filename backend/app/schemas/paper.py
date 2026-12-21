"""Pydantic schemas for Academic Paper data transfer objects."""

from typing import Any, Optional

from pydantic import BaseModel, Field

from app.schemas.agent_outputs import PaperStructuredInsights


class PaperResponse(BaseModel):
    """Schema for paper detail responses."""

    title: str
    authors: list[str]
    abstract: str
    arxiv_id: str | None = None
    relevance_score: float | None = None
    is_approved: bool = False


class PaperDetailResponse(BaseModel):
    """Full paper metadata and structured insights response."""

    id: int
    title: str
    authors: list[str] = Field(default_factory=list)
    abstract: Optional[str] = None
    published_year: Optional[int] = None
    arxiv_id: Optional[str] = None
    doi: Optional[str] = None
    source: Optional[str] = None
    page_count: Optional[int] = None
    chunk_count: int = 0
    review_id: Optional[int] = None
    sections: Optional[dict[str, Any]] = None
    structured_insights: Optional[PaperStructuredInsights] = None


class PaperListResponse(BaseModel):
    """List of papers in the user's library."""

    papers: list[PaperDetailResponse] = Field(default_factory=list)
    total: int = 0
