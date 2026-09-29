import { useState } from "react";
import { ArrowUpRight, ChevronRight, MessageCircle, Trophy, UserPlus, X } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import "./_group.css";
import "./Community.css";
import { MAX_TEAM_MEMBERS, sampleTeams } from "./_shared/data";
import type { TeamCardProps } from "./_shared/TeamCard";

type Panel = "team" | "chat" | "wall" | "invite" | null;

function CommunityCard({
  teamId,
  name,
  memberCount,
  totalCalories,
  totalSteps,
  totalWorkouts,
  rank,
  memberAvatars,
  lastMessage,
}: TeamCardProps) {
  const [panel, setPanel] = useState<Panel>(null);
  const [chatSeen, setChatSeen] = useState(false);
  const togglePanel = (next: Exclude<Panel, null>) => {
    setPanel((current) => current === next ? null : next);
    if (next === "chat") setChatSeen(true);
  };
  const panelTitle = panel === "team" ? "Team space" : panel === "chat" ? "Team conversation" : panel === "wall" ? "Victory Wall" : "Invite a teammate";

  return (
    <article className="community-card" aria-label={`${name} team card`} data-testid={`card-team-${teamId}`}>
      <div className="community-card-top">
        <div className="community-kicker">
          <span>Your crew</span>
          <span className="community-rank"><Trophy size={12} aria-hidden="true" /> Rank {rank}</span>
        </div>
        <button
          type="button"
          className="community-team-button"
          onClick={() => togglePanel("team")}
          aria-expanded={panel === "team"}
          aria-label={`Open ${name} team preview`}
        >
          <h2 data-testid="text-team-name">{name}</h2>
          <span className="community-arrow"><ArrowUpRight size={20} strokeWidth={2} aria-hidden="true" /></span>
        </button>
        <div className="community-people">
          <div className="community-faces" aria-label={`${memberAvatars.length} team members shown`}>
            {memberAvatars.slice(0, 4).map((member) => (
              <span className="community-face" key={member.id} title={member.firstName ?? "Teammate"} aria-label={member.firstName ?? "Teammate"}>
                {member.firstName?.slice(0, 1).toUpperCase() || "?"}
              </span>
            ))}
          </div>
          <div className="community-people-copy">
            {memberCount} of {MAX_TEAM_MEMBERS} members
            <small>{memberAvatars.slice(0, 3).map((m) => m.firstName || "Teammate").join(", ")}{memberCount > 3 ? " & more" : ""}</small>
          </div>
        </div>
      </div>

      <div className="community-conversation">
        <button
          type="button"
          className="community-chat"
          onClick={() => togglePanel("chat")}
          aria-expanded={panel === "chat"}
          aria-label={`Open ${name} team chat preview`}
          data-testid={`link-team-chat-${teamId}`}
        >
          <span className="community-chat-icon"><MessageCircle size={16} strokeWidth={2.2} aria-hidden="true" /></span>
          <span className="community-chat-content">
            <span className="community-chat-heading">
              From the team chat
              {lastMessage && !chatSeen && <span className="community-unread" aria-label="Unread message" data-testid={`indicator-unread-team-${teamId}`} />}
            </span>
            {lastMessage ? (
              <>
                <span className="community-chat-quote" data-testid={`text-team-last-message-${teamId}`}>“{lastMessage.content}”</span>
                <span className="community-chat-meta">{lastMessage.userFirstName || "Teammate"} · {formatDistanceToNow(new Date(lastMessage.createdAt), { addSuffix: true })}</span>
              </>
            ) : (
              <span className="community-chat-quote">No messages yet. Start the conversation.</span>
            )}
          </span>
          <ChevronRight className="community-chat-chevron" size={17} aria-hidden="true" />
        </button>
      </div>

      <div className="community-totals" aria-label={`${name} team totals`}>
        <div className="community-total"><strong data-testid="text-team-calories">{totalCalories.toLocaleString()}</strong><span>calories</span></div>
        <div className="community-total"><strong data-testid="text-team-steps">{totalSteps.toLocaleString()}</strong><span>steps</span></div>
        <div className="community-total"><strong data-testid="text-team-workouts">{totalWorkouts.toLocaleString()}</strong><span>workouts</span></div>
      </div>

      <div className="community-actions">
        <button type="button" className="community-action" onClick={() => togglePanel("wall")} aria-expanded={panel === "wall"} data-testid="button-victory-wall">
          <Trophy size={16} aria-hidden="true" /> Victory Wall
        </button>
        <button type="button" className="community-action community-action-primary" onClick={() => togglePanel("invite")} aria-expanded={panel === "invite"} data-testid="button-invite-members">
          <UserPlus size={16} aria-hidden="true" /> Invite
        </button>
      </div>

      {panel && (
        <div className="community-panel" role="region" aria-label={`${name}: ${panelTitle}`} aria-live="polite">
          <div className="community-panel-top">
            <h3>{panelTitle}</h3>
            <button type="button" className="community-close" onClick={() => setPanel(null)} aria-label={`Close ${panelTitle}`}><X size={17} aria-hidden="true" /></button>
          </div>
          {panel === "team" && (
            <>
              <p>You’re viewing a local preview of {name}. Your crew is ranked #{rank} with {memberCount} members.</p>
              <div className="community-panel-members">Here with you: {memberAvatars.map((member) => member.firstName || "Teammate").join(", ")}</div>
            </>
          )}
          {panel === "chat" && (
            <p>{lastMessage ? `${lastMessage.userFirstName || "Teammate"}: “${lastMessage.content}”` : "No messages yet."} This is a sample conversation; messaging is unavailable in the preview.</p>
          )}
          {panel === "wall" && <p>The Victory Wall opens here in the full app. No wall posts are included in this fictional sample.</p>}
          {panel === "invite" && <p>{name} has {MAX_TEAM_MEMBERS - memberCount} open spots out of {MAX_TEAM_MEMBERS}. Invites are unavailable in this local preview.</p>}
        </div>
      )}
    </article>
  );
}

export function Community() {
  return (
    <main className="teams-cards-preview community-preview">
      <div className="community-shell">
        <header className="community-head">
          <div className="community-brand"><span className="community-brand-mark" aria-hidden="true">f</span> FayaFlex / Teams</div>
          <h1>My <em>Teams.</em></h1>
          <p className="community-subtitle">The people who keep you moving.</p>
          <span className="community-sample">Preview · fictional sample data</span>
        </header>
        <div className="community-list">
          {sampleTeams.map((team) => <CommunityCard key={team.teamId} {...team} />)}
        </div>
      </div>
    </main>
  );
}