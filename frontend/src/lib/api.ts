// API Client Helper for DocuLens AI Research Platform
import {
  AuthResponse,
  ChatHistoryMessage,
  ChatResponse,
  CitationGraphResponse,
  EvaluationCalibrationSummary,
  EvaluationReport,
  PaperDetail,
  PaperListResponse,
  PaperStructuredInsights,
  UserProfile,
} from "../types";
import {
  getLocalPreviewChatResponse,
  getLocalPreviewPastReviews,
  getLocalPreviewReviewGraph,
  getLocalPreviewReviewStatus,
  isLocalPreviewEnabled,
} from "./localPreview";

export function getApiBaseUrl(): string {
  const envApiUrl = import.meta.env?.VITE_API_URL;
  if (envApiUrl && typeof envApiUrl === "string" && envApiUrl.trim()) {
    return envApiUrl.trim().replace(/\/+$/, "");
  }

  if (typeof window !== "undefined" && window.location) {
    const { hostname, port, protocol } = window.location;
    // When running Vite dev server locally on port 5173 / 5174
    if (port === "5173" || port === "5174") {
      return "http://localhost:8000/api/v1";
    }
    // In production, use same-origin relative URL proxied by Nginx
    return `${protocol}//${hostname}${port ? `:${port}` : ""}/api/v1`;
  }

  return "http://localhost:8000/api/v1";
}

export async function fetchHealthStatus() {
  const res = await fetch(`${getApiBaseUrl()}/health`);
  if (!res.ok) {
    throw new Error(`Health check failed with status ${res.status}`);
  }
  return res.json();
}

const GET_CACHE_TTL_MS = 30_000;
const responseCache = new Map<string, { data: unknown; expiresAt: number }>();
const inflightRequests = new Map<string, Promise<unknown>>();

function invalidateApiCache(prefix?: string): void {
  if (!prefix) {
    responseCache.clear();
    inflightRequests.clear();
    return;
  }
  for (const key of responseCache.keys()) {
    if (key.startsWith(prefix)) responseCache.delete(key);
  }
  for (const key of inflightRequests.keys()) {
    if (key.startsWith(prefix)) inflightRequests.delete(key);
  }
}

async function cachedGetJson<T>(
  cacheKey: string,
  fetcher: () => Promise<T>,
  ttlMs: number = GET_CACHE_TTL_MS
): Promise<T> {
  const now = Date.now();
  const cached = responseCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.data as T;
  }

  const inflight = inflightRequests.get(cacheKey);
  if (inflight) {
    return inflight as Promise<T>;
  }

  const promise = fetcher()
    .then((data) => {
      responseCache.set(cacheKey, { data, expiresAt: Date.now() + ttlMs });
      return data;
    })
    .finally(() => {
      inflightRequests.delete(cacheKey);
    });

  inflightRequests.set(cacheKey, promise);
  return promise;
}

export async function createReviewTask(query: string, maxPapers: number = 10) {
  const res = await fetch(`${getApiBaseUrl()}/reviews/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...getAuthHeaders(),
    },
    body: JSON.stringify({ query, max_papers: maxPapers }),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.detail || `Failed to initiate review task: ${res.statusText}`);
  }
  invalidateApiCache("reviews:");
  return res.json();
}

export async function getReviewStatus(reviewId: string) {
  try {
    const res = await fetch(`${getApiBaseUrl()}/reviews/${reviewId}`, {
      headers: {
        "Content-Type": "application/json",
        ...getAuthHeaders(),
      },
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch review status: ${res.statusText}`);
    }
    return await res.json();
  } catch (err) {
    if (isLocalPreviewEnabled()) {
      return getLocalPreviewReviewStatus(reviewId);
    }
    throw err;
  }
}

