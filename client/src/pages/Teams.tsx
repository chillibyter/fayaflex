import TeamCard from "@/components/TeamCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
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
import { Label } from "@/components/ui/label";
import { PlusCircle, Search, Users, UserRoundPlus, X, Share2, Flame, ArrowLeft, Trophy } from "lucide-react";
import { useLocation as useWouterLocation } from "wouter";
import { SiWhatsapp, SiApple, SiFacebook, SiX, SiTiktok } from "react-icons/si";
import { QRCodeSVG } from "qrcode.react";
import { Link } from "wouter";
import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import type { Team } from "@shared/schema";
import type { MonthlyContribution } from "@shared/contribution";
import { contributionPeriodLabel, currentContributionPeriod } from "@/components/ContributionPair";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { trackEvent } from "@/lib/analytics";
import { APP_DOWNLOAD_URL } from "@/lib/workout-share";
const fayaflexLogo = "/fayaflex-logo.webp";

type MemberAvatar = {
  id: string;
  profileImageUrl?: string | null;
  avatarId?: string | null;
  firstName?: string | null;
};

type EnrichedTeam = Team & {
  contribution?: MonthlyContribution | null;
  memberCount: number;
  totalCalories: number;
  totalSteps: number;
  totalWorkouts: number;
  rank: number;
  memberAvatars: MemberAvatar[];
  lastMessage: {
    id: string;
    content: string;
    createdAt: string;
    userFirstName: string | null;
  } | null;
};

