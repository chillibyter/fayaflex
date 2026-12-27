// Navigation state is local to browser history. Only these labels leave the client.
export function discoverySource(state: unknown, hash: string) {
  const source = (state as { challengeSource?: unknown } | null)
    ?.challengeSource;
  if (source === "home" || source === "list") return source;
  return hash === "#join"
    ? "direct_join"
    : hash === "#standings"
      ? "direct_standings"
      : "direct";
}

export function challengeSection(hash: string) {
  return hash === "#join" ? "join" : hash === "#standings" ? "standings" : null;
}

/** A page instance, not a query response, owns an impression. Keys never enter analytics. */
export class DiscoveryVisit {
  private viewed = false;
  private hash = "";
  private opened = false;

  view() {
    if (this.viewed) return false;
    this.viewed = true;
    return true;
  }

  // Only consume an anchor once the corresponding element actually exists.
  navigate(hash: string, focus: (target: "join" | "standings") => boolean) {
    if (this.hash === hash) return false;
    const target = challengeSection(hash);
    if (!target) {
      this.hash = hash;
      return false;
    }
    if (!focus(target)) return false;
    this.hash = hash;
    return target === "standings" && this.open("anchor");
  }

  open(method: "anchor" | "shortcut" | "category") {
    // Switching categories inside an already-open board isn't another opening.
    if (method === "category" && this.opened) return false;
    this.opened = true;
    return true;
  }
}
