import { Capacitor } from "@capacitor/core";
import { Haptics, NotificationType } from "@capacitor/haptics";
import { getSyncStatus, subscribeSyncStatus, type SyncObservation, type SyncProvider } from "./sync-status";

/** A silent baseline on every mount/account change. Never replay stored success.
 * Synchronous observation catches even begin/finish in the same React batch.
 * Only attempts first observed here can celebrate; terminal consumption happens
 * even when hidden, so foregrounding cannot replay background results.
 */
export function observeSyncCelebrations(
  userId: string,
  onConfirmed: (observation: SyncObservation) => void,
  isForeground: () => boolean,
  now: () => number = Date.now,
) {
  let previous = getSyncStatus(userId);
  const pending = new Map<SyncProvider, number>();
  return subscribeSyncStatus(() => {
    const snapshot = getSyncStatus(userId);
    const before = previous;
    previous = snapshot;
    for (const observation of Object.values(snapshot)) {
      if (!observation) continue;
      const { provider, attempt, state, at } = observation;
      if (state === "syncing") {
        if (before[provider]?.attempt !== attempt) pending.set(provider, attempt);
        continue;
      }
      if (pending.get(provider) !== attempt) continue;
      pending.delete(provider);
      const started = before[provider];
      const time = now();
      if (state === "data_synced" && started?.state === "syncing"
        && Number.isFinite(at) && at <= time && time - at <= 10_000
        && Number.isFinite(started.at) && started.at <= at && time - started.at < 5 * 60_000
        && isForeground()) onConfirmed(observation);
    }
    // Account cleanup may remove a snapshot while an upload is still resolving.
    for (const provider of Array.from(pending.keys())) {
      if (!snapshot[provider]) pending.delete(provider);
    }
  });
}

/** No web vibration fallback, permissions or failure UI for optional feedback. */
export async function syncSuccessHaptic(
  platform: Pick<typeof Capacitor, "isNativePlatform" | "isPluginAvailable"> = Capacitor,
  haptics: Pick<typeof Haptics, "notification"> = Haptics,
) {
  try {
    if (platform.isNativePlatform() && platform.isPluginAvailable("Haptics")) {
      await haptics.notification({ type: NotificationType.Success });
    }
  } catch { /* An unsupported/disabled haptic must not change a confirmed sync. */ }
}
