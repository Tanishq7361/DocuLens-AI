"""Pydantic schemas for structured LLM agent outputs."""

from typing import List, Optional

from pydantic import BaseModel, Field


class QueryExpansionOutput(BaseModel):
    """Structured output schema for Agent 01 Query Expansion."""

    is_valid_academic_topic: bool = Field(
        default=True,
        description="Whether the user prompt is a legitimate academic, scientific, or scholarly research inquiry.",
    )
    safety_violation_reason: Optional[str] = Field(
        default=None,
        description="Reason if the topic is rejected (e.g., off-topic, casual conversation, dangerous, prompt manipulation).",
    )
    target_domains: List[str] = Field(
        default_factory=list, description="Academic domain classifications (e.g. cs.AI, q-bio)"
    )
    search_queries: List[str] = Field(
        default_factory=list, description="3-5 deconstructed sub-queries for arXiv and Scholar"
    )


class PaperScreeningItem(BaseModel):
    """Single paper screening evaluation."""

    paper_id_or_title: str
    relevance_score: float = Field(
        ..., ge=0.0, le=1.0, description="Relevance score from 0.0 to 1.0"
    )
    reason: str = Field(..., description="Justification for inclusion or exclusion")
    accepted: bool = Field(..., description="True if relevance_score >= 0.6")


class ScreeningOutput(BaseModel):
    """Structured output schema for Agent 03 Screening."""

    decisions: List[PaperScreeningItem] = Field(default_factory=list)


class MethodologyItem(BaseModel):
    """Single methodology comparison entry across analyzed papers."""

    method_name: str = Field(..., description="Methodology, algorithm, or architecture category")
    papers_used: List[str] = Field(
        default_factory=list, description="Titles or IDs of papers using this method"
    )
    strengths: List[str] = Field(
        default_factory=list, description="Observed advantages or benchmark strengths"
    )
    limitations: List[str] = Field(
        default_factory=list, description="Known bottlenecks, overhead, or constraints"
    )


class GapAnalysisOutput(BaseModel):
    """Structured output schema for Agent 07 Gap Analysis."""

    methodology_matrix: List[MethodologyItem] = Field(
        default_factory=list, description="Comparative methodology breakdown across analyzed papers"
    )
    research_gaps: List[str] = Field(
        default_factory=list, description="3-5 identified unaddressed challenges or research voids"
    )


class VerifiedCitationItem(BaseModel):
    """Single citation verification result checking for hallucination."""

    claim: str = Field(..., description="Specific factual claim or assertion made in the review")
    paper_id_or_title: str = Field(..., description="Cited paper identifier or paper title")
    matched_passage: str = Field(
        default="", description="Exact or near-match text snippet from paper chunk"
    )
    is_supported: bool = Field(
        ..., description="True if supported by the paper text; False if hallucinated"
    )
    confidence: float = Field(
        default=1.0, ge=0.0, le=1.0, description="Confidence score of verification"
    )


class CitationVerificationOutput(BaseModel):
    """Structured output schema for Agent 08 Citation Verification."""

    verified_citations: List[VerifiedCitationItem] = Field(default_factory=list)
    has_hallucinations: bool = Field(
        default=False, description="True if any unverified claims exist"
    )
    verification_summary: str = Field(
        default="", description="High-level evaluation of factual accuracy"
    )


class ThematicClusterItem(BaseModel):
    """Single thematic discussion section synthesizing multiple papers."""

    theme: str = Field(
        ..., description="Theme or topic title (e.g. 'Efficiency & Quantization Techniques')"
    )
    summary: str = Field(
        ..., description="In-depth analytical synthesis of papers under this theme"
    )
    citations: List[str] = Field(
        default_factory=list, description="Paper titles or citation keys referenced"
    )


class ReferenceItem(BaseModel):
    """Curated reference citation in synthesis report."""

    title: str = Field(..., description="Title of the cited research paper")
    citation_key: str = Field(
        default="",
        description="Author-year or identifier citation key without outer brackets (e.g. 'Chase et al., 2024' or 'Vaswani et al., 2017')",
    )
    summary: str = Field(
        default="", description="Brief relevance or key contribution to this review"
    )
    authors: List[str] = Field(default_factory=list, description="List of paper authors")
    year: Optional[int] = Field(default=None, description="Publication year")
    url: str = Field(default="", description="Canonical paper URL (arXiv or DOI)")
    matched_passage: str = Field(
        default="",
        description="Verified verbatim quote or passage from the paper proving grounded claims",
    )


