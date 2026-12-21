"""Information Extraction Agent Node & Service.

Extracts structured academic insights (title, research objectives, methodology,
dataset info, experimental setup, key findings, limitations, future directions,
and keywords) validated with Pydantic PaperStructuredInsights.
"""

import asyncio
import logging
from typing import Any, Dict, List

from google import genai

from app.agents.state import AgentState
from app.core.config import settings
from app.schemas.agent_outputs import (
    PaperStructuredInsights,
    validate_structured_insights,
)
from app.services.groq_service import call_groq_structured

logger = logging.getLogger(__name__)

EXTRACTION_SYSTEM_PROMPT = """You are an Expert Document & Academic Research Analyst.
Extract structured, factual insights and clear point-by-point explanations from the provided PDF text.

Rules:
1. Extract only information explicitly present in the provided text; never fabricate facts, metrics, or datasets.
2. Return valid JSON matching the PaperStructuredInsights schema:
   - title: Document or paper title
   - executive_summary: Clear 2-4 sentence overview of what the PDF covers and its main purpose
   - important_points: List of 5-8 of the most important points from the PDF. Each item must have:
     * point: Concise takeaway headline
     * explanation: Clear 2-3 sentence explanation of the point, its details, and why it matters
     * section: Section name or page reference if known (else "")
   - research_objectives: List of core research goals/hypotheses (if academic paper; else [])
   - methodology: Concise summary of proposed architecture, algorithm, or method (if applicable; else "")
   - dataset_info: List of datasets or benchmarks evaluated (if applicable; else [])
   - experimental_setup: Summary of experimental setup, baselines, and metrics (if applicable; else "")
   - key_findings: List of main quantitative or qualitative findings
   - limitations: List of limitations or threats to validity (if applicable; else [])
   - future_directions: List of proposed future directions (if applicable; else [])
   - keywords: List of 3-8 key technical or domain terms
3. Works for both academic research papers and general technical/professional PDFs: always populate executive_summary, important_points, and keywords.
4. Mathematical Formulas (MANDATORY): Always format mathematical equations, variables, and functions in valid LaTeX (`$...$` inline, `$$...$$` display) — e.g., `$f(x) = x(\sqrt{x+1} - \sqrt{x})$` instead of plain text `sqrt(x+1)`. Properly escape backslashes in JSON.
"""


def _build_paper_prompt(
    title: str,
    sections: Dict[str, Any],
    abstract: str = "",
    full_text: str = "",
) -> str:
    """Construct bounded prompt text from paper sections."""
    parts = [f"Title: {title or 'Untitled Paper'}"]
    if abstract:
        parts.append(f"Abstract:\n{abstract[:2000]}")
    has_structured_sections = False
    for sec_key in (
        "introduction",
        "methods",
        "methodology",
        "results",
        "discussion",
        "limitations",
        "future_work",
        "conclusion",
    ):
        val = sections.get(sec_key)
        if val and isinstance(val, str) and val.strip():
            has_structured_sections = True
            parts.append(f"{sec_key.replace('_', ' ').title()}:\n{val[:2500]}")
    if (not has_structured_sections or len(parts) <= 2) and full_text:
        parts.append(f"Full Text Excerpt:\n{full_text[:10000]}")
    return "\n\n".join(parts)


async def extract_paper_insights(
    title: str,
    sections: Dict[str, Any] | None = None,
    abstract: str = "",
    full_text: str = "",
) -> PaperStructuredInsights:
    """Extract and validate PaperStructuredInsights for a single paper."""
    safe_title = (title or "Untitled Paper").strip()
    safe_sections = sections if isinstance(sections, dict) else {}
    user_prompt = _build_paper_prompt(safe_title, safe_sections, abstract, full_text)

    gemini_key = getattr(settings, "GEMINI_API_KEY", "")
    groq_key = getattr(settings, "GROQ_API_KEY", "")

    if not gemini_key and not groq_key:
        logger.warning("No LLM API keys configured; returning baseline validated insights.")
        return validate_structured_insights({"title": safe_title}, fallback_title=safe_title)

    # 1. Try Gemini structured output cascade
    if gemini_key:
        try:
            client = genai.Client(
                api_key=gemini_key,
                http_options={"api_version": "v1beta"},
            )
            for model_name in settings.gemini_model_candidates:
                try:
                    response = await client.aio.models.generate_content(
                        model=model_name,
                        contents=[EXTRACTION_SYSTEM_PROMPT, user_prompt],
                        config={
                            "response_mime_type": "application/json",
                            "response_schema": PaperStructuredInsights,
                        },
                    )
                    if response.text:
                        return validate_structured_insights(
                            response.text, fallback_title=safe_title
                        )
                except Exception as exc:
                    logger.warning(
                        "Gemini extraction failed on %s for '%s': %s",
                        model_name,
                        safe_title[:40],
                        exc,
                    )
        except Exception as exc:
            logger.warning("Gemini client init failed during extraction: %s", exc)

    # 2. Try Groq structured output fallback
    if groq_key:
        try:
            result = await call_groq_structured(
                system_prompt=EXTRACTION_SYSTEM_PROMPT,
                user_prompt=user_prompt,
                response_schema=PaperStructuredInsights,
            )
            return validate_structured_insights(result, fallback_title=safe_title)
        except Exception as exc:
            logger.warning("Groq extraction failed for '%s': %s", safe_title[:40], exc)

    return validate_structured_insights({"title": safe_title}, fallback_title=safe_title)


async def information_extraction_node(state: AgentState) -> Dict[str, Any]:
    """LangGraph node extracting structured Pydantic insights for each approved paper."""
    approved_papers: List[Dict[str, Any]] = state.get("approved_papers") or []
    extracted_pdf_contents: Dict[str, Any] = state.get("extracted_pdf_contents") or {}

    if not approved_papers and not extracted_pdf_contents:
        return {
            "extracted_insights": {},
            "current_step": "information_extraction_completed",
        }

    async def _process_paper(paper: Dict[str, Any]) -> tuple[str, Dict[str, Any]]:
        title = str(paper.get("title") or "Untitled Paper").strip()
        key = str(
            paper.get("arxiv_id") or paper.get("doi") or paper.get("pubmed_id") or title
        ).strip()
        content = extracted_pdf_contents.get(key) or extracted_pdf_contents.get(title) or {}
        sections = content.get("sections") if isinstance(content, dict) else {}
        if not sections and isinstance(content, dict):
            sections = content
        abstract = str(paper.get("abstract") or content.get("abstract") or "")
        full_text = str(content.get("full_text") or "") if isinstance(content, dict) else ""

        insights = await extract_paper_insights(
            title=title,
            sections=sections,
            abstract=abstract,
            full_text=full_text,
        )
        return key, insights.model_dump()

    results = await asyncio.gather(*[_process_paper(p) for p in approved_papers])
    extracted_insights = {k: v for k, v in results}

    return {
        "extracted_insights": extracted_insights,
        "current_step": "information_extraction_completed",
    }
