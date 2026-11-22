import { useRef, useState, type ReactNode } from "react";
import StakeTemplates from "@/components/StakeTemplates";
import { type StakeTemplate } from "@/components/stake-templates.data";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Plus } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { trackEvent } from "@/lib/analytics";

type TeamOption = { id: string; name: string };

interface Props {
  /** Teams the user can host a stake on behalf of. */
  teams: TeamOption[];
  /**
   * When provided, the host team is pre-selected AND the picker is hidden —
   * used when the dialog is opened from inside a specific team page so the
   * stake is unambiguously scoped to that team.
   */
  lockedHostTeamId?: string;
  /** Optional custom trigger; defaults to a "New stake" button. */
  trigger?: ReactNode;
}

/**
 * Shared dialog for creating a stake. Used both on the dedicated Stakes page
 * (with team picker) and inside a team page (host team locked to that team).
 */
export default function CreateStakeDialog({ teams, lockedHostTeamId, trigger }: Props) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [interTeam, setInterTeam] = useState(false);
  const [title, setTitle] = useState("");
  const [stakeAmount, setStakeAmount] = useState("");
  const [description, setDescription] = useState("");
  const [hostTeamId, setHostTeamId] = useState<string>(lockedHostTeamId ?? "");
  const [opponentTeamId, setOpponentTeamId] = useState<string>("");
  const [duration, setDuration] = useState("7");
  const durationDays = Number(duration);
  const [selectedTemplate, setSelectedTemplate] = useState<StakeTemplate | null>(null);
  const submitting = useRef(false);

  // /api/leaderboard/teams exposes `{ teamId, name, ... }` — normalize to
  // `{ id, name }` for the Select.
  const { data: allTeams, isPending: teamsPending, isError: teamsError, isFetching: teamsFetching, refetch: retryTeams } = useQuery<TeamOption[]>({
    queryKey: ["/api/teams/all-from-leaderboard"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/leaderboard/teams");
      const rows: Array<{ teamId: string; name: string }> = await res.json();
      if (!Array.isArray(rows)) throw new Error("Opponent teams unavailable");
      return rows.map((r) => ({ id: r.teamId, name: r.name }));
    },
    enabled: open && interTeam,
    retry: false,
  });

  const effectiveHostTeamId = lockedHostTeamId ?? hostTeamId;

  const createMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/stakes", {
        teamId: effectiveHostTeamId,
        opponentTeamId: interTeam ? opponentTeamId : null,
        title,
        description: description || undefined,
        stakeAmount: stakeAmount || undefined,
        durationDays,
        metric: "calories",
      });
      return await res.json();
    },
    onSuccess: (created) => {
      if (typeof created?.id === "string" && created.id) {
        trackEvent("stake_set", { location: "stake" });
      }
      queryClient.invalidateQueries({ queryKey: ["/api/stakes"] });
      queryClient.invalidateQueries({ queryKey: ["/api/stakes/active"] });
      toast({
        title: interTeam ? "Challenge sent" : "Stake created",
        description: interTeam
          ? "Waiting on the other team to accept."
          : "Your teammates can opt in now.",
      });
      setOpen(false);
      setTitle("");
      setStakeAmount("");
      setDescription("");
      setSelectedTemplate(null);
      setOpponentTeamId("");
      if (!lockedHostTeamId) setHostTeamId("");
    },
    onError: (e: any) => {
      toast({ title: "Error", description: e?.message || "Failed to create stake", variant: "destructive" });
    },
    onSettled: () => { submitting.current = false; },
  });

  const canSubmit =
    title.trim().length >= 3 &&
    teams.some(team => team.id === effectiveHostTeamId) &&
    (!interTeam || (!!opponentTeamId && opponentTeamId !== effectiveHostTeamId && !teamsError && !teamsPending)) &&
    Number.isInteger(durationDays) && durationDays >= 1 && durationDays <= 60;

  function applyTemplate(template: StakeTemplate) {
    setTitle(template.title);
    setStakeAmount(template.stakeAmount);
    setDescription(template.notes);
    setDuration(String(template.durationDays));
    setSelectedTemplate(template);
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button data-testid="button-create-stake">
            <Plus className="h-4 w-4 mr-1" /> New stake
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="stake-create-dialog max-w-md">
        <DialogHeader>
          <DialogTitle>Start a stake</DialogTitle>
          <DialogDescription>
            Pick what's on the line. Stakes run on active calories.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <StakeTemplates
            hasDraft={!!(title || stakeAmount || description || duration !== "7")}
            selectedTitle={selectedTemplate?.title}
            disabled={createMutation.isPending}
            onChoose={applyTemplate}
            onCustom={() => setSelectedTemplate(null)}
          />
          <p className="text-xs text-muted-foreground" role="status">
            {selectedTemplate ? `Review your draft · ${selectedTemplate.title}` : "Custom draft · all fields are editable"}
          </p>
          <fieldset className="space-y-4" disabled={createMutation.isPending}>
          <div className="space-y-2">
            <Label htmlFor="stake-title">Title</Label>
            <Input
              id="stake-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Friday weigh-in"
              maxLength={120}
              data-testid="input-stake-title"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="stake-amount">What's on the line</Label>
            <Input
              id="stake-amount"
              value={stakeAmount}
              onChange={(e) => setStakeAmount(e.target.value)}
              placeholder="Loser buys post-workout smoothies"
              data-testid="input-stake-amount"
            />
          </div>

          {!lockedHostTeamId && (
            <div className="space-y-2">
              <Label>Your team</Label>
              <Select value={hostTeamId} onValueChange={setHostTeamId}>
                <SelectTrigger aria-label="Your team" data-testid="select-stake-host-team">
                  <SelectValue placeholder="Select team" />
                </SelectTrigger>
                <SelectContent>
                  {teams.map((t) => (
                    <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="flex items-center justify-between rounded-md border border-border p-3">
            <div>
              <p className="text-sm font-medium">Challenge another team</p>
              <p className="text-xs text-muted-foreground">Off = intra-team competition.</p>
            </div>
            <Switch
              checked={interTeam}
              aria-label="Challenge another team"
              onCheckedChange={setInterTeam}
              data-testid="switch-inter-team"
            />
          </div>

          {interTeam && (
            <div className="space-y-2">
              <Label>Opponent team</Label>
              {teamsError ? (
                <div role="alert" className="space-y-2 text-sm">
                  <p>Opponent teams could not be loaded. Your draft is safe.</p>
                  <Button variant="outline" disabled={teamsFetching} onClick={() => void retryTeams()}>Retry opponents</Button>
                </div>
              ) : teamsPending ? (
                <div role="status" aria-label="Loading opponent teams" className="h-11 animate-pulse motion-reduce:animate-none rounded-md bg-muted" />
              ) : (allTeams || []).filter(t => t.id !== effectiveHostTeamId).length === 0 ? (
                <p role="status" className="text-sm text-muted-foreground">No other teams available. Try an intra-team stake.</p>
              ) : <Select value={opponentTeamId} onValueChange={setOpponentTeamId}>
                <SelectTrigger aria-label="Opponent team" data-testid="select-stake-opponent-team">
                  <SelectValue placeholder="Select opponent" />
                </SelectTrigger>
                <SelectContent>
                  {(allTeams || [])
                    .filter((t) => t.id !== effectiveHostTeamId)
                    .map((t) => (
                      <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
                    ))}
                </SelectContent>
              </Select>}
              {opponentTeamId && opponentTeamId === effectiveHostTeamId && <p role="alert" className="text-sm text-destructive">Choose an opponent different from your host team.</p>}
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="stake-duration">Duration (days)</Label>
            <Input
              id="stake-duration"
              type="number"
              min={1}
              max={60}
              step={1}
              value={duration}
              onChange={(e) => setDuration(e.target.value)}
              data-testid="input-stake-duration"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="stake-notes">Notes (optional)</Label>
            <Textarea
              id="stake-notes"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ground rules, edge cases…"
              rows={3}
              data-testid="textarea-stake-description"
            />
          </div>
          </fieldset>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
          <Button
            onClick={() => {
              if (!canSubmit || submitting.current || createMutation.isPending) return;
              submitting.current = true;
              createMutation.mutate();
            }}
            disabled={!canSubmit || createMutation.isPending}
            data-testid="button-submit-stake"
          >
            {createMutation.isPending ? "Creating..." : "Create stake"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
