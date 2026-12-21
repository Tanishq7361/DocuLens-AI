import { useState } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { Eye, Flower2, Leaf, Moon, PanelLeftOpen, Sun } from "lucide-react";
import AppSidebar from "../components/AppSidebar";
import { cn } from "../lib/utils";
import { isLocalPreviewEnabled } from "../lib/localPreview";
import { useTheme, type AppTheme } from "../context/ThemeContext";
import { useAuth } from "../context/AuthContext";

export default function MainLayout() {
  const location = useLocation();
  const isHome = location.pathname === "/";
  const searchParams = new URLSearchParams(location.search);
  const hasReviewId = Boolean(searchParams.get("review_id"));
  const isChatWorkspace =
    (location.pathname.toLowerCase() === "/chat" ||
      (searchParams.get("tab") || "").toLowerCase() === "chat") &&
    hasReviewId;

  const [isSidebarOpen, setIsSidebarOpen] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth >= 1024 : true
  );
  const { theme, setTheme } = useTheme();
  const { isGuest, logout } = useAuth();

  const themeOptions: { id: AppTheme; label: string; Icon: typeof Sun }[] = [
    { id: "light", label: "Aurora Light theme", Icon: Sun },
    { id: "dark", label: "Obsidian Dark theme", Icon: Moon },
    { id: "sunset", label: "Rose Pink theme", Icon: Flower2 },
    { id: "green", label: "Emerald Forest theme", Icon: Leaf },
  ];

  if (isHome) {
    return <Outlet />;
  }

  return (
    <div
      id="main-layout"
      className="relative flex h-dvh w-full overflow-hidden font-sans-ui text-[var(--text-primary)] transition-colors duration-300"
      style={{
        backgroundColor: "var(--color-surface)",
        background: "var(--gradient-page-bg)",
      }}
    >
      {/* Crystal-Glass Left Sidebar */}
      <AppSidebar isOpen={isSidebarOpen} onClose={() => setIsSidebarOpen(false)} />

      {/* Right Full-Width Content Area */}
      <div className="relative z-10 flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {/* Seamless Glass Workspace Top Bar */}
        <header
          className="flex items-center justify-between px-4 sm:px-6 py-2.5 shrink-0"
          style={{
            background: "color-mix(in srgb, var(--surface-card) 6%, transparent)",
            backdropFilter: "blur(16px)",
            WebkitBackdropFilter: "blur(16px)",
            borderBottom: "1px solid color-mix(in srgb, var(--border-default) 22%, transparent)",
          }}
        >
          <div className="flex items-center gap-2.5">
            {!isSidebarOpen && (
              <button
                type="button"
                onClick={() => setIsSidebarOpen(true)}
                aria-label="Open sidebar"
                className="p-2 rounded-xl border border-[var(--border-default)] hover:border-[var(--theme-accent)] transition cursor-pointer"
                style={{ color: "var(--text-primary)" }}
              >
                <PanelLeftOpen className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsSidebarOpen((prev) => !prev)}
              aria-label="Toggle sidebar"
              className="lg:hidden p-2 rounded-xl border border-[var(--border-default)] hover:border-[var(--theme-accent)] transition cursor-pointer"
              style={{ color: "var(--text-primary)" }}
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>
            <span
              className="text-sm font-semibold tracking-tight"
              style={{ color: "var(--text-primary)" }}
            >
              DocuLens AI Workspace
            </span>
          </div>

          {/* Theme Switcher */}
          <div
            role="group"
            aria-label="Theme selector"
            className="inline-flex items-center p-0.5 rounded-full border border-[var(--border-default)] bg-[var(--surface-card)]/90 shadow-2xs"
          >
            {themeOptions.map(({ id, label, Icon }) => {
              const active = theme === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTheme(id)}
                  aria-label={label}
                  aria-pressed={active}
                  title={label}
                  className={cn(
                    "p-1.5 rounded-full transition-all duration-150 cursor-pointer",
                    active
                      ? "doculens-btn-gradient shadow-xs"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  )}
                >
                  <Icon className="w-3.5 h-3.5" />
                </button>
              );
            })}
          </div>
        </header>

        {isGuest && (
          <div
            role="status"
            data-testid="guest-mode-banner"
            className="w-full px-4 py-1.5 flex items-center justify-center gap-2 text-xs font-medium backdrop-blur-md shrink-0"
            style={{
              background: "transparent",
              borderBottom: "1px solid color-mix(in srgb, var(--border-default) 16%, transparent)",
              color: "var(--text-primary)",
            }}
          >
            <Eye className="w-3.5 h-3.5 shrink-0" style={{ color: "var(--theme-accent)" }} />
            <span>Guest Mode (View Only) — You can explore all tabs, but uploads and edits are disabled.</span>
            <Link
              to="/login"
              onClick={logout}
              className="font-semibold underline hover:opacity-80 transition"
              style={{ color: "var(--theme-accent)" }}
            >
              Sign in
            </Link>
          </div>
        )}

        {isLocalPreviewEnabled() && (
          <div
            data-testid="local-preview-banner"
            className="w-full px-4 py-1.5 text-center text-xs font-medium bg-amber-50 text-amber-900 border-b border-amber-200 shrink-0"
          >
            Local Development Preview Mode (localhost only) — mock preview data is used when the backend API is unavailable.
          </div>
        )}

        <main
          className={cn(
            "flex-1 w-full min-h-0",
            isChatWorkspace ? "flex flex-col overflow-hidden" : "overflow-y-auto"
          )}
        >
          <Outlet />
        </main>
      </div>
    </div>
  );
}
