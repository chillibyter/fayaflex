import { useEffect } from "react";
import { useLocation } from "wouter";
import { pushDestination } from "@/lib/pushDestination";

export function usePushDestination(signedIn: boolean, loading: boolean) {
  const [, navigate] = useLocation();
  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      const direct = url.searchParams.get("fromPush") === "1"
        ? pushDestination(url.pathname + url.search + url.hash) : null;
      if (direct) sessionStorage.setItem("fayaflex_push_destination", direct);
      if (loading || !signedIn) return;
      const target = pushDestination(sessionStorage.getItem("fayaflex_push_destination"));
      sessionStorage.removeItem("fayaflex_push_destination");
      if (target) navigate(target, { replace: true });
    } catch { /* Storage failure cannot block login. */ }
  }, [signedIn, loading, navigate]);
}
