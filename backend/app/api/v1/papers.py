"""Paper Upload, Library, Structured Analysis, and Scoped QA API routes."""

import logging
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.nodes.information_extraction_node import extract_paper_insights
from app.api.deps import get_current_user
from app.db.session import get_db
from app.models.chunk import PaperChunk
from app.models.paper import Paper
from app.models.user import User
from app.schemas.agent_outputs import PaperStructuredInsights, validate_structured_insights
from app.schemas.chat import ChatRequest, ChatResponse, CitationSource
from app.schemas.paper import PaperDetailResponse, PaperListResponse
from app.services.chat_service import generate_rag_chat_response
from app.services.pdf_service import extract_pdf_with_pages
from app.services.redis_service import (
    delete_cached_query,
    get_cached_query,
    set_cached_query,
)
from app.services.retrieval_service import hybrid_retrieve
from app.services.vector_service import store_paper_chunks

logger = logging.getLogger(__name__)

router = APIRouter()

MAX_PDF_BYTES = 20 * 1024 * 1024  # 20 MB


def _to_paper_detail(paper: Paper, chunk_count: int = 0) -> PaperDetailResponse:
    """Map Paper ORM object to PaperDetailResponse."""
    insights = None
    if isinstance(paper.structured_insights, dict) and paper.structured_insights:
        insights = validate_structured_insights(
            paper.structured_insights, fallback_title=paper.title
        )
    authors = paper.authors if isinstance(paper.authors, list) else []
    sections = paper.sections if isinstance(paper.sections, dict) else None

    return PaperDetailResponse(
        id=paper.id,
        title=paper.title,
        authors=[str(a) for a in authors],
        abstract=paper.abstract,
        published_year=paper.published_year,
        arxiv_id=paper.arxiv_id,
        doi=paper.doi,
        source=paper.source,
        page_count=getattr(paper, "page_count", None),
        chunk_count=chunk_count,
        review_id=paper.review_id,
        sections=sections,
        structured_insights=insights,
    )


def _check_paper_access(paper: Paper, current_user: User) -> None:
    """Verify the authenticated user owns the paper (IDOR protection)."""
    if paper.user_id is not None and paper.user_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to access this paper.",
        )


