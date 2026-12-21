# DocuLens AI — Architecture & Implementation Plan

> **System:** **DocuLens AI | AI-Powered Research Platform**
> **Architecture:** Multi-Agent LangGraph Pipeline + Hybrid RAG (pgvector + PostgreSQL FTS + RRF + Cross-Encoder Reranking) + Evaluation Suite

---

## 1. Mapping Core Capabilities to DocuLens AI Architecture

| DocuLens AI Requirement | Architecture Implementation | Gap / Delta |
| :--- | :--- | :--- |
| **1. Multi-Agent Research Assistant** | 9-node LangGraph `StateGraph` (`backend/app/agents/orchestrator.py`) with `AgentState` (`state.py`) and `AsyncPostgresSaver` checkpointing: `query_expansion` → `paper_discovery` → `screening` → `human_interrupt` → `pdf_extraction` → `vector_embedding` → `gap_analysis` → `citation_verification` → `report_synthesis`. | Built around automated *multi-source literature discovery* rather than **user-uploaded PDF analysis** + **dedicated per-paper structured information extraction** (title, objectives, methodology, datasets, experimental setup, findings, limitations, future directions, keywords). |
| **2. Advanced RAG and Hybrid Retrieval** | `pdf_service.py` extracts text via `pypdf` (`_extract_pdf_text`) and section headings (`_extract_sections`), chunks into 500-char / 50-overlap (`vector_service.py`), generates 384D embeddings (`all-MiniLM-L6-v2`), stores in `paper_chunks` (`pgvector`), and runs `similarity_search()` (vector cosine distance only). | **Missing:** Page number preservation per chunk, PostgreSQL Full-Text Search (`tsvector` / `ts_rank_cd`), **Reciprocal Rank Fusion (RRF)** combining vector + keyword results, and **Cross-Encoder Reranking** (e.g., `ms-marco-MiniLM-L-6-v2`). |
| **3. Context-Aware QA & Evaluation** | `chat_service.py` (`generate_rag_chat_response`) accepts `question`, `contexts`, and full `history`, returning JSON `{answer, citation_indices}` via Gemini. `citation_verifier_node.py` verifies synthesis claims. | **Missing:** (a) Bounded/summarized conversation memory (currently passes full `history` blindly), (b) Page-number citations & single-paper vs. multi-paper scoping in chat, (c) **RAG Evaluation Pipeline** (RAGAS + custom retrieval/faithfulness metrics, reproducible dataset, ablation comparison: vector-only vs. keyword-only vs. hybrid vs. hybrid+rerank, and Evaluation UI). |

---

## 2. Existing Architecture Overview

### Backend (`backend/app/`)
- **API Layer (`api/v1/`)**:
  - `health.py`: DB & Redis health checks.
  - `auth.py`: JWT email/password + Google/GitHub OAuth 2.0 (`auth_service.py`, `oauth_service.py`).
  - `reviews.py`: Literature review lifecycle (`POST /`, `GET /{id}`, `POST /{id}/approve`, `POST /{id}/retry`, `GET /{id}/audit`, `POST /{id}/chat`, PDF/Markdown export, citation graph).
  - `papers.py`: Currently a **stub** (`GET /` returns `{"papers": []}`).
  - `ws.py`: Real-time WebSocket event streaming backed by Redis Pub/Sub.
- **Agents (`agents/`)**:
  - `orchestrator.py` & `state.py`: 9-node `StateGraph` with HITL interrupt and `LazyPostgresSaver` (`checkpointer.py`).
  - `nodes/`: `query_expansion_node.py`, `discovery_node.py`, `screening_node.py`, `human_interrupt_node.py`, `pdf_extractor_node.py`, `vector_embedding_node.py`, `gap_analysis_node.py`, `citation_verifier_node.py`, `report_synthesis_node.py`.
- **Services (`services/`)**:
  - `pdf_service.py`: Async PDF download with SSRF guardrails, `pypdf` extraction, regex section parser, optional S3 caching.
  - `vector_service.py`: `all-MiniLM-L6-v2` (384D) embeddings + `pgvector` `cosine_distance` search.
  - `chat_service.py`: Gemini JSON-mode RAG chat with inline `[1]`, `[2]` citations.
  - `groq_service.py`: Structured Pydantic fallback via Groq API.
  - `graph_service.py`, `export_service.py`, `audit_service.py`, `redis_service.py`, `search_service.py`.
- **Database Models (`models/`)**:
  - `User`, `LiteratureReview`, `Paper`, `PaperChunk` (`Vector(384)`), `ReviewLog`.
