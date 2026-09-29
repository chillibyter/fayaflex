import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Copy, Dumbbell, Flame, Footprints, MessageCircle, QrCode, Share2, Trophy, UserPlus, Users, X } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import "./_group.css";
import "./Performance.css";
import { MAX_TEAM_MEMBERS, sampleTeams } from "./_shared/data";
import type { TeamCardProps } from "./_shared/TeamCard";

type Panel = { kind: "team" | "wall" | "invite"; team: TeamCardProps } | null;

function AthleticTeamCard({ team, onPanel }: { team: TeamCardProps; onPanel: (panel: Panel) => void }) {
  const [chatOpen, setChatOpen] = useState(false);
  const [seen, setSeen] = useState(false);
  const messageTime = team.lastMessage ? formatDistanceToNow(new Date(team.lastMessage.createdAt), { addSuffix: true }) : "";
  const extraMembers = Math.max(0, team.memberCount - 4);

  return (
    <article className="performance-card" data-testid={`card-team-${team.teamId}`}>
      <div className="performance-board">
        <div className="performance-card-top">
          <button className="performance-team-button" type="button" onClick={() => onPanel({ kind: "team", team })} aria-label={`Open ${team.name} team snapshot`}>
            <span className="performance-team-copy">
              <span className="performance-kicker">Team scorecard</span>
              <span className="performance-team-name" data-testid="text-team-name">{team.name}</span>
            </span>
            <ArrowUpRight size={17} aria-hidden="true" />
          </button>
           <div className={`performance-rank performance-rank-${team.rank}`} aria-label={`Rank ${team.rank}`}>
            <span className="performance-rank-label">Rank</span>
            <span className="performance-rank-number"><span>#</span>{team.rank}</span>
          </div>
        </div>
        <hr className="performance-rule" />
        <div className="performance-primary-label"><Flame size={15} strokeWidth={2.5} aria-hidden="true" /> Total calories</div>
        <div className="performance-calorie-line">
          <strong className="performance-calories" data-testid="text-team-calories">{team.totalCalories.toLocaleString()}</strong>
          <span className="performance-calorie-unit">calories</span>
        </div>
        <div className="performance-secondary">
          <div className="performance-secondary-item">
            <span><Footprints size={13} aria-hidden="true" /> Total steps</span>
            <strong data-testid="text-team-steps">{team.totalSteps.toLocaleString()}</strong>
          </div>
          <div className="performance-secondary-item">
            <span><Dumbbell size={13} aria-hidden="true" /> Total workouts</span>
            <strong data-testid="text-team-workouts">{team.totalWorkouts.toLocaleString()}</strong>
          </div>
        </div>
      </div>
      <div className="performance-lower">
        <div className="performance-members">
          <span className="performance-members-label"><Users size={14} aria-hidden="true" /> {team.memberCount}/{MAX_TEAM_MEMBERS} members</span>
          <div className="performance-avatars" aria-label={`${team.memberCount} team members`}>
            {team.memberAvatars.slice(0, 4).map((member) => <span key={member.id} className="performance-avatar" title={member.firstName || "Team member"}>{member.firstName?.slice(0, 1).toUpperCase() || "?"}</span>)}
            {extraMembers > 0 && <span className="performance-avatar performance-avatar-extra">+{extraMembers}</span>}
          </div>
        </div>
        <button className="performance-chat" type="button" aria-expanded={chatOpen} aria-controls={`performance-chat-${team.teamId}`} onClick={() => { setChatOpen(!chatOpen); setSeen(true); }} data-testid={`link-team-chat-${team.teamId}`}>
          <span className="performance-chat-icon"><MessageCircle size={16} aria-hidden="true" /></span>
          <span className="performance-chat-copy">
            <span className="performance-chat-title">Team chat {team.lastMessage && !seen && <span className="performance-unread" aria-label="Unread message" data-testid={`indicator-unread-team-${team.teamId}`} />}</span>
            <span className="performance-chat-preview" data-testid={`text-team-last-message-${team.teamId}`}>{team.lastMessage ? <><b>{team.lastMessage.userFirstName || "Teammate"}:</b> {team.lastMessage.content}</> : "No messages yet — open chat"}</span>
          </span>
          {team.lastMessage && <span className="performance-chat-time">{messageTime}</span>}
          <ArrowUpRight className="performance-chat-chevron" size={16} aria-hidden="true" />
        </button>
        {chatOpen && <div className="performance-chat-thread" id={`performance-chat-${team.teamId}`}>
          {team.lastMessage ? <><strong>{team.lastMessage.userFirstName || "Teammate"} · {messageTime}</strong><p>{team.lastMessage.content}</p></> : <p>No messages in this sample team yet.</p>}
          <p style={{ marginTop: 8, color: "#56685a", fontSize: 10 }}>Chat is a local preview; no messages can be sent here.</p>
        </div>}
        <div className="performance-actions">
          <button type="button" className="performance-action" onClick={() => onPanel({ kind: "wall", team })} data-testid="button-victory-wall"><Trophy size={15} aria-hidden="true" /> Victory Wall</button>
          <button type="button" className="performance-action performance-action-invite" onClick={() => onPanel({ kind: "invite", team })} data-testid="button-invite-members"><UserPlus size={15} aria-hidden="true" /> Invite</button>
        </div>
      </div>
    </article>
  );
}

