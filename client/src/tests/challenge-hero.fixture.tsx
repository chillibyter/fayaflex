import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { AuthProvider } from "../hooks/use-auth";
import { queryClient } from "../lib/queryClient";
import { GlobalChallengeHeroCard } from "../components/GlobalChallengeHeroCard";
import "../styles/tokens.css";

// Browser-only isolated fixture. Imported by a test-fulfilled document, never
// by App or any production route. The real auth/hook APIs are intercepted by tests.
queryClient.setDefaultOptions({
  queries: { retry: false, refetchOnWindowFocus: false },
  mutations: { retry: false },
});
document.body.style.cssText = "margin:0;background:var(--bg);color:var(--ink)";
const host = document.createElement("main");
host.style.cssText = "box-sizing:border-box;max-width:460px;margin:0 auto;padding:24px 16px;min-height:100dvh";
document.body.append(host);
const root = createRoot(host);
root.render(<QueryClientProvider client={queryClient}><AuthProvider><GlobalChallengeHeroCard /></AuthProvider></QueryClientProvider>);
Object.assign(window, {
  heroFixture: {
    refreshAuth: () => queryClient.invalidateQueries({ queryKey: ["/api/auth/user"], exact: true }),
    refreshList: () => queryClient.invalidateQueries({ queryKey: ["/api/global-challenges"], exact: false }),
    refreshDetail: () => queryClient.invalidateQueries({ predicate: query => String(query.queryKey[0]).startsWith("/api/global-challenges/") }),
    unmount: () => root.unmount(),
  },
});