export async function submitHumanDecision(
  reviewId: string,
  approvedPaperIds: string[],
  decision: "continue" | "find_more"
) {
  const res = await fetch(`${getApiBaseUrl()}/reviews/${reviewId}/approve`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...getAuthHeaders(),
    },
    body: JSON.stringify({
      user_decision: decision,
      approved_paper_ids: approvedPaperIds,
    }),
  });
  if (!res.ok) {
    let errorDetail = res.statusText;
    try {
      const errorJson = await res.json();
      if (errorJson && errorJson.detail) {
        errorDetail =
          typeof errorJson.detail === "string"
            ? errorJson.detail
            : JSON.stringify(errorJson.detail);
      }
    } catch {
      // ignore
    }
    throw new Error(`Failed to submit human approval: ${errorDetail}`);
  }
  return res.json();
}

/**
 * Submits a question and conversation history to the literature review RAG chat endpoint.
 *
 * Targets POST /api/v1/reviews/{reviewId}/chat with a JSON payload containing the user's
 * current question and sanitized previous conversation history turns. Supports request
 * cancellation via an optional AbortSignal and gracefully parses FastAPI detail error responses.
 *
 * @param reviewId - Unique identifier of the literature review task.
 * @param question - The user's current query or question about the review literature.
 * @param history - Array of previous valid conversation turns formatted as [{ role, content }].
 * @param signal - Optional AbortSignal used to cancel the in-flight HTTP request.
 * @returns Promise resolving to the grounded ChatResponse containing the generated answer and retrieved citations.
 * @throws {Error} When the HTTP response is non-2xx, extracting FastAPI detail or HTTP status text.
 */
export async function sendReviewChatMessage(
  reviewId: string,
  question: string,
  history: ChatHistoryMessage[] = [],
  signal?: AbortSignal
): Promise<ChatResponse> {
  try {
    const res = await fetch(`${getApiBaseUrl()}/reviews/${encodeURIComponent(reviewId)}/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...getAuthHeaders(),
      },
      body: JSON.stringify({ question, history }),
      signal,
    });
    if (!res.ok) {
      let errorDetail = res.statusText || `HTTP ${res.status}`;
      try {
        const errorJson = await res.json();
        if (errorJson && typeof errorJson.detail === "string") {
          errorDetail = errorJson.detail;
        }
      } catch {
        // Body may not be valid JSON or empty; fallback to status text
      }
      throw new Error(`Failed to send chat message: ${errorDetail}`);
    }
    return await res.json();
  } catch (err) {
    if (isLocalPreviewEnabled() && !(err instanceof DOMException && err.name === "AbortError")) {
      return getLocalPreviewChatResponse(question);
    }
    throw err;
  }
}

export async function fetchPastReviews(limit: number = 20) {
  return cachedGetJson(`reviews:${limit}`, async () => {
    try {
      const res = await fetch(`${getApiBaseUrl()}/reviews/?limit=${limit}`, {
        headers: {
          "Content-Type": "application/json",
          ...getAuthHeaders(),
        },
      });
      if (!res.ok) {
        throw new Error(`Failed to fetch past reviews: ${res.statusText}`);
      }
      return await res.json();
    } catch (err) {
      if (isLocalPreviewEnabled()) {
        return getLocalPreviewPastReviews();
      }
      throw err;
    }
  });
}

export function getReviewPdfDownloadUrl(reviewId: string): string {
  const token = getAuthToken();
  const base = `${getApiBaseUrl()}/reviews/${reviewId}/export`;
  return token ? `${base}?token=${encodeURIComponent(token)}` : base;
}


// Auth API Helpers (Issue FE-11)
export function getAuthToken(): string | null {
  return localStorage.getItem("doculens_token");
}

export function setAuthToken(token: string): void {
  localStorage.setItem("doculens_token", token);
}

export function clearAuthToken(): void {
  localStorage.removeItem("doculens_token");
  invalidateApiCache();
  if (typeof window !== "undefined" && window.sessionStorage) {
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < sessionStorage.length; i++) {
        const key = sessionStorage.key(i);
        if (key && key.startsWith("doculens_chat_")) {
          keysToRemove.push(key);
        }
      }
      keysToRemove.forEach((key) => sessionStorage.removeItem(key));
    } catch {
      // sessionStorage errors ignored
    }
  }
}

export function getAuthHeaders(): HeadersInit {
  const token = getAuthToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export async function loginUser(email: string, password: string): Promise<AuthResponse> {
  const res = await fetch(`${getApiBaseUrl()}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.detail || `Login failed with status ${res.status}`);
  }
  return res.json();
}

