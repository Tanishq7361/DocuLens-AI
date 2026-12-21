<div align="center">

# DocuLens AI | AI-Powered Research Platform

**Multi-Agent Academic Research Assistant · Hybrid RAG & Cross-Encoder Reranking · Context-Aware PDF QA & Evaluation**

[Live App](https://docu-lens-ai-ashen.vercel.app)

</div>

---

DocuLens AI is a full-stack, human-in-the-loop multi-agent research platform built with **LangGraph**, **FastAPI**, **PostgreSQL + `pgvector`**, **Redis**, and **React + TypeScript + Tailwind CSS**.

---

## Core Capabilities

1. **Multi-Agent Research Assistant (`backend/app/agents/`)**
   - Stateful LangGraph `StateGraph` with persistent PostgreSQL checkpointing (`AsyncPostgresSaver`) and human-in-the-loop paper approval.
   - Collaborating agents for query expansion, multi-source paper discovery (arXiv, PubMed, CrossRef), relevance screening, PDF extraction, vector indexing, **Pydantic structured information extraction (`PaperStructuredInsights`)**, methodology comparison & gap analysis, citation verification, and synthesis report generation.

2. **Advanced RAG & Hybrid Retrieval (`backend/app/services/retrieval_service.py`)**
   - Page-preserving PDF extraction (`extract_pdf_with_pages`) with section tracking and sentence/word-boundary-aware overlapping chunking (`vector_service.py`).
   - 384D dense embeddings (`all-MiniLM-L6-v2` or fine-tuned local checkpoint) stored in PostgreSQL `pgvector`.
   - **Hybrid Retrieval**: Independent **pgvector semantic search** + **PostgreSQL full-text keyword search (`tsvector` / `ts_rank_cd`)**, fused via **Reciprocal Rank Fusion (RRF)** and rescored with a **Cross-Encoder Reranker** (`cross-encoder/ms-marco-MiniLM-L-6-v2`).

3. **PDF Analyzer & Context-Aware QA (`backend/app/services/chat_service.py`, `backend/app/api/v1/papers.py`)**
   - Upload academic PDFs in **Paper Library** for automatic executive overviews, important point explanations, and structured insights.
   - Single-paper (`/api/v1/papers/{id}/chat`) and multi-paper review (`/api/v1/reviews/{id}/chat`) Q&A with bounded conversation history, page-numbered citations, and **KaTeX / LaTeX** mathematical rendering.

4. **RAG Evaluation & Retriever Fine-Tuning (`backend/app/evaluation/`)**
   - Reproducible evaluation pipeline (`runner.py`) comparing **Vector-only**, **Keyword-only**, **Hybrid (RRF)**, and **Hybrid + Cross-Encoder Reranking** across Context Precision, Context Recall, MRR, NDCG, Faithfulness, Answer Relevancy, and Citation Correctness.
   - Interactive **Evaluation Dashboard** (`/evaluation`) and local retriever fine-tuning script (`train_retriever.py`).

5. **Workspace UI & Themes (`frontend/src/`)**
   - Full-width workspace with a collapsible session/library sidebar and fixed footer composer.
   - Four selectable themes (**Light**, **Dark (Black & Orange)**, **Sunset**, and **Green**) with responsive layouts and OAuth 2.0 (Google & GitHub) + JWT authentication.

---

## Quick Start (Local Development)

### 1. Infrastructure (PostgreSQL + `pgvector` & Redis)
Ensure PostgreSQL (with `CREATE EXTENSION IF NOT EXISTS vector;`) and Redis are running locally.

### 2. Backend (FastAPI)
```powershell
cd backend
python -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

### 3. Frontend (React + Vite + TypeScript)
```powershell
cd frontend
npm ci
npm run dev
```

### 4. Run RAG Evaluation Benchmark
```powershell
cd backend
.\venv\Scripts\python.exe -m app.evaluation.runner
```

---

## Cloud Deployment (Neon + Render + Vercel)

- **Database (Neon):** Create a PostgreSQL database and run `CREATE EXTENSION IF NOT EXISTS vector;`.
- **Backend (Render):** Deploy `backend/` with `uvicorn app.main:app --host 0.0.0.0 --port $PORT` and set `DATABASE_URL`, `GEMINI_API_KEY`, `GROQ_API_KEY`, `HF_TOKEN`, `JWT_SECRET_KEY`, and OAuth credentials.
- **Frontend (Vercel):** Deploy `frontend/` (`npm run build`, output `dist`, SPA rewrites configured in [frontend/vercel.json](frontend/vercel.json)) with `VITE_API_URL`, `VITE_WS_URL`, `VITE_GOOGLE_CLIENT_ID`, and `VITE_GITHUB_CLIENT_ID`.

---

## Environment Configuration

Copy `.env.example` to `.env` and configure:
- `DATABASE_URL` — PostgreSQL connection string (`pgvector` enabled)
- `REDIS_URL` — Redis URL (optional caching, rate limiting, WebSocket Pub/Sub)
- `GEMINI_API_KEY` / `GROQ_API_KEY` — LLM inference & fallback
- `HF_TOKEN` — Hugging Face read token for faster model downloads
- `JWT_SECRET_KEY` — Secret key for JWT authentication
- `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `GOOGLE_REDIRECT_URI` — Google OAuth 2.0
- `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` / `GITHUB_REDIRECT_URI` — GitHub OAuth
- `VITE_API_URL` / `VITE_WS_URL` / `VITE_GOOGLE_CLIENT_ID` / `VITE_GITHUB_CLIENT_ID` — Frontend Vite env vars
