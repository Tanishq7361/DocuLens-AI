import Navbar from "../components/Navbar";
import Hero from "../components/Hero";
import HowItWorksSection from "../components/HowItWorksSection";
import Footer from "../components/Footer";

export default function Home() {
  return (
    <div
      className="min-h-dvh flex flex-col font-sans-ui"
      style={{
        background: "var(--gradient-hero-bg)",
      }}
    >
      {/* Sticky Top Navigation */}
      <Navbar />

      {/* Hero Section */}
      <Hero />

      {/* Main Content Area */}
      <main
        className="relative z-10 flex-1 w-full max-w-[var(--container-max-width)] mx-auto px-4 sm:px-6 md:px-12 pt-2 sm:pt-4 pb-10 sm:pb-14 flex flex-col items-center"
        aria-label="How DocuLens AI Works"
      >
        <HowItWorksSection />
      </main>

      {/* Site Footer */}
      <Footer />
    </div>
  );
}
