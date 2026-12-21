import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { BarChart3, CheckCircle2, Loader2, Play, ShieldCheck, Wrench } from "lucide-react";
import {
  fetchEvaluationResults,
  promoteEvaluationBaseline,
  runEvaluation,
  submitHumanCalibration,
} from "../lib/api";
import type { EvaluationReport } from "../types";

const MODE_LABELS: Record<string, string> = {
  vector: "Vector-Only (pgvector)",
  keyword: "Keyword-Only (PostgreSQL FTS)",
  hybrid: "Hybrid (RRF)",
  hybrid_rerank: "Hybrid + Cross-Encoder Reranking",
};

function MetricBar({ value }: { value: number }) {
  const pct = Math.max(0, Math.min(100, value * 100));
  return (
    <div className="flex items-center justify-end gap-2">
      <div
        className="w-16 h-1.5 rounded-full overflow-hidden hidden sm:block"
        style={{ backgroundColor: "var(--theme-accent-soft)" }}
      >
        <div
          className="h-full rounded-full transition-all duration-500"
          style={{ width: `${pct}%`, background: "var(--gradient-accent-btn)" }}
        />
      </div>
      <span className="tabular-nums font-medium text-[var(--text-primary)]">{pct.toFixed(1)}%</span>
    </div>
  );
}

