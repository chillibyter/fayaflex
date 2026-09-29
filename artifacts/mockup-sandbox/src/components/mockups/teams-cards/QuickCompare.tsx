import { useState } from "react";
import { ArrowUpRight, ChevronDown, MessageCircle, Trophy, UserPlus, X } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { MAX_TEAM_MEMBERS, sampleTeams } from "./_shared/data";
import "./_group.css";
import "./QuickCompare.css";

type TeamCardProps = {
  teamId: string;
  name: string;
  memberCount: number;
  totalCalories: number;
  totalSteps: number;
  totalWorkouts: number;
  rank: number;
  memberAvatars: Array<{ id: string; firstName?: string | null }>;
  lastMessage?: {
    id: string;
    content: string;
    createdAt: string;
    userFirstName: string | null;
  } | null;
};

type Feedback = { title: string; detail: string };

const compact = new Intl.NumberFormat("en", {
  notation: "compact",
  maximumFractionDigits: 1,
});
const full = new Intl.NumberFormat("en");

function wasUnread(team: TeamCardProps): boolean {
  if (!team.lastMessage || typeof window === "undefined") return false;
  try {
    const seen = window.localStorage.getItem(`fayaflex_team_chat_seen_${team.teamId}`);
    return !seen || new Date(team.lastMessage.createdAt).getTime() > new Date(seen).getTime();
  } catch {
    return true;
  }
}

