import { createContext, useContext, useState, type ReactNode, type MouseEvent } from "react";

export type ChallengeStatus = "draft" | "published" | "cancelled" | "finalized";
export type ChallengePhase = "draft" | "upcoming" | "active" | "ended" | "cancelled" | "finalized";
export interface IndividualStanding { userId: string; name: string; calories: number; rank: number }
export interface TeamStanding { teamId: string; name: string; memberCount: number; calories: number; averageCalories: number; rank: number }
export interface PrizeSplit { winnerIds: string[]; prizeCents: number; shareCents: number; remainderCents: number }
export interface ChallengeResults {
  individuals: IndividualStanding[]; teams: TeamStanding[]; entriesCount: number;
  individualPrize: PrizeSplit; teamPrize: PrizeSplit; finalizedAt: string;
}
export interface GlobalChallenge {
  id: string; title: string; description: string; startDate: string; endDate: string;
  timezone: "Africa/Johannesburg"; teamPrizeCents: number; individualPrizeCents: number;
  status: ChallengeStatus; phase: ChallengePhase; createdBy: string; createdAt: string;
  finalizedAt: string | null; results?: ChallengeResults;
}
export type ChallengeInput = Pick<GlobalChallenge, "title" | "description" | "startDate" | "endDate" | "teamPrizeCents" | "individualPrizeCents">;
interface Details {
  challenge: GlobalChallenge; entry: { userId: string; teamId: string | null } | null;
  individuals: IndividualStanding[]; teams: TeamStanding[]; entriesCount: number; rules: string[];
}

const teams = [{ id: "team-1", name: "Jozi Runners" }, { id: "team-2", name: "Cape Striders" }];
const individualStandings: IndividualStanding[] = [
  { userId: "person-1", name: "Thandi Mokoena", calories: 8440, rank: 1 },
  { userId: "person-2", name: "Sipho Dlamini", calories: 7210, rank: 2 },
  { userId: "person-3", name: "Aisha Patel", calories: 5860, rank: 3 },
];
const teamStandings: TeamStanding[] = [
  { teamId: "team-1", name: "Jozi Runners", memberCount: 3, calories: 19770, averageCalories: 6590, rank: 1 },
  { teamId: "team-2", name: "Cape Striders", memberCount: 2, calories: 11800, averageCalories: 5900, rank: 2 },
];
// Matches server/globalChallengeLogic.ts GLOBAL_CHALLENGE_RULES.
const rules = [
  "Dates are inclusive in Africa/Johannesburg (SAST, UTC+02:00). Entry and team choice freeze at midnight on the start date. Submissions close at midnight immediately after the end date.",
  "Each person enters individually and may choose one active team they currently belong to. Leaving a team later does not change a frozen entry.",
  "Individual scores sum the maximum calories per date, not the sum across devices or workouts. Only challenge dates up to today in SAST and versions submitted before the closing deadline count. Invalid or negative calories do not count.",
  "Teams rank by average calories across ALL registered team entrants, including members with zero calories, not all members of the underlying team.",
  "Scores are provisional until the platform owner reviews and finalizes them. Manual entries are permitted and require review; these scores are not guaranteed anti-cheat verification.",
  "Ties share the same rank. First-place ties split each prize equally in whole cents; any indivisible remainder is unallocated. Zero scores receive no prize. Team prizes are awarded to winning teams, not automatically distributed to members.",
  "Finalization locks the results. No automatic payouts are performed. Activity revisions preserve pre-deadline values when later health syncs update them. Edits made before revision tracking was deployed cannot be reconstructed.",
];
const initialChallenge: GlobalChallenge = {
  id: "october-2026", title: "October 14-Day Challenge",
  description: "Move together this October. R2,000 team prize and R1,000 individual prize, conditional on minimum participation.",
  startDate: "2026-10-01", endDate: "2026-10-14", timezone: "Africa/Johannesburg",
  teamPrizeCents: 200000, individualPrizeCents: 100000,
  status: "published", phase: "upcoming", createdBy: "platform-owner", createdAt: "2026-09-20T08:00:00Z", finalizedAt: null,
};

