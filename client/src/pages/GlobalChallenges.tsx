import { useState } from "react";
import { Link, useLocation } from "wouter";
import { CalendarDays, ChevronRight, Globe2, Plus, Trophy } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { useGlobalChallenges, useGlobalChallengeAction, type ChallengeInput } from "@/hooks/use-global-challenges";
import GlobalChallengeForm, { formatChallengeDate, formatRand } from "@/components/GlobalChallengeForm";

export default function GlobalChallenges() {
  const [open, setOpen] = useState(false);
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const list = useGlobalChallenges();
  const action = useGlobalChallengeAction();
  const create = (data: ChallengeInput) => {
    action.mutate({ method: "POST", path: "", data }, {
      onSuccess: (created) => {
        setOpen(false);
        toast({ title: "Draft saved" });
        if (created?.challenge?.id) navigate(`/global-challenges/${created.challenge.id}`);
      },
      onError: (error: Error) => toast({ title: "Could not save challenge", description: error.message, variant: "destructive" }),
    });
  };
  return (
    <div className="mx-auto max-w-screen-lg space-y-6 px-4 py-6 pb-24">
      <div className="flex items-start justify-between gap-3">
        <div><p className="text-xs font-semibold uppercase tracking-widest text-primary">FayaFlex together</p><h1 className="mt-1 flex items-center gap-2 text-3xl font-bold tracking-tight"><Globe2 className="h-7 w-7 text-primary" /> Global challenges</h1><p className="mt-2 text-sm text-muted-foreground">Small teams. Daily activity. One shared leaderboard.</p></div>
        {list.data?.canManage && <Button onClick={() => setOpen(true)} size="sm" className="shrink-0"><Plus className="mr-1 h-4 w-4" /> Create</Button>}
      </div>
      {list.isLoading ? <div className="space-y-3"><Skeleton className="h-36 w-full" /><Skeleton className="h-36 w-full" /></div>
        : list.isError ? <Card><CardContent className="space-y-3 py-8 text-center"><p>Challenges could not be loaded.</p><p className="text-sm text-muted-foreground">{(list.error as Error).message}</p><Button variant="outline" onClick={() => list.refetch()}>Try again</Button></CardContent></Card>
        : !list.data?.challenges.length ? <Card className="border-dashed"><CardContent className="flex flex-col items-center gap-3 py-12 text-center"><Trophy className="h-9 w-9 text-primary" /><p className="font-semibold">No global challenges yet</p><p className="max-w-sm text-sm text-muted-foreground">When a challenge opens, you'll find the dates, prizes and entry details here.</p>{list.data?.canManage && <Button variant="outline" onClick={() => setOpen(true)}>Create a draft</Button>}</CardContent></Card>
        : <div className="space-y-3">{list.data.challenges.map(challenge => (
          <Link key={challenge.id} href={`/global-challenges/${challenge.id}`} className="block">
            <Card className="transition-colors hover:border-primary/50"><CardContent className="p-5">
              <div className="flex items-start justify-between gap-3"><div className="min-w-0"><div className="mb-2 flex items-center gap-2"><Badge variant="secondary" className="capitalize">{challenge.phase}</Badge><span className="text-xs text-muted-foreground">Africa/Johannesburg</span></div><h2 className="text-lg font-bold">{challenge.title}</h2><p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{challenge.description || "Compete together across the challenge window."}</p></div><ChevronRight className="mt-2 h-5 w-5 shrink-0 text-muted-foreground" /></div>
               <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 border-t pt-3 text-sm"><span className="flex items-center gap-1 text-muted-foreground"><CalendarDays className="h-4 w-4" />{formatChallengeDate(challenge.startDate)} – {formatChallengeDate(challenge.endDate)}</span><span>Team {formatRand(challenge.teamPrizeCents)}</span><span>Individual {formatRand(challenge.individualPrizeCents)}</span><span className="text-muted-foreground">Entry closes {formatChallengeDate(challenge.registrationCutoffDate ?? challenge.startDate)} at 00:00 SAST</span></div>
            </CardContent></Card>
          </Link>
        ))}</div>}
      {list.data?.currentUserId && <footer className="pt-6 text-center text-xs text-muted-foreground">Account ID: <span className="select-all font-mono">{list.data.currentUserId}</span></footer>}
      <Dialog open={open} onOpenChange={value => { if (!action.isPending) setOpen(value); }}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto"><DialogHeader><DialogTitle>Create global challenge</DialogTitle><DialogDescription>Set the dates and owner-funded prizes. You can review the draft before publishing.</DialogDescription></DialogHeader><GlobalChallengeForm pending={action.isPending} onSubmit={create} onCancel={() => setOpen(false)} /></DialogContent>
      </Dialog>
    </div>
  );
}