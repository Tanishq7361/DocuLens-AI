import Button from "./Button";
import DocuLensLogo from "./DocuLensLogo";

export default function Hero() {
  return (
    <section
      className="w-full max-w-[var(--container-max-width)] mx-auto px-4 sm:px-6 md:px-12 pt-8 sm:pt-12 pb-4 sm:pb-6 flex flex-col items-center text-center bg-transparent"
      aria-label="Hero Section"
    >
      <div className="w-full max-w-3xl mx-auto flex flex-col items-center justify-center py-2 sm:py-4">
        <div className="flex items-center gap-2.5 sm:gap-3 select-none mb-4 sm:mb-5">
          <DocuLensLogo className="w-10 h-10 sm:w-12 sm:h-12 md:w-14 md:h-14 shrink-0" />
          <span
            className="font-sans-ui font-bold text-2xl sm:text-4xl md:text-[2.75rem] tracking-compact"
            style={{ color: "var(--text-primary)" }}
          >
            DocuLens AI
          </span>
        </div>

        <h1
          className="font-serif-heading font-semibold tracking-compact leading-[1.12]"
          style={{
            color: "var(--text-primary)",
            fontSize: "clamp(1.85rem, 4.4vw, 3.35rem)",
          }}
        >
          <span className="md:whitespace-nowrap">Autonomous literature reviews,</span>
          <br className="hidden md:inline" /> built for researchers
        </h1>

        <p
          className="font-sans-ui text-sm sm:text-lg md:text-xl mt-4 sm:mt-5 max-w-2xl leading-relaxed tracking-compact px-1"
          style={{ color: "var(--text-secondary)" }}
        >
          Automate paper discovery, extract structured insights, and chat securely with your literature
        </p>

        <div className="mt-6 sm:mt-7 w-full sm:w-auto">
          <Button
            to="/dashboard?tab=research"
            ariaLabel="Get Started Now — open research dashboard"
            className="w-full sm:w-auto text-base sm:text-lg px-7 sm:px-8 py-3.5 sm:py-4 font-semibold tracking-compact rounded-lg shadow-lg shadow-black/25 hover:shadow-xl hover:shadow-black/35"
          >
            Get Started Now →
          </Button>
        </div>
      </div>
    </section>
  );
}
