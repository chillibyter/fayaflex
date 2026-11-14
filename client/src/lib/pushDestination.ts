/** Only app-relative, known screens; never an external URL from push data. */
export function pushDestination(value: unknown): string | null {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return null;
  const url = new URL(value, "https://fayaflex.invalid");
  if (url.origin !== "https://fayaflex.invalid") return null;
  if (!/^\/(?:teams(?:\/[^/]+(?:\/victory-wall)?)?|global-challenges(?:\/[^/]+)?|feed|leaderboard|track|messages(?:\/[^/]+)?|notifications(?:\/settings)?)\/?$/.test(url.pathname)) return null;
  url.searchParams.delete("fromPush");
  return `${url.pathname}${url.search}${url.hash}`;
}
