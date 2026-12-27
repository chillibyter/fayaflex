import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { Activity, ChevronRight, HeartPulse, Sparkles, Users, X } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useActivationProgress } from "@/hooks/use-activation-progress";
import { activationState } from "@/lib/growth-progress";
import { onActivationChoice, type ActivationAction } from "@/lib/activation-action";
import { trackEvent } from "@/lib/analytics";

type ActivationChecklistProps = {
  userId: string;
  blocked?: boolean;
};

const nextSteps: Record<ActivationAction, string> = {
  connect_health: "Next: choose a health provider and finish its permission steps. Opening Devices alone does not connect it.",
  log_activity: "Next: save positive activity dated on or after signup. Steps or calories count.",
  join_team: "Next: join a team with an invite code, or create your own. Browsing teams alone does not add you to one.",
};

export default function ActivationChecklist({ userId, blocked = false }: ActivationChecklistProps) {
  const [location, navigate] = useLocation();
  const presentationHidden = location === "/";
  const deferKey = `fayaflex_activation_deferred_${userId}`;
  const [savedDeferred, setDeferred] = useState(
    () => localStorage.getItem(deferKey) === "true",
  );
  const [openedOnTrack, setOpenedOnTrack] = useState(false);
  const deferred = location === "/track" ? !openedOnTrack : savedDeferred;
  useEffect(() => { setOpenedOnTrack(false); }, [location]);
  const actionKey = `fayaflex_activation_action_${userId}`;
  const [selectedAction, setSelectedAction] = useState<ActivationAction | null>(() => {
    const saved = localStorage.getItem(actionKey);
    return saved === "connect_health" || saved === "log_activity" || saved === "join_team" ? saved : null;
  });
  const measuredViews = useRef(new Set<string>());
  const exposedKey = `fayaflex_activation_meaningful_exposed_${userId}`;
  const completedKey = `fayaflex_activation_meaningful_complete_${userId}`;

  const progress = useActivationProgress(userId);
  const refetchProgress = useRef(progress.refetch);
  refetchProgress.current = progress.refetch;

  // The checklist lives above the router; returning from a setup flow does not
  // remount it. Recheck the server rather than treating navigation as success.
  useEffect(() => {
    void refetchProgress.current();
  }, [location]);

  useEffect(() => {
    setDeferred(localStorage.getItem(deferKey) === "true");
  }, [deferKey]);

  // Failed/refetching responses cannot establish progress, even if React Query
  // retains data from an earlier success. No activity dates/values are fetched.
  const isLoading = progress.isLoading || progress.isFetching;
  const statusUnavailable = progress.isError || (!isLoading && !progress.data);
  const { activated, healthConnected, teamJoined, needsTeamParticipation } = activationState(
    progress.data, progress.isSuccess && !progress.isFetching,
  );
  const completionAction: ActivationAction | null = activated ? selectedAction ?? "log_activity" : null;

  useEffect(() => {
    if (blocked || isLoading || statusUnavailable) return;
    if (completionAction) {
      // Do not count an already-active returning user as a new conversion.
      // Exposure survives reloads in this tab; completion is once per account
      // on this browser. Account identifiers stay only in local storage keys.
      if (sessionStorage.getItem(exposedKey) === "true"
        && localStorage.getItem(completedKey) !== "true") {
        localStorage.setItem(completedKey, "true");
        trackEvent("activation_completed", { action: completionAction, definition: "positive_activity_v2" });
      }
      return;
    }
    // Home presents the Pulse strip instead. Keep completion tracking above,
    // but never record an impression for this hidden legacy presentation.
    if (presentationHidden) return;
    const presentation = deferred ? "compact" : "expanded";
    const viewKey = `${exposedKey}_${presentation}`;
    if (!measuredViews.current.has(viewKey) && sessionStorage.getItem(viewKey) !== "true") {
      measuredViews.current.add(viewKey);
      sessionStorage.setItem(viewKey, "true");
      sessionStorage.setItem(exposedKey, "true");
      trackEvent("activation_checklist_viewed", { presentation });
    }
  }, [blocked, isLoading, statusUnavailable, completionAction, deferred, exposedKey, completedKey, presentationHidden]);

  useEffect(() => onActivationChoice(action => {
    if (blocked || (activated && !needsTeamParticipation)) return;
    setOpenedOnTrack(false);
    setDeferred(true);
    localStorage.setItem(deferKey, "true");
    if (!activated && !statusUnavailable && !isLoading) {
      setSelectedAction(action);
      localStorage.setItem(actionKey, action);
      sessionStorage.setItem(exposedKey, "true");
      trackEvent("activation_action_selected", { action });
    }
  }), [blocked, activated, needsTeamParticipation, statusUnavailable, isLoading, deferKey, actionKey, exposedKey]);

  if (presentationHidden || blocked || (activated && !needsTeamParticipation)) return null;
  if (isLoading) return (
    <div className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom,0px))] right-3 z-40 w-64 rounded-xl border bg-background p-4 shadow-lg" aria-busy="true" data-testid="activation-loading">
      <p className="mb-2 text-xs text-muted-foreground" role="status">Checking activity progress…</p>
      <Skeleton className="h-4 w-full" />
    </div>
  );

  const deferChecklist = () => {
    localStorage.setItem(deferKey, "true");
    setOpenedOnTrack(false);
    setDeferred(true);
  };

  const handleDefer = () => {
    trackEvent("activation_deferred", { location: "activation_checklist" });
    deferChecklist();
  };

  const expandChecklist = () => {
    localStorage.removeItem(deferKey);
    setOpenedOnTrack(true);
    setDeferred(false);
  };

  const startAction = (path: string, action: ActivationAction) => {
    trackEvent("activation_action_selected", { action });
    localStorage.setItem(actionKey, action);
    setSelectedAction(action);
    deferChecklist();
    navigate(path);
  };

  const actions = needsTeamParticipation ? [
    {
      label: teamJoined ? "Invite a teammate" : "Find your team",
      description: teamJoined
        ? "Open Teams and use its existing invite options"
        : "Join with an invite code, or create a team",
      icon: Users,
      onClick: () => startAction(teamJoined ? "/teams" : "/team-selection", "join_team"),
      testId: "button-activation-team-participation",
    },
  ] : [
    {
      label: healthConnected ? "Health connected" : "Connect Health",
      description: healthConnected ? "Sync now — positive activity is still needed" : "Choose a provider, allow access, then connect",
      icon: HeartPulse,
      onClick: () => startAction("/track?tab=devices", "connect_health"),
      testId: "button-activation-connect-health",
    },
    {
      label: "Log an Activity manually",
      description: "Enter steps or calories without a device",
      icon: Activity,
      onClick: () => startAction("/track?tab=manual", "log_activity"),
      testId: "button-activation-log-activity",
    },
    {
      label: teamJoined ? "Team joined" : "Join a Team",
      description: teamJoined ? "Membership confirmed; positive activity is still needed" : "Use an invite code to join, or create your own team",
      icon: Users,
      onClick: () => startAction(teamJoined ? "/teams" : "/team-selection", "join_team"),
      testId: "button-activation-join-team",
    },
  ];

  return (
    <div
      className={
        deferred
          ? "fixed bottom-[calc(5rem+env(safe-area-inset-bottom,0px))] right-3 z-40"
          : "fixed inset-0 z-[190] flex items-center justify-center bg-background/90 p-4 backdrop-blur-sm"
      }
      data-testid="activation-checklist"
    >
      <Card className={deferred ? "w-auto rounded-full shadow-lg" : "w-full max-w-md max-h-[90dvh] overflow-y-auto shadow-xl"}>
        <CardContent className={deferred ? "p-0" : "p-5"}>
          {deferred ? (
            <button
              type="button"
              className="flex h-11 items-center gap-2 px-4 text-sm font-semibold text-primary"
              onClick={expandChecklist}
              data-testid="button-open-activation"
            >
              <Sparkles className="h-4 w-4" />
              {needsTeamParticipation ? "Move together" : statusUnavailable ? "Check setup progress" : selectedAction ? "Resume setup" : "Get started"}
            </button>
          ) : (
            <>
              <div className="mb-4">
                <p className="text-sm font-medium text-primary">{needsTeamParticipation ? "Activity confirmed" : "Start with real activity"}</p>
                <h2 className="text-xl font-bold">{needsTeamParticipation ? "Make the next move together" : "Record your first activity"}</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {needsTeamParticipation
                    ? "You've recorded meaningful activity. No active teammate is recorded yet. Invite someone through Teams or find a team to move with."
                    : "Sync your steps or calories, or enter them manually. Joining a team is optional."}
                </p>
                {selectedAction && !needsTeamParticipation && (
                  <p className="mt-2 rounded-md bg-primary/5 p-2 text-sm" data-testid="text-activation-next-step">
                    {nextSteps[selectedAction]}
                  </p>
                )}
                {statusUnavailable && (
                  <div className="mt-2 text-sm" role="status" data-testid="activation-status-unavailable">
                    <p>We couldn't verify your progress. No steps are marked complete. Your next step is still available.</p>
                    <Button
                      variant="ghost"
                      className="mt-1 h-auto p-0 text-primary underline"
                      onClick={() => void progress.refetch()}
                      data-testid="button-retry-activation-status"
                    >
                      Check progress again
                    </Button>
                  </div>
                )}
              </div>
              <div className="space-y-2">
                {actions.map(({ label, description, icon: Icon, onClick, testId }) => (
                  <Button
                    key={label}
                    variant="outline"
                    className="h-auto w-full justify-start gap-3 whitespace-normal p-3 text-left"
                    onClick={onClick}
                    data-testid={testId}
                  >
                    <span className="shrink-0 rounded-full bg-primary/10 p-2 text-primary">
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">{label}</span>
                      <span className="block text-xs font-normal text-muted-foreground">{description}</span>
                    </span>
                    <ChevronRight className="h-4 w-4 text-muted-foreground" />
                  </Button>
                ))}
              </div>
              <Button
                variant="ghost"
                className="mt-3 w-full text-muted-foreground"
                onClick={handleDefer}
                data-testid="button-defer-activation"
              >
                <X className="mr-2 h-4 w-4" />
                Explore for now
              </Button>
              <p className="text-center text-xs text-muted-foreground">
                {needsTeamParticipation ? "No invitation or message is sent from this checklist. Use Move together to return later." : "Use Get started or Resume setup to return whenever you're ready."}
              </p>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}