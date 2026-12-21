import { motion } from "framer-motion";
import {
  CheckCircle2,
  Compass,
  Layers,
  MessageSquareText,
  Search,
  UserRound,
} from "lucide-react";
import { featureCards } from "../data/featureCards";

const CARD_ICONS = [Compass, Search, CheckCircle2, Layers, MessageSquareText];

export default function HowItWorksSection() {
  return (
    <section aria-label="How DocuLens AI works" className="w-full py-4 sm:py-6">
      {/* Compact Researcher Hub Header */}
      <div className="flex flex-col items-center text-center max-w-2xl mx-auto mb-8 sm:mb-10 px-2">
        <div
          className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full border text-xs font-bold uppercase tracking-wider mb-3"
          style={{
            backgroundColor: "var(--theme-accent-soft)",
            color: "var(--theme-accent)",
            borderColor: "var(--card-border-color)",
          }}
        >
          <UserRound className="w-3.5 h-3.5" />
          Researcher Workflow
        </div>
        <h2
          className="font-serif-heading font-semibold text-2xl sm:text-3xl tracking-compact"
          style={{ color: "var(--text-primary)" }}
        >
          Five focused stages, one clear pipeline
        </h2>
        <p
          className="text-sm sm:text-base mt-2"
          style={{ color: "var(--text-secondary)" }}
        >
          Every step is designed for speed, transparency, and verifiable academic citations.
        </p>
      </div>

      {/* Balanced 3-over-2 Centered Bento Grid (never overlaps, never truncates) */}
      <div className="flex flex-wrap justify-center gap-5 max-w-[1080px] mx-auto">
        {featureCards.map((card, index) => {
          const Icon = CARD_ICONS[index] || Compass;
          return (
            <motion.article
              key={card.id}
              id={card.id}
              initial={{ opacity: 0, y: 12 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.2 }}
              transition={{ duration: 0.3, delay: index * 0.05 }}
              className="doculens-box w-full sm:w-[calc(50%-0.625rem)] lg:w-[calc(33.333%-0.85rem)] p-5 sm:p-6 flex flex-col justify-between gap-3"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span
                      className="p-2 rounded-xl shrink-0"
                      style={{
                        backgroundColor: "var(--theme-accent-soft)",
                        color: "var(--theme-accent)",
                      }}
                    >
                      <Icon className="w-4 h-4" />
                    </span>
                    <h3
                      className="font-serif-heading font-semibold text-lg leading-tight"
                      style={{ color: "var(--text-primary)" }}
                    >
                      {card.heading}
                    </h3>
                  </div>
                  <span
                    className="text-xs font-bold px-2 py-0.5 rounded-full border"
                    style={{
                      backgroundColor: "var(--theme-accent-soft)",
                      color: "var(--theme-accent)",
                      borderColor: "var(--card-border-color)",
                    }}
                  >
                    0{index + 1}
                  </span>
                </div>

                <p
                  className="text-xs sm:text-sm font-semibold"
                  style={{ color: "var(--theme-accent)" }}
                >
                  {card.subheading}
                </p>

                <p
                  className="text-sm leading-relaxed"
                  style={{ color: "var(--text-secondary)" }}
                >
                  {card.description}
                </p>
              </div>
            </motion.article>
          );
        })}
      </div>
    </section>
  );
}
