import { useEffect, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { App as CapApp } from "@capacitor/app";
import { Check, X } from "lucide-react";
import { PulseButton } from "@/components/ui/pulse-button";
import { observeSyncCelebrations, syncSuccessHaptic } from "@/lib/sync-celebration";
import { syncProviderNames, type SyncObservation } from "@/lib/sync-status";
import "@/styles/sync-celebration.css";

export default function SyncCelebrationToast({ currentUserId }: { currentUserId: string }) {
  return currentUserId ? <AccountCelebration key={currentUserId} userId={currentUserId} /> : null;
}

function AccountCelebration({ userId }: { userId: string }) {
  const [confirmed, setConfirmed] = useState<SyncObservation | null>(null);
  const region = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let disposed = false;
    let nativeActive = !Capacitor.isNativePlatform();
    let lifecycleRevision = 0;
    let removeNativeListener: (() => void) | undefined;
    const foreground = () => !disposed && nativeActive && document.visibilityState === "visible";
    const unsubscribe = observeSyncCelebrations(userId, observation => {
      setConfirmed(observation);
      // Both calls happen directly on the observed foreground terminal result.
      void syncSuccessHaptic();
    }, foreground);
    const visibilityChanged = () => {
      if (!foreground()) setConfirmed(null);
    };
    document.addEventListener("visibilitychange", visibilityChanged);
    if (Capacitor.isNativePlatform()) {
      // Until native state is known, fail closed rather than vibrate in background.
      void CapApp.addListener("appStateChange", ({ isActive }) => {
        lifecycleRevision++;
        nativeActive = isActive;
        if (!foreground()) setConfirmed(null);
      }).then(listener => {
        if (disposed) void listener.remove().catch(() => {});
        else removeNativeListener = () => { void listener.remove().catch(() => {}); };
      }).catch(() => {});
      const revision = lifecycleRevision;
      void CapApp.getState().then(({ isActive }) => {
        if (!disposed && lifecycleRevision === revision) nativeActive = isActive;
      }).catch(() => {});
    }
    return () => {
      disposed = true;
      unsubscribe();
      document.removeEventListener("visibilitychange", visibilityChanged);
      removeNativeListener?.();
    };
  }, [userId]);

  useEffect(() => {
    if (!confirmed) return;
    const timer = window.setTimeout(() => {
      // Do not remove a keyboard user's focused dismissal control.
      if (!region.current?.contains(document.activeElement)) setConfirmed(null);
    }, 10_000);
    return () => window.clearTimeout(timer);
  }, [confirmed]);

  return (
    <div ref={region} className="sync-celebration-region">
      <div role="status" aria-live="polite" aria-atomic="true">
        {confirmed && (
          <div className="sync-celebration" data-testid="sync-celebration-toast" key={confirmed.attempt}>
            <span className="sync-celebration__mark" aria-hidden="true"><Check size={20} /></span>
            <div className="sync-celebration__copy">
              <p className="sync-celebration__title">Sync confirmed</p>
              <p className="sync-celebration__description">
                FayaFlex received your {syncProviderNames[confirmed.provider]} upload.
                {" "}This doesn’t confirm every calorie or workout was read, or that new workouts were found.
              </p>
            </div>
            <PulseButton
              variant="ghost" size="sm" className="sync-celebration__dismiss"
              aria-label="Dismiss sync confirmation" onClick={() => setConfirmed(null)}
            ><X size={18} aria-hidden="true" /></PulseButton>
          </div>
        )}
      </div>
    </div>
  );
}
