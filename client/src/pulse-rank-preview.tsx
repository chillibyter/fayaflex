import { createRoot } from "react-dom/client";
import "./styles/tokens.css";
import { PulseRank, type PulseRankSize } from "./components/ui/pulse-rank";

const sizes: PulseRankSize[] = ["sm", "md", "lg"];
const ranks = [1, 2, 3, 4, 12, 99];
const invalidFixtures = [
  { label: "Zero", rank: 0 },
  { label: "Negative zero", rank: -0 },
  { label: "Negative integer", rank: -1 },
  { label: "Fraction below one", rank: 0.5 },
  { label: "Fraction above one", rank: 1.5 },
  { label: "NaN", rank: Number.NaN },
  { label: "Positive infinity", rank: Number.POSITIVE_INFINITY },
  { label: "Negative infinity", rank: Number.NEGATIVE_INFINITY },
  { label: "Above maximum safe integer", rank: Number.MAX_SAFE_INTEGER + 1 },
];

function Preview() {
  return (
    <main>
      <h1>Pulse Rank · Edition 04</h1>
      <p>Ranks 1–3: brand green and white. Rank 4 onward: neutral.</p>
      <p>Positive safe integers only. Invalid values render no span or placement.</p>
      {(["light", "dark"] as const).map(theme => (
        <section key={theme} data-theme={theme} aria-label={`${theme} theme rank specimens`}>
          <h2>{theme === "light" ? "Light" : "Dark"} theme</h2>
          {sizes.map(size => (
            <div key={size}>
              <h3>{size}{size === "md" ? " · default" : ""}</h3>
              <div className="pulse-rank-preview-row">
                {ranks.map(rank => <PulseRank key={rank} rank={rank} size={size} />)}
              </div>
            </div>
          ))}
          <h3>Invalid boundary fixtures</h3>
          <p>Each fixture below must contain only its label, with no rank circle.</p>
          <div className="pulse-rank-preview-fixtures">
            {invalidFixtures.map(({ label, rank }) => (
              <div key={label} data-invalid-rank={label}>
                {label}: <PulseRank rank={rank} />
              </div>
            ))}
          </div>
        </section>
      ))}
    </main>
  );
}

if (import.meta.env.DEV) {
  const root = document.getElementById("root");
  if (root) createRoot(root).render(<Preview />);
}
