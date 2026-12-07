import { useEffect, useState, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { App } from "@capacitor/app";
import {
  AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { healthService } from "@/lib/healthService";
import { trackEvent } from "@/lib/analytics";
import {
  clearHealthPermissionSnooze, closeHealthPermissionPrompt,
  getHealthPermissionPrompt, subscribeHealthPermissionPrompt,
} from "@/lib/health-permission-prompt";

// iOS never says whether Health access was granted, so remember that Apple's
// own permission sheet has already been offered on this phone. Until then,
// FayaFlex may not even be listed in Health, and only this sheet can add it.
const IOS_ASKED_KEY = "fayaflex_ios_health_sheet_offered";
const iosSheetOffered = () => {
  try { return localStorage.getItem(IOS_ASKED_KEY) === "true"; } catch { return false; }
};

const names = { apple_health: "Apple Health", android_health: "Health Connect", huawei_health: "Huawei Health" } as const;

/** Run `fn` once, the next time the app comes back to the foreground. */
async function onNextResume(fn: () => void) {
  try {
    const listener = await App.addListener("appStateChange", state => {
      if (!state.isActive) return;
      void listener.remove();
      fn();
    });
  } catch { /* Not on a native device. */ }
}

export function HealthPermissionPrompt() {
  const request = useSyncExternalStore(subscribeHealthPermissionPrompt, getHealthPermissionPrompt);
  const [busy, setBusy] = useState(false);
  const [askedOnce, setAskedOnce] = useState(false);
  const { data: devices, isSuccess } = useQuery<Array<{ provider: string; isConnected: boolean }>>({
    queryKey: ["/api/devices"],
    enabled: !!request,
  });
  const connected = !!request && !!devices?.some(d => d.provider === request.provider && d.isConnected);

  // Only members who connected this source should be asked to turn it back on.
  useEffect(() => {
    if (request && isSuccess && !connected) closeHealthPermissionPrompt();
  }, [request, isSuccess, connected]);

  useEffect(() => {
    setAskedOnce(false);
    if (request && connected) {
      trackEvent("health_permission_attention", { provider: request.provider, location: "permission_prompt", reason: `prompt_${request.reason}` });
    }
  }, [request, connected]);

  if (!request || !connected) return null;
  const name = names[request.provider];
  const isIOS = request.provider === "apple_health";
  const iosShowSteps = isIOS && (askedOnce || iosSheetOffered());
  const track = (reason: string) =>
    trackEvent("health_permission_attention", { provider: request.provider, location: "permission_prompt", reason });

  const openSettings = async () => {
    track("settings_opened");
    const retry = request.retry;
    closeHealthPermissionPrompt();
    // Sync again as soon as they come back from Settings.
    void onNextResume(retry);
    await healthService.openHealthSettings();
  };

  const allow = async () => {
    setBusy(true);
    track("prompt_allow");
    try {
      if (isIOS) {
        try { localStorage.setItem(IOS_ASKED_KEY, "true"); } catch { /* storage unavailable */ }
      }
      const granted = await healthService.requestPermissions();
      if (granted) {
        clearHealthPermissionSnooze(request.provider);
        const retry = request.retry;
        closeHealthPermissionPrompt();
        retry();
        return;
      }
      // Android stops showing its own pop-up after it has been declined;
      // from here only the settings screen can turn access back on.
      setAskedOnce(true);
    } finally {
      setBusy(false);
    }
  };

  const title = request.reason === "revoked"
    ? `FayaFlex can't read ${name}`
    : `No health data is reaching FayaFlex`;

  return (
    <AlertDialog open onOpenChange={open => { if (!open) closeHealthPermissionPrompt({ snooze: true }); }}>
      <AlertDialogContent data-testid="dialog-health-permission">
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2 text-sm text-muted-foreground">
              {isIOS && !iosShowSteps ? (
                <p>
                  Your last sync found no steps, calories or workouts from the past week. Tap{" "}
                  <strong>Allow access</strong>, then choose <strong>Turn On All</strong> on the Apple Health screen.
                </p>
              ) : isIOS ? (
                <>
                  <p>
                    Your last sync found no steps, calories or workouts from the past week. This usually
                    means FayaFlex's access to Apple Health was turned off.
                  </p>
                  <p>To turn it back on:</p>
                  <ol className="list-decimal pl-5 space-y-1 text-left">
                    <li>Tap <strong>Open Health</strong> below</li>
                    <li>Tap your profile picture at the top right</li>
                    <li>Tap <strong>Apps</strong>, then <strong>FayaFlex</strong></li>
                    <li>Choose <strong>Turn On All</strong></li>
                  </ol>
                  <p>Then come back to FayaFlex and we'll sync again.</p>
                  <p>If FayaFlex isn't listed there, tap <strong>Ask again</strong>.</p>
                </>
              ) : askedOnce ? (
                <p>
                  Access is still off. Open {name}, find <strong>FayaFlex</strong> under app permissions and
                  allow all, then come back here.
                </p>
              ) : (
                <p>
                  Access to {name} has been turned off, so your workouts and calories can't sync and
                  won't count for your team. Allow access again to keep syncing.
                </p>
              )}
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="gap-2">
          <Button variant="outline" onClick={() => closeHealthPermissionPrompt({ snooze: true })} data-testid="button-permission-not-now">
            Not now
          </Button>
          {iosShowSteps && (
            <Button variant="outline" onClick={() => void allow()} disabled={busy} data-testid="button-permission-ask-again">
              {busy ? "Asking…" : "Ask again"}
            </Button>
          )}
          {iosShowSteps || (!isIOS && askedOnce) ? (
            <Button onClick={() => void openSettings()} data-testid="button-permission-open-settings">
              {isIOS ? "Open Health" : `Open ${name}`}
            </Button>
          ) : (
            <Button onClick={() => void allow()} disabled={busy} data-testid="button-permission-allow">
              {busy ? "Asking…" : "Allow access"}
            </Button>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
