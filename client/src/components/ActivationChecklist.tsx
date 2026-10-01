import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Activity, ChevronRight, HeartPulse, Sparkles, Users, X } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { getQueryFn } from "@/lib/queryClient";
import { trackEvent } from "@/lib/analytics";

type DeviceConnection = {
  isConnected: boolean;
};

type Team = {
  id: string;
};

type ActivationChecklistProps = {
  userId: string;
  blocked?: boolean;
};

type ActivationAction = "connect_health" | "log_activity" | "join_team";

const nextSteps: Record<ActivationAction, string> = {
  connect_health: "Next: choose a health provider and finish its permission steps. Opening Devices alone does not connect it.",
  log_activity: "Next: enter your workout or steps, then save the entry. Your first saved activity completes this step.",
  join_team: "Next: join a team with an invite code, or create your own. Browsing teams alone does not add you to one.",
};

export default function ActivationChecklist({ userId, blocked = false }: ActivationChecklistProps) {
  const [, navigate] = useLocation();
  const deferKey = `fayaflex_activation_deferred_${userId}`;
  const [deferred, setDeferred] = useState(
    () => localStorage.getItem(deferKey) === "true",
  );
  const actionKey = `fayaflex_activation_action_${userId}`;
  const [selectedAction, setSelectedAction] = useState<ActivationAction | null>(() => {
    const saved = localStorage.getItem(actionKey);
    return saved === "connect_health" || saved === "log_activity" || saved === "join_team" ? saved : null;
  });
  const measuredViews = useRef(new Set<string>());
  const exposedKey = `fayaflex_activation_exposed_${userId}`;
  const completedKey = `fayaflex_activation_measured_complete_${userId}`;

  const devicesQuery = useQuery<DeviceConnection[]>({
    queryKey: ["/api/devices"],
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
  });
  const activitiesQuery = useQuery<unknown[]>({
    queryKey: ["/api/activities"],
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
  });
  const teamsQuery = useQuery<Team[] | null>({
    queryKey: ["/api/teams"],
    queryFn: getQueryFn({ on401: "returnNull" }),
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
  });

  useEffect(() => {
    setDeferred(localStorage.getItem(deferKey) === "true");
  }, [deferKey]);

  // A failed refetch may retain stale data. Only successful, well-shaped
  // responses can establish completion; opening an action is never enough.
  const healthConnected = devicesQuery.isSuccess && !devicesQuery.isFetching && Array.isArray(devicesQuery.data)
    && devicesQuery.data.some((device) => device?.isConnected === true);
  const activityLogged = activitiesQuery.isSuccess && !activitiesQuery.isFetching && Array.isArray(activitiesQuery.data)
    && activitiesQuery.data.length > 0;
  const teamJoined = teamsQuery.isSuccess && !teamsQuery.isFetching && Array.isArray(teamsQuery.data)
    && teamsQuery.data.length > 0;
  const isLoading = devicesQuery.isLoading || activitiesQuery.isLoading || teamsQuery.isLoading
    || devicesQuery.isFetching || activitiesQuery.isFetching || teamsQuery.isFetching;
  const statusUnavailable = devicesQuery.isError || activitiesQuery.isError || teamsQuery.isError
    || (!devicesQuery.isLoading && !Array.isArray(devicesQuery.data))
    || (!activitiesQuery.isLoading && !Array.isArray(activitiesQuery.data))
    || (!teamsQuery.isLoading && !Array.isArray(teamsQuery.data));
  const activated = healthConnected || activityLogged || teamJoined;
  const completionAction: ActivationAction | null = selectedAction === "connect_health" && healthConnected
    ? "connect_health"
    : selectedAction === "log_activity" && activityLogged
      ? "log_activity"
      : selectedAction === "join_team" && teamJoined
        ? "join_team"
        : healthConnected ? "connect_health" : activityLogged ? "log_activity" : teamJoined ? "join_team" : null;

  useEffect(() => {
    if (blocked || isLoading) return;
    if (completionAction) {
      // Do not count an already-active returning user as a new conversion.
      // Exposure survives reloads in this tab; completion is once per account
      // on this browser. Account identifiers stay only in local storage keys.
      if (sessionStorage.getItem(exposedKey) === "true"
        && localStorage.getItem(completedKey) !== "true") {
        localStorage.setItem(completedKey, "true");
        trackEvent("activation_completed", { action: completionAction });
      }
      return;
    }
    const presentation = deferred ? "compact" : "expanded";
    const viewKey = `${exposedKey}_${presentation}`;
    if (!measuredViews.current.has(viewKey) && sessionStorage.getItem(viewKey) !== "true") {
      measuredViews.current.add(viewKey);
      sessionStorage.setItem(viewKey, "true");
      sessionStorage.setItem(exposedKey, "true");
      trackEvent("activation_checklist_viewed", { presentation });
    }
  }, [blocked, isLoading, completionAction, deferred, exposedKey, completedKey]);

  if (blocked || isLoading || activated) return null;

  const deferChecklist = () => {
    localStorage.setItem(deferKey, "true");
    setDeferred(true);
  };

  const handleDefer = () => {
    trackEvent("activation_deferred", { location: "activation_checklist" });
    deferChecklist();
  };

  const expandChecklist = () => {
    localStorage.removeItem(deferKey);
    setDeferred(false);
  };

  const startAction = (path: string, action: ActivationAction) => {
    trackEvent("activation_action_selected", { action });
    localStorage.setItem(actionKey, action);
    setSelectedAction(action);
    deferChecklist();
    navigate(path);
  };

  const actions = [
    {
      label: "Connect Health",
      description: "Choose a provider, allow access, then connect",
      icon: HeartPulse,
      onClick: () => startAction("/track?tab=devices", "connect_health"),
      testId: "button-activation-connect-health",
    },
    {
      label: "Log an Activity",
      description: "Enter a workout or steps, then save your entry",
      icon: Activity,
      onClick: () => startAction("/track?tab=manual", "log_activity"),
      testId: "button-activation-log-activity",
    },
    {
      label: "Join a Team",
      description: "Use an invite code to join, or create your own team",
      icon: Users,
      onClick: () => startAction("/team-selection", "join_team"),
      testId: "button-activation-join-team",
    },
  ];

  return (
    <div
      className={
        deferred
          ? "fixed bottom-20 right-3 z-40"
          : "fixed inset-0 z-[190] flex items-center justify-center bg-background/90 p-4 backdrop-blur-sm"
      }
      data-testid="activation-checklist"
    >
      <Card className={deferred ? "w-auto rounded-full shadow-lg" : "w-full max-w-md shadow-xl"}>
        <CardContent className={deferred ? "p-0" : "p-5"}>
          {deferred ? (
            <button
              type="button"
              className="flex h-11 items-center gap-2 px-4 text-sm font-semibold text-primary"
              onClick={expandChecklist}
              data-testid="button-open-activation"
            >
              <Sparkles className="h-4 w-4" />
              {selectedAction ? "Resume setup" : "Get started"}
            </button>
          ) : (
            <>
              <div className="mb-4">
                <p className="text-sm font-medium text-primary">One quick step</p>
                <h2 className="text-xl font-bold">Make FayaFlex yours</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Choose any one way to get started. You can do the rest later.
                </p>
                {selectedAction && (
                  <p className="mt-2 rounded-md bg-primary/5 p-2 text-sm" data-testid="text-activation-next-step">
                    {nextSteps[selectedAction]}
                  </p>
                )}
                {statusUnavailable && (
                  <div className="mt-2 text-sm" role="status" data-testid="activation-status-unavailable">
                    <p>We couldn't check your setup progress. Your next step is still available.</p>
                    <Button
                      variant="ghost"
                      className="mt-1 h-auto p-0 text-primary underline"
                      onClick={() => {
                        void devicesQuery.refetch();
                        void activitiesQuery.refetch();
                        void teamsQuery.refetch();
                      }}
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
                Use the Get started or Resume setup button to return whenever you're ready.
              </p>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}