interface PreviewContext {
  details: Details | null; owner: boolean; setOwner: (value: boolean) => void;
  phase: ChallengePhase; setPhase: (value: ChallengePhase) => void;
  previewEntries: number; setPreviewEntries: (value: number) => void;
  entryMode: "none" | "individual" | "team"; setEntryMode: (value: "none" | "individual" | "team") => void;
  pending: boolean; error: Error | null; setError: (error: Error | null) => void;
  mutate: (request: { method: string; path: string; data?: unknown }, options: { onSuccess: () => void; onError: (error: Error) => void }) => void;
  notice: string; setNotice: (message: string) => void; deleted: boolean;
}
const Context = createContext<PreviewContext | null>(null);
function usePreview() {
  const context = useContext(Context);
  if (!context) throw new Error("Global challenge preview requires PreviewProvider");
  return context;
}
export function PreviewProvider({ children, initialOwner = true }: { children: ReactNode; initialOwner?: boolean }) {
  const [challenge, setChallenge] = useState(initialChallenge);
  const [phase, setPhaseState] = useState<ChallengePhase>("upcoming");
  const [owner, setOwner] = useState(initialOwner);
  const [previewEntries, setPreviewEntries] = useState(2);
  const [entryMode, setEntryMode] = useState<"none" | "individual" | "team">("none");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [notice, setNotice] = useState("");
  const [deleted, setDeleted] = useState(false);
  const setPhase = (next: ChallengePhase) => {
    setPhaseState(next);
    setDeleted(false);
    setChallenge(current => ({ ...current, status: next === "draft" ? "draft" : next === "cancelled" ? "cancelled" : next === "finalized" ? "finalized" : "published", finalizedAt: next === "finalized" ? "2026-10-15T10:00:00Z" : null }));
  };
  const results: ChallengeResults = {
    individuals: individualStandings, teams: teamStandings, entriesCount: 5,
    individualPrize: { winnerIds: ["person-1"], prizeCents: challenge.individualPrizeCents, shareCents: challenge.individualPrizeCents, remainderCents: 0 },
    teamPrize: { winnerIds: ["team-1"], prizeCents: challenge.teamPrizeCents, shareCents: challenge.teamPrizeCents, remainderCents: 0 },
    finalizedAt: "2026-10-15T10:00:00Z",
  };
  const details: Details | null = deleted ? null : {
    challenge: { ...challenge, phase, results: phase === "finalized" ? results : undefined },
    entry: entryMode === "none" ? null : { userId: "preview-user", teamId: entryMode === "team" ? "team-1" : null },
    individuals: phase === "active" || phase === "ended" ? individualStandings : [],
    teams: phase === "active" || phase === "ended" ? teamStandings : [],
    entriesCount: (phase === "draft" ? 0 : phase === "upcoming" ? previewEntries : 5) + (entryMode === "none" ? 0 : 1),
    rules,
  };
  const mutate: PreviewContext["mutate"] = ({ method, path, data }, options) => {
    setPending(true);
    // This deliberately simulates the network locally. No request leaves the iframe.
    window.setTimeout(() => {
      try {
        const endpoint = path.replace(/^\/october-2026/, "");
        if (method === "PATCH" && endpoint === "") setChallenge(current => ({ ...current, ...(data as ChallengeInput) }));
        else if (method === "POST" && endpoint === "/publish") setPhase("upcoming");
        else if (method === "POST" && endpoint === "/cancel") setPhase("cancelled");
        else if (method === "POST" && endpoint === "/finalize") setPhase("finalized");
        else if (method === "DELETE" && endpoint === "") setDeleted(true);
        else if (method === "POST" && endpoint === "/enter") setEntryMode((data as { teamId: string | null }).teamId ? "team" : "individual");
        else if (method === "DELETE" && endpoint === "/enter") setEntryMode("none");
        else throw new Error(`Unsupported preview action: ${method} ${path}`);
        options.onSuccess();
      } catch (cause) { options.onError(cause as Error); }
      finally { setPending(false); }
    }, 250);
  };
  return <Context.Provider value={{ details, owner, setOwner, phase, setPhase, previewEntries, setPreviewEntries, entryMode, setEntryMode, pending, error, setError, mutate, notice, setNotice, deleted }}>{children}</Context.Provider>;
}

