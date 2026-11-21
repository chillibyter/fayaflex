import { useState } from "react";
import { createRoot } from "react-dom/client";
import "./styles/tokens.css";
import { PulseIntensityBar } from "./components/ui/pulse-intensity-bar";

const fixtures = [
  { label: "Zero", value: 0 },
  { label: "Warm-up", value: 22 },
  { label: "Working", value: 55 },
  { label: "Pushing", value: 80 },
  { label: "Peak", value: 96 },
  { label: "Complete", value: 100 },
  { label: "Negative input −18 · clamped to 0%", value: -18 },
  { label: "Input 124 · clamped to 100%", value: 124 },
  { label: "NaN input", value: Number.NaN },
  { label: "Positive infinity input", value: Number.POSITIVE_INFINITY },
  { label: "Negative infinity input", value: Number.NEGATIVE_INFINITY },
];

function Preview() {
  const [value, setValue] = useState(55);
  return (
    <main>
      <h1>Pulse Intensity Bar · Edition 04</h1>
      <p>Static fixtures. Gradient stretches over the fill; width transitions over 400ms.</p>
      <p>Nonfinite values show Unavailable, with no determinate aria-valuenow. Reduced motion disables the transition.</p>
      {(["light", "dark"] as const).map(theme => (
        <section key={theme} data-theme={theme} aria-label={`${theme} theme intensity specimens`}>
          <h2>{theme === "light" ? "Light" : "Dark"} theme</h2>
          <label htmlFor={`intensity-range-${theme}`}>Adjust interactive intensity</label>
          <input
            id={`intensity-range-${theme}`}
            type="range"
            min={0}
            max={100}
            step={1}
            value={value}
            onChange={event => setValue(Number(event.currentTarget.value))}
          />
          <PulseIntensityBar label="Interactive intensity" value={value} />
          {fixtures.map(fixture => <PulseIntensityBar key={fixture.label} {...fixture} />)}
          <h3>Without visible header · accessible name Intensity</h3>
          <PulseIntensityBar value={55} />
          <h3>Unavailable without label</h3>
          <PulseIntensityBar value={Number.NaN} />
        </section>
      ))}
    </main>
  );
}

if (import.meta.env.DEV) {
  const root = document.getElementById("root");
  if (root) createRoot(root).render(<Preview />);
}