function CompareCard({ team, onFeedback }: { team: TeamCardProps; onFeedback: (feedback: Feedback) => void }) {
  const [expanded, setExpanded] = useState(false);
  const [unread, setUnread] = useState(() => wasUnread(team));
  const extraMembers = Math.max(0, team.memberCount - team.memberAvatars.slice(0, 4).length);
  const metrics = [
    { label: "CALORIES", value: team.totalCalories, testId: "text-team-calories" },
    { label: "STEPS", value: team.totalSteps, testId: "text-team-steps" },
    { label: "WORKOUTS", value: team.totalWorkouts, testId: "text-team-workouts" },
  ];

  function openChat() {
    if (team.lastMessage) {
      try {
        window.localStorage.setItem(`fayaflex_team_chat_seen_${team.teamId}`, new Date().toISOString());
      } catch { /* local preview works without storage */ }
      setUnread(false);
    }
    onFeedback({
      title: `${team.name} · chat`,
      detail: team.lastMessage
        ? `${team.lastMessage.userFirstName || "Teammate"}: ${team.lastMessage.content} · Marked as read in this preview.`
        : "No messages yet. This is a local preview; no chat was opened.",
    });
  }

  return (
    <article className="qc-card" data-testid={`card-team-${team.teamId}`}>
      <div className="qc-card-top">
        <div className="qc-rank" aria-label={`Rank ${team.rank}`}>
          <span className="qc-rank-label">RANK</span>
          <span className="qc-rank-number">{String(team.rank).padStart(2, "0")}</span>
        </div>
        <button
          type="button"
          className="qc-team-open"
          onClick={() => onFeedback({
            title: team.name,
            detail: `Team preview · Rank ${team.rank} · ${team.memberCount} of ${MAX_TEAM_MEMBERS} members. No navigation in this mockup.`,
          })}
          aria-label={`Open ${team.name} team preview`}
        >
          <span className="qc-team-text">
            <span className="qc-team-name" data-testid="text-team-name">{team.name}</span>
            <span className="qc-members-line">
              <span>{team.memberCount}/{MAX_TEAM_MEMBERS} members</span>
              <span className="qc-avatar-stack" aria-label={`${team.memberAvatars.slice(0, 4).map(m => m.firstName || "Teammate").join(", ")}${extraMembers ? ` and ${extraMembers} more` : ""}`}>
                {team.memberAvatars.slice(0, 4).map((member) => (
                  <span key={member.id} className="qc-avatar" title={member.firstName || "Teammate"} aria-hidden="true">
                    {(member.firstName || "?").slice(0, 1).toUpperCase()}
                  </span>
                ))}
              </span>
              {extraMembers > 0 && <span>+{extraMembers}</span>}
            </span>
          </span>
          <ArrowUpRight className="qc-open-icon" aria-hidden="true" />
        </button>
      </div>

      <div className="qc-metrics" aria-label={`${team.name} activity totals`}>
        {metrics.map((metric) => (
          <div className="qc-metric" key={metric.label} title={`${full.format(metric.value)} ${metric.label.toLowerCase()}`}>
            <span className="qc-metric-value" data-testid={metric.testId} aria-label={`${full.format(metric.value)} ${metric.label.toLowerCase()}`}>
              {compact.format(metric.value)}
            </span>
            <span className="qc-metric-label">{metric.label}</span>
          </div>
        ))}
      </div>

      <div className="qc-bottom">
        <button type="button" className="qc-chat" onClick={openChat} data-testid={`link-team-chat-${team.teamId}`} aria-label={`Open ${team.name} chat${unread ? ", unread messages" : ""}`}>
          <MessageCircle className="qc-chat-icon" aria-hidden="true" />
          <span className="qc-chat-copy">
            <span className="qc-chat-message" data-testid={`text-team-last-message-${team.teamId}`}>
              {team.lastMessage ? (
                <><span className="qc-chat-name">{team.lastMessage.userFirstName || "Teammate"}:</span> {team.lastMessage.content}</>
              ) : "Open team chat — no messages yet"}
            </span>
            {team.lastMessage && <span className="qc-chat-time">{formatDistanceToNow(new Date(team.lastMessage.createdAt), { addSuffix: true })}</span>}
          </span>
          {unread && <span className="qc-unread" data-testid={`indicator-unread-team-${team.teamId}`} aria-label="Unread messages" />}
        </button>
        <button
          type="button"
          className="qc-more"
          aria-label={`${expanded ? "Hide" : "Show"} ${team.name} actions`}
          aria-expanded={expanded}
          aria-controls={`actions-${team.teamId}`}
          onClick={() => setExpanded(value => !value)}
        >
          <ChevronDown aria-hidden="true" />
          <span>More</span>
        </button>
      </div>

      {expanded && (
        <div className="qc-action-tray" id={`actions-${team.teamId}`}>
          <button type="button" className="qc-action" data-testid="button-victory-wall"
            onClick={() => onFeedback({ title: `${team.name} · Victory Wall`, detail: "Victory Wall selected. This mockup does not navigate away from My Teams." })}>
            <Trophy aria-hidden="true" /> Victory Wall
          </button>
          <button type="button" className="qc-action qc-action--invite" data-testid="button-invite-members"
            disabled={team.memberCount >= MAX_TEAM_MEMBERS}
            title={team.memberCount >= MAX_TEAM_MEMBERS ? "Team is full" : undefined}
            onClick={() => onFeedback({ title: `Invite to ${team.name}`, detail: `${MAX_TEAM_MEMBERS - team.memberCount} spots available. Preview only — no invitation was sent.` })}>
            <UserPlus aria-hidden="true" /> Invite
          </button>
        </div>
      )}
    </article>
  );
}

export function QuickCompare() {
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  return (
    <main className="teams-cards-preview quick-compare">
      <div className="qc-shell">
        <header>
          <p className="qc-kicker">FAYAFLEX / TEAMS</p>
          <h1 className="qc-heading">My Teams</h1>
          <p className="qc-subhead">Move together. Win together.</p>
          <p className="qc-caption">Preview · fictional sample data</p>
        </header>
        <div className="qc-list-heading"><span>Your teams / {sampleTeams.length.toString().padStart(2, "0")}</span></div>
        <section className="qc-list" aria-label="My teams">
          {sampleTeams.map(team => <CompareCard key={team.teamId} team={team} onFeedback={setFeedback} />)}
        </section>
      </div>
      {feedback && (
        <div className="qc-feedback" role="status" aria-live="polite">
          <div><strong>{feedback.title}</strong><p>{feedback.detail}</p></div>
          <button type="button" className="qc-feedback-close" aria-label="Dismiss message" onClick={() => setFeedback(null)}><X aria-hidden="true" /></button>
        </div>
      )}
    </main>
  );
}

export default QuickCompare;