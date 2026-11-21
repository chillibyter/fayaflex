import "./styles/tokens.css";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { initializeAuth } from "./lib/queryClient";
import { initTheme } from "./lib/theme";
import { initPulseAnalytics } from "./lib/pulse-analytics";

async function bootstrap() {
  initTheme();
  void initPulseAnalytics();
  try {
    await initializeAuth();
  } catch (error) {
    console.error("[App] Failed to initialize auth:", error);
  }
  createRoot(document.getElementById("root")!).render(<App />);
}

bootstrap();
