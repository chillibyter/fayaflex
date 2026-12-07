import { ChevronRight, MessageCircle, PlusCircle, Search, UserPlus, UserRoundPlus } from "lucide-react";
import "./_group.css";
import "./CompactList.css";
import { FITNESS_AVATARS } from "./_shared/avatars";
import { MAX_TEAM_MEMBERS, sampleTeams } from "./_shared/data";
import type { MemberAvatar, TeamCardProps } from "./_shared/TeamCard";

type Row = TeamCardProps & { yourCalories: number; unread: boolean };

// Fictional preview data only.
const teams: Row[] = [
  { ...sampleTeams[0], yourCalories: 21480, unread: true },
  { ...sampleTeams[1], yourCalories: 15890, unread: false },
  {
    teamId: "sample-sunrise", name: "Sunrise Steppers", memberCount: 12, totalCalories: 78210,
    totalSteps: 512300, totalWorkouts: 39, rank: 4, yourCalories: 6120, unread: true,
    memberAvatars: [
      { id: "a", firstName: "Thandi", avatarId: "stretching" }, { id: "b", firstName: "Sipho", avatarId: "boxer" },
      { id: "c", firstName: "Lerato", avatarId: "swimmer" }, { id: "d", firstName: "Jo", avatarId: "climber" },
    ],
    lastMessage: { id: "m3", content: "Park run Saturday 7am, who's in?", userFirstName: "Thandi", createdAt: new Date(Date.now() - 40 * 60 * 1000).toISOString() },
  },
  {
    teamId: "sample-office", name: "Office Burners", memberCount: 6, totalCalories: 51840,
    totalSteps: 402100, totalWorkouts: 21, rank: 9, yourCalories: 9400, unread: false,
    memberAvatars: [
      { id: "e", firstName: "Ben", avatarId: "dumbbell" }, { id: "f", firstName: "Zan", avatarId: "lightning" },
      { id: "g", firstName: "Pat", avatarId: "medal" },
    ],
    lastMessage: { id: "m4", content: "Stairs instead of the lift all week 💪", userFirstName: "Zan", createdAt: new Date(Date.now() - 26 * 60 * 60 * 1000).toISOString() },
  },
  {
    teamId: "sample-family", name: "Family Fit", memberCount: 3, totalCalories: 18230,
    totalSteps: 154900, totalWorkouts: 8, rank: 17, yourCalories: 7020, unread: false,
    memberAvatars: [
      { id: "h", firstName: "Mum", avatarId: "yoga" }, { id: "i", firstName: "Dad", avatarId: "cyclist" },
      { id: "j", firstName: "Kim", avatarId: "runner" },
    ],
    lastMessage: null,
  },
];

const short = (n: number) => n >= 1_000_000 ? `${(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
const ago = (iso: string) => {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 60) return `${mins}m`;
  if (mins < 60 * 24) return `${Math.round(mins / 60)}h`;
  return `${Math.round(mins / 1440)}d`;
};

function Bubble({ member }: { member: MemberAvatar }) {
  const avatar = FITNESS_AVATARS.find((item) => item.id === member.avatarId);
  return avatar ? (
    <span className="tl-avatar" title={member.firstName ?? ""} style={{
      backgroundImage: `url(${import.meta.env.BASE_URL}avatars-sprite.webp)`, backgroundPosition: `-${avatar.col * 22}px -${avatar.row * 22}px`,
      backgroundSize: "110px 110px", backgroundColor: avatar.color,
    }} />
  ) : <span className="tl-avatar">{member.firstName?.[0] ?? "?"}</span>;
}

function TeamRow({ team }: { team: Row }) {
  const share = team.totalCalories > 0 ? Math.round((team.yourCalories / team.totalCalories) * 100) : 0;
  const extra = Math.max(0, team.memberCount - 3);
  return (
    <li className="tl-row">
      <a href="#" className="tl-main" onClick={(e) => e.preventDefault()} aria-label={`Open ${team.name}`}>
        <span className={`tl-rank tl-rank-${Math.min(team.rank, 4)}`}><small>#</small>{team.rank}</span>
        <span className="tl-body">
          <span className="tl-line1">
            <span className="tl-name">{team.name}</span>
            <span className="tl-cal"><b>{short(team.totalCalories)}</b> cal</span>
          </span>
          <span className="tl-line2">
            <span className="tl-avatars">
              {team.memberAvatars.slice(0, 3).map((m) => <Bubble key={m.id} member={m} />)}
              {extra > 0 && <span className="tl-avatar tl-extra">+{extra}</span>}
            </span>
            <span className="tl-muted">{team.memberCount}/{MAX_TEAM_MEMBERS}</span>
            <span className="tl-share"><span className="tl-bar"><span style={{ width: `${Math.min(100, share)}%` }} /></span>You {share}%</span>
          </span>
          <span className="tl-line3">
            <MessageCircle size={12} aria-hidden="true" />
            {team.unread && <span className="tl-dot" aria-label="Unread messages" />}
            <span className={`tl-msg${team.unread ? " tl-msg-unread" : ""}`}>
              {team.lastMessage ? <><b>{team.lastMessage.userFirstName}:</b> {team.lastMessage.content}</> : "No messages yet"}
            </span>
            {team.lastMessage && <span className="tl-time">{ago(team.lastMessage.createdAt)}</span>}
          </span>
        </span>
        <ChevronRight size={16} className="tl-chev" aria-hidden="true" />
      </a>
      <button type="button" className="tl-invite" aria-label={`Invite to ${team.name}`}><UserPlus size={16} /></button>
    </li>
  );
}

function Phone({ dark }: { dark: boolean }) {
  return (
    <div className={`teams-cards-preview tl-phone${dark ? " dark" : ""}`}>
      <div className="tl-screen">
        <h1 className="tl-title">My Teams <span>5</span></h1>
        <div className="tl-actions">
          <button type="button" className="tl-btn"><UserRoundPlus size={15} /> Join</button>
          <button type="button" className="tl-btn tl-btn-primary"><PlusCircle size={15} /> Create</button>
          <button type="button" className="tl-btn tl-icon" aria-label="Search teams"><Search size={15} /></button>
        </div>
        <p className="tl-period">December 2026 · ranked by calories</p>
        <ul className="tl-list">{teams.map((t) => <TeamRow key={t.teamId} team={t} />)}</ul>
        <p className="tl-hint">Tap a team for full stats, chat, Victory Wall and invites.</p>
      </div>
      <nav className="tl-nav" aria-hidden="true"><span>Home</span><span>Feed</span><span className="on">Teams</span><span>Profile</span></nav>
    </div>
  );
}

export function CompactList() {
  return (
    <div className="tl-stage">
      <figure><Phone dark={false} /><figcaption>Light</figcaption></figure>
      <figure><Phone dark /><figcaption>Dark</figcaption></figure>
    </div>
  );
}
