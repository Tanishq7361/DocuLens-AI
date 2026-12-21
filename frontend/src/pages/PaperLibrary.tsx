import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { motion } from "framer-motion";
import {
  FileText,
  Loader2,
  Plus,
  RefreshCw,
  Send,
  Trash2,
} from "lucide-react";
import {
  analyzePaper,
  chatAcrossPapers,
  chatWithPaper,
  deletePaper,
  fetchPapers,
  uploadPaperPdf,
} from "../lib/api";
import ChatMarkdown from "../components/chat/ChatMarkdown";
import { useAuth } from "../context/AuthContext";
import type { ChatMessage, CitationSource, PaperDetail } from "../types";

const QUICK_PROMPTS_SINGLE = [
  "Summarize the key contributions",
  "What methodology and datasets are used?",
  "What are the main limitations?",
];

const QUICK_PROMPTS_MULTI = [
  "Compare methodologies across my uploaded PDFs",
  "What are the key similarities and differences?",
  "Summarize the main findings from each paper",
];

const NOOP_CITATION = () => null;

export default function PaperLibrary() {
  const { isGuest } = useAuth();
  const [searchParams] = useSearchParams();
  const requestedPaperId = Number(searchParams.get("paper_id") || 0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const [papers, setPapers] = useState<PaperDetail[]>([]);
  const [selectedPaper, setSelectedPaper] = useState<PaperDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [showAllInsights, setShowAllInsights] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Single-paper & multi-paper QA state
  const [chatScope, setChatScope] = useState<"single" | "all">("single");
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [question, setQuestion] = useState("");
  const [chatLoading, setChatLoading] = useState(false);
  const [activeCitation, setActiveCitation] = useState<{
    msgId: string;
    citation: CitationSource;
    index: number;
  } | null>(null);

  const scopeKey = chatScope === "all" ? "all" : selectedPaper ? `p_${selectedPaper.id}` : "";

  useEffect(() => {
    if (!scopeKey) {
      setChatMessages([]);
      return;
    }
    try {
      const saved = sessionStorage.getItem(`doculens_paper_chat_${scopeKey}`);
      setChatMessages(saved ? JSON.parse(saved) : []);
    } catch {
      setChatMessages([]);
    }
    setActiveCitation(null);
  }, [scopeKey]);

  useEffect(() => {
    if (!scopeKey) return;
    try {
      sessionStorage.setItem(`doculens_paper_chat_${scopeKey}`, JSON.stringify(chatMessages));
    } catch {
      // ignore storage quota errors
    }
  }, [chatMessages, scopeKey]);

  const loadPapers = async () => {
    if (isGuest) {
      setPapers([]);
      setSelectedPaper(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetchPapers();
      setPapers(res.papers);
      if (res.papers.length > 0) {
        const matched = requestedPaperId
          ? res.papers.find((p) => p.id === requestedPaperId)
          : null;
        if (matched) {
          setSelectedPaper(matched);
        } else if (!selectedPaper) {
          setSelectedPaper(res.papers[0] ?? null);
        }
      }
    } catch (err: any) {
      setError(err?.message || "Failed to load paper library.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPapers();
  }, [isGuest]);

  useEffect(() => {
    if (requestedPaperId && papers.length > 0) {
      const matched = papers.find((p) => p.id === requestedPaperId);
      if (matched && matched.id !== selectedPaper?.id) {
        setSelectedPaper(matched);
        setChatMessages([]);
        setShowAllInsights(false);
      }
    }
  }, [requestedPaperId, papers]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chatMessages, chatLoading]);

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (isGuest) {
      setError("Guest mode is read-only. Please sign in to upload PDFs.");
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const created = await uploadPaperPdf(file, undefined, true);
      setPapers((prev) => [created, ...prev]);
      setSelectedPaper(created);
      setChatMessages([]);
      setShowAllInsights(false);
    } catch (err: any) {
      setError(err?.message || "PDF upload failed.");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleReanalyze = async (paperId: number) => {
    if (isGuest) return;
    setAnalyzing(true);
    setError(null);
    try {
      const insights = await analyzePaper(paperId);
      setPapers((prev) =>
        prev.map((p) => (p.id === paperId ? { ...p, structured_insights: insights } : p))
      );
      setSelectedPaper((prev) =>
        prev && prev.id === paperId ? { ...prev, structured_insights: insights } : prev
      );
    } catch (err: any) {
      setError(err?.message || "Structured extraction failed.");
    } finally {
      setAnalyzing(false);
    }
  };

  const handleDelete = async (paperId: number) => {
    if (isGuest) return;
    try {
      await deletePaper(paperId);
      const remaining = papers.filter((p) => p.id !== paperId);
      setPapers(remaining);
      if (selectedPaper?.id === paperId) {
        setSelectedPaper(remaining[0] ?? null);
        setChatMessages([]);
      }
    } catch (err: any) {
      setError(err?.message || "Failed to delete paper.");
    }
  };

  const submitQuestion = async (rawQuestion: string) => {
    if (isGuest || !selectedPaper || !rawQuestion.trim() || chatLoading) return;
    const q = rawQuestion.trim();
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      content: q,
    };
    setChatMessages((prev) => [...prev, userMsg]);
    setQuestion("");
    setChatLoading(true);
    try {
      const historyPayload = chatMessages.map((m) => ({ role: m.role, content: m.content }));
      const res =
        chatScope === "all" && papers.length > 1
          ? await chatAcrossPapers(
              q,
              historyPayload,
              papers.map((p) => p.id)
            )
          : await chatWithPaper(selectedPaper.id, q, historyPayload);
      setChatMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          content: res.answer,
          citations: res.citations,
        },
      ]);
    } catch (err: any) {
      setChatMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: "assistant",
          content: err?.message || "Failed to get answer.",
          isError: true,
        },
      ]);
    } finally {
      setChatLoading(false);
    }
  };

  const handleSendQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitQuestion(question);
  };

  const insights = selectedPaper?.structured_insights;
  const allPoints = insights?.important_points || [];
  const visiblePoints = showAllInsights ? allPoints : allPoints.slice(0, 3);
  const hasMoreContent = allPoints.length > 3 || Boolean(insights);

  return (
    <div className="flex flex-col h-full w-full overflow-hidden">
      {/* Scrollable Document Analysis + Chat Area */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-8 lg:px-14 py-6 space-y-6">
        {error && (
          <div
            role="alert"
            className="rounded-xl bg-red-500/15 px-4 py-3 text-sm font-medium text-red-500"
          >
            {error}
          </div>
        )}

        {loading ? (
          <div className="py-20 flex justify-center" style={{ color: "var(--text-primary)" }}>
            <Loader2 className="w-6 h-6 animate-spin" />
          </div>
        ) : !selectedPaper ? (
          <div className="py-24 text-center space-y-3">
            <h2
              className="text-2xl sm:text-3xl font-serif-heading font-bold"
              style={{ color: "var(--text-primary)" }}
            >
              Upload a PDF to begin
            </h2>
            <p className="text-base font-medium" style={{ color: "var(--text-secondary)" }}>
              Click the <strong>+</strong> button in the bottom bar to upload any research paper or document.
            </p>
          </div>
        ) : (
          <div className="w-full max-w-5xl mx-auto space-y-8 pb-4">
            {/* Document Header */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <FileText className="w-6 h-6 shrink-0" style={{ color: "var(--text-primary)" }} />
                <div>
                  <h1
                    className="text-2xl sm:text-3xl font-serif-heading font-bold leading-tight"
                    style={{ color: "var(--text-primary)" }}
                  >
                    {selectedPaper.title}
                  </h1>
                  <p className="text-sm font-medium mt-0.5" style={{ color: "var(--text-secondary)" }}>
                    {selectedPaper.page_count ? `${selectedPaper.page_count} pages · ` : ""}
                    {selectedPaper.chunk_count} indexed chunks
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={analyzing}
                  onClick={() => handleReanalyze(selectedPaper.id)}
                  className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs sm:text-sm font-semibold transition cursor-pointer disabled:opacity-50"
                  style={{
                    backgroundColor: "var(--theme-accent-soft)",
                    color: "var(--text-primary)",
                  }}
                >
                  <RefreshCw className={`w-4 h-4 ${analyzing ? "animate-spin" : ""}`} />
                  {analyzing ? "Analyzing..." : "Re-extract"}
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(selectedPaper.id)}
                  aria-label="Delete document"
                  className="p-2 rounded-xl hover:bg-red-500/15 hover:text-red-500 transition cursor-pointer"
                  style={{ color: "var(--text-secondary)" }}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Free-Flowing Paragraphed Analysis (No Boxes) */}
            {insights ? (
              <div className="space-y-6">
                {insights.executive_summary && (
                  <section className="space-y-2">
                    <h2
                      className="text-lg sm:text-xl font-bold underline decoration-2 underline-offset-4"
                      style={{ color: "var(--text-primary)" }}
                    >
                      Document Overview
                    </h2>
                    <div
                      className="text-base sm:text-[17px] leading-relaxed font-medium"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      <ChatMarkdown
                        content={insights.executive_summary}
                        renderCitation={NOOP_CITATION}
                      />
                    </div>
                  </section>
                )}

                {visiblePoints.length > 0 && (
                  <section className="space-y-4">
                    <h2
                      className="text-lg sm:text-xl font-bold underline decoration-2 underline-offset-4"
                      style={{ color: "var(--text-primary)" }}
                    >
                      Important Points &amp; Explanations
                    </h2>
                    <div className="space-y-5">
                      {visiblePoints.map((item, idx) => (
                        <div key={idx} className="space-y-1.5">
                          <div className="flex flex-wrap items-baseline gap-2.5">
                            <h3
                              className="text-base sm:text-lg font-bold underline decoration-2 underline-offset-4"
                              style={{ color: "var(--text-primary)" }}
                            >
                              {idx + 1}. {item.point}
                            </h3>
                            {item.section && (
                              <span
                                className="text-xs font-semibold px-2 py-0.5 rounded-full"
                                style={{
                                  backgroundColor: "var(--theme-accent-soft)",
                                  color: "var(--text-primary)",
                                }}
                              >
                                {item.section}
                              </span>
                            )}
                          </div>
                          <div
                            className="text-base leading-relaxed font-medium"
                            style={{ color: "var(--text-secondary)" }}
                          >
                            <ChatMarkdown
                              content={item.explanation}
                              renderCitation={NOOP_CITATION}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {showAllInsights && (
                  <section className="space-y-5 pt-2">
                    {insights.methodology && (
                      <div className="space-y-1.5">
                        <h3
                          className="text-base sm:text-lg font-bold underline decoration-2 underline-offset-4"
                          style={{ color: "var(--text-primary)" }}
                        >
                          Methodology
                        </h3>
                        <div
                          className="text-base leading-relaxed font-medium"
                          style={{ color: "var(--text-secondary)" }}
                        >
                          <ChatMarkdown content={insights.methodology} renderCitation={NOOP_CITATION} />
                        </div>
                      </div>
                    )}

                    {insights.experimental_setup && (
                      <div className="space-y-1.5">
                        <h3
                          className="text-base sm:text-lg font-bold underline decoration-2 underline-offset-4"
                          style={{ color: "var(--text-primary)" }}
                        >
                          Experimental Setup &amp; Datasets
                        </h3>
                        <div
                          className="text-base leading-relaxed font-medium"
                          style={{ color: "var(--text-secondary)" }}
                        >
                          <ChatMarkdown
                            content={insights.experimental_setup}
                            renderCitation={NOOP_CITATION}
                          />
                        </div>
                      </div>
                    )}

                    {insights.research_objectives.length > 0 && (
                      <div className="space-y-1.5">
                        <h3
                          className="text-base sm:text-lg font-bold underline decoration-2 underline-offset-4"
                          style={{ color: "var(--text-primary)" }}
                        >
                          Research Objectives
                        </h3>
                        <ul
                          className="list-disc pl-5 space-y-1 text-base font-medium"
                          style={{ color: "var(--text-secondary)" }}
                        >
                          {insights.research_objectives.map((item, i) => (
                            <li key={i}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {insights.key_findings.length > 0 && (
                      <div className="space-y-1.5">
                        <h3
                          className="text-base sm:text-lg font-bold underline decoration-2 underline-offset-4"
                          style={{ color: "var(--text-primary)" }}
                        >
                          Key Findings
                        </h3>
                        <ul
                          className="list-disc pl-5 space-y-1 text-base font-medium"
                          style={{ color: "var(--text-secondary)" }}
                        >
                          {insights.key_findings.map((item, i) => (
                            <li key={i}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {insights.limitations.length > 0 && (
                      <div className="space-y-1.5">
                        <h3
                          className="text-base sm:text-lg font-bold underline decoration-2 underline-offset-4"
                          style={{ color: "var(--text-primary)" }}
                        >
                          Limitations
                        </h3>
                        <ul
                          className="list-disc pl-5 space-y-1 text-base font-medium"
                          style={{ color: "var(--text-secondary)" }}
                        >
                          {insights.limitations.map((item, i) => (
                            <li key={i}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {insights.future_directions.length > 0 && (
                      <div className="space-y-1.5">
                        <h3
                          className="text-base sm:text-lg font-bold underline decoration-2 underline-offset-4"
                          style={{ color: "var(--text-primary)" }}
                        >
                          Future Directions
                        </h3>
                        <ul
                          className="list-disc pl-5 space-y-1 text-base font-medium"
                          style={{ color: "var(--text-secondary)" }}
                        >
                          {insights.future_directions.map((item, i) => (
                            <li key={i}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </section>
                )}

                {/* Blurred Dark Backdrop Pill with ONLY "View More" / "Show Less" */}
                {hasMoreContent && (
                  <div className="flex justify-center pt-1">
                    <button
                      type="button"
                      onClick={() => setShowAllInsights((prev) => !prev)}
                      className="px-6 py-2 rounded-full bg-black/80 backdrop-blur-md text-white text-sm font-bold shadow-md hover:bg-black/90 transition cursor-pointer"
                    >
                      {showAllInsights ? "Show Less" : "View More"}
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-base font-medium" style={{ color: "var(--text-secondary)" }}>
                No insights extracted yet. Click <strong>Re-extract</strong> above to analyze this PDF.
              </p>
            )}

            {/* Quick-Ask Suggestions, Scope Toggle & Conversation Thread */}
            <div className="space-y-4 pt-4">
              {papers.length > 1 && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div
                    className="inline-flex items-center rounded-full p-1 gap-1"
                    style={{ backgroundColor: "var(--theme-accent-soft)" }}
                  >
                    <button
                      type="button"
                      onClick={() => setChatScope("single")}
                      className="px-3 py-1 rounded-full text-xs font-bold transition cursor-pointer"
                      style={
                        chatScope === "single"
                          ? { background: "var(--gradient-accent-btn)", color: "#FFFFFF" }
                          : { color: "var(--text-primary)" }
                      }
                    >
                      This PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => setChatScope("all")}
                      className="px-3 py-1 rounded-full text-xs font-bold transition cursor-pointer"
                      style={
                        chatScope === "all"
                          ? { background: "var(--gradient-accent-btn)", color: "#FFFFFF" }
                          : { color: "var(--text-primary)" }
                      }
                    >
                      All Uploaded PDFs ({papers.length})
                    </button>
                  </div>
                  {chatMessages.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setChatMessages([])}
                      className="text-xs font-semibold opacity-75 hover:opacity-100 transition cursor-pointer"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      Clear chat
                    </button>
                  )}
                </div>
              )}

              {chatMessages.length === 0 && (
                <div className="flex flex-wrap gap-2">
                  {(chatScope === "all" && papers.length > 1
                    ? QUICK_PROMPTS_MULTI
                    : QUICK_PROMPTS_SINGLE
                  ).map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => submitQuestion(prompt)}
                      style={{
                        backgroundColor: "var(--theme-accent-soft)",
                        color: "var(--text-primary)",
                      }}
                      className="text-sm font-semibold px-3.5 py-1.5 rounded-full hover:opacity-85 transition-opacity cursor-pointer"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              )}

              {chatMessages.map((msg) => (
                <motion.div
                  key={msg.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.2 }}
                  style={
                    msg.role === "user"
                      ? { backgroundColor: "var(--theme-accent-soft)", color: "var(--text-primary)" }
                      : { color: "var(--text-primary)" }
                  }
                  className={`rounded-2xl p-4 text-base ${
                    msg.role === "user"
                      ? "ml-auto max-w-2xl font-semibold"
                      : msg.isError
                      ? "bg-red-500/15 text-red-500 font-medium"
                      : "w-full font-medium"
                  }`}
                >
                  {msg.role === "assistant" && !msg.isError ? (
                    <ChatMarkdown
                      content={msg.content}
                      citations={msg.citations}
                      renderCitation={(c, idx, key) => (
                        <span
                          key={key}
                          title={`${c.section_name}${c.page_number ? ` · p. ${c.page_number}` : ""}: ${c.snippet}`}
                          style={{
                            backgroundColor: "var(--theme-accent-soft)",
                            color: "var(--text-primary)",
                          }}
                          className="inline-flex items-center rounded px-1.5 py-0.5 text-xs font-bold mx-0.5 align-baseline"
                        >
                          [{idx + 1}]
                        </span>
                      )}
                    />
                  ) : (
                    <p className="whitespace-pre-wrap">{msg.content}</p>
                  )}
                  {msg.citations && msg.citations.length > 0 && (
                    <div className="mt-3 pt-2 space-y-2">
                      <div className="flex flex-wrap gap-2">
                        {msg.citations.map((c, idx) => {
                          const isSelected =
                            activeCitation?.msgId === msg.id && activeCitation.index === idx;
                          return (
                            <button
                              key={idx}
                              type="button"
                              onClick={() =>
                                setActiveCitation(
                                  isSelected ? null : { msgId: msg.id, citation: c, index: idx }
                                )
                              }
                              title="Click to inspect supporting passage"
                              style={
                                isSelected
                                  ? { background: "var(--gradient-accent-btn)", color: "#FFFFFF" }
                                  : {
                                      backgroundColor: "var(--theme-accent-soft)",
                                      color: "var(--text-primary)",
                                    }
                              }
                              className="inline-flex items-center rounded-lg px-2.5 py-1 text-xs font-semibold cursor-pointer transition hover:opacity-90"
                            >
                              [{idx + 1}] {c.title ? `${c.title.slice(0, 28)} · ` : ""}
                              {c.section_name}
                              {c.page_number ? ` · p. ${c.page_number}` : ""}
                            </button>
                          );
                        })}
                      </div>
                      {activeCitation?.msgId === msg.id && (
                        <div
                          className="rounded-xl p-3 text-xs sm:text-sm leading-relaxed"
                          style={{
                            backgroundColor: "var(--theme-accent-soft)",
                            color: "var(--text-secondary)",
                          }}
                        >
                          <div
                            className="font-bold mb-1"
                            style={{ color: "var(--text-primary)" }}
                          >
                            [{activeCitation.index + 1}]{" "}
                            {activeCitation.citation.title || selectedPaper.title} —{" "}
                            {activeCitation.citation.section_name}
                            {activeCitation.citation.page_number
                              ? ` (Page ${activeCitation.citation.page_number})`
                              : ""}
                          </div>
                          <p className="italic">"{activeCitation.citation.snippet}"</p>
                        </div>
                      )}
                    </div>
                  )}
                </motion.div>
              ))}
              <div ref={chatEndRef} />
            </div>
          </div>
        )}
      </div>

      {/* Fixed ChatGPT-Style Bottom Footer: + Upload PDF & Ask Input */}
      <div className="shrink-0 px-4 sm:px-8 lg:px-14 py-3 backdrop-blur-md">
        <form
          onSubmit={handleSendQuestion}
          style={{ background: "var(--gradient-card-muted)" }}
          className="max-w-4xl mx-auto flex items-center gap-2 rounded-full px-3 py-2 shadow-lg"
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,application/pdf"
            onChange={handleFileSelected}
            className="hidden"
          />
          <button
            type="button"
            disabled={uploading || isGuest}
            onClick={() => {
              if (!isGuest) fileInputRef.current?.click();
            }}
            title={isGuest ? "Sign in to upload PDFs" : "Upload PDF"}
            aria-label={isGuest ? "Upload PDF disabled in guest mode" : "Upload PDF"}
            style={{
              backgroundColor: "var(--theme-accent-soft)",
              color: "var(--text-primary)",
            }}
            className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 hover:opacity-85 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-5 h-5" />}
          </button>

          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            disabled={isGuest || !selectedPaper || chatLoading}
            placeholder={
              isGuest
                ? "Guest mode (view only) — sign in to upload PDFs and ask questions..."
                : uploading
                ? "Uploading & analyzing PDF..."
                : chatScope === "all" && papers.length > 1
                ? `Ask or compare across all ${papers.length} uploaded PDFs...`
                : selectedPaper
                ? `Ask anything about "${selectedPaper.title}"...`
                : "Click + to upload a PDF first..."
            }
            className="flex-1 bg-transparent px-2 py-1.5 text-sm sm:text-base font-medium text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-none border-none disabled:cursor-not-allowed"
          />

          <button
            type="submit"
            disabled={isGuest || !selectedPaper || !question.trim() || chatLoading}
            style={{
              background: "var(--gradient-accent-btn)",
              color: "#FFFFFF",
            }}
            className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 disabled:opacity-40 transition cursor-pointer"
            aria-label="Send question"
          >
            {chatLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          </button>
        </form>
      </div>
    </div>
  );
}