export function PreviewControls() {
  const preview = usePreview();
  return <aside className="border-b bg-card px-4 py-3 text-xs text-muted-foreground" aria-label="Design preview settings">
    <div className="mx-auto flex max-w-screen-lg flex-wrap items-center gap-3">
      <strong className="text-foreground">Design preview · local simulated data</strong>
      <label className="flex items-center gap-1">Phase <select className="rounded border bg-background px-2 py-1 text-foreground" value={preview.phase} onChange={event => preview.setPhase(event.target.value as ChallengePhase)}>
        {(["draft", "upcoming", "active", "ended", "finalized", "cancelled"] as const).map(value => <option key={value} value={value}>{value}</option>)}
      </select></label>
      <label className="flex items-center gap-1"><input type="checkbox" checked={preview.owner} onChange={event => preview.setOwner(event.target.checked)} /> Owner</label>
      {preview.phase === "upcoming" && <label className="flex items-center gap-1">Other entries <select className="rounded border bg-background px-2 py-1 text-foreground" value={preview.previewEntries} onChange={event => preview.setPreviewEntries(Number(event.target.value))}>
        <option value={0}>None (editable)</option><option value={2}>Two (locked)</option>
      </select></label>}
      <label className="flex items-center gap-1">Entry <select className="rounded border bg-background px-2 py-1 text-foreground" value={preview.entryMode} onChange={event => preview.setEntryMode(event.target.value as PreviewContext["entryMode"])}>
        <option value="none">Not entered</option><option value="individual">Individual</option><option value="team">Team</option>
      </select></label>
      {preview.deleted && <button type="button" className="text-primary underline" onClick={() => preview.setPhase("draft")}>Restore draft preview</button>}
      {preview.notice && <span role="status" className="text-foreground">{preview.notice}</span>}
    </div>
  </aside>;
}
export function useParams<T extends { id: string }>(): T { return { id: "october-2026" } as T; }
export function useLocation(): [string, (path: string) => void] {
  const preview = usePreview();
  return ["/global-challenges/october-2026", () => preview.setNotice("Navigation is disabled in this design preview.")];
}
export function Link({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  const preview = usePreview();
  return <a href={href} className={className} onClick={(event: MouseEvent<HTMLAnchorElement>) => { event.preventDefault(); preview.setNotice("Navigation is disabled in this design preview."); }}>{children}</a>;
}
export function useToast() {
  const preview = usePreview();
  return { toast: ({ title, description }: { title: string; description?: string; variant?: string }) => preview.setNotice(`${title}${description ? `: ${description}` : ""}`) };
}
export function useGlobalChallenge(_id: string) {
  const preview = usePreview();
  return { data: preview.details, isLoading: false, isError: !!preview.error, error: preview.error, refetch: () => preview.setError(null) };
}
export function useGlobalChallenges() {
  const preview = usePreview();
  return { data: { canManage: preview.owner }, isLoading: false, isError: false, error: null, refetch: () => preview.setError(null) };
}
export function useMyTeams(_enabled = true) {
  return { data: teams, isLoading: false, isError: false, refetch: () => {} };
}
export function useGlobalChallengeAction() {
  const preview = usePreview();
  return { mutate: preview.mutate, isPending: preview.pending };
}