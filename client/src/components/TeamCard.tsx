import { ChevronRight, MessageCircle, UserPlus } from "lucide-react";
import { currentContributionPeriod } from "@/components/ContributionPair";
import { contributionPercent, type MonthlyContribution } from "@shared/contribution";
import { Link } from "wouter";
import { FITNESS_AVATARS } from "@/lib/avatars";
import { MAX_TEAM_MEMBERS } from "@shared/schema";
import "./TeamCard.css";

type MemberAvatar = {
  id: string;
  profileImageUrl?: string | null;
  avatarId?: string | null;
  firstName?: string | null;
};

interface TeamCardProps {
  teamId: string;
  name: string;
  memberCount: number;
  totalCalories: number;
  totalSteps?: number;
  totalWorkouts?: number;
  contribution?: MonthlyContribution | null;
  rank: number;
  memberAvatars: MemberAvatar[];
  isOwner?: boolean;
  onInvite?: () => void;
  lastMessage?: {
    id: string;
    content: string;
    createdAt: string;
    userFirstName: string | null;
  } | null;
}

const VISIBLE_AVATARS = 3;

function shortNumber(n: number) {
  if (!Number.isFinite(n)) return "0";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return Math.round(n).toLocaleString("en-GB");
}

function shortAgo(iso: string) {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  if (mins < 60 * 24) return `${Math.round(mins / 60)}h`;
  if (mins < 60 * 24 * 7) return `${Math.round(mins / 1440)}d`;
  return `${Math.round(mins / (1440 * 7))}w`;
}

function MemberBubble({ member }: { member: MemberAvatar }) {
  const avatar = FITNESS_AVATARS.find((item) => item.id === member.avatarId);
  const title = member.firstName || "Team member";
  if (member.profileImageUrl) {
    return <img className="team-row-avatar" src={member.profileImageUrl} alt="" title={title} loading="lazy" />;
  }
  if (avatar) {
    return (
      <span
        className="team-row-avatar"
        title={title}
        style={{
          backgroundImage: "url(/avatars-sprite.webp)",
          backgroundPosition: `-${avatar.col * 22}px -${avatar.row * 22}px`,
          backgroundSize: "110px 110px",
          backgroundColor: avatar.color,
        }}
      />
    );
  }
  return <span className="team-row-avatar" title={title}>{member.firstName?.[0]?.toUpperCase() || "?"}</span>;
}

export default function TeamCard({
  teamId, name, memberCount, totalCalories, rank, memberAvatars, onInvite, lastMessage, contribution,
}: TeamCardProps) {
  const period = currentContributionPeriod();
  const monthly = contribution?.period === period ? contribution : null;
  const teamCalories = monthly?.calories ? monthly.calories.total : totalCalories;
  const share = monthly?.calories ? contributionPercent(monthly.calories.total, monthly.calories.you) : null;
  const extraMembers = Math.max(0, memberCount - VISIBLE_AVATARS);
  // The team detail page owns the last-seen timestamp. Keep the existing
  // unread contract here rather than marking a message read on preview.
  let isUnread = false;
  if (lastMessage && typeof window !== "undefined") {
    try {
      const seenIso = window.localStorage.getItem(`fayaflex_team_chat_seen_${teamId}`);
      isUnread = !seenIso || new Date(lastMessage.createdAt).getTime() > new Date(seenIso).getTime();
    } catch { /* localStorage unavailable */ }
  }
  const rankTone = rank >= 1 && rank <= 3 ? rank : 4;

  return (
    <li className="team-row" data-testid={`card-team-${teamId}`}>
      <Link href={`/teams/${teamId}`} className="team-row-main" data-testid={`link-team-${teamId}`}>
        <span className={`team-row-rank team-row-rank-${rankTone}`} aria-label={`Rank ${rank}`}>
          <small>#</small>{rank > 0 ? rank : "–"}
        </span>
        <span className="team-row-body">
          <span className="team-row-line1">
            <span className="team-row-name" data-testid="text-team-name">{name}</span>
            <span className="team-row-cal">
              <b data-testid="text-team-calories" title={`${teamCalories.toLocaleString("en-GB")} calories this month`}>{shortNumber(teamCalories)}</b> cal
            </span>
          </span>
          <span className="team-row-line2">
            <span className="team-row-avatars" aria-label={`${memberCount} team members`}>
              {memberAvatars.slice(0, VISIBLE_AVATARS).map((member) => <MemberBubble key={member.id} member={member} />)}
              {extraMembers > 0 && <span className="team-row-avatar team-row-extra">+{extraMembers}</span>}
            </span>
            <span className="team-row-muted">{memberCount}/{MAX_TEAM_MEMBERS}</span>
            {share !== null && (
              <span className="team-row-share" data-testid={`text-team-share-${teamId}`}>
                <span className="team-row-bar" aria-hidden="true"><span style={{ width: `${Math.min(100, share)}%` }} /></span>
                You {share > 0 && share < 1 ? "<1" : Math.round(share)}%
              </span>
            )}
          </span>
          <span className="team-row-line3">
            <MessageCircle size={12} aria-hidden="true" />
            {isUnread && <span className="team-row-dot" aria-label="Unread messages" data-testid={`indicator-unread-team-${teamId}`} />}
            <span className={`team-row-msg${isUnread ? " team-row-msg-unread" : ""}`} data-testid={`text-team-last-message-${teamId}`}>
              {lastMessage ? <><b>{lastMessage.userFirstName || "Teammate"}:</b> {lastMessage.content}</> : "No messages yet"}
            </span>
            {lastMessage && <span className="team-row-time">{shortAgo(lastMessage.createdAt)}</span>}
          </span>
        </span>
        <ChevronRight size={16} className="team-row-chev" aria-hidden="true" />
      </Link>
      <button
        type="button"
        className="team-row-invite"
        onClick={() => onInvite?.()}
        aria-label={`Invite to ${name}`}
        title="Invite members"
        data-testid="button-invite-members"
      >
        <UserPlus size={17} aria-hidden="true" />
      </button>
    </li>
  );
}
