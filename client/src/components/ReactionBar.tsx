import { useEffect, useRef, useState } from "react";
import { Flame, MessageCircle } from "lucide-react";
import { Capacitor } from "@capacitor/core";
import { Haptics, ImpactStyle } from "@capacitor/haptics";
import "@/styles/pulse-reaction.css";

export type Reaction = "strong" | "fire" | "clap";
export type ReactionLocation = "team_feed" | "home_feed";
export type ReactionCounts = Record<Reaction, number>;
export type ReactionAnalytics = (
  event: "reaction_added",
  properties: { reaction: Reaction; location: ReactionLocation },
) => void | Promise<void>;
export interface ReactionBarProps {
  /** Include both viewer/account and post identity to isolate pending operations. */
  identityKey: string;
  counts: ReactionCounts;
  selection: Reaction | null;
  /** Resolve only after persistence succeeds; reject on failure. Counts include self. */
  onPersist: (next: Reaction | null, previous: Reaction | null) => Promise<void>;
  location?: ReactionLocation;
  disabled?: boolean;
  variant?: "feed" | "reactions";
  /** Optional local preview observer. Production events belong to the persistence layer. */
  analytics?: ReactionAnalytics;
  onHaptic?: () => void | Promise<void>;
}

/** Best-effort feedback; native builds must sync the Haptics plugin first. */
async function supportedVibration() {
  if (Capacitor.isNativePlatform()) {
    if (Capacitor.isPluginAvailable("Haptics")) {
      await Haptics.impact({ style: ImpactStyle.Light });
    }
  } else if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
    navigator.vibrate(10);
  }
}
const reactions = [
  { key: "strong", label: "Strong", emoji: "💪" },
  { key: "fire", label: "Fire", emoji: "🔥" },
  { key: "clap", label: "Clap", emoji: "👏" },
] as const;

/** One pending write per identity. Primitive snapshot revisions—not object
 * identity—reconcile server props. Changed snapshots supersede old responses
 * without releasing the write lock early. No network endpoint is assumed.
 */
export default function ReactionBar(props: ReactionBarProps) {
  return <ReactionState key={props.identityKey} {...props} />;
}

function ReactionState({
  counts, selection, onPersist, location = "team_feed", disabled = false,
  variant = "feed", analytics, onHaptic = supportedVibration,
}: ReactionBarProps) {
  const signature = JSON.stringify([counts.strong, counts.fire, counts.clap, selection]);
  const incoming = useRef({ signature, version: 0 });
  if (incoming.current.signature !== signature) {
    incoming.current = { signature, version: incoming.current.version + 1 };
  }
  const version = incoming.current.version;
  const [view, setView] = useState({ counts: { ...counts }, selection, version });
  const [error, setError] = useState<{ version: number; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const current = view.version === version ? view : { counts, selection, version };
  const valid = reactions.every(({ key }) => Number.isSafeInteger(counts[key]) && counts[key] >= 0);

  async function choose(reaction: Reaction) {
    if (pending.current || disabled || !valid) return;
    const base = { counts: { ...current.counts }, selection: current.selection, version };
    const next = base.selection === reaction ? null : reaction;
    const optimistic = { ...base.counts };
    if (base.selection) optimistic[base.selection] = Math.max(0, optimistic[base.selection] - 1);
    if (next) optimistic[next] += 1;
    pending.current = true; // synchronous lock also catches repeated same-tick taps
    setBusy(true);
    setError(null);
    setView({ counts: optimistic, selection: next, version });
    let confirmed = false;
    try {
      await onPersist(next, base.selection);
      // A caller may publish confirmed query/cache props before its promise
      // resolves. That must not suppress the successful action's analytics.
      // Identity replacement unmounts this instance; snapshot changes only
      // supersede visual state/rollback, not a genuinely confirmed write.
      confirmed = mounted.current;
    } catch {
      if (mounted.current && incoming.current.version === version) {
        setView(base);
        setError({ version, message: "Reaction could not be saved. Your previous reaction was restored. Try again." });
      }
    } finally {
      if (mounted.current) {
        pending.current = false;
        setBusy(false);
      }
    }
    if (confirmed && next) {
      // Effects must not turn a confirmed save into a rollback. No identifiers,
      // counts, health data or error text enter telemetry. Removal emits nothing.
      const safeLocation = location === "home_feed" ? "home_feed" : "team_feed";
      void Promise.resolve().then(() => analytics?.("reaction_added", { reaction: next, location: safeLocation })).catch(() => {});
      void Promise.resolve().then(() => onHaptic()).catch(() => {});
    }
  }

  // A viewer can have only one reaction per item. Treat any prior choice
  // as a like so the first tap removes it instead of switching its type.
  const liked = current.selection !== null;
  const total = current.counts.strong + current.counts.fire + current.counts.clap;
  if (variant === "feed") {
    return (
      <div className="pulse-reaction" data-reaction-state={busy ? "saving" : "idle"}>
        <div role="group" aria-label="Likes" aria-busy={busy}>
          <button
            type="button"
            className="feed-action"
            data-reaction="fire"
            aria-label={`Like, ${valid ? total : "unavailable"} ${total === 1 ? "like" : "likes"}`}
            aria-pressed={liked}
            aria-disabled={busy || disabled || !valid}
            disabled={disabled || !valid}
            onClick={() => void choose(current.selection ?? "fire")}
          >
            <Flame size={22} fill={liked ? "currentColor" : "none"} aria-hidden="true" />
            {valid ? total : "—"}
          </button>
        </div>
        {error?.version === version && <p className="pulse-reaction__error" role="alert">{error.message}</p>}
      </div>
    );
  }

  return (
    <div className="pulse-reaction" data-reaction-state={busy ? "saving" : "idle"}>
      <div className="pulse-reaction__bar" role="group" aria-label="Reactions" aria-busy={busy}>
        {reactions.map(({ key, label, emoji }) => {
          const active = current.selection === key;
          const count = current.counts[key];
          return (
            <button
              key={key}
              type="button"
              className={["pulse-reaction__button", active && "pulse-reaction__button--active"].filter(Boolean).join(" ")}
              aria-pressed={active}
              aria-disabled={busy || disabled || !valid}
              disabled={disabled || !valid}
              aria-label={`${label} reaction, ${valid ? count : "unavailable"} ${count === 1 ? "person" : "people"} reacted, ${active ? "you reacted" : "you have not reacted"}`}
              onClick={() => void choose(key)}
              data-reaction={key}
            >
              <span className="pulse-reaction__emoji" aria-hidden="true">{emoji}</span>
              <span aria-hidden="true">{valid ? count > 0 ? count : label : "—"}</span>
            </button>
          );
        })}
      </div>
      {busy && <span className="pulse-reaction__message" role="status">Saving reaction…</span>}
      {!valid && <span className="pulse-reaction__message" role="status">Reactions unavailable.</span>}
      {error?.version === version && <p className="pulse-reaction__error" role="alert">{error.message}</p>}
    </div>
  );
}

export function FeedCommentButton({ postId, count, expanded, onClick }: {
  postId: string; count: number; expanded: boolean; onClick: () => void;
}) {
  return (
    <button type="button" className="feed-action" data-testid={`button-comments-${postId}`}
      aria-label={`Comment, ${count} ${count === 1 ? "comment" : "comments"}`}
      aria-expanded={expanded} onClick={onClick}>
      <MessageCircle size={22} aria-hidden="true" />
      {count}
    </button>
  );
}
