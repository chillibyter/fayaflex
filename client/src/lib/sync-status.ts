export type SyncProvider = "apple_health" | "android_health" | "huawei_health" | "garmin_connect";
export type SyncOutcome = "data_synced" | "no_new_data" | "failed" | "interrupted";
export interface SyncObservation { provider: SyncProvider; state: SyncOutcome | "syncing"; at: number; attempt: number }
type Snapshot = Partial<Record<SyncProvider, SyncObservation>>;
const empty: Snapshot = Object.freeze({});
const accounts = new Map<string, Snapshot>();
const listeners = new Set<() => void>();
let nextAttempt = 0;
const notify = () => listeners.forEach(listener => listener());
export function subscribeSyncStatus(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }
export function getSyncStatus(userId: string): Snapshot { return accounts.get(userId) ?? empty; }
export function clearSyncStatus(userId: string) { if (accounts.delete(userId)) notify(); }

/** Session-only, account-scoped UI observations. Never analytics or storage.
 * The first terminal result wins; a late result cannot replace a newer attempt.
 */
export function beginSyncStatus(userId: string | undefined, provider: string, now = Date.now()) {
  if (!userId || !["apple_health", "android_health", "huawei_health", "garmin_connect"].includes(provider)) {
    return (_outcome: SyncOutcome) => {};
  }
  const source = provider as SyncProvider;
  const attempt = ++nextAttempt;
  if (!accounts.has(userId) && accounts.size >= 8) accounts.delete(accounts.keys().next().value!);
  accounts.set(userId, { ...getSyncStatus(userId), [source]: { provider: source, state: "syncing", at: now, attempt } });
  notify();
  let finished = false;
  return (outcome: SyncOutcome, at = Date.now()) => {
    if (finished) return;
    finished = true;
    const snapshot = getSyncStatus(userId);
    if (snapshot[source]?.attempt !== attempt) return;
    accounts.set(userId, { ...snapshot, [source]: { provider: source, state: outcome, at, attempt } });
    notify();
  };
}

export const syncProviderNames: Record<SyncProvider, string> = {
  apple_health: "Apple Health", android_health: "Health Connect",
  huawei_health: "Huawei Health", garmin_connect: "Garmin Connect",
};
export interface SourceConnection { provider: SyncProvider; isConnected: boolean }
export function syncStatusView(devices: SourceConnection[], snapshot: Snapshot, now = Date.now()) {
  const connected = devices.filter(source => source.isConnected);
  const observations = connected.flatMap(source => snapshot[source.provider] ? [snapshot[source.provider]!] : [])
    .filter(item => Number.isFinite(item.at) && item.at <= now);
  const pending = observations.find(item => item.state === "syncing" && now - item.at < 5 * 60_000);
  const failed = observations.find(item => item.state === "failed");
  const latest = [...observations].sort((a, b) => b.at - a.at)[0];
  if (!connected.length) return { label: "Connect health data", variant: "outline" as const,
    detail: "No health source is connected. Open connected sources to set one up." };
  if (pending) return { label: `Syncing ${syncProviderNames[pending.provider]}…`, variant: "live-pulse" as const,
    detail: "A sync is in progress on this device. Open connected sources for details." };
  if (failed) return { label: `${syncProviderNames[failed.provider]} needs attention`, variant: "flame" as const,
    detail: "The latest observed sync attempt for this source failed. Open connected sources to retry or review permissions." };
  if (latest?.state === "data_synced") return { label: `${syncProviderNames[latest.provider]} sync confirmed`, variant: "brand" as const,
    detail: "The app acknowledged a sync in this session. This does not verify that every calorie or workout was read." };
  if (latest?.state === "no_new_data") return { label: `${syncProviderNames[latest.provider]} · no new data`, variant: "outline" as const,
    detail: "The last check in this session returned no new data. This does not prove permission was denied or all activity is present." };
  return { label: "Review sync status", variant: "default" as const,
    detail: "A health source is connected, but no completed sync is confirmed in this session. Connection timestamps are not proof of a successful sync." };
}