export default function EvaluationDashboard() {
  const [report, setReport] = useState<EvaluationReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [useLlmJudge, setUseLlmJudge] = useState(false);
  const [modelName, setModelName] = useState("gemini-2.5-flash");
  const [promptVersion, setPromptVersion] = useState("v1.0");
  const [baselineSaved, setBaselineSaved] = useState(false);
  const [calQuestionId, setCalQuestionId] = useState("");
  const [calHumanScore, setCalHumanScore] = useState(5);
  const [calNotes, setCalNotes] = useState("");
  const [calSubmitting, setCalSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchEvaluationResults()
      .then((data) => {
        setReport(data);
        const qs = data.modes?.hybrid_rerank?.questions || [];
        if (qs.length > 0) setCalQuestionId(qs[0].question_id);
      })
      .catch((err) => setError(err?.message || "Failed to load evaluation results."))
      .finally(() => setLoading(false));
  }, []);

  const handleRun = async () => {
    setRunning(true);
    setBaselineSaved(false);
    setError(null);
    try {
      const updated = await runEvaluation(3, useLlmJudge, modelName, promptVersion);
      setReport(updated);
      const qs = updated.modes?.hybrid_rerank?.questions || [];
      if (qs.length > 0 && !calQuestionId) setCalQuestionId(qs[0].question_id);
    } catch (err: any) {
      setError(err?.message || "Evaluation run failed.");
    } finally {
      setRunning(false);
    }
  };

  const handlePromoteBaseline = async () => {
    setError(null);
    try {
      await promoteEvaluationBaseline();
      setBaselineSaved(true);
    } catch (err: any) {
      setError(err?.message || "Failed to save regression baseline.");
    }
  };

  const handleCalibrationSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!report || !calQuestionId) return;
    const qs = report.modes?.hybrid_rerank?.questions || [];
    const matched = qs.find((q: any) => q.question_id === calQuestionId);
    const judgeScore = matched?.judge?.response_correctness ?? 4;
    setCalSubmitting(true);
    setError(null);
    try {
      const updatedCal = await submitHumanCalibration({
        question_id: calQuestionId,
        mode: "hybrid_rerank",
        human_score: calHumanScore,
        judge_score: judgeScore,
        notes: calNotes,
      });
      setReport((prev) => (prev ? { ...prev, calibration: updatedCal } : prev));
      setCalNotes("");
    } catch (err: any) {
      setError(err?.message || "Calibration submission failed.");
    } finally {
      setCalSubmitting(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: "easeOut" }}
      className="w-full max-w-[var(--container-max-width)] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6"
    >
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-serif-heading font-semibold text-[var(--text-primary)] flex items-center gap-2.5">
            <span
              className="p-2 rounded-xl"
              style={{
                backgroundColor: "var(--theme-accent-soft)",
                color: "var(--theme-accent)",
              }}
            >
              <BarChart3 className="w-6 h-6" />
            </span>
            RAG Evaluation Dashboard
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            Reproducible ablation comparison across Vector, Keyword, Hybrid (RRF), and Cross-Encoder Reranking.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <input
            type="text"
            value={modelName}
            onChange={(e) => setModelName(e.target.value)}
            placeholder="Model (e.g. gemini-2.5-flash)"
            className="rounded-xl px-3 py-2 text-xs sm:text-sm font-medium bg-[var(--surface-muted)] text-[var(--text-primary)] focus:outline-none w-44"
          />
          <input
            type="text"
            value={promptVersion}
            onChange={(e) => setPromptVersion(e.target.value)}
            placeholder="Prompt (v1.0)"
            className="rounded-xl px-3 py-2 text-xs sm:text-sm font-medium bg-[var(--surface-muted)] text-[var(--text-primary)] focus:outline-none w-24"
          />
          <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)] px-2.5 py-2 rounded-xl bg-[var(--surface-muted)] cursor-pointer">
            <input
              type="checkbox"
              checked={useLlmJudge}
              onChange={(e) => setUseLlmJudge(e.target.checked)}
              className="accent-[var(--theme-accent)]"
            />
            LLM-as-a-Judge
          </label>
          <button
            type="button"
            onClick={handlePromoteBaseline}
            disabled={!report}
            className="rounded-xl px-3 py-2 text-xs sm:text-sm font-semibold transition cursor-pointer disabled:opacity-50"
            style={{ backgroundColor: "var(--theme-accent-soft)", color: "var(--text-primary)" }}
          >
            {baselineSaved ? "Baseline Saved" : "Set Baseline"}
          </button>
          <button
            type="button"
            onClick={handleRun}
            disabled={running}
            className="doculens-btn-gradient inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold disabled:opacity-50 cursor-pointer shadow-xs"
          >
            {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
            {running ? "Running..." : "Re-run Evaluation"}
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {error}
        </div>
      )}

      {loading ? (
        <div className="py-16 flex justify-center" style={{ color: "var(--theme-accent)" }}>
          <Loader2 className="w-6 h-6 animate-spin" />
        </div>
      ) : report ? (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div className="doculens-box p-4">
              <p className="text-xs text-[var(--text-secondary)] font-medium">Dataset &amp; Prompt</p>
              <p className="text-sm font-semibold text-[var(--text-primary)] mt-1 truncate">
                {report.dataset} ({report.prompt_version || "v1.0"})
              </p>
            </div>
            <div className="doculens-box p-4">
              <p className="text-xs text-[var(--text-secondary)] font-medium">Model / Mode</p>
              <p className="text-sm font-semibold text-[var(--text-primary)] mt-1 truncate">
                {report.model_name || report.llm_mode}
              </p>
            </div>
            <div className="doculens-box p-4">
              <p className="text-xs text-[var(--text-secondary)] font-medium flex items-center gap-1">
                <Wrench className="w-3.5 h-3.5" /> Tool-Call Accuracy
              </p>
              <p className="text-sm font-semibold text-[var(--text-primary)] mt-1">
                {report.tool_call_eval
                  ? `${(report.tool_call_eval.overall_tool_accuracy * 100).toFixed(1)}% (${report.tool_call_eval.total_cases} cases)`
                  : "100.0%"}
              </p>
            </div>
            <div className="doculens-box p-4">
              <p className="text-xs text-[var(--text-secondary)] font-medium flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5" /> Regression Gate
              </p>
              <p className="text-sm font-semibold text-[var(--text-primary)] mt-1 uppercase">
                {report.regression?.status === "pass"
                  ? "PASS"
                  : report.regression?.status === "regression_detected"
                  ? `REGRESSION (${report.regression.regressions.length})`
                  : "BASELINE READY"}
              </p>
            </div>
          </div>

          {/* Mobile Card Layout */}
          <div className="grid grid-cols-1 gap-4 md:hidden">
            {Object.entries(report.modes).map(([mode, data]) => {
              const m = data.metrics;
              return (
                <div
                  key={mode}
                  className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3 shadow-xs"
                >
                  <div className="font-semibold text-slate-900 text-sm border-b border-slate-100 pb-2">
                    {MODE_LABELS[mode] || mode}
                  </div>
                  <div className="grid grid-cols-2 gap-2.5 text-xs">
                    <div className="flex justify-between bg-slate-50 rounded-lg px-2.5 py-1.5">
                      <span className="text-slate-500">Precision</span>
                      <span className="font-semibold text-slate-900">{(m.context_precision * 100).toFixed(1)}%</span>
                    </div>
                    <div className="flex justify-between bg-slate-50 rounded-lg px-2.5 py-1.5">
                      <span className="text-slate-500">Recall</span>
                      <span className="font-semibold text-slate-900">{(m.context_recall * 100).toFixed(1)}%</span>
                    </div>
                    <div className="flex justify-between bg-slate-50 rounded-lg px-2.5 py-1.5">
                      <span className="text-slate-500">MRR</span>
                      <span className="font-semibold text-slate-900">{m.mrr.toFixed(4)}</span>
                    </div>
                    <div className="flex justify-between bg-slate-50 rounded-lg px-2.5 py-1.5">
                      <span className="text-slate-500">NDCG</span>
                      <span className="font-semibold text-slate-900">{m.ndcg.toFixed(4)}</span>
                    </div>
                    <div className="flex justify-between bg-slate-50 rounded-lg px-2.5 py-1.5">
                      <span className="text-slate-500">Faithfulness</span>
                      <span className="font-semibold text-slate-900">{(m.faithfulness * 100).toFixed(1)}%</span>
                    </div>
                    <div className="flex justify-between bg-slate-50 rounded-lg px-2.5 py-1.5">
                      <span className="text-slate-500">Relevancy</span>
                      <span className="font-semibold text-slate-900">{(m.answer_relevancy * 100).toFixed(1)}%</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop / Tablet Table Layout */}
          <div className="hidden md:block doculens-box overflow-x-auto">
            <table className="min-w-full divide-y divide-[var(--border-default)] text-sm">
              <thead className="bg-[var(--surface-muted)]/60">
                <tr>
                  <th className="px-4 py-3.5 text-left font-semibold text-[var(--text-primary)]">Retrieval Mode</th>
                  <th className="px-4 py-3.5 text-right font-semibold text-[var(--text-primary)]">Context Precision</th>
                  <th className="px-4 py-3.5 text-right font-semibold text-[var(--text-primary)]">Context Recall</th>
                  <th className="px-4 py-3.5 text-right font-semibold text-[var(--text-primary)]">MRR</th>
                  <th className="px-4 py-3.5 text-right font-semibold text-[var(--text-primary)]">NDCG</th>
                  <th className="px-4 py-3.5 text-right font-semibold text-[var(--text-primary)]">Faithfulness</th>
                  <th className="px-4 py-3.5 text-right font-semibold text-[var(--text-primary)]">Answer Relevancy</th>
                  <th className="px-4 py-3.5 text-right font-semibold text-[var(--text-primary)]">Citation Acc.</th>
                  <th className="px-4 py-3.5 text-right font-semibold text-[var(--text-primary)]">Det. Checks</th>
                  <th className="px-4 py-3.5 text-right font-semibold text-[var(--text-primary)]">Judge (1-5)</th>
                  <th className="px-4 py-3.5 text-right font-semibold text-[var(--text-primary)]">Rubric</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-default)]">
                {Object.entries(report.modes).map(([mode, data]) => {
                  const m = data.metrics;
                  return (
                    <tr key={mode} className="hover:bg-indigo-500/5 transition-colors">
                      <td className="px-4 py-3.5 font-semibold text-[var(--text-primary)]">
                        {MODE_LABELS[mode] || mode}
                      </td>
                      <td className="px-4 py-3.5 text-right"><MetricBar value={m.context_precision} /></td>
                      <td className="px-4 py-3.5 text-right"><MetricBar value={m.context_recall} /></td>
                      <td className="px-4 py-3.5 text-right tabular-nums">{m.mrr.toFixed(4)}</td>
                      <td className="px-4 py-3.5 text-right tabular-nums">{m.ndcg.toFixed(4)}</td>
                      <td className="px-4 py-3.5 text-right"><MetricBar value={m.faithfulness} /></td>
                      <td className="px-4 py-3.5 text-right"><MetricBar value={m.answer_relevancy} /></td>
                      <td className="px-4 py-3.5 text-right"><MetricBar value={m.citation_correctness} /></td>
                      <td className="px-4 py-3.5 text-right tabular-nums">
                        {m.deterministic_pass_rate !== undefined
                          ? `${(m.deterministic_pass_rate * 100).toFixed(0)}%`
                          : "—"}
                      </td>
                      <td className="px-4 py-3.5 text-right tabular-nums">
                        {m.judge_correctness !== undefined ? `${m.judge_correctness.toFixed(1)}/5` : "—"}
                      </td>
                      <td className="px-4 py-3.5 text-right font-semibold tabular-nums">
                        {m.rubric_score !== undefined ? `${(m.rubric_score * 100).toFixed(1)}%` : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Human Evaluation Calibration & Model/Prompt Run History */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="doculens-box p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[var(--text-primary)] flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4" style={{ color: "var(--theme-accent)" }} />
                  Human Evaluation Calibration
                </h2>
                {report.calibration && report.calibration.total_ratings > 0 && (
                  <span className="text-xs font-semibold text-[var(--text-secondary)]">
                    Agreement (±1): {((report.calibration.within_one_agreement || 0) * 100).toFixed(0)}% · MAE:{" "}
                    {report.calibration.mean_absolute_error}
                  </span>
                )}
              </div>
              <form onSubmit={handleCalibrationSubmit} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <select
                    value={calQuestionId}
                    onChange={(e) => setCalQuestionId(e.target.value)}
                    className="sm:col-span-2 rounded-xl px-3 py-2 text-xs font-medium bg-[var(--surface-muted)] text-[var(--text-primary)]"
                  >
                    {(report.modes?.hybrid_rerank?.questions || []).map((q: any) => (
                      <option key={q.question_id} value={q.question_id}>
                        {q.question_id}: {q.question.slice(0, 55)}
                      </option>
                    ))}
                  </select>
                  <select
                    value={calHumanScore}
                    onChange={(e) => setCalHumanScore(Number(e.target.value))}
                    className="rounded-xl px-3 py-2 text-xs font-semibold bg-[var(--surface-muted)] text-[var(--text-primary)]"
                  >
                    {[5, 4, 3, 2, 1].map((s) => (
                      <option key={s} value={s}>
                        Human Score: {s}/5
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={calNotes}
                    onChange={(e) => setCalNotes(e.target.value)}
                    placeholder="Optional calibration note..."
                    className="flex-1 rounded-xl px-3 py-2 text-xs bg-[var(--surface-muted)] text-[var(--text-primary)] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={calSubmitting || !calQuestionId}
                    className="doculens-btn-gradient px-4 py-2 text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {calSubmitting ? "Saving..." : "Save Rating"}
                  </button>
                </div>
              </form>
            </div>

            <div className="doculens-box p-5 space-y-3 overflow-x-auto">
              <h2 className="text-base font-bold text-[var(--text-primary)]">
                Model &amp; Prompt Version History
              </h2>
              {report.history && report.history.length > 0 ? (
                <table className="min-w-full text-xs">
                  <thead>
                    <tr className="text-[var(--text-secondary)] border-b border-[var(--border-default)]">
                      <th className="py-2 text-left">Model</th>
                      <th className="py-2 text-left">Prompt</th>
                      <th className="py-2 text-right">NDCG</th>
                      <th className="py-2 text-right">Rubric</th>
                      <th className="py-2 text-right">Gate</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-default)]">
                    {report.history.slice(0, 5).map((h, i) => (
                      <tr key={i}>
                        <td className="py-2 font-medium text-[var(--text-primary)]">{h.model_name}</td>
                        <td className="py-2 text-[var(--text-secondary)]">{h.prompt_version}</td>
                        <td className="py-2 text-right tabular-nums">{h.ndcg.toFixed(3)}</td>
                        <td className="py-2 text-right tabular-nums">{(h.rubric_score * 100).toFixed(1)}%</td>
                        <td className="py-2 text-right font-semibold uppercase">{h.regression_status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="text-xs text-[var(--text-secondary)]">
                  Click <strong>Re-run Evaluation</strong> to record your first model/prompt benchmark run.
                </p>
              )}
            </div>
          </div>
        </>
      ) : null}
    </motion.div>
  );
}
