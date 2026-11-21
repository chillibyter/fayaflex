import { createRoot } from "react-dom/client";
import "./styles/tokens.css";
import {
  PulseStatBadge,
  type PulseStatBadgeVariant,
  type PulseStatBadgeValueStyle,
} from "./components/ui/pulse-stat-badge";

const variants: PulseStatBadgeVariant[] = ["default", "brand", "inverse", "flame"];
const valueStyles: PulseStatBadgeValueStyle[] = ["mono", "display"];

function Preview() {
  return (
    <main>
      <h1>Pulse Stat Badge · Edition 04</h1>
      <p>Static design fixtures only, not live fitness data. Mono is the default.</p>
      <p>Direction is written as well as coloured. Coloured fills use dark ink; inverse uses its own light ink.</p>
      {(["light", "dark"] as const).map(theme => (
        <section key={theme} data-theme={theme} aria-label={`${theme} theme stat specimens`}>
          <h2>{theme === "light" ? "Light" : "Dark"} theme</h2>
          {variants.map(variant => (
            <div key={variant}>
              <h3>{variant}</h3>
              {valueStyles.map(valueStyle => (
                <div key={valueStyle}>
                  <h4>{valueStyle}</h4>
                  <div className="pulse-stat-preview-row">
                    <PulseStatBadge variant={variant} valueStyle={valueStyle} label="This week" value="4,820" delta={{ value: "18%", direction: "up" }} />
                    <PulseStatBadge variant={variant} valueStyle={valueStyle} label="Peak pace" value="5:42" delta={{ value: "8 seconds", direction: "down" }} />
                    <PulseStatBadge variant={variant} valueStyle={valueStyle} label="Sessions completed" value={0} delta={{ value: "0 sessions", direction: "neutral" }} />
                    <PulseStatBadge variant={variant} valueStyle={valueStyle} label="Team total · no delta" value="40,366" />
                    <PulseStatBadge variant={variant} valueStyle={valueStyle} label="A deliberately long team activity label that should wrap on narrow screens" value="12345678901234567890 steps recorded" delta={{ value: "A deliberately long change description that must wrap without clipping", direction: "up" }} />
                  </div>
                </div>
              ))}
            </div>
          ))}
        </section>
      ))}
    </main>
  );
}

if (import.meta.env.DEV) {
  const root = document.getElementById("root");
  if (root) createRoot(root).render(<Preview />);
}
