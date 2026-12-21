import promoPoster from "../images/promo_poster.webp";

const DEFAULT_PROMO_VIDEO_URL = "";

export const PROMO_VIDEO_CONFIG = {
  src: import.meta.env.VITE_PROMO_VIDEO_URL?.trim() || DEFAULT_PROMO_VIDEO_URL,
  poster: promoPoster,
  width: 1512,
  height: 1080,
  durationLabel: "0:45",
} as const;