- **Schemas (`schemas/`)**:
  - `agent_outputs.py`: `QueryExpansionOutput`, `ScreeningOutput`, `GapAnalysisOutput`, `CitationVerificationOutput`, `SynthesizedReviewOutput`.
  - `chat.py`: `ChatRequest`, `ChatResponse`, `CitationSource`.

### Frontend (`frontend/src/`)
- **Stack**: React 19, Vite 6, TypeScript, Tailwind CSS v4, D3.js, KaTeX, Framer Motion, React Router DOM 7.
- **Pages (`pages/`)**: `Home.tsx`, `Login.tsx`, `Signup.tsx`, `AuthCallback.tsx`, `Dashboard.tsx`, `ReviewDetail.tsx`.
- **Key Components**: `ReviewChat.tsx`, `MethodologyMatrix.tsx`, `SynthesisReportViewer.tsx`, `CitationKnowledgeGraph.tsx`, `ResearchProgress.tsx`, `PastReviewsView.tsx`.

### Infrastructure & Tooling
- `docker-compose.yml`, `backend/Dockerfile`, `frontend/Dockerfile`, `terraform/*.tf`, `.github/workflows/{ci,deploy}.yml`, `.pre-commit-config.yaml`, `pyproject.toml`.

---

## 3. Existing Working Features

1. **Auth & Security**: JWT + bcrypt auth, Google/GitHub OAuth, IDOR ownership checks (`_check_review_access`), Redis sliding-window rate limiting, SSRF & prompt-injection guardrails (`core/guardrails.py`).
2. **LangGraph Orchestration**: Persistent PostgreSQL checkpointing, WebSocket real-time stage updates, HITL interrupt/resume, mid-pipeline retry, and audit trail logging.
3. **LLM Resilience**: Multi-model Gemini cascade with Groq structured-output fallback (`call_groq_structured`).
4. **Vector Storage**: `pgvector` `PaperChunk` storage with `all-MiniLM-L6-v2` 384D embeddings and section-aware chunking.
5. **Grounded Chat & Reports**: JSON-structured RAG chat with citation index validation, D3.js citation graph, ReportLab PDF & Markdown export.
6. **Test Suites**: Comprehensive `pytest` (unit + integration) and `vitest` / Playwright test scaffolding. *(Note: Local `python` environment currently lacks `requirements.txt` packages installed; needs a venv setup to execute tests.)*

---

## 4. Missing Functionality & Gaps

### A. Branding & Environment Hygiene
- Ensure all branding reflects **DocuLens AI**, with clean `.env.example` templates and local/cloud configuration.

### B. Direct PDF Upload & Paper Library (`papers.py`)
- No endpoint to upload local academic PDFs directly (`POST /api/v1/papers/upload`), list/manage a user's uploaded paper library (`GET /api/v1/papers/`), or trigger analysis on uploaded PDFs without going through arXiv/PubMed discovery.

### C. Structured Per-Paper Information Extraction (Pydantic)
- `Paper` model and `agent_outputs.py` lack a dedicated `PaperStructuredInsights` Pydantic schema for:
  - `title`, `research_objectives`, `methodology`, `dataset_info`, `experimental_setup`, `key_findings`, `limitations`, `future_directions`, `keywords`.
- No dedicated **Information Extraction Agent** node validating and persisting per-paper structured insights with graceful malformed-LLM handling.

### D. Advanced Hybrid RAG & Reranking
- **Page Numbers**: `pdf_service.py` discards page boundaries when joining `page_texts`; `PaperChunk` has no `page_number` (or `page_start`/`page_end`) column.
- **Keyword Search**: No PostgreSQL `tsvector` / GIN index or `ts_rank_cd` full-text search on `paper_chunks`.
- **Hybrid Fusion**: No Reciprocal Rank Fusion (RRF) combining semantic (`pgvector`) and keyword (`tsvector`) candidate lists.
- **Cross-Encoder Reranking**: No cross-encoder reranker (e.g., `sentence_transformers.CrossEncoder("cross-encoder/ms-marco-MiniLM-L-6-v2")`) to rescore top-N RRF candidates before context construction.

### E. Context-Aware QA Enhancements
- `chat_service.py` passes raw `history` without a sliding window / summary compression strategy.
- `CitationSource` lacks `page_number` and `paper_title` population from `Paper`.
- Chat is only scoped to `review_id`; needs support for single-paper QA (`paper_id`) and multi-paper cross-filtering (`paper_ids`).

### F. RAG Evaluation Pipeline
- No `evaluation/` module, no reproducible evaluation dataset, no RAGAS / custom metric runner (`context_precision`, `context_recall`, `faithfulness`, `answer_relevancy`, `citation_correctness`), and no comparison script/API/dashboard for:
  1. Vector-only
  2. Keyword-only
  3. Hybrid (Vector + Keyword via RRF)
  4. Hybrid + Cross-Encoder Reranking

