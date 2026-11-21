import { createRoot } from "react-dom/client";
import "./styles/tokens.css";
import { PulseChip, type PulseChipWorkoutCategory } from "./components/ui/pulse-chip";

const categories: PulseChipWorkoutCategory[] = ["strength", "cardio", "mobility", "sport"];

function Preview() {
  return (
    <main>
      <h1>Pulse Chip · Edition 04</h1>
      <p>Source CSS specimens. Descriptive labels, not controls.</p>
      <p>White coloured-fill text, nowrap and 18px line-height are intentional source matches.</p>
      {(["light", "dark"] as const).map(theme => (
        <section key={theme} data-theme={theme} aria-label={`${theme} theme chip specimens`}>
          <h2>{theme === "light" ? "Light" : "Dark"} theme</h2>
          <h3>Six variants</h3>
          <div className="pulse-chip-preview-row">
            <PulseChip>Week 12</PulseChip>
            <PulseChip variant="brand">3 day streak</PulseChip>
            <PulseChip variant="flame">+12% this week</PulseChip>
            <PulseChip variant="outline">All teams</PulseChip>
            <PulseChip variant="live-pulse">Live</PulseChip>
            <PulseChip variant="workout-type" category="strength">Strength</PulseChip>
          </div>
          <h3>Workout categories</h3>
          <div className="pulse-chip-preview-row">
            {categories.map(category => (
              <PulseChip key={category} variant="workout-type" category={category}>
                {category.charAt(0).toUpperCase() + category.slice(1)}
              </PulseChip>
            ))}
          </div>
          <h3>Inline metadata</h3>
          <p>
            Morning training <PulseChip variant="outline">My region</PulseChip>
          </p>
          <p>Emulate prefers-reduced-motion: reduce to stop the live dot animation.</p>
        </section>
      ))}
    </main>
  );
}

if (import.meta.env.DEV) {
  const root = document.getElementById("root");
  if (root) createRoot(root).render(<Preview />);
}
