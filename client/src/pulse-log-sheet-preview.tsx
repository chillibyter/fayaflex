import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./styles/tokens.css";
import LogSheet from "./components/LogSheet";
import { PulseButton } from "./components/ui/pulse-button";

function Preview() {
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  return (
    <main>
      <h1>Pulse LogSheet</h1>
      <p>Choose a real logging flow. No activity is created and no health sync is performed by this sheet.</p>
      <div className="pulse-log-sheet-preview-actions">
        <PulseButton aria-haspopup="dialog" onClick={() => setOpen(true)}>Log activity</PulseButton>
        <PulseButton variant="secondary" onClick={() => setTheme(value => value === "light" ? "dark" : "light")}>
          Switch to {theme === "light" ? "dark" : "light"} theme
        </PulseButton>
      </div>
      <p>Use Tab to inspect focus trapping. Escape, Close or the overlay dismisses and returns focus to the trigger.</p>
      <p>Sync opens /track?tab=devices. Log manually opens /track?tab=manual. These links leave the preview and enter the real app, where normal authentication applies.</p>
      <p>Try a narrow viewport, a short viewport and reduced motion. This standalone entry does not initialize app authentication, analytics or fixture data.</p>
      <LogSheet open={open} onOpenChange={setOpen} />
    </main>
  );
}

if (import.meta.env.DEV) {
  const root = document.getElementById("root");
  if (root) createRoot(root).render(<Preview />);
}
