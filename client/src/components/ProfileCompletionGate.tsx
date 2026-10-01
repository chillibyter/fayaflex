import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { UserCircle2 } from "lucide-react";
import { CitySearch } from "@/components/CitySearch";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import type { User } from "@shared/schema";

type Props = {
  user: User;
  onComplete?: () => void;
};

export default function ProfileCompletionGate({ user, onComplete }: Props) {
  const { toast } = useToast();
  const [completed, setCompleted] = useState(false);
  const [firstName, setFirstName] = useState(user.firstName ?? "");
  const [lastName, setLastName] = useState(user.lastName ?? "");
  const [location, setLocationState] = useState<{
    continentId: string; countryId: string; regionId: string; townId: string;
  } | null>(
    user.townId
      ? {
          continentId: (user as any).continentId ?? "",
          countryId: (user as any).countryId ?? "",
          regionId: (user as any).regionId ?? "",
          townId: user.townId,
        }
      : null,
  );

  const needsName = !user.firstName;
  // City is now optional at the gate. We still ASK for it (because it powers
  // location-based leaderboards and nearby-team matching), but the user is
  // never trapped: if they can't find their town, they can skip and finish
  // it later from Profile settings.
  const wantsCity = !user.townId;
  const open = !completed && (needsName || wantsCity);

  const trimmedFirst = firstName.trim();
  // Only the first name is a hard requirement now.
  const canSave = !needsName || trimmedFirst.length >= 1;

  const mutation = useMutation({
    mutationFn: async (opts: { skipCity?: boolean } = {}) => {
      const data: Record<string, string> = {};
      if (trimmedFirst) data.firstName = trimmedFirst;
      const trimmedLast = lastName.trim();
      if (trimmedLast) data.lastName = trimmedLast;
      if (!opts.skipCity && location) {
        if (location.continentId) data.continentId = location.continentId;
        if (location.countryId) data.countryId = location.countryId;
        if (location.regionId) data.regionId = location.regionId;
        if (location.townId) data.townId = location.townId;
      }
      const res = await apiRequest("PATCH", "/api/auth/user", data);
      const updated = await res.json();
      if (typeof updated?.firstName !== "string" || !updated.firstName.trim()) {
        throw new Error("Your first name was not saved. Please try again.");
      }
      return updated;
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(["/api/auth/user"], updated);
      queryClient.invalidateQueries({ queryKey: ["/api/auth/user"] });
      localStorage.setItem(`fayaflex_profile_gate_complete_${user.id}`, "true");
      toast({ title: "Profile saved", description: "Next, choose one way to get started." });
      setCompleted(true);
      onComplete?.();
    },
    onError: () => {
      toast({
        title: "Could not save",
        description: "Your setup is still open. Try saving again; you can leave the city for later.",
        variant: "destructive",
      });
    },
  });

  if (!open) return null;

  return (
    <Dialog open modal>
      <DialogContent
        className="sm:max-w-md [&>button.absolute]:hidden"
        data-testid="dialog-profile-completion-gate"
        onEscapeKeyDown={(e) => e.preventDefault()}
        onPointerDownOutside={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <div className="flex items-center justify-center mb-2">
            <div className="h-12 w-12 rounded-full bg-primary/10 flex items-center justify-center">
              <UserCircle2 className="h-7 w-7 text-primary" />
            </div>
          </div>
          <DialogTitle className="text-center">Finish setting up your profile</DialogTitle>
          <DialogDescription className="text-center">
            Add your first name to continue. Your city is optional: it helps with local
            leaderboards and nearby teams, and you can add it later in Profile settings.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 pt-2">
          {needsName && (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="gate-firstname">
                  First name <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="gate-firstname"
                  data-testid="input-gate-firstname"
                  placeholder="First name"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  className="rounded-[10px]"
                  autoFocus
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="gate-lastname">Last name</Label>
                <Input
                  id="gate-lastname"
                  data-testid="input-gate-lastname"
                  placeholder="Last name"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  className="rounded-[10px]"
                />
              </div>
            </div>
          )}
          {wantsCity && (
            <div className="space-y-1.5">
              <Label>Your city</Label>
              <CitySearch
                onSelect={(loc) => {
                  if (!loc.townId) {
                    setLocationState(null);
                    return;
                  }
                  setLocationState({
                    continentId: loc.continentId ?? "",
                    countryId: loc.countryId ?? "",
                    regionId: loc.regionId ?? "",
                    townId: loc.townId,
                  });
                }}
              />
              {location ? (
                <p className="text-xs text-muted-foreground" data-testid="text-gate-city-selected">
                  City selected
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Can't find your city? You can skip this and add it later from Profile settings.
                </p>
              )}
            </div>
          )}
          <div className="pt-1 space-y-2">
            <Button
              className="w-full rounded-[10px]"
              onClick={() => mutation.mutate({ skipCity: false })}
              disabled={!canSave || mutation.isPending}
              data-testid="button-save-profile-gate"
            >
              {mutation.isPending ? "Saving…" : wantsCity && !location ? "Continue without city" : "Continue"}
            </Button>
            {wantsCity && (
              <Button
                variant="ghost"
                className="w-full rounded-[10px]"
                onClick={() => mutation.mutate({ skipCity: true })}
                disabled={!canSave || mutation.isPending}
                data-testid="button-skip-city-gate"
              >
                Skip city for now
              </Button>
            )}
            {mutation.isError && (
              <p className="text-sm text-destructive" role="alert" data-testid="error-profile-gate">
                We couldn't save your profile. Your details are still here. Try again to continue.
              </p>
            )}
            <p className="text-[11px] text-muted-foreground text-center pt-1">
              You can edit these later in Profile settings.
            </p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
