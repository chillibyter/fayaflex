import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { ArrowUpRight, MessageCircle, Trophy, UserPlus, Users } from "lucide-react";
import ContributionPair, { currentContributionPeriod, contributionPeriodLabel } from "@/components/ContributionPair";
import type { MonthlyContribution } from "@shared/contribution";
import { Link } from "wouter";
import { FITNESS_AVATARS } from "@/lib/avatars";
import { MAX_TEAM_MEMBERS } from "@shared/schema";
import { formatDistanceToNow } from "date-fns";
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
  totalSteps: number;
  totalWorkouts: number;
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

function MemberBubble({ member }: { member: MemberAvatar }) {
  const avatar = FITNESS_AVATARS.find((item) => item.id === member.avatarId);
  return (
    <Avatar className="performance-avatar" title={member.firstName || "Team member"}>
      {member.profileImageUrl ? <AvatarImage src={member.profileImageUrl} alt="" /> : avatar ? (
        <div
          className="w-full h-full"
          style={{
            backgroundImage: "url(/avatars-sprite.webp)",
            backgroundPosition: `-${avatar.col * 96}px -${avatar.row * 96}px`,
            backgroundSize: "480px 480px",
            backgroundColor: avatar.color,
          }}
        />
      ) : <AvatarFallback>{member.firstName?.[0]?.toUpperCase() || "?"}</AvatarFallback>}
    </Avatar>
  );
}

export default function TeamCard({
  teamId, name, memberCount, totalCalories, totalSteps, totalWorkouts,
  rank, memberAvatars, onInvite, lastMessage, contribution,
}: TeamCardProps) {
  const period = currentContributionPeriod();
  const monthly = contribution?.period === period ? contribution : null;
  const extraMembers = Math.max(0, memberCount - 4);
  // The team detail page owns the last-seen timestamp. Keep the existing
  // unread contract here rather than marking a message read on preview.
  let isUnread = false;
  if (lastMessage && typeof window !== "undefined") {
    try {
      const seenIso = window.localStorage.getItem(`fayaflex_team_chat_seen_${teamId}`);
      isUnread = !seenIso || new Date(lastMessage.createdAt).getTime() > new Date(seenIso).getTime();
    } catch { /* localStorage unavailable */ }
  }

  return (
    <article className="performance-card" data-testid={`card-team-${teamId}`}>
      <Link href={`/teams/${teamId}`} className="performance-board" aria-label={`Open ${name} team`}>
        <div className="performance-card-top">
          <div className="performance-team-button">
            <span className="performance-team-copy">
              <span className="performance-kicker">Team scorecard</span>
              <span className="performance-team-name" data-testid="text-team-name">{name}</span>
            </span>
            <ArrowUpRight size={17} aria-hidden="true" />
          </div>
          <div className={`performance-rank performance-rank-${rank}`} aria-label={`Rank ${rank}`}>
            <span className="performance-rank-label">Rank</span>
            <span className="performance-rank-number"><span>#</span>{rank}</span>
          </div>
        </div>
      </Link>
      <div className="p-4 space-y-3">
        <p className="ff-contribution-period">{contributionPeriodLabel(period)}</p>
        <ContributionPair label="Team calories" yourLabel="Your calories" total={monthly ? monthly.calories?.total : totalCalories} you={monthly?.calories?.you} totalTestId="text-team-calories" />
        <ContributionPair label="Team steps" yourLabel="Your steps" total={monthly ? monthly.steps?.total : totalSteps} you={monthly?.steps?.you} totalTestId="text-team-steps" />
        <ContributionPair label="Workout days" yourLabel="Your workout days" total={monthly ? monthly.workoutDays?.total : totalWorkouts} you={monthly?.workoutDays?.you} totalTestId="text-team-workouts" />
        <ContributionPair label="Active member-days" yourLabel="Your active days" total={monthly?.activeDays?.total} you={monthly?.activeDays?.you} />
      </div>
      <div className="performance-lower">
        <div className="performance-members">
          <span className="performance-members-label"><Users size={14} aria-hidden="true" /> {memberCount}/{MAX_TEAM_MEMBERS} members</span>
          <div className="performance-avatars" aria-label={`${memberCount} team members`}>
            {memberAvatars.slice(0, 4).map((member) => <MemberBubble key={member.id} member={member} />)}
            {extraMembers > 0 && <span className="performance-avatar performance-avatar-extra">+{extraMembers}</span>}
          </div>
        </div>
        <Link href={`/teams/${teamId}#chat`} className="performance-chat" data-testid={`link-team-chat-${teamId}`}>
          <span className="performance-chat-icon"><MessageCircle size={16} aria-hidden="true" /></span>
          <span className="performance-chat-copy">
            <span className="performance-chat-title">
              Team chat {isUnread && <span className="performance-unread" aria-label="Unread messages" data-testid={`indicator-unread-team-${teamId}`} />}
            </span>
            <span className="performance-chat-preview" data-testid={`text-team-last-message-${teamId}`}>
              {lastMessage ? <><b>{lastMessage.userFirstName || "Teammate"}:</b> {lastMessage.content}</> : "No messages yet — open chat"}
            </span>
          </span>
          {lastMessage && <span className="performance-chat-time">{formatDistanceToNow(new Date(lastMessage.createdAt), { addSuffix: true })}</span>}
          <ArrowUpRight className="performance-chat-chevron" size={16} aria-hidden="true" />
        </Link>
        <div className="performance-actions">
          <Link href={`/teams/${teamId}/victory-wall`} className="performance-action" data-testid="button-victory-wall">
            <Trophy size={15} aria-hidden="true" /> Victory Wall
          </Link>
          <button type="button" className="performance-action performance-action-invite" onClick={() => onInvite?.()} data-testid="button-invite-members">
            <UserPlus size={15} aria-hidden="true" /> Invite
          </button>
        </div>
      </div>
    </article>
  );
}