### G. Frontend Technology & UI Alignment
- Frontend is **React 19 + Vite 6 + Tailwind v4**. Migrating to Next.js is optional ("migrate to Next.js only if it can be done without unnecessarily breaking existing functionality") — keeping React + Vite or migrating carefully must be weighed against breaking existing Vitest/Playwright tests and WebSocket/auth flows.
- Missing UI views for: **PDF Upload & Paper Library**, **Per-Paper Structured Insights View**, and **RAG Evaluation Results Dashboard**.

---

## 5. Components to Retain vs. Improve

### Retain (Do Not Rewrite Unnecessarily)
- `backend/app/core/` (`security.py`, `guardrails.py`, `rate_limit.py`)
- `backend/app/services/` (`auth_service.py`, `oauth_service.py`, `audit_service.py`, `redis_service.py`, `groq_service.py`, `export_service.py`, `graph_service.py`)
- `backend/app/agents/checkpointer.py` & `tracing.py`
- `backend/app/api/v1/{auth,health,ws}.py`
- Existing `ReviewChat.tsx`, `MethodologyMatrix.tsx`, `SynthesisReportViewer.tsx`, `CitationKnowledgeGraph.tsx`, `AuthContext.tsx`

### Improve / Extend
1. **Platform Branding**: Standardize UI, export reports, and docs on **DocuLens AI**.
2. **`pdf_service.py` & `models/chunk.py`**: Preserve page numbers per chunk (`page_number`), add `tsvector` generated/indexed column for full-text search.
3. **`vector_service.py` → `retrieval_service.py`**: Add `keyword_search()`, `reciprocal_rank_fusion()`, `cross_encoder_rerank()`, and `hybrid_retrieve()` while keeping `similarity_search()` backward-compatible.
4. **`schemas/agent_outputs.py` & LangGraph Agents**: Add `PaperStructuredInsights`, `PaperAnalysisAgent` / `InformationExtractionAgent` node, and support uploaded-PDF workflows alongside discovery workflows.
5. **`chat_service.py` & `api/v1/papers.py` / `reviews.py`**: Add PDF upload/library endpoints, single/multi-paper chat scoping, bounded conversation context window + rolling summary, and page-numbered citations.
6. **`backend/app/evaluation/`**: New modular RAG evaluation package (dataset, metrics, ablation runner, JSON/DB results storage, and `GET /api/v1/evaluation/results` endpoint).
7. **Frontend**: Rebrand to **DocuLens AI**, add PDF upload & Paper Library, Structured Insights panel, and Evaluation Dashboard. *(Recommend keeping React + Vite + TypeScript + Tailwind to preserve all 16 Vitest suites & Playwright E2E tests without breaking changes, unless Next.js migration is explicitly requested.)*

---

## 6. Phased Implementation Plan

1. **Phase 1 (Current) — Repository Analysis & Sanitization**:
   - Create `PROJECT_ANALYSIS.md` (done).
   - Set up local Python `venv` + verify baseline `pytest` & `vitest`.
   - Ensure environment templates and platform branding are standardized on **DocuLens AI**.
2. **Phase 2 — Core Research Analysis & Structured Extraction**:
   - Add `PaperStructuredInsights` Pydantic schema and `information_extraction_node`.
   - Implement `POST /api/v1/papers/upload`, `GET /api/v1/papers/`, `GET /api/v1/papers/{id}` for direct PDF upload & analysis.
3. **Phase 3 — Advanced Hybrid RAG & Reranking**:
   - Update `pdf_service.py` to track page numbers per extracted text block and chunk.
   - Add `page_number` & `search_vector` (`TSVECTOR`) to `PaperChunk` + DB migration/startup DDL.
   - Implement PostgreSQL FTS, RRF fusion, and Cross-Encoder reranking in modular retrieval pipeline.
4. **Phase 4 — Context-Aware Question Answering**:
   - Add bounded conversation history (recent turns + summarized older context).
   - Support single-paper and multi-paper QA with paper title + page number citations.
5. **Phase 5 — RAG Evaluation Pipeline**:
   - Create reproducible evaluation dataset and `evaluation/` runner comparing Vector-only, Keyword-only, Hybrid (RRF), and Hybrid + Rerank using RAGAS + custom citation/retrieval metrics.
6. **Phase 6 — Frontend Integration**:
   - Rebrand UI to **DocuLens AI** and add PDF Upload/Library, Structured Insights view, page-level citations, and Evaluation Dashboard.
7. **Phase 7 — Testing & Documentation**:
   - Run `ruff`, `black`, `bandit`, `pytest`, `vitest`, and update `README.md`.
