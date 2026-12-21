import React from "react";
import { useTheme, type AppTheme } from "../context/ThemeContext";

interface DocuLensLogoProps {
  className?: string;
  size?: number;
}

const LOGO_PALETTES: Record<
  AppTheme,
  { start: string; mid: string; end: string; fold: string; lines: string; lens: string }
> = {
  light: {
    start: "#1D4ED8",
    mid: "#2563EB",
    end: "#0284C7",
    fold: "#BFDBFE",
    lines: "#2563EB",
    lens: "#0284C7",
  },
  dark: {
    start: "#C2410C",
    mid: "#EA580C",
    end: "#F59E0B",
    fold: "#FED7AA",
    lines: "#EA580C",
    lens: "#D97706",
  },
  sunset: {
    start: "#BE185D",
    mid: "#EC4899",
    end: "#9333EA",
    fold: "#FBCFE8",
    lines: "#DB2777",
    lens: "#DB2777",
  },
  green: {
    start: "#047857",
    mid: "#10B981",
    end: "#65A30D",
    fold: "#A7F3D0",
    lines: "#059669",
    lens: "#047857",
  },
};

export const DocuLensLogo: React.FC<DocuLensLogoProps> = ({
  className = "w-7 h-7",
  size,
}) => {
  const { theme } = useTheme();
  const palette = LOGO_PALETTES[theme] || LOGO_PALETTES.light;
  const gradId = `doculens-grad-${theme}`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 40 40"
      width={size}
      height={size}
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id={gradId} x1="4" y1="4" x2="36" y2="36" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={palette.start} />
          <stop offset="55%" stopColor={palette.mid} />
          <stop offset="100%" stopColor={palette.end} />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="36" height="36" rx="10" fill={`url(#${gradId})`} />
      {/* Document page */}
      <path
        d="M12 10.5C12 9.67 12.67 9 13.5 9H21.5L26.5 14V27.5C26.5 28.33 25.83 29 25 29H13.5C12.67 29 12 28.33 12 27.5V10.5Z"
        fill="white"
        fillOpacity="0.96"
      />
      <path d="M21.5 9V14H26.5" fill={palette.fold} />
      {/* Text lines */}
      <rect x="14.5" y="16.5" width="7" height="1.6" rx="0.8" fill={palette.lines} fillOpacity="0.6" />
      <rect x="14.5" y="19.8" width="5.5" height="1.6" rx="0.8" fill={palette.lines} fillOpacity="0.6" />
      {/* Magnifying lens */}
      <circle cx="24.5" cy="24.5" r="5" fill={palette.lens} stroke="white" strokeWidth="1.8" />
      <path d="M28.2 28.2L31.5 31.5" stroke="white" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
};

export default DocuLensLogo;
