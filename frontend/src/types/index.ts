// Shared TypeScript Type Definitions for DocuLens AI Multi-Agent Research System

export interface Paper {
  id: string;
  title: string;
  authors: string[];
  abstract: string;
  publishedYear: number;
  url?: string;
  venue?: string;
  citationCount?: number;
  relevanceScore?: number;
  isSelected?: boolean;
}

export type PipelineStep =
  | "idle"
  | "discovering"
  | "screening"
  | "human_in_loop"
  | "synthesizing"
  | "completed"
  | "failed";

// 12 Unified Review Lifecycle & Agent Status Enums (1-to-1 Agent Mapping)
export type ReviewStatus =
  | "PENDING"
  | "QUERY_EXPANSION"        // Agent 01
  | "PAPER_DISCOVERY"        // Agent 02
  | "SCREENING"              // Agent 03
  | "AWAITING_USER_INPUT"    // Agent 04 (HITL Interrupt)
  | "PDF_EXTRACTION"         // Agent 05
  | "VECTOR_EMBEDDING"       // Agent 06
  | "GAP_ANALYSIS"           // Agent 07
  | "CITATION_VERIFICATION"  // Agent 08
  | "REPORT_SYNTHESIS"       // Agent 09
  | "COMPLETED"
  | "FAILED";

export interface AgentLog {
  id: string;
  timestamp: string;
  agentName: "SearchAgent" | "ScreeningAgent" | "SynthesisAgent" | "Orchestrator";
  message: string;
  level: "info" | "success" | "warning" | "error";
}

export interface MethodologyItem {
  method_name: string;
  papers_used: string[];
  strengths: string[];
  limitations: string[];
}

export interface ThematicCluster {
  theme: string;
  summary: string;
  citations: string[];
}

export interface SynthesizedReview {
  title: string;
  executive_summary: string;
  thematic_clusters: ThematicCluster[];
  methodology_matrix: MethodologyItem[];
  research_gaps: string[];
  conclusion?: string;
  references?: Array<{
    title?: string;
    authors?: string[];
    year?: number;
    url?: string;
    matched_passage?: string;
  }>;
}

export interface SynthesizedReport {
  title: string;
  summary: string;
  keyThemes: string[];
  methodologyMatrix?: Array<{
    paperTitle: string;
    methodology: string;
    findings: string;
  }>;
  researchGaps: string[];
  references: string[];
}

export interface ReviewTask {
  id: string;
  query: string;
  status: PipelineStep;
  createdAt: string;
  discoveredPapers: Paper[];
  screenedPapers: Paper[];
  approvedPapers: Paper[];
  synthesizedReview?: SynthesizedReport;
  logs?: AgentLog[];
}

export interface HealthStatusResponse {
  status: string;
  timestamp: string;
  services: {
    database: string;
    redis: string;
  };
}

/**
 * Single turn in conversation history sent to the backend RAG chat API.
 */
export interface ChatHistoryMessage {
  role: "user" | "assistant";
  content: string;
}

/**
 * Retrieved source chunk citation from the pgvector literature database.
 */
export interface CitationSource {
  paper_id: number;
  title?: string | null;
  section_name: string;
  page_number?: number | null;
  chunk_index: number;
  snippet: string;
}

/**
 * Chat message rendered in the ReviewChat UI, representing user queries,
 * grounded assistant answers, or error notifications.
 */
export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp?: string;
  citations?: CitationSource[];
  isError?: boolean;
  turnId?: string;
  status?: "pending" | "success" | "error";
}

/**
 * Response payload returned by POST /api/v1/reviews/{reviewId}/chat.
 */
export interface ChatResponse {
  answer: string;
  citations: CitationSource[];
}

/** Backward compatibility alias for CitationSource */
export type SourceChunk = CitationSource;

export interface ReviewHistoryItem {
  id: string;
  query: string;
  status:
    | "pending"
    | "discovering"
    | "awaiting_approval"
    | "extracting"
    | "embedding"
    | "synthesizing"
    | "completed"
    | "failed";
  paper_count?: number;
  created_at: string;
  pdf_url?: string;
  failed_stage?: string;
  stage?: string;
  current_step?: string;
  raw_status?: string;
}