export async function registerUser(email: string, password: string, name?: string): Promise<AuthResponse> {
  const res = await fetch(`${getApiBaseUrl()}/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password, name }),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.detail || `Registration failed with status ${res.status}`);
  }
  return res.json();
}

export async function fetchCurrentUser(): Promise<UserProfile> {
  const res = await fetch(`${getApiBaseUrl()}/auth/me`, {
    headers: {
      "Content-Type": "application/json",
      ...getAuthHeaders(),
    },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch current user: ${res.statusText}`);
  }
  return res.json();
}


// OAuth API Helpers (Issue FE-12)
export async function authWithGoogle(
  credential?: string,
  code?: string,
  redirectUri?: string
): Promise<AuthResponse> {
  const res = await fetch(`${getApiBaseUrl()}/auth/google`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ credential, code, redirect_uri: redirectUri }),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.detail || `Google authentication failed: ${res.statusText}`);
  }
  return res.json();
}

export async function authWithGitHub(code: string): Promise<AuthResponse> {
  const res = await fetch(`${getApiBaseUrl()}/auth/github`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.detail || `GitHub authentication failed: ${res.statusText}`);
  }
  return res.json();
}


// Pipeline Retry API (Issue FE-13)
export async function retryReviewPipeline(reviewId: string | number): Promise<any> {
  const res = await fetch(`${getApiBaseUrl()}/reviews/${encodeURIComponent(reviewId)}/retry`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...getAuthHeaders(),
    },
  });
  if (!res.ok) {
    let errorDetail = "Failed to resume pipeline";
    try {
      const errorJson = await res.json();
      if (errorJson && errorJson.detail) {
        errorDetail =
          typeof errorJson.detail === "string"
            ? errorJson.detail
            : JSON.stringify(errorJson.detail);
      } else if (res.statusText) {
        errorDetail = `Failed to resume pipeline: ${res.statusText}`;
      }
    } catch {
      if (res.statusText) {
        errorDetail = `Failed to resume pipeline: ${res.statusText}`;
      }
    }
    throw new Error(errorDetail);
  }
  return res.json();
}


// Citation Knowledge Graph API (Issue FE-14)
export async function fetchReviewGraph(
  reviewId: string | number
): Promise<CitationGraphResponse> {
  try {
    const res = await fetch(`${getApiBaseUrl()}/reviews/${encodeURIComponent(reviewId)}/graph`, {
      headers: {
        "Content-Type": "application/json",
        ...getAuthHeaders(),
      },
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch citation knowledge graph: ${res.statusText}`);
    }
    return await res.json();
  } catch (err) {
    if (isLocalPreviewEnabled()) {
      return getLocalPreviewReviewGraph(String(reviewId));
    }
    throw err;
  }
}

// Paper Upload, Library, Structured Insights & Single-Paper QA API
export async function uploadPaperPdf(
  file: File,
  title?: string,
  analyze: boolean = true
): Promise<PaperDetail> {
  const formData = new FormData();
  formData.append("file", file);
  if (title && title.trim()) {
    formData.append("title", title.trim());
  }
  formData.append("analyze", String(analyze));

  const res = await fetch(`${getApiBaseUrl()}/papers/upload`, {
    method: "POST",
    headers: {
      ...getAuthHeaders(),
    },
    body: formData,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || `Failed to upload PDF: ${res.statusText}`);
  }
  invalidateApiCache("papers:");
  return res.json();
}

export async function fetchPapers(reviewId?: number): Promise<PaperListResponse> {
  const key = `papers:${reviewId !== undefined ? reviewId : "all"}`;
  return cachedGetJson(key, async () => {
    const query = reviewId !== undefined ? `?review_id=${reviewId}` : "";
    const res = await fetch(`${getApiBaseUrl()}/papers/${query}`, {
      headers: {
        "Content-Type": "application/json",
        ...getAuthHeaders(),
      },
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch papers: ${res.statusText}`);
    }
    return res.json();
  });
}

