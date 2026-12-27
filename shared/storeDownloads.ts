export const metrics = {
  apple: "first_time_downloads",
  google: "first_time_installers",
} as const;
export type Store = keyof typeof metrics;
export type Count = number | "withheld" | "missing";
export type Entry = { campaign: string; value: Count }; // empty campaign is the store total
export type Snapshot = { store: Store; day: string; entries: Entry[] };
export type Change = Snapshot & {
  previous: Entry[];
  action: "new" | "replace" | "unchanged";
};
export const header = (store: Store) => `date,scope,campaign,${metrics[store]}`;
export function shift(day: string, days: number) {
  return new Date(Date.parse(day) + days * 86400000).toISOString().slice(0, 10);
}
export function latestDay(store: Store, now = new Date()) {
  const zone = store === "google" ? "America/Los_Angeles" : "UTC";
  return shift(
    new Intl.DateTimeFormat("sv-SE", { timeZone: zone }).format(now),
    -1,
  );
}
export function compareDownloads(rows: Snapshot[], end: string, days: number) {
  const start = shift(end, 1 - days),
    prior = shift(start, -days);
  const periods = [
    { from: prior, to: shift(start, -1) },
    { from: start, to: end },
  ];
  const campaigns = new Map<string, Map<string, Count>>([["", new Map()]]);
  for (const row of rows) {
    if (row.day < prior || row.day > end) continue;
    for (const { campaign, value } of row.entries) {
      if (!campaigns.has(campaign)) campaigns.set(campaign, new Map());
      campaigns.get(campaign)!.set(row.day, value);
    }
  }
  const result = Array.from(campaigns, ([campaign, values]) => {
    const readings = periods.map(({ from }) => {
      let sum = 0,
        missing = 0,
        withheld = 0;
      for (let i = 0; i < days; i++) {
        const n = values.get(shift(from, i));
        if (typeof n === "number") sum += n;
        else if (n === "withheld") withheld++;
        else missing++;
      }
      return { value: missing || withheld ? null : sum, missing, withheld };
    });
    const [a, b] = readings.map((r) => r.value);
    return {
      campaign,
      readings,
      delta: a === null || b === null ? null : b - a,
    };
  });
  return { periods, result };
}