export interface WebSocketStageUpdateEvent {
  event: string;
  stage: ReviewStatus | string;
  status?: string;
  message?: string;
  data?: {
    sub_queries?: string[];
    queries?: string[];
    counts?: Record<string, number>;
    total_count?: number;
    count?: number;
    screened_papers?: any[];
    screened_count?: number;
    total?: number;
    progress?: number;
    [key: string]: any;
  };
  review_id?: string;
  timestamp?: string;
  [key: string]: any;
}


// Authentication & User Profile Types (Issue FE-11)
export interface UserProfile {
  id: number;
  email: string;
  name?: string | null;
  avatar_url?: string | null;
  auth_provider: "local" | "google" | "github" | string;
  is_active: boolean;
  created_at: string;
}

export interface AuthResponse {
  access_token: string;
  token_type: string;
  user: UserProfile;
}


// Citation Knowledge Graph Types (Issue FE-14)
export interface GraphNode {
  id: string;
  label: string;
  type?: "paper" | "theme" | string;
  year?: number | null;
  authors?: string[] | null;
  relevance_score?: number | null;
  cluster?: string | null;
  clusters?: string[] | null;
  url?: string | null;
  citation_count?: number | null;
  // D3 force simulation positioning fields
  index?: number;
  x?: number;
  y?: number;
  vx?: number;
  vy?: number;
  fx?: number | null;
  fy?: number | null;
}

export interface GraphLink {
  source: string | GraphNode;
  target: string | GraphNode;
  type?: "thematic_similarity" | "co_authorship" | "direct_citation" | string;
  weight?: number;
  index?: number;
}

export interface CitationGraphResponse {
  review_id: number;
  nodes: GraphNode[];
  links: GraphLink[];
  total_nodes: number;
  total_links: number;
}

export interface ImportantPointItem {
  point: string;
  explanation: string;
  section?: string;
}

export interface PaperStructuredInsights {
  title: string;
  executive_summary?: string;
  important_points?: ImportantPointItem[];
  research_objectives: string[];
  methodology: string;
  dataset_info: string[];
  experimental_setup: string;
  key_findings: string[];
  limitations: string[];
  future_directions: string[];
  keywords: string[];
}

export interface PaperDetail {
  id: number;
  title: string;
  authors: string[];
  abstract?: string | null;
  published_year?: number | null;
  arxiv_id?: string | null;
  doi?: string | null;
  source?: string | null;
  page_count?: number | null;
  chunk_count: number;
  review_id?: number | null;
  sections?: Record<string, string> | null;
  structured_insights?: PaperStructuredInsights | null;
}

export interface PaperListResponse {
  papers: PaperDetail[];
  total: number;
}

export interface EvaluationModeMetrics {
  context_precision: number;
  context_recall: number;
  mrr: number;
  ndcg: number;
  faithfulness: number;
  answer_relevancy: number;
  citation_correctness: number;
  deterministic_pass_rate?: number;
  judge_correctness?: number;
  judge_retrieval_quality?: number;
  judge_faithfulness?: number;
  rubric_score?: number;
}

export interface EvaluationHistoryEntry {
  evaluated_at: string;
  model_name: string;
  prompt_version: string;
  llm_mode: string;
  ndcg: number;
  faithfulness: number;
  answer_relevancy: number;
  rubric_score: number;
  deterministic_pass_rate: number;
  regression_status: string;
}

export interface EvaluationCalibrationSummary {
  total_ratings: number;
  within_one_agreement: number | null;
  mean_absolute_error: number | null;
  ratings: Array<{
    question_id: string;
    mode: string;
    human_score: number;
    judge_score: number;
    notes?: string;
    rated_at: string;
  }>;
}

export interface EvaluationReport {
  dataset: string;
  num_documents: number;
  num_chunks: number;
  num_questions: number;
  top_k: number;
  llm_mode: string;
  model_name?: string;
  prompt_version?: string;
  evaluated_at: string;
  tool_call_eval?: {
    tool_selection_accuracy: number;
    argument_accuracy: number;
    overall_tool_accuracy: number;
    total_cases: number;
    cases: Array<{
      id: string;
      expected_tool: string;
      predicted_tool: string;
      tool_match: boolean;
      args_match: boolean;
    }>;
  };
  regression?: {
    status: string;
    max_allowed_drop: number;
    regressions: Array<{ metric: string; baseline: number; current: number; delta: number }>;
    deltas: Record<string, number>;
  };
  calibration?: EvaluationCalibrationSummary;
  history?: EvaluationHistoryEntry[];
  modes: Record<string, { metrics: EvaluationModeMetrics; questions: any[] }>;
}