class SynthesizedReviewOutput(BaseModel):
    """Structured output schema for Agent 09 Synthesis Report."""

    title: str = Field(..., description="Formal academic title of the literature review")
    executive_summary: str = Field(..., description="Comprehensive high-level summary of findings")
    thematic_clusters: List[ThematicClusterItem] = Field(default_factory=list)
    methodology_matrix: List[MethodologyItem] = Field(default_factory=list)
    research_gaps: List[str] = Field(default_factory=list)
    conclusion: str = Field(
        default="", description="Concluding synthesis remarks and future directions"
    )
    references: List[ReferenceItem] = Field(
        default_factory=list, description="Curated reference bibliography"
    )


class ImportantPointItem(BaseModel):
    """Key takeaway from a PDF paired with a clear explanation."""

    point: str = Field(..., description="Concise headline or key point from the document")
    explanation: str = Field(
        ..., description="Clear, detailed explanation of this point and why it matters"
    )
    section: str = Field(default="", description="Source section or page reference if known")


class PaperStructuredInsights(BaseModel):
    """Structured insights extracted from an uploaded PDF or academic paper."""

    title: str = Field(default="Untitled Paper", description="Document or paper title")
    executive_summary: str = Field(
        default="",
        description="Clear 2-4 sentence overview of the entire document",
    )
    important_points: List[ImportantPointItem] = Field(
        default_factory=list,
        description="5 to 8 most important points from the PDF with detailed explanations",
    )
    research_objectives: List[str] = Field(
        default_factory=list, description="Core research objectives and hypotheses"
    )
    methodology: str = Field(
        default="", description="Summary of proposed methodology, model, or framework"
    )
    dataset_info: List[str] = Field(
        default_factory=list, description="Datasets, benchmarks, or corpora used"
    )
    experimental_setup: str = Field(
        default="", description="Experimental configuration, baselines, and evaluation metrics"
    )
    key_findings: List[str] = Field(
        default_factory=list, description="Primary empirical or theoretical findings"
    )
    limitations: List[str] = Field(
        default_factory=list, description="Stated or observed limitations and constraints"
    )
    future_directions: List[str] = Field(
        default_factory=list, description="Suggested future research directions"
    )
    keywords: List[str] = Field(
        default_factory=list, description="Technical keywords and domain terms"
    )


def validate_structured_insights(
    raw: object, fallback_title: str = "Untitled Paper"
) -> PaperStructuredInsights:
    """Validate and coerce potentially malformed or partial LLM output into PaperStructuredInsights."""
    import json as _json

    if isinstance(raw, PaperStructuredInsights):
        return raw

    data: dict = {}
    if isinstance(raw, str):
        cleaned = raw.strip()
        if cleaned.startswith("```json"):
            cleaned = cleaned[7:]
        elif cleaned.startswith("```"):
            cleaned = cleaned[3:]
        if cleaned.endswith("```"):
            cleaned = cleaned[:-3]
        try:
            parsed = _json.loads(cleaned.strip())
            if isinstance(parsed, dict):
                data = parsed
        except Exception:
            data = {}
    elif isinstance(raw, dict):
        data = dict(raw)

    def _as_str(val: object, default: str = "") -> str:
        if val is None:
            return default
        if isinstance(val, list):
            return "; ".join(str(x).strip() for x in val if x)
        return str(val).strip() or default

    def _as_str_list(val: object) -> List[str]:
        if isinstance(val, list):
            return [str(x).strip() for x in val if x is not None and str(x).strip()]
        if isinstance(val, str) and val.strip():
            return [s.strip() for s in val.split(";") if s.strip()]
        return []

    def _as_important_points(val: object) -> List[ImportantPointItem]:
        if not isinstance(val, list):
            return []
        items: List[ImportantPointItem] = []
        for entry in val:
            if isinstance(entry, ImportantPointItem):
                items.append(entry)
            elif isinstance(entry, dict):
                pt = _as_str(entry.get("point"))
                exp = _as_str(entry.get("explanation"))
                sec = _as_str(entry.get("section"))
                if pt or exp:
                    items.append(
                        ImportantPointItem(
                            point=pt or "Key Point",
                            explanation=exp or pt,
                            section=sec,
                        )
                    )
            elif isinstance(entry, str) and entry.strip():
                items.append(ImportantPointItem(point=entry.strip(), explanation=entry.strip()))
        return items

    return PaperStructuredInsights(
        title=_as_str(data.get("title"), fallback_title),
        executive_summary=_as_str(data.get("executive_summary")),
        important_points=_as_important_points(data.get("important_points")),
        research_objectives=_as_str_list(data.get("research_objectives")),
        methodology=_as_str(data.get("methodology")),
        dataset_info=_as_str_list(data.get("dataset_info")),
        experimental_setup=_as_str(data.get("experimental_setup")),
        key_findings=_as_str_list(data.get("key_findings")),
        limitations=_as_str_list(data.get("limitations")),
        future_directions=_as_str_list(data.get("future_directions")),
        keywords=_as_str_list(data.get("keywords")),
    )
