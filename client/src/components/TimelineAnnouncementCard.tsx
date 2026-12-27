import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MONDAY_FRIEND, TIMELINE_ANNOUNCEMENT, OCTOBER_WINNERS_ANNOUNCEMENT, SUMMER_CHALLENGE_ANNOUNCEMENT, isVideoAttachment } from "@shared/timelineAnnouncement";
import { apiRequest } from "@/lib/queryClient";
import { postFailureMessage } from "@/lib/post-feedback";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";

type Preview = { posted: boolean; postId: string | null; postedAt: string | null; caption: string; imageUrl: string };
function validatePreview(value: unknown): Preview {
  const result = value as Preview;
  if (!result || typeof result.posted !== "boolean" || typeof result.caption !== "string" || typeof result.imageUrl !== "string") {
    throw new Error("Announcement status could not be confirmed. Refresh before posting.");
  }
  return result;
}

export default function TimelineAnnouncementCard({ ownerId, monday = false, winners = false, summer = false }: { ownerId: string; monday?: boolean; winners?: boolean; summer?: boolean }) {
  const path = `/api/feed/announcements/${monday ? MONDAY_FRIEND.slug : summer ? "summer-challenge" : winners ? "october-winners" : "prize-reminder"}`;
  const config = monday ? MONDAY_FRIEND : summer ? SUMMER_CHALLENGE_ANNOUNCEMENT : winners ? OCTOBER_WINNERS_ANNOUNCEMENT : TIMELINE_ANNOUNCEMENT;
  const imageAlt = monday ? "Who is your Monday friend? A runner ties a shoe on a rain-soaked track." : summer ? "FayaFlex Summer Challenge promo video" : winners ? "FayaFlex October winners: Johann Pretorius and Jenni Case gets fit" : "FayaFlex October challenge Instagram banner: Team up. Or go solo.";
  const media = (url: string, className: string) => isVideoAttachment(url)
    ? <video src={url} poster={SUMMER_CHALLENGE_ANNOUNCEMENT.posterPath} controls playsInline muted preload="metadata" aria-label={imageAlt} className={className} />
    : <img src={url} alt={imageAlt} className={className} />;
  const [confirm, setConfirm] = useState(false);
  const lock = useRef(false);
  const qc = useQueryClient();
  const key = [path, ownerId];
  const preview = useQuery<Preview>({
    queryKey: key,
    queryFn: async () => validatePreview(await (await apiRequest("GET", path)).json()),
    retry: false,
  });
  const post = useMutation({
    mutationFn: async () => {
      const result = validatePreview(await (await apiRequest("POST", path, { confirmation: config.confirmation })).json());
      if (!result.posted) throw new Error("The announcement was not confirmed. Refresh its status.");
      return result;
    },
    onSuccess: result => {
      qc.setQueryData(key, result);
      qc.invalidateQueries({ queryKey: ["/api/feed"] });
      setConfirm(false);
    },
    onSettled: () => { lock.current = false; },
    retry: false,
  });
  const data = preview.data;
  const canPost = !!data && !data.posted && !preview.isError && !preview.isFetching && !post.isPending;
  return <Card data-testid={monday ? "monday-friend-announcement" : summer ? "summer-announcement" : winners ? "winners-announcement" : "timeline-announcement"}><CardContent className="space-y-3 p-5">
    <h2 className="font-semibold">{monday ? "Post Monday Friend to everyone’s timeline" : summer ? "Post the Summer Challenge video to everyone's timeline" : winners ? "Post the October winners to everyone's timeline" : "Post the Instagram banner to everyone's timeline"}</h2>
    <p className="text-sm text-muted-foreground">One official post from FayaFlex, using the FayaFlex name and logo—not your personal profile. Visible to all members, even those outside your teams. No push notification will be sent.</p>
    {preview.isLoading && <p role="status">Loading announcement…</p>}
    {preview.isError && <p role="alert">Could not confirm announcement status. {postFailureMessage(preview.error, "announcement")}</p>}
    {data && <>
      {media(data.imageUrl, "w-full max-w-[240px] rounded-lg")}
      <p className="whitespace-pre-wrap text-sm">{data.caption}</p>
      {data.posted ? <p role="status" className="font-medium">Posted to everyone's timeline. No duplicate will be created.</p>
        : <Button disabled={!canPost} onClick={() => { post.reset(); setConfirm(true); }}>Review timeline post</Button>}
    </>}
    {post.isPending && <p role="status" className="text-sm">Posting the announcement to every member's timeline… Waiting for confirmation.</p>}
    {post.isError && <p role="alert" className="text-sm">{postFailureMessage(post.error, "announcement")}</p>}
    <Button variant="outline" disabled={post.isPending || preview.isFetching} onClick={() => { post.reset(); void preview.refetch(); }}>{preview.isFetching ? "Refreshing…" : "Refresh announcement status"}</Button>
    <Dialog open={confirm} onOpenChange={value => { if (!post.isPending) setConfirm(value); }}>
      <DialogContent className="gc-list-dialog max-h-[85dvh] overflow-y-auto">
        <DialogHeader><DialogTitle>Post to every member's timeline?</DialogTitle><DialogDescription>This will publish the {summer ? "video" : "poster"} and exact caption shown below as an official FayaFlex post, with the FayaFlex name and logo instead of your personal profile. It will appear in the regular timeline order. No push will be sent.</DialogDescription></DialogHeader>
        {data && <>{media(data.imageUrl, "mx-auto w-full max-w-[220px] rounded-lg")}<p className="whitespace-pre-wrap text-sm">{data.caption}</p></>}
        {post.isPending && <p role="status">Posting the announcement… Please keep this screen open.</p>}
        {post.isError && <p role="alert">{postFailureMessage(post.error, "announcement")} Close this dialog and refresh announcement status.</p>}
        <div className="flex flex-wrap justify-end gap-2"><Button variant="outline" disabled={post.isPending} onClick={() => setConfirm(false)}>Not now</Button>
          <Button disabled={!canPost || post.isError} onClick={() => {
            if (lock.current || !canPost) return;
            lock.current = true;
            post.mutate();
          }}>{post.isPending ? "Posting…" : "Post to everyone's timeline"}</Button></div>
      </DialogContent>
    </Dialog>
  </CardContent></Card>;
}