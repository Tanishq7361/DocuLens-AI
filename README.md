<div align="center">

# 🔬 DocuLens AI

**Autonomous Human-in-the-Loop Multi-Agent Academic Research & Hybrid RAG Platform**

[![Live App](https://img.shields.io/badge/Live%20App-Vercel-000000?style=for-the-badge&logo=vercel)](https://docu-lens-ai-ashen.vercel.app)
[![FastAPI](https://img.shields.io/badge/FastAPI-Backend-009688?style=for-the-badge&logo=fastapi&logoColor=white)](backend/app/main.py)
[![LangGraph](https://img.shields.io/badge/LangGraph-Multi--Agent-1C3C3C?style=for-the-badge)](backend/app/agents/orchestrator.py)
[![React](https://img.shields.io/badge/React%2019-TypeScript%20%2B%20Vite-61DAFB?style=for-the-badge&logo=react&logoColor=black)](frontend/package.json)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-pgvector%20%2B%20FTS-4169E1?style=for-the-badge&logo=postgresql&logoColor=white)](backend/app/services/retrieval_service.py)
[![License](https://img.shields.io/badge/License-MIT-yellow?style=for-the-badge)](LICENSE)

[Overview](#-what-is-doculens-ai) • [Architecture](#-how-it-works) • [Features](#-core-capabilities) • [Tech Stack](#-tech-stack) • [Quick Start](#-quick-start) • [Deployment](#-cloud-deployment)

</div>

---

## 💡 What is DocuLens AI?

**DocuLens AI** automates deep academic literature reviews and PDF analysis. Given a research topic—or your own uploaded PDFs—it orchestrates a **stateful 9-node LangGraph multi-agent pipeline** that discovers papers, pauses for **human-in-the-loop (HITL)** approval, indexes full text into **PostgreSQL (`pgvector` + Full-Text Search)**, extracts structured insights, verifies citations, and synthesizes a comprehensive research report with interactive **RAG Q&A** and a **reproducible evaluation suite**.

---

## 🧭 How It Works

```mermaid
flowchart LR
    A[Research Query] --> B[Query Expansion]
    B --> C[Multi-Source Discovery<br/>arXiv · PubMed · CrossRef]
    C --> D[Relevance Screening]
    D --> E{Human-in-the-Loop<br/>Paper Approval}
    E -->|Approved| F[PDF Extraction<br/>Page-Preserving]
    F --> G[Vector + FTS Indexing<br/>pgvector + tsvector]
    G --> H[Gap Analysis &<br/>Methodology Matrix]
    H --> I[Citation Verification]
    I --> J[Synthesis Report &<br/>Interactive RAG Chat]
```

> [!TIP]
> You can also skip automated discovery and **upload your own PDFs directly** in the **Paper Library** for instant structured extraction, executive overviews, and single- or multi-paper Q&A.

---

## ✨ Core Capabilities

| Capability | What It Does | Where It Lives |
| :--- | :--- | :--- |
| **🤖 Multi-Agent Pipeline** | Stateful LangGraph `StateGraph` with PostgreSQL checkpointing (`AsyncPostgresSaver`), real-time WebSocket progress, and HITL paper approval. | [`backend/app/agents/`](backend/app/agents/) |
| **🔎 Hybrid RAG & Reranking** | Combines **384D `pgvector` semantic search** (`all-MiniLM-L6-v2`) + **PostgreSQL FTS** (`tsvector` / `ts_rank_cd`), fused via **Reciprocal Rank Fusion (RRF)** and rescored with a **Cross-Encoder** (`ms-marco-MiniLM-L-6-v2`). | [`retrieval_service.py`](backend/app/services/retrieval_service.py) |
| **📄 PDF Analyzer & Structured Insights** | Extracts page-numbered chunks and validates Pydantic `PaperStructuredInsights` (objectives, methodology, datasets, findings, limitations, future work). | [`pdf_service.py`](backend/app/services/pdf_service.py) · [`papers.py`](backend/app/api/v1/papers.py) |
| **💬 Context-Aware RAG QA** | Single-paper and multi-paper chat with bounded conversation memory, page-numbered citations, and **KaTeX / LaTeX** math rendering. | [`chat_service.py`](backend/app/services/chat_service.py) |
| **📊 RAG Evaluation & Fine-Tuning** | Ablation benchmark comparing **Vector-only**, **Keyword-only**, **Hybrid (RRF)**, and **Hybrid + Rerank** across Precision, Recall, MRR, NDCG, Faithfulness, Relevancy, and Citation Correctness. | [`backend/app/evaluation/`](backend/app/evaluation/) |
| **🎨 Modern Workspace UI** | Collapsible sidebar, D3.js citation knowledge graph, PDF/Markdown export, JWT + Google/GitHub OAuth, and **4 themes** (Light, Dark, Sunset, Green). | [`frontend/src/`](frontend/src/) |

---

## 🛠️ Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **AI & Agents** | LangGraph, LangChain, Google Gemini (with Groq fallback), Sentence-Transformers, Cross-Encoder Reranker |
| **Backend** | FastAPI, SQLAlchemy (Async), Pydantic v2, ReportLab, PyPDF, Redis (Pub/Sub, caching, rate limiting) |
| **Database** | PostgreSQL + `pgvector` (384D cosine similarity) + GIN `tsvector` (Full-Text Search) |
| **Frontend** | React 19, TypeScript, Vite 6, Tailwind CSS v4, D3.js, KaTeX, Framer Motion |
| **Quality & Security** | JWT + bcrypt, Google & GitHub OAuth 2.0, SSRF & prompt-injection guardrails, Ruff, Black, Bandit |

---

## 📁 Project Structure

```text
DocuLens-AI/
├── backend/
│   ├── app/
│   │   ├── agents/          # LangGraph orchestrator, state, checkpointer, 9+ agent nodes
│   │   ├── api/v1/          # REST & WebSocket endpoints (auth, papers, reviews, evaluation, ws)
│   │   ├── core/            # Config, JWT security, rate limiting, guardrails
│   │   ├── db/              # Async SQLAlchemy engine & base
│   │   ├── evaluation/      # RAG ablation runner, evaluators, metrics, dataset, retriever training
│   │   ├── models/          # User, LiteratureReview, Paper, PaperChunk, ReviewLog
│   │   ├── schemas/         # Pydantic request/response & structured agent output schemas
│   │   └── services/        # Hybrid retrieval, PDF, chat, Groq fallback, S3 export, audit, graph
│   ├── tests/               # Backend unit & integration test suites
│   └── requirements.txt
├── frontend/
│   ├── src/                 # React pages, components, hooks, contexts, themes
│   ├── tests/               # Vitest unit & Playwright E2E tests
│   └── vercel.json          # SPA rewrite rules for Vercel
├── docs/                    # Architecture & DevOps documentation
├── .env.example             # Environment variable template
└── pyproject.toml           # Ruff, Black, Bandit, Pytest configuration
```

---

## 🚀 Quick Start

### Prerequisites
- **Python 3.11+** & **Node.js 20+**
- **PostgreSQL** with `pgvector` enabled (`CREATE EXTENSION IF NOT EXISTS vector;`)
- **Redis** *(optional, for caching, rate limiting, and WebSocket Pub/Sub)*

### 1. Configure Environment
```bash
cp .env.example .env
```
Fill in your `DATABASE_URL`, `GEMINI_API_KEY` (and optional `GROQ_API_KEY`, `HF_TOKEN`, `JWT_SECRET_KEY`, OAuth keys).

### 2. Start Backend (FastAPI)
```powershell
cd backend
python -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```
> Backend runs at `http://localhost:8000` (Swagger docs at `http://localhost:8000/docs`).

### 3. Start Frontend (React + Vite)
```powershell
cd frontend
npm ci
npm run dev
```
> Frontend runs at `http://localhost:3000`.

### 4. Run RAG Evaluation Benchmark *(Optional)*
```powershell
cd backend
.\venv\Scripts\python.exe -m app.evaluation.runner
```

---

## 🔌 API Overview (`/api/v1`)

| Prefix | Purpose |
| :--- | :--- |
| `/health` | Database & Redis connectivity checks |
| `/auth` | Email/password signup & login (JWT) + Google & GitHub OAuth 2.0 |
| `/papers` | Direct PDF upload, paper library management, structured insights, single-paper chat |
| `/reviews` | Start literature review, HITL paper approval, retry, audit trail, citation graph, export, multi-paper chat |
| `/evaluation` | Retrieve RAG ablation benchmark results & metrics |
| `/ws` | Real-time WebSocket pipeline stage updates |

---

## 🔑 Key Environment Variables

<details>
<summary>Click to view required & optional variables from <code>.env.example</code></summary>

| Variable | Description |
| :--- | :--- |
| `DATABASE_URL` | PostgreSQL connection string (`pgvector` enabled) |
| `REDIS_URL` | Redis URL (optional caching, rate limiting, WebSocket Pub/Sub) |
| `GEMINI_API_KEY` | Primary Google Gemini API key |
| `GROQ_API_KEY` | Groq API key for fast structured-output fallback |
| `HF_TOKEN` | Hugging Face read token for faster model downloads |
| `JWT_SECRET_KEY` | Secret key for signing JWT access tokens |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `GOOGLE_REDIRECT_URI` | Google OAuth 2.0 credentials |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` / `GITHUB_REDIRECT_URI` | GitHub OAuth credentials |
| `VITE_GOOGLE_CLIENT_ID` / `VITE_GITHUB_CLIENT_ID` | Frontend OAuth client IDs |

</details>

---

## ☁️ Cloud Deployment

| Service | Platform | Configuration |
| :--- | :--- | :--- |
| **Database** | **Neon** | PostgreSQL with `CREATE EXTENSION IF NOT EXISTS vector;` |
| **Backend** | **Render** | Root: `backend/` · Start: `uvicorn app.main:app --host 0.0.0.0 --port $PORT` |
| **Frontend** | **Vercel** | Root: `frontend/` · Build: `npm run build` · Output: `dist` ([`vercel.json`](frontend/vercel.json) handles SPA routing) |
