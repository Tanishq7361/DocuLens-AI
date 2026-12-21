import { useEffect, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import {
  BarChart3,
  BookOpen,
  FileText,
  FolderOpen,
  LayoutDashboard,
  LogOut,
  MessageSquare,
  PanelLeftClose,
  Plus,
  Sparkles,
} from "lucide-react";
import DocuLensLogo from "./DocuLensLogo";
import { useAuth } from "../context/AuthContext";
import { fetchPapers, fetchPastReviews } from "../lib/api";
import type { PaperDetail, ReviewHistoryItem } from "../types";

interface AppSidebarProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function AppSidebar({ isOpen, onClose }: AppSidebarProps) {
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { user, logout } = useAuth();
  const [papers, setPapers] = useState<PaperDetail[]>([]);
  const [reviews, setReviews] = useState<ReviewHistoryItem[]>([]);

  const currentTab = (searchParams.get("tab") || "").toLowerCase();
  const pathname = location.pathname.toLowerCase();

  useEffect(() => {
    let active = true;
    fetchPapers()
      .then((res) => {
        if (active) setPapers(res.papers || []);
      })
      .catch(() => {});
    fetchPastReviews(12)
      .then((res) => {
        if (active && Array.isArray(res)) setReviews(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [location.pathname, location.search]);

  const navItems = [
    {
      label: "Dashboard",
      to: "/dashboard",
      Icon: LayoutDashboard,
      active: pathname === "/dashboard" && !currentTab,
    },
    {
      label: "New Research",
      to: "/dashboard?tab=research",
      Icon: Plus,
      active: pathname === "/dashboard" && currentTab === "research",
    },
    {
      label: "Paper Library (PDFs)",
      to: "/papers",
      Icon: FolderOpen,
      active: pathname.startsWith("/papers"),
    },
    {
      label: "Review Papers",
      to: "/dashboard?tab=papers",
      Icon: BookOpen,
      active: pathname === "/dashboard" && currentTab === "papers",
    },
    {
      label: "Reports",
      to: "/dashboard?tab=report",
      Icon: FileText,
      active: pathname === "/dashboard" && (currentTab === "report" || currentTab === "reports"),
    },
    {
      label: "RAG Chat",
      to: "/dashboard?tab=chat",
      Icon: MessageSquare,
      active: pathname === "/dashboard" && currentTab === "chat",
    },
    {
      label: "Evaluation",
      to: "/evaluation",
      Icon: BarChart3,
      active: pathname.startsWith("/evaluation"),
    },
  ];

  return (
    <>
      {/* Mobile backdrop */}
      {isOpen && (
        <div
          onClick={onClose}
          className="fixed inset-0 z-40 bg-black/40 backdrop-blur-xs lg:hidden"
          aria-hidden="true"
        />
      )}

      <aside
        aria-label="Workspace Sidebar"
        style={{
          background: "var(--gradient-card-surface)",
        }}
        className={`fixed lg:static inset-y-0 left-0 z-50 flex flex-col w-[270px] shrink-0 transition-all duration-200 ease-in-out overflow-hidden ${
          isOpen
            ? "translate-x-0 lg:w-[270px] opacity-100"
            : "-translate-x-full lg:translate-x-0 lg:w-0 lg:opacity-0 lg:pointer-events-none"
        }`}
      >
        {/* Top Brand + Collapse */}
        <div className="flex items-center justify-between px-4 py-3.5 shrink-0">
          <Link to="/" className="inline-flex items-center gap-2.5 no-underline">
            <DocuLensLogo className="w-7 h-7 shrink-0" />
            <span
              className="font-sans-ui font-bold text-lg tracking-compact"
              style={{ color: "var(--text-primary)" }}
            >
              DocuLens AI
            </span>
          </Link>
          <button
            type="button"
            onClick={onClose}
            aria-label="Collapse sidebar"
            className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 transition cursor-pointer"
            style={{ color: "var(--text-secondary)" }}
          >
            <PanelLeftClose className="w-4 h-4" />
          </button>
        </div>

        {/* Primary Navigation */}
        <nav className="p-3 space-y-1 shrink-0">
          {navItems.map(({ label, to, Icon, active }) => (
            <Link
              key={label}
              to={to}
              onClick={() => {
                if (window.innerWidth < 1024) onClose();
              }}
              style={
                active
                  ? {
                      background: "var(--theme-accent-soft)",
                      color: "var(--text-primary)",
                    }
                  : { color: "var(--text-primary)" }
              }
              className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-semibold no-underline transition-all ${
                active ? "" : "hover:bg-[var(--theme-accent-soft)]"
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{label}</span>
            </Link>
          ))}
        </nav>

        {/* Recents: Uploaded PDFs & Research Sessions */}
        <div className="flex-1 overflow-y-auto p-3 space-y-4">
          {/* Uploaded PDFs */}
          <div>
            <p
              className="px-2 mb-1.5 text-[11px] font-bold uppercase tracking-wider"
              style={{ color: "var(--text-secondary)" }}
            >
              Uploaded PDFs ({papers.length})
            </p>
            {papers.length === 0 ? (
              <p className="px-2 text-xs" style={{ color: "var(--text-secondary)" }}>
                No PDFs uploaded yet
              </p>
            ) : (
              <ul className="space-y-1">
                {papers.slice(0, 12).map((p) => (
                  <li key={p.id}>
                    <Link
                      to={`/papers?paper_id=${p.id}`}
                      onClick={() => {
                        if (window.innerWidth < 1024) onClose();
                      }}
                      className="flex items-center gap-2 px-2.5 py-2 rounded-lg text-sm font-medium no-underline hover:bg-[var(--theme-accent-soft)] transition-colors"
                      style={{ color: "var(--text-primary)" }}
                    >
                      <FileText className="w-3.5 h-3.5 shrink-0" style={{ color: "var(--theme-accent)" }} />
                      <span className="truncate">{p.title}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Research Sessions */}
          <div>
            <p
              className="px-2 mb-1.5 text-[11px] font-bold uppercase tracking-wider"
              style={{ color: "var(--text-secondary)" }}
            >
              Research Sessions ({reviews.length})
            </p>
            {reviews.length === 0 ? (
              <p className="px-2 text-xs" style={{ color: "var(--text-secondary)" }}>
                No research sessions yet
              </p>
            ) : (
              <ul className="space-y-1">
                {reviews.slice(0, 10).map((r) => (
                  <li key={r.id}>
                    <Link
                      to={`/dashboard?tab=report&review_id=${encodeURIComponent(r.id)}`}
                      onClick={() => {
                        if (window.innerWidth < 1024) onClose();
                      }}
                      className="flex items-center gap-2 px-2.5 py-2 rounded-lg text-sm font-medium no-underline hover:bg-[var(--theme-accent-soft)] transition-colors"
                      style={{ color: "var(--text-primary)" }}
                    >
                      <Sparkles className="w-3.5 h-3.5 shrink-0" style={{ color: "var(--theme-accent)" }} />
                      <span className="truncate">{r.query}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* Bottom User Profile */}
        {user && (
          <div className="p-3 flex items-center justify-between gap-2 shrink-0">
            <div className="min-w-0">
              <p className="text-xs font-semibold truncate" style={{ color: "var(--text-primary)" }}>
                {user.name || "Researcher"}
              </p>
              <p className="text-[11px] truncate" style={{ color: "var(--text-secondary)" }}>
                {user.email}
              </p>
            </div>
            <button
              type="button"
              onClick={logout}
              title="Sign Out"
              aria-label="Sign Out"
              className="p-2 rounded-lg hover:bg-red-500/10 hover:text-red-500 transition cursor-pointer shrink-0"
              style={{ color: "var(--text-secondary)" }}
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        )}
      </aside>
    </>
  );
}
