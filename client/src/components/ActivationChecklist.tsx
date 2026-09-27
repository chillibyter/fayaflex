import { useEffect, useState } from "react";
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

export default function ActivationChecklist({ userId, blocked = false }: ActivationChecklistProps) {
  const [, navigate] = useLocation();
  const deferKey = `fayaflex_activation_deferred_${userId}`;
  const [deferred, setDeferred] = useState(
    () => localStorage.getItem(deferKey) === "true",
  );

  const { data: devices = [], isLoading: devicesLoading } = useQuery<DeviceConnection[]>({
    queryKey: ["/api/devices"],
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
  });
  const { data: activities = [], isLoading: activitiesLoading } = useQuery<unknown[]>({
    queryKey: ["/api/activities"],
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
  });
  const { data: teams = [], isLoading: teamsLoading } = useQuery<Team[] | null>({
    queryKey: ["/api/teams"],
    queryFn: getQueryFn({ on401: "returnNull" }),
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
  });

  useEffect(() => {
    setDeferred(localStorage.getItem(deferKey) === "true");
  }, [deferKey]);

  const healthConnected = devices.some((device) => device.isConnected);
  const activityLogged = activities.length > 0;
  const teamJoined = (teams?.length ?? 0) > 0;
  const isLoading = devicesLoading || activitiesLoading || teamsLoading;
  const activated = healthConnected || activityLogged || teamJoined;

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

  const startAction = (path: string, action: "connect_health" | "log_activity" | "join_team") => {
    trackEvent("activation_action_selected", { action });
    deferChecklist();
    navigate(path);
  };

  const actions = [
    {
      label: "Connect Health",
      description: "Sync activity from your device",
      icon: HeartPulse,
      onClick: () => startAction("/track?tab=devices", "connect_health"),
      testId: "button-activation-connect-health",
    },
    {
      label: "Log an Activity",
      description: "Add a workout or steps manually",
      icon: Activity,
      onClick: () => startAction("/track?tab=manual", "log_activity"),
      testId: "button-activation-log-activity",
    },
    {
      label: "Join a Team",
      description: "Compete and stay motivated together",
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
              Get started
            </button>
          ) : (
            <>
              <div className="mb-4">
                <p className="text-sm font-medium text-primary">One quick step</p>
                <h2 className="text-xl font-bold">Make FayaFlex yours</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Choose any one way to get started. You can do the rest later.
                </p>
              </div>
              <div className="space-y-2">
                {actions.map(({ label, description, icon: Icon, onClick, testId }) => (
                  <Button
                    key={label}
                    variant="outline"
                    className="h-auto w-full justify-start gap-3 p-3 text-left"
                    onClick={onClick}
                    data-testid={testId}
                  >
                    <span className="rounded-full bg-primary/10 p-2 text-primary">
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="flex-1">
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
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}