@router.post(
    "/upload",
    response_model=PaperDetailResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Upload an academic PDF, extract page-aware chunks, embed, and analyze",
)
async def upload_paper_pdf(
    file: UploadFile = File(...),
    title: Optional[str] = Form(default=None),
    review_id: Optional[int] = Form(default=None),
    analyze: bool = Form(default=True),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Upload a PDF academic paper, extract text with page numbers, index into pgvector, and extract structured insights."""
    filename = (file.filename or "uploaded_paper.pdf").strip()
    if not filename.lower().endswith(".pdf"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only PDF files are supported.",
        )

    pdf_bytes = await file.read()
    if not pdf_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded PDF file is empty.",
        )
    if len(pdf_bytes) > MAX_PDF_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="PDF file exceeds the 20 MB size limit.",
        )
    if not pdf_bytes.lstrip().startswith(b"%PDF-"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid PDF file header.",
        )

    try:
        extracted = extract_pdf_with_pages(pdf_bytes)
    except Exception as exc:
        logger.warning("Failed to parse uploaded PDF '%s': %s", filename, exc)
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Could not parse text from the uploaded PDF.",
        ) from exc

    raw_text = extracted.get("raw_text", "")
    sections = extracted.get("sections", {})
    pages = extracted.get("pages", [])
    page_count = extracted.get("page_count", len(pages))

    if not raw_text.strip():
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="No extractable text found in the uploaded PDF.",
        )

    paper_title = (title or filename.rsplit(".", 1)[0].replace("_", " ").replace("-", " ")).strip()
    abstract_text = sections.get("abstract") or raw_text[:1000]

    insights_dict: Optional[dict] = None
    if analyze:
        insights = await extract_paper_insights(
            title=paper_title,
            sections=sections,
            abstract=abstract_text,
            full_text=raw_text,
        )
        insights_dict = insights.model_dump()
        if insights.title and insights.title != "Untitled Paper" and not title:
            paper_title = insights.title

    paper = Paper(
        title=paper_title,
        authors=[],
        abstract=abstract_text,
        source="upload",
        page_count=page_count,
        sections=sections,
        structured_insights=insights_dict,
        is_approved=True,
        user_id=current_user.id,
        review_id=review_id,
    )
    db.add(paper)
    await db.flush()

    chunks = await store_paper_chunks(
        db=db,
        paper_id=paper.id,
        full_text=raw_text,
        sections=sections,
        pages=pages,
        replace_existing=False,
    )
    await db.commit()
    await db.refresh(paper)
    await delete_cached_query(
        f"papers_list:{current_user.id}:all",
        *([] if review_id is None else [f"papers_list:{current_user.id}:{review_id}"]),
    )

    return _to_paper_detail(paper, chunk_count=len(chunks))


@router.get("/", response_model=PaperListResponse, summary="List user's uploaded & saved papers")
async def list_papers(
    review_id: Optional[int] = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """List papers belonging to the authenticated user (Redis-cached for 60s)."""
    cache_key = f"papers_list:{current_user.id}:{review_id if review_id is not None else 'all'}"
    cached = await get_cached_query(cache_key, as_json=True)
    if isinstance(cached, dict) and "papers" in cached and "total" in cached:
        return PaperListResponse(**cached)

    stmt = select(Paper).where(Paper.user_id == current_user.id)
    if review_id is not None:
        stmt = stmt.where(Paper.review_id == review_id)
    stmt = stmt.order_by(Paper.id.desc())

    result = await db.execute(stmt)
    papers = list(result.scalars().all())

    if not papers:
        empty_payload = {"papers": [], "total": 0}
        await set_cached_query(cache_key, empty_payload, expire_seconds=60)
        return PaperListResponse(**empty_payload)

    paper_ids = [p.id for p in papers]
    counts_stmt = (
        select(PaperChunk.paper_id, func.count(PaperChunk.id))
        .where(PaperChunk.paper_id.in_(paper_ids))
        .group_by(PaperChunk.paper_id)
    )
    counts_res = await db.execute(counts_stmt)
    counts_map = {pid: int(cnt) for pid, cnt in counts_res.all()}

    items = [_to_paper_detail(p, chunk_count=counts_map.get(p.id, 0)) for p in papers]
    response = PaperListResponse(papers=items, total=len(items))
    await set_cached_query(cache_key, response.model_dump(), expire_seconds=60)
    return response


@router.get(
    "/{paper_id}", response_model=PaperDetailResponse, summary="Get paper details and insights"
)
async def get_paper(
    paper_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Retrieve a single paper's metadata, sections, and structured insights."""
    result = await db.execute(select(Paper).where(Paper.id == paper_id))
    paper = result.scalar_one_or_none()
    if paper is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Paper not found.")
    _check_paper_access(paper, current_user)

    cnt_res = await db.execute(
        select(func.count(PaperChunk.id)).where(PaperChunk.paper_id == paper_id)
    )
    chunk_count = int(cnt_res.scalar() or 0)
    return _to_paper_detail(paper, chunk_count=chunk_count)


@router.post(
    "/{paper_id}/analyze",
    response_model=PaperStructuredInsights,
    summary="Extract or refresh Pydantic structured insights for a paper",
)
async def analyze_paper(
    paper_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Run Information Extraction Agent on a paper and persist PaperStructuredInsights."""
    result = await db.execute(select(Paper).where(Paper.id == paper_id))
    paper = result.scalar_one_or_none()
    if paper is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Paper not found.")
    _check_paper_access(paper, current_user)

    sections = paper.sections if isinstance(paper.sections, dict) else {}
    chunks_res = await db.execute(
        select(PaperChunk.content)
        .where(PaperChunk.paper_id == paper_id)
        .order_by(PaperChunk.chunk_index.asc())
    )
    full_text = "\n".join(str(c) for c in chunks_res.scalars().all() if c)
    insights = await extract_paper_insights(
        title=paper.title,
        sections=sections,
        abstract=paper.abstract or "",
        full_text=full_text,
    )
    paper.structured_insights = insights.model_dump()
    await db.commit()
    await delete_cached_query(
        f"papers_list:{current_user.id}:all",
        *([] if paper.review_id is None else [f"papers_list:{current_user.id}:{paper.review_id}"]),
    )
    return insights


@router.post(
    "/chat",
    response_model=ChatResponse,
    summary="Ask context-aware questions across multiple uploaded papers",
)
async def chat_across_papers(
    request: ChatRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Answer a question grounded across the user's uploaded/saved papers using hybrid retrieval + reranking."""
    contexts = await hybrid_retrieve(
        db=db,
        query_text=request.question,
        paper_ids=request.paper_ids or None,
        user_id=current_user.id,
        mode="hybrid_rerank",
        candidate_k=24,
        top_k=8,
    )
    history = [{"role": m.role, "content": m.content} for m in request.history]
    rag_res = await generate_rag_chat_response(
        question=request.question,
        contexts=contexts,
        history=history,
    )
    citations = [CitationSource(**c) for c in rag_res.get("citations", [])]
    return ChatResponse(
        answer=rag_res["answer"],
        citations=citations,
        cached=bool(rag_res.get("cached", False)),
        latency_ms=rag_res.get("latency_ms"),
    )


@router.post(
    "/{paper_id}/chat",
    response_model=ChatResponse,
    summary="Ask context-aware questions about a single uploaded paper",
)
async def chat_with_paper(
    paper_id: int,
    request: ChatRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Answer a question grounded in a single paper using hybrid retrieval + reranking."""
    result = await db.execute(select(Paper).where(Paper.id == paper_id))
    paper = result.scalar_one_or_none()
    if paper is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Paper not found.")
    _check_paper_access(paper, current_user)

    contexts = await hybrid_retrieve(
        db=db,
        query_text=request.question,
        paper_id=paper_id,
        mode="hybrid_rerank",
        candidate_k=20,
        top_k=8,
    )

    # For small/medium PDFs (<= 15 chunks), include all remaining chunks so broad
    # or specific questions ("list all questions", "explain Q4", "summarize") never miss text.
    total_chunks = await db.scalar(
        select(func.count(PaperChunk.id)).where(PaperChunk.paper_id == paper_id)
    )
    if total_chunks and total_chunks <= 15 and len(contexts) < total_chunks:
        seen_ids = {c.get("chunk_id") for c in contexts if c.get("chunk_id") is not None}
        all_rows = (
            await db.execute(
                select(PaperChunk)
                .where(PaperChunk.paper_id == paper_id)
                .order_by(PaperChunk.chunk_index)
            )
        ).scalars().all()
        for ch in all_rows:
            if ch.id not in seen_ids:
                contexts.append(
                    {
                        "chunk_id": ch.id,
                        "paper_id": ch.paper_id,
                        "paper_title": paper.title or f"Paper #{paper.id}",
                        "section_name": ch.section_name,
                        "page_number": getattr(ch, "page_number", None),
                        "chunk_index": ch.chunk_index,
                        "content": ch.content,
                        "similarity": 0.0,
                        "keyword_score": 0.0,
                    }
                )

    history = [{"role": m.role, "content": m.content} for m in request.history]
    rag_res = await generate_rag_chat_response(
        question=request.question,
        contexts=contexts,
        history=history,
    )
    citations = [CitationSource(**c) for c in rag_res.get("citations", [])]
    return ChatResponse(
        answer=rag_res["answer"],
        citations=citations,
        cached=bool(rag_res.get("cached", False)),
        latency_ms=rag_res.get("latency_ms"),
    )


@router.delete(
    "/{paper_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete an uploaded paper and its chunks",
)
async def delete_paper(
    paper_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Delete a user-owned paper."""
    result = await db.execute(select(Paper).where(Paper.id == paper_id))
    paper = result.scalar_one_or_none()
    if paper is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Paper not found.")
    _check_paper_access(paper, current_user)

    review_id = paper.review_id
    await db.delete(paper)
    await db.commit()
    await delete_cached_query(
        f"papers_list:{current_user.id}:all",
        *([] if review_id is None else [f"papers_list:{current_user.id}:{review_id}"]),
    )
