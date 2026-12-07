import { useQuery, useMutation } from "@tanstack/react-query";
import { useParams, Link, useLocation } from "wouter";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { AlertCircle, ArrowLeft, Lock, Users, MoreVertical, LogOut, Trash2, UserMinus, Target, Plus, Trophy } from "lucide-react";
import LeaderboardCard from "@/components/LeaderboardCard";
import CreateStakeDialog from "@/components/CreateStakeDialog";
import { Card, CardContent } from "@/components/ui/card";
import { TeamChat } from "@/components/TeamChat";
import { format } from "date-fns";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useState } from "react";
import ContributionPair, { contributionPeriodLabel } from "@/components/ContributionPair";
import type { MonthlyContribution } from "@shared/contribution";

type LeaderboardEntry = {
  rank: number;
  name: string;
  calories: number;
  goalPercentage: number;
  userId?: string;
  avatarId?: string | null;
  profileImageUrl?: string | null;
  firstName?: string | null;
  lastName?: string | null;
};

export default function TeamLeaderboard() {
  const params = useParams();
  const teamId = params.teamId;
  const [, navigate] = useLocation();
  const { user } = useAuth();
  const { toast } = useToast();
  
  const [showLeaveDialog, setShowLeaveDialog] = useState(false);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [showKickDialog, setShowKickDialog] = useState<{ userId: string; name: string } | null>(null);
  
  const currentMonth = new Date().getMonth() + 1;
  const currentYear = new Date().getFullYear();
  const monthName = format(new Date(currentYear, currentMonth - 1), "MMMM yyyy");
  const contributionPeriod = `${currentYear}-${String(currentMonth).padStart(2, "0")}`;

  const { 
    data: leaderboard = [], 
    isLoading,
    isError,
    error,
    isFetching: checkingMembership,
    isSuccess: membershipSuccess,
    refetch 
  } = useQuery<LeaderboardEntry[]>({
    queryKey: ['/api/leaderboard/team', teamId, { month: currentMonth, year: currentYear }, user?.id],
    queryFn: async () => {
      try {
        const res = await apiRequest("GET", `/api/leaderboard/team/${teamId}?month=${currentMonth}&year=${currentYear}`);
        const rows = await res.json();
        if (!Array.isArray(rows)) throw new Error("Invalid team leaderboard");
        return rows;
      } catch (e: any) {
        // apiRequest throws errors with format "STATUS: message"
        const statusMatch = e.message?.match(/^(\d+):/);
        const status = statusMatch ? parseInt(statusMatch[1]) : 500;
        const err = new Error(status === 403 ? "Not a team member" : "Failed to load team leaderboard") as any;
        err.status = status;
        throw err;
      }
    },
    retry: false,
    enabled: !!teamId && !!user?.id,
    staleTime: 0,
    refetchOnMount: "always",
  });

  const membershipConfirmed = membershipSuccess && !checkingMembership && !isError && !!user?.id;
  const contributions = useQuery<Array<{ id: string; contribution?: MonthlyContribution | null }>>({
    queryKey: ["/api/teams", "monthly-contribution", user?.id, contributionPeriod],
    queryFn: async () => {
      const rows = await (await apiRequest("GET", `/api/teams?month=${currentMonth}&year=${currentYear}`)).json();
      if (!Array.isArray(rows)) throw new Error("Team contributions unavailable");
      return rows;
    },
    enabled: membershipConfirmed,
    staleTime: 0,
    retry: false,
    refetchOnMount: "always",
  });
  const ownTeam = contributions.data?.find(team => team.id === teamId);
  const monthly = ownTeam?.contribution?.period === contributionPeriod ? ownTeam.contribution : null;

  // Fetch the specific team directly so we always have fresh ownerId data —
  // relying on the cached /api/teams listing was unreliable on direct page
  // loads or right after creating/joining a team, which left the dropdown
  // menu hidden because teamData was undefined.
  const { data: teamData } = useQuery<{ id: string; name?: string; ownerId?: string } | null>({
    queryKey: ['/api/teams', teamId, user?.id],
    queryFn: async () => {
      if (!teamId) return null;
      const res = await apiRequest("GET", `/api/teams/${teamId}`);
      if (!res.ok) return null;
      return res.json();
    },
    enabled: !!teamId && !!user?.id,
  });

  const isOwner = !!(teamData?.ownerId && user?.id && teamData.ownerId === user.id);

  const leaveTeamMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/teams/${teamId}/leave`);
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.message || "Failed to leave team");
      }
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Success", description: "You have left the team" });
      queryClient.invalidateQueries({ queryKey: ['/api/teams'] });
      navigate("/teams");
    },
    onError: (error: any) => {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    },
  });

  const deleteTeamMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("DELETE", `/api/teams/${teamId}`);
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.message || "Failed to delete team");
      }
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Success", description: "Team has been deleted" });
      queryClient.invalidateQueries({ queryKey: ['/api/teams'] });
      navigate("/teams");
    },
    onError: (error: any) => {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    },
  });

  const kickMemberMutation = useMutation({
    mutationFn: async (targetUserId: string) => {
      const res = await apiRequest("DELETE", `/api/teams/${teamId}/members/${targetUserId}`);
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.message || "Failed to remove member");
      }
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Success", description: "Member has been removed from the team" });
      queryClient.invalidateQueries({ queryKey: ['/api/leaderboard/team', teamId] });
      queryClient.invalidateQueries({ queryKey: ['/api/teams', teamId, 'members'] });
      setShowKickDialog(null);
      refetch();
    },
    onError: (error: any) => {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    },
  });

  return (
    <div className="space-y-4 sm:space-y-6 max-w-3xl mx-auto">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="space-y-1 sm:space-y-2 min-w-0 flex-1">
          <div className="flex items-center gap-2 sm:gap-3">
            <Button variant="ghost" size="icon" asChild data-testid="button-back-to-teams" aria-label="Back to teams">
              <Link href="/teams">
                <ArrowLeft className="h-5 w-5" />
              </Link>
            </Button>
            <div className="min-w-0">
              <h1 className="text-lg sm:text-2xl md:text-3xl font-bold tracking-tight truncate" data-testid="text-team-name">
                {teamData?.name || 'Team'} Leaderboard
              </h1>
              <p className="text-muted-foreground text-xs sm:text-sm md:text-base">
                Scores reset on the 1st of each month.
              </p>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          <Badge variant="outline" className="text-xs sm:text-sm md:text-base px-2 sm:px-3 md:px-4 py-1 sm:py-2" data-testid="badge-month">
            {monthName}
          </Badge>
          {teamId && (
            <Button variant="ghost" size="icon" asChild data-testid="button-victory-wall" aria-label="Victory Wall" title="Victory Wall">
              <Link href={`/teams/${teamId}/victory-wall`}>
                <Trophy className="h-5 w-5" />
              </Link>
            </Button>
          )}
          {teamData && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" data-testid="button-team-menu" aria-label="Team options">
                  <MoreVertical className="h-5 w-5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {isOwner ? (
                  <>
                    <DropdownMenuItem
                      onClick={() => setShowDeleteDialog(true)}
                      className="text-destructive"
                      data-testid="menu-delete-team"
                    >
                      <Trash2 className="h-4 w-4 mr-2" />
                      Delete Team
                    </DropdownMenuItem>
                  </>
                ) : (
                  <DropdownMenuItem
                    onClick={() => setShowLeaveDialog(true)}
                    className="text-destructive"
                    data-testid="menu-leave-team"
                  >
                    <LogOut className="h-4 w-4 mr-2" />
                    Leave Team
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      {membershipConfirmed && (
        <section aria-label="Your monthly team contribution" className="space-y-3" data-testid="team-detail-contributions">
          <h2 className="text-base font-semibold">Your contribution · {contributionPeriodLabel(contributionPeriod)}</h2>
          {contributions.isError ? (
            <div role="status" className="space-y-2">
              <p>Your contribution could not be loaded. No personal share is shown.</p>
              <Button variant="outline" disabled={contributions.isFetching} onClick={() => void contributions.refetch()}>
                {contributions.isFetching ? "Checking contribution…" : "Retry contribution"}
              </Button>
            </div>
          ) : contributions.isPending || contributions.isFetching ? (
            <div role="status" className="space-y-2">
              <p>Checking your monthly contribution…</p>
              <Skeleton className="h-24 w-full" />
            </div>
          ) : monthly ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <ContributionPair label="Team calories" yourLabel="Your calories" total={monthly.calories?.total} you={monthly.calories?.you} />
              <ContributionPair label="Team steps" yourLabel="Your steps" total={monthly.steps?.total} you={monthly.steps?.you} />
              <ContributionPair label="Workout days" yourLabel="Your workout days" total={monthly.workoutDays?.total} you={monthly.workoutDays?.you} />
              <ContributionPair label="Active member-days" yourLabel="Your active days" total={monthly.activeDays?.total} you={monthly.activeDays?.you} />
            </div>
          ) : <p role="status">Your contribution unavailable for this month.</p>}
        </section>
      )}

      {/* Stakes shortcut — only shown to confirmed members (leaderboard fetch
          resolved without a 403). Gated on `!isLoading && !isError` so the
          CTA never flashes during the initial fetch for non-members. */}
      {!isLoading && !isError && teamId && (
        <Card className="border-primary/20 bg-primary/5">
          <CardContent className="p-3 sm:p-4 flex items-center gap-3">
            <div className="h-9 w-9 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
              <Target className="h-5 w-5 text-primary" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold leading-tight">Team stakes</p>
              <p className="text-xs text-muted-foreground">
                Start a friendly competition with your team or challenge another team.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Button variant="ghost" size="sm" asChild data-testid="button-view-all-stakes">
                <Link href="/stakes">View all</Link>
              </Button>
              <CreateStakeDialog
                teams={[{ id: teamId, name: teamData?.name || "Team" }]}
                lockedHostTeamId={teamId}
                trigger={
                  <Button size="sm" data-testid="button-create-stake-team">
                    <Plus className="h-4 w-4 mr-1" /> New stake
                  </Button>
                }
              />
            </div>
          </CardContent>
        </Card>
      )}

      {/* Team chat — surfaced above the leaderboard so it's the first thing
          members see when they open the team page. */}
      {!isError && teamId && (
        <div id="chat">
          <TeamChat teamId={teamId} teamName={teamData?.name || 'Team'} />
        </div>
      )}

      <div className="space-y-3 sm:space-y-4">
        {isError ? (
          <>
            {(error as any)?.status === 403 ? (
              <Card className="border-yellow-500/20 bg-yellow-500/5">
                <CardContent className="py-12">
                  <div className="text-center space-y-4">
                    <Lock className="h-16 w-16 mx-auto text-yellow-600" />
                    <div className="space-y-2">
                      <h3 className="text-lg font-semibold">Team Members Only</h3>
                      <p className="text-muted-foreground max-w-md mx-auto">
                        This leaderboard is only available to team members. Join this team to view their rankings and compete together!
                      </p>
                    </div>
                    <div className="flex gap-3 justify-center flex-wrap">
                      <Button variant="outline" asChild data-testid="button-back-to-teams">
                        <Link href="/teams">
                          <Users className="h-4 w-4 mr-2" />
                          View My Teams
                        </Link>
                      </Button>
                      <Button asChild data-testid="button-go-to-leaderboard">
                        <Link href="/leaderboard">
                          View Leaderboard
                        </Link>
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ) : (
              <div className="text-center py-12 space-y-4">
                <AlertCircle className="h-12 w-12 mx-auto text-destructive" />
                <p className="text-muted-foreground">Failed to load team leaderboard</p>
                <Button onClick={() => refetch()} variant="outline" data-testid="button-retry">
                  Try Again
                </Button>
              </div>
            )}
          </>
        ) : isLoading ? (
          <>
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
          </>
        ) : leaderboard.length > 0 ? (
          leaderboard.map((entry) => (
            <div key={entry.rank} className="flex items-center gap-2">
              <div className="flex-1">
                <LeaderboardCard {...entry} />
              </div>
              {isOwner && entry.userId && entry.userId !== user?.id && (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setShowKickDialog({ userId: entry.userId!, name: entry.name })}
                  className="text-destructive flex-shrink-0"
                  data-testid={`button-kick-${entry.userId}`}
                >
                  <UserMinus className="h-4 w-4" />
                </Button>
              )}
            </div>
          ))
        ) : (
          <div className="text-center py-12 text-muted-foreground">
            No rankings yet. Team members need to log activities to appear on the leaderboard!
          </div>
        )}
      </div>

      {/* Leave Team Dialog */}
      <AlertDialog open={showLeaveDialog} onOpenChange={setShowLeaveDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Leave Team</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to leave {teamData?.name}? You can rejoin later with an invite code.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-leave">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => leaveTeamMutation.mutate()}
              className="bg-destructive text-destructive-foreground"
              disabled={leaveTeamMutation.isPending}
              data-testid="button-confirm-leave"
            >
              {leaveTeamMutation.isPending ? "Leaving..." : "Leave Team"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete Team Dialog */}
      <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Team</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete {teamData?.name}? This action cannot be undone. All team data, members, and messages will be permanently removed.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-delete">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteTeamMutation.mutate()}
              className="bg-destructive text-destructive-foreground"
              disabled={deleteTeamMutation.isPending}
              data-testid="button-confirm-delete"
            >
              {deleteTeamMutation.isPending ? "Deleting..." : "Delete Team"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Kick Member Dialog */}
      <AlertDialog open={!!showKickDialog} onOpenChange={(open) => !open && setShowKickDialog(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove Member</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to remove {showKickDialog?.name} from the team? They can rejoin later with an invite code.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-kick">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => showKickDialog && kickMemberMutation.mutate(showKickDialog.userId)}
              className="bg-destructive text-destructive-foreground"
              disabled={kickMemberMutation.isPending}
              data-testid="button-confirm-kick"
            >
              {kickMemberMutation.isPending ? "Removing..." : "Remove Member"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