export function Performance() {
  const [panel, setPanel] = useState<Panel>(null);
  const [prepared, setPrepared] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!panel) return;
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") setPanel(null); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [panel]);
  const openPanel = (next: Panel) => { setPrepared(false); setShowQr(false); setPanel(next); };
  const getPreviewInviteLink = (team: TeamCardProps) => {
    const sampleCode = team.teamId === "sample-summit" ? "SUMMITDEMO" : "PULSEDEMO";
    return `https://fayaflex.com/join/${sampleCode}`;
  };

  return (
    <main className="teams-cards-preview performance-page">
      <div className="performance-shell">
        <header className="performance-heading">
          <div className="performance-eyebrow">FayaFlex / Teams</div>
          <h1>My Teams</h1>
          <p>Every move adds up. See where your crew stands.</p>
          <p className="performance-disclaimer">Design preview · fictional sample data</p>
        </header>
        <section className="performance-list" aria-label="My teams">
          {sampleTeams.map(team => <AthleticTeamCard key={team.teamId} team={team} onPanel={openPanel} />)}
        </section>
      </div>
      {panel && <div className="performance-dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setPanel(null); }}>
        <div className="performance-dialog" role="dialog" aria-modal="true" aria-labelledby="performance-dialog-title">
          <button ref={closeRef} type="button" className="performance-dialog-close" aria-label="Close panel" onClick={() => setPanel(null)}><X size={18} /></button>
          <div className="performance-dialog-eyebrow">{panel.kind === "team" ? "Team snapshot" : panel.kind === "wall" ? "Victory Wall" : "Invite teammates"}</div>
          <h2 id="performance-dialog-title">{panel.team.name}</h2>
          {panel.kind === "team" && <>
            <p>Your team at a glance. These are the same aggregate totals shown on the scorecard.</p>
            <div className="performance-dialog-facts">
              <span>Rank <strong>#{panel.team.rank}</strong></span>
              <span>Members <strong>{panel.team.memberCount}/{MAX_TEAM_MEMBERS}</strong></span>
              <span>Calories <strong>{panel.team.totalCalories.toLocaleString()}</strong></span>
              <span>Steps <strong>{panel.team.totalSteps.toLocaleString()}</strong></span>
              <span>Workouts <strong>{panel.team.totalWorkouts.toLocaleString()}</strong></span>
            </div>
            <p>This is a local component preview; team navigation is not connected.</p>
          </>}
          {panel.kind === "wall" && <p>Victory Wall opens here in the preview. No wall posts are included in this fictional sample, so there is nothing to display yet.</p>}
          {panel.kind === "invite" && <>
            <p>Share this invite link or let a teammate scan its QR code. {panel.team.memberCount} of {MAX_TEAM_MEMBERS} spots are filled.</p>
            <label htmlFor="performance-invite-link">Invite link · preview sample</label>
            <input id="performance-invite-link" type="text" readOnly value={getPreviewInviteLink(panel.team)} onFocus={event => event.currentTarget.select()} />
            <div className="performance-share-actions">
              <button className="performance-dialog-primary" type="button" onClick={async () => {
                try { await navigator.clipboard.writeText(getPreviewInviteLink(panel.team)); setPrepared(true); }
                catch { setPrepared(false); }
              }}><Copy size={16} /> Copy link</button>
              <button className="performance-dialog-secondary" type="button" onClick={async () => {
                if (navigator.share) {
                  try { await navigator.share({ title: `Join ${panel.team.name}`, text: `Join my fitness team ${panel.team.name} on FayaFlex`, url: getPreviewInviteLink(panel.team) }); setPrepared(true); }
                  catch { setPrepared(false); }
                } else {
                  try { await navigator.clipboard.writeText(getPreviewInviteLink(panel.team)); setPrepared(true); }
                  catch { setPrepared(false); }
                }
              }}><Share2 size={16} /> Share</button>
            </div>
            <button className="performance-dialog-secondary performance-qr-toggle" type="button" aria-expanded={showQr} onClick={() => setShowQr(!showQr)}>
              <QrCode size={16} /> {showQr ? "Hide QR code" : "Show QR code"}
            </button>
            {showQr && <div className="performance-qr-panel">
              <img className="performance-qr-image" src={`https://api.qrserver.com/v1/create-qr-code/?size=192x192&margin=8&data=${encodeURIComponent(getPreviewInviteLink(panel.team))}`} alt={`QR code for the sample invite link to ${panel.team.name}`} />
              <span>Scan to open this team invite</span>
            </div>}
            {prepared && <p className="performance-dialog-result" role="status">{navigator.share ? "Invite link shared." : "Invite link copied."}</p>}
            <p style={{ fontSize: 11, marginTop: 12 }}>Design preview only — this fictional invite code cannot join a real team.</p>
          </>}
        </div>
      </div>}
    </main>
  );
}