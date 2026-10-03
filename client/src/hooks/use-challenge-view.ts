import { useSyncExternalStore } from "react";

const eventName = "fayaflex-challenge-view";
const fallback = new Map<string, boolean>();
const subscribe = (listener: () => void) => {
  window.addEventListener(eventName, listener);
  return () => window.removeEventListener(eventName, listener);
};

/** Presentation only: never changes the signed-in account or API authorization. */
export function useChallengeView(canManage: boolean, userId?: string) {
  const key = `fayaflex:challenge-view:${userId ?? "anonymous"}`;
  const normalView = useSyncExternalStore(subscribe, () => {
    try { return sessionStorage.getItem(key) === "normal"; }
    catch { return fallback.get(key) ?? false; }
  }, () => false);
  const setOwnerView = (ownerView: boolean) => {
    if (!canManage || !userId) return;
    fallback.set(key, !ownerView);
    try { sessionStorage.setItem(key, ownerView ? "owner" : "normal"); } catch { /* Session-only memory fallback. */ }
    window.dispatchEvent(new Event(eventName));
  };
  return { ownerView: canManage && !normalView, setOwnerView };
}