export default function Teams() {
  const [searchQuery, setSearchQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [inviteCode, setInviteCode] = useState("");
  const [joinDialogOpen, setJoinDialogOpen] = useState(false);
  const [shareDialogOpen, setShareDialogOpen] = useState(false);
  const [endChallengeDialogOpen, setEndChallengeDialogOpen] = useState(false);
  const [selectedTeam, setSelectedTeam] = useState<EnrichedTeam | null>(null);
  const { user } = useAuth();
  const { toast } = useToast();
  const contributionPeriod = currentContributionPeriod();

  const { data: teams = [], isLoading, isError, error, isFetching } = useQuery<EnrichedTeam[]>({
    queryKey: ["/api/teams", "monthly-contribution", user?.id, contributionPeriod],
    queryFn: async () => {
      const rows = await (await apiRequest("GET", `/api/teams?month=${contributionPeriod.slice(5)}&year=${contributionPeriod.slice(0, 4)}`)).json();
      if (!Array.isArray(rows)) throw new Error("Team contributions unavailable");
      return rows;
    },
    enabled: !!user?.id,
    refetchOnMount: "always",
    staleTime: 0,
  });

  // Show error state if query failed
  if (isError) {
    console.error('[Teams] Query error:', error);
  }

  const joinTeamMutation = useMutation({
    mutationFn: async (code: string) => {
      const res = await apiRequest("POST", "/api/teams/join", { inviteCode: code });
      return await res.json();
    },
    onSuccess: () => {
      trackEvent("team_joined", { location: "teams" });
      queryClient.invalidateQueries({ queryKey: ["/api/teams"] });
      setJoinDialogOpen(false);
      setInviteCode("");
      toast({ title: "Joined team!", description: "You've successfully joined the team." });
    },
    onError: (error: any) => {
      toast({ title: "Error", description: error?.message || "Failed to join team", variant: "destructive" });
    },
  });

  const endChallengeMutation = useMutation({
    mutationFn: async (teamId: string) => {
      const res = await apiRequest("POST", `/api/teams/${teamId}/archive`, {});
      return await res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/teams"] });
      setEndChallengeDialogOpen(false);
      setSelectedTeam(null);
      toast({ title: "Challenge ended", description: "The team challenge has been ended." });
    },
    onError: (error: any) => {
      toast({ title: "Error", description: error.message || "Failed to end challenge", variant: "destructive" });
    },
  });

  const handleInviteClick = (team: EnrichedTeam) => {
    setSelectedTeam(team);
    setShareDialogOpen(true);
  };

  const APP_STORE_URL = "https://apps.apple.com/us/app/fayaflex/id6757204288";

  const getInviteLink = (team: EnrichedTeam) =>
    `https://fayaflex.com/join/${team.inviteCode}`;

  const copyInviteLink = () => {
    if (selectedTeam?.inviteCode) {
      navigator.clipboard.writeText(getInviteLink(selectedTeam));
      trackEvent("team_invite_shared", { channel: "copy_link" });
      toast({ title: "Link copied!", description: "Share this link to invite teammates." });
    }
  };

  const buildShareMessage = (team: EnrichedTeam) =>
    `Join my fitness team "${team.name}" on FayaFlex!\n\nTap to join instantly: ${getInviteLink(team)}\n\nGet the app: ${APP_DOWNLOAD_URL}`;

  const shareViaWhatsApp = () => {
    if (!selectedTeam?.inviteCode) return;
    trackEvent("team_invite_shared", { channel: "whatsapp" });
    const message = buildShareMessage(selectedTeam);
    window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, "_blank");
  };

  const shareViaFacebook = () => {
    if (!selectedTeam?.inviteCode) return;
    trackEvent("team_invite_shared", { channel: "facebook" });
    const link = getInviteLink(selectedTeam);
    const quote = `Join my fitness team "${selectedTeam.name}" on FayaFlex!`;
    window.open(
      `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(link)}&quote=${encodeURIComponent(quote)}`,
      "_blank",
      "noopener,noreferrer"
    );
  };

  const shareViaX = () => {
    if (!selectedTeam?.inviteCode) return;
    trackEvent("team_invite_shared", { channel: "x" });
    const link = getInviteLink(selectedTeam);
    const text = `Join my fitness team "${selectedTeam.name}" on FayaFlex! Compete, sweat, win together.`;
    window.open(
      `https://twitter.com/intent/tweet?url=${encodeURIComponent(link)}&text=${encodeURIComponent(text)}`,
      "_blank",
      "noopener,noreferrer"
    );
  };

  const shareViaTikTok = () => {
    if (!selectedTeam?.inviteCode) return;
    trackEvent("team_invite_shared", { channel: "tiktok" });
    // TikTok has no public web "share a URL" intent — the standard pattern is
    // to copy the link so the user can paste it into a TikTok bio, comment,
    // or DM, then open the TikTok app/site for them.
    const link = getInviteLink(selectedTeam);
    navigator.clipboard.writeText(link).catch(() => {});
    toast({
      title: "Link copied!",
      description: "Paste it into your TikTok bio, comment, or DM to invite your followers.",
    });
    window.open("https://www.tiktok.com/", "_blank", "noopener,noreferrer");
  };

  const shareViaGeneric = async () => {
    if (!selectedTeam?.inviteCode) return;
    const link = getInviteLink(selectedTeam);
    const message = `Join my fitness team "${selectedTeam.name}" on FayaFlex!\n\nGet the app: ${APP_DOWNLOAD_URL}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: `Join ${selectedTeam.name}`, text: message, url: link });
        trackEvent("team_invite_shared", { channel: "share_sheet" });
      } catch {}
    } else {
      navigator.clipboard.writeText(link);
      trackEvent("team_invite_shared", { channel: "copy_link" });
      toast({ title: "Link copied!", description: "Share this link to invite teammates." });
    }
  };

  const filteredTeams = teams.filter((team) =>
    team.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const [, setWouterLocation] = useWouterLocation();

  return (
    <div className="min-h-screen bg-background">
      <div className="px-4 pt-4 pb-4">
        <div className="flex items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-3">
            <Button 
              variant="ghost" 
              size="icon" 
              onClick={() => setWouterLocation("/")}
              data-testid="button-back"
              aria-label="Back to home"
            >
              <ArrowLeft className="h-5 w-5" />
            </Button>
            <h1 className="text-2xl font-bold flex items-center gap-2">
              My Teams
              {teams.length > 0 && (
                <span className="text-xs font-bold rounded-full bg-muted text-muted-foreground px-2 py-0.5" data-testid="text-team-count">{teams.length}</span>
              )}
            </h1>
          </div>
          <Button variant="outline" size="sm" asChild data-testid="button-challenge-archive">
            <Link href="/challenge-archive">
              <Trophy className="h-4 w-4 mr-2" />
              Archive
            </Link>
          </Button>
        </div>

        <div className="flex gap-2 mb-3">
          <Dialog open={joinDialogOpen} onOpenChange={setJoinDialogOpen}>
            <DialogTrigger asChild>
              <Button variant="outline" className="flex-1" data-testid="button-join-team">
                <UserRoundPlus className="h-4 w-4 mr-2" />
                Join
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Join a Team</DialogTitle>
                <DialogDescription>Enter the invite code shared by your team owner.</DialogDescription>
              </DialogHeader>
              <div className="py-4 space-y-2">
                <Label>Invite Code</Label>
                <Input
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value)}
                  placeholder="Enter invite code"
                  data-testid="input-invite-code"
                />
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setJoinDialogOpen(false)}>
                  Cancel
                </Button>
                <Button
                  onClick={() => joinTeamMutation.mutate(inviteCode.trim())}
                  disabled={!inviteCode.trim() || joinTeamMutation.isPending}
                  data-testid="button-join-team-submit"
                >
                  {joinTeamMutation.isPending ? "Joining..." : "Join Team"}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <Button className="flex-1" asChild data-testid="button-create-team">
            <Link href="/create-team">
              <PlusCircle className="h-4 w-4 mr-2" />
              Create
            </Link>
          </Button>
          <Button
            variant="outline"
            size="icon"
            className="shrink-0"
            onClick={() => {
              if (searchOpen) setSearchQuery("");
              setSearchOpen(!searchOpen);
            }}
            aria-label={searchOpen ? "Close team search" : "Search teams"}
            aria-expanded={searchOpen}
            data-testid="button-search-teams"
          >
            {searchOpen ? <X className="h-4 w-4" /> : <Search className="h-4 w-4" />}
          </Button>
        </div>

        {searchOpen && (
          <div className="relative mb-4">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              autoFocus
              placeholder="Search teams"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9"
              data-testid="input-search-teams"
            />
          </div>
        )}

        {isLoading ? (
          <div className="flex items-center justify-center py-12">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
          </div>
        ) : isError ? (
          <Card>
            <CardContent className="py-12 text-center">
              <Users className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
              <h3 className="text-lg font-semibold mb-2">Unable to load teams</h3>
              <p className="text-muted-foreground mb-6">Please try refreshing the page or check your connection.</p>
              <Button onClick={() => window.location.reload()}>
                Refresh Page
              </Button>
            </CardContent>
          </Card>
        ) : teams.length === 0 ? (
          <Card>
            <CardContent className="py-12 text-center">
              <Users className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
              <h3 className="text-lg font-semibold mb-2">No teams yet</h3>
              <p className="text-muted-foreground mb-6">Create or join a team to get started!</p>
              <Button asChild>
                <Link href="/create-team">
                  <PlusCircle className="h-4 w-4 mr-2" />
                  Create Team
                </Link>
              </Button>
            </CardContent>
          </Card>
        ) : (
          <>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-2 px-0.5" data-testid="text-teams-period">
            {contributionPeriodLabel(currentContributionPeriod()).replace(/ \(.*\)$/, "")} · ranked by calories
          </p>
          {filteredTeams.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-8" data-testid="text-no-search-results">No teams match "{searchQuery}".</p>
          ) : (
          <ul className="team-list" data-testid="list-teams">
            {filteredTeams.map((team) => (
              <TeamCard
                key={team.id}
                teamId={team.id}
                name={team.name}
                memberCount={team.memberCount}
                totalCalories={team.totalCalories}
                totalSteps={team.totalSteps}
                totalWorkouts={team.totalWorkouts}
                contribution={isFetching ? null : team.contribution}
                rank={team.rank}
                memberAvatars={team.memberAvatars}
                isOwner={Boolean(user && typeof user === 'object' && 'id' in user && team.ownerId === (user as any).id)}
                onInvite={() => handleInviteClick(team)}
                lastMessage={team.lastMessage}
              />
            ))}
          </ul>
          )}
          <p className="text-xs text-muted-foreground text-center mt-3">Tap a team for full stats, chat and the Victory Wall.</p>
          </>
        )}
      </div>

      <Dialog open={shareDialogOpen} onOpenChange={setShareDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Invite to {selectedTeam?.name}</DialogTitle>
            <DialogDescription>
              Share the link — teammates tap it to join instantly, no code needed.
            </DialogDescription>
          </DialogHeader>
          <div className="py-4 space-y-4">
            {selectedTeam && (
              <div className="flex flex-col items-center gap-2">
                <div className="rounded-lg bg-white p-3 border" data-testid="qr-invite">
                  <QRCodeSVG
                    value={getInviteLink(selectedTeam)}
                    size={176}
                    level="M"
                    includeMargin={false}
                  />
                </div>
                <p className="text-xs text-muted-foreground text-center max-w-xs">
                  Scan with a phone camera to join {selectedTeam.name} instantly.
                </p>
              </div>
            )}
            <div className="space-y-2">
              <Label>Invite Link</Label>
              <div className="flex gap-2">
                <Input
                  value={selectedTeam ? getInviteLink(selectedTeam) : ""}
                  readOnly
                  className="text-sm"
                  data-testid="text-invite-link"
                />
                <Button onClick={copyInviteLink} data-testid="button-copy-link">
                  Copy
                </Button>
              </div>
            </div>
            <div className="space-y-2">
              <Label className="text-xs text-muted-foreground">Share to</Label>
              <div className="grid grid-cols-2 gap-2">
                <Button onClick={shareViaWhatsApp} variant="outline" data-testid="button-share-whatsapp">
                  <SiWhatsapp className="h-4 w-4 mr-2 text-green-600" />
                  WhatsApp
                </Button>
                <Button onClick={shareViaFacebook} variant="outline" data-testid="button-share-facebook">
                  <SiFacebook className="h-4 w-4 mr-2 text-blue-600" />
                  Facebook
                </Button>
                <Button onClick={shareViaX} variant="outline" data-testid="button-share-x">
                  <SiX className="h-4 w-4 mr-2" />
                  X
                </Button>
                <Button onClick={shareViaTikTok} variant="outline" data-testid="button-share-tiktok">
                  <SiTiktok className="h-4 w-4 mr-2" />
                  TikTok
                </Button>
              </div>
              <Button onClick={shareViaGeneric} variant="outline" className="w-full" data-testid="button-share-generic">
                <Share2 className="h-4 w-4 mr-2" />
                More share options
              </Button>
            </div>

            <div className="relative">
              <div className="absolute inset-0 flex items-center">
                <span className="w-full border-t" />
              </div>
              <div className="relative flex justify-center text-xs">
                <span className="bg-background px-2 text-muted-foreground">get the app</span>
              </div>
            </div>

            <a href={APP_STORE_URL} target="_blank" rel="noopener noreferrer" className="block">
              <Button variant="outline" className="w-full" data-testid="button-share-app-store">
                <SiApple className="h-4 w-4 mr-2" />
                Download on the App Store
              </Button>
            </a>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShareDialogOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={endChallengeDialogOpen} onOpenChange={setEndChallengeDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>End Challenge?</AlertDialogTitle>
            <AlertDialogDescription>
              This will archive the team "{selectedTeam?.name}". Members will no longer be able to log activities for this team.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => selectedTeam && endChallengeMutation.mutate(selectedTeam.id)}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {endChallengeMutation.isPending ? "Ending..." : "End Challenge"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
