import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AlertCircle, Eye, EyeOff } from "lucide-react";
import SocialLoginButtons from "./SocialLoginButtons";
import DocuLensLogo from "../DocuLensLogo";
import { useAuth } from "../../context/AuthContext";

export const AUTH_INPUT_CLASS =
  "w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--surface-card)]/65 backdrop-blur-md text-sm font-medium text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-none focus:ring-2 focus:ring-[var(--theme-accent)] transition";

interface AuthCardProps {
  title: string;
  mode: "signin" | "signup";
  returnTo: string;
  error: string | null;
  onError: (err: string) => void;
  footerPrompt: string;
  footerLinkLabel: string;
  footerLinkTo: string;
  footerLinkState?: unknown;
  children: React.ReactNode;
}

/**
 * Centered glassmorphic Auth Card over an ultra-grand blurred multi-gradient backdrop.
 */
export function AuthCard({
  title,
  mode,
  returnTo,
  error,
  onError,
  footerPrompt,
  footerLinkLabel,
  footerLinkTo,
  footerLinkState,
  children,
}: AuthCardProps) {
  const navigate = useNavigate();
  const { enterGuestMode } = useAuth();

  const handleGuestVisit = () => {
    enterGuestMode();
    navigate(returnTo || "/dashboard", { replace: true });
  };

  return (
    <div
      className="relative min-h-dvh w-full flex items-center justify-center p-4 sm:p-6 overflow-hidden"
      style={{ background: "var(--gradient-page-bg)" }}
    >
      {/* Ultra-grand blurred ambient gradient orbs */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-32 -left-32 w-[460px] h-[460px] rounded-full blur-3xl opacity-45"
        style={{ background: "var(--gradient-accent-btn)" }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-36 -right-32 w-[500px] h-[500px] rounded-full blur-3xl opacity-40"
        style={{ background: "var(--theme-accent-2, var(--theme-accent))" }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[620px] h-[340px] rounded-full blur-3xl opacity-25"
        style={{ background: "var(--theme-accent)" }}
      />

      {/* Frosted translucent glass card over blurred gradient backdrop */}
      <div
        style={{
          background: "color-mix(in srgb, var(--surface-card) 32%, transparent)",
          backdropFilter: "blur(26px) saturate(160%)",
          WebkitBackdropFilter: "blur(26px) saturate(160%)",
          borderRadius: "24px 10px 24px 10px",
          border: "3px solid var(--card-border-color)",
          boxShadow: "var(--card-shadow)",
        }}
        className="doculens-edge-glow doculens-edge-glow-thick relative z-10 w-full max-w-[460px] p-6 sm:p-9 overflow-hidden animate-fade-in-up"
      >
        <div className="flex flex-col items-center text-center mb-6">
          <Link to="/" className="inline-flex items-center gap-2.5 mb-3 group no-underline">
            <DocuLensLogo className="w-9 h-9 shrink-0 transition-transform duration-200 group-hover:scale-105" />
            <span
              className="font-bold text-xl tracking-tight"
              style={{ color: "var(--text-primary)" }}
            >
              DocuLens AI
            </span>
          </Link>
          <h1
            className="text-xl sm:text-2xl font-serif-heading font-semibold"
            style={{ color: "var(--text-primary)" }}
          >
            {title}
          </h1>
          <p className="text-xs mt-1" style={{ color: "var(--text-secondary)" }}>
            AI-Powered Academic Research &amp; Hybrid RAG Platform
          </p>
        </div>

        {children}

        <SocialLoginButtons
          mode={mode}
          returnTo={returnTo}
          onError={onError}
          className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3 mt-4"
        />

        <button
          type="button"
          onClick={handleGuestVisit}
          className="mt-3 w-full py-2.5 px-4 rounded-xl border border-[var(--border-default)] bg-[var(--surface-card)]/45 hover:bg-[var(--surface-card)]/70 backdrop-blur-md text-xs font-semibold transition cursor-pointer flex items-center justify-center gap-2"
          style={{ color: "var(--text-primary)" }}
        >
          <Eye className="w-3.5 h-3.5 shrink-0" />
          <span>Continue as Guest (View Only)</span>
        </button>

        {error && (
          <div className="mt-3 w-full p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2 transition-all">
            <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
            <span className="leading-tight">{error}</span>
          </div>
        )}

        <p className="mt-5 text-center text-xs" style={{ color: "var(--text-secondary)" }}>
          {footerPrompt}{" "}
          <Link
            to={footerLinkTo}
            state={footerLinkState}
            className="font-semibold hover:underline"
            style={{ color: "var(--theme-accent)" }}
          >
            {footerLinkLabel}
          </Link>
        </p>
      </div>
    </div>
  );
}

interface PasswordInputProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  autoComplete: string;
  disabled?: boolean;
  minLength?: number;
}

/**
 * Password field with accessible show/hide visibility toggle.
 */
export function PasswordInput({
  id,
  value,
  onChange,
  placeholder,
  autoComplete,
  disabled,
  minLength,
}: PasswordInputProps) {
  const [showPassword, setShowPassword] = useState(false);

  return (
    <div className="relative">
      <input
        id={id}
        type={showPassword ? "text" : "password"}
        required
        minLength={minLength}
        autoComplete={autoComplete}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        disabled={disabled}
        className={`${AUTH_INPUT_CLASS} pr-10`}
      />
      <button
        type="button"
        onClick={() => setShowPassword((prev) => !prev)}
        aria-label={showPassword ? "Hide password" : "Show password"}
        className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-secondary)] hover:text-[var(--text-primary)] p-1 transition cursor-pointer"
      >
        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
      </button>
    </div>
  );
}