export async function analyzePaper(paperId: number): Promise<PaperStructuredInsights> {
  const res = await fetch(`${getApiBaseUrl()}/papers/${paperId}/analyze`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...getAuthHeaders(),
    },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || `Failed to analyze paper: ${res.statusText}`);
  }
  invalidateApiCache("papers:");
  return res.json();
}

export async function chatWithPaper(
  paperId: number,
  question: string,
  history: ChatHistoryMessage[] = []
): Promise<ChatResponse> {
  const res = await fetch(`${getApiBaseUrl()}/papers/${paperId}/chat`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...getAuthHeaders(),
    },
    body: JSON.stringify({ question, history }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || `Failed to chat with paper: ${res.statusText}`);
  }
  return res.json();
}

export async function chatAcrossPapers(
  question: string,
  history: ChatHistoryMessage[] = [],
  paperIds?: number[]
): Promise<ChatResponse> {
  const res = await fetch(`${getApiBaseUrl()}/papers/chat`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...getAuthHeaders(),
    },
    body: JSON.stringify({
      question,
      history,
      ...(paperIds && paperIds.length > 0 ? { paper_ids: paperIds } : {}),
    }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || `Failed to chat across papers: ${res.statusText}`);
  }
  return res.json();
}

export async function deletePaper(paperId: number): Promise<void> {
  const res = await fetch(`${getApiBaseUrl()}/papers/${paperId}`, {
    method: "DELETE",
    headers: {
      ...getAuthHeaders(),
    },
  });
  if (!res.ok) {
    throw new Error(`Failed to delete paper: ${res.statusText}`);
  }
  invalidateApiCache("papers:");
}

export async function fetchEvaluationResults(): Promise<EvaluationReport> {
  return cachedGetJson(
    "evaluation:results",
    async () => {
      const res = await fetch(`${getApiBaseUrl()}/evaluation/results`, {
        headers: { "Content-Type": "application/json" },
      });
      if (!res.ok) {
        throw new Error(`Failed to fetch evaluation results: ${res.statusText}`);
      }
      return res.json();
    },
    60_000
  );
}

export async function runEvaluation(
  topK: number = 3,
  useLlm: boolean = false,
  modelName: string = "",
  promptVersion: string = "v1.0"
): Promise<EvaluationReport> {
  const params = new URLSearchParams({
    top_k: String(topK),
    use_llm: String(useLlm),
    model_name: modelName,
    prompt_version: promptVersion,
  });
  const res = await fetch(`${getApiBaseUrl()}/evaluation/run?${params.toString()}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...getAuthHeaders(),
    },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || `Failed to run evaluation: ${res.statusText}`);
  }
  invalidateApiCache("evaluation:");
  return res.json();
}

export async function submitHumanCalibration(payload: {
  question_id: string;
  mode: string;
  human_score: number;
  judge_score: number;
  notes?: string;
}): Promise<EvaluationCalibrationSummary> {
  const res = await fetch(`${getApiBaseUrl()}/evaluation/calibrate`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...getAuthHeaders(),
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || `Failed to submit calibration rating: ${res.statusText}`);
  }
  invalidateApiCache("evaluation:");
  return res.json();
}

export async function promoteEvaluationBaseline(): Promise<{ status: string }> {
  const res = await fetch(`${getApiBaseUrl()}/evaluation/baseline`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...getAuthHeaders(),
    },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || `Failed to promote baseline: ${res.statusText}`);
  }
  invalidateApiCache("evaluation:");
  return res.json();
}
