import { useEffect, useRef, useState } from "react";
import { Share2, Link2, Download, Video } from "lucide-react";
import { shareVideoFor } from "@shared/decemberChallenge";
import { SiWhatsapp, SiFacebook, SiX } from "react-icons/si";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { trackEvent } from "@/lib/analytics";
import { APP_DOWNLOAD_URL } from "@/lib/workout-share";

/** Public links always use the production site so they also work when shared from the native apps. */
export const challengeShareLink = (id: string) => `https://fayaflex.com/share/challenge/${encodeURIComponent(id)}`;

interface Props {
  challenge: { id: string; title: string };
  finished?: boolean;
}

export default function ShareChallengeCard({ challenge, finished = false }: Props) {
  const { toast } = useToast();
  const link = challengeShareLink(challenge.id);
  const text = finished
    ? `Check out the results of the ${challenge.title} on FayaFlex!`
    : `I'm taking on the ${challenge.title} on FayaFlex. Join me!`;
  // Full message: challenge link plus the smart download link (opens the right app store).
  const message = `${text}\n\nSee the challenge: ${link}\n\nGet the FayaFlex app: ${APP_DOWNLOAD_URL}`;
  const track = (channel: string) => trackEvent("global_challenge_shared", { channel, challengeId: challenge.id });
  const open = (url: string) => window.open(url, "_blank", "noopener,noreferrer");
  const media = shareVideoFor(challenge);

  // Fetch the promo video ahead of the tap: the share sheet must open straight
  // from the user's tap, and a 5 MB download afterwards would lose that.
  const videoFile = useRef<File | null>(null);
  const [videoState, setVideoState] = useState<"idle" | "loading" | "ready" | "failed">("idle");
  useEffect(() => {
    if (!media) return;
    let cancelled = false;
    setVideoState("loading");
    fetch(media.video)
      .then(r => { if (!r.ok) throw new Error(String(r.status)); return r.blob(); })
      .then(blob => {
        if (cancelled) return;
        videoFile.current = new File([blob], media.fileName, { type: "video/mp4" });
        setVideoState("ready");
      })
      .catch(() => { if (!cancelled) setVideoState("failed"); });
    return () => { cancelled = true; };
  }, [media?.video]);

  const copy = async () => {
    track("copy_link");
    try {
      await navigator.clipboard.writeText(message);
      toast({ title: "Copied", description: "The challenge and app download links are ready to paste into Instagram, TikTok or anywhere you like." });
    } catch {
      toast({ title: "Couldn't copy the link", description: `${link} · ${APP_DOWNLOAD_URL}`, variant: "destructive" });
    }
  };
  const shareNative = async () => {
    if (!navigator.share) return copy();
    try {
      await navigator.share({ title: challenge.title, text: `${text}\n\nGet the FayaFlex app: ${APP_DOWNLOAD_URL}`, url: link });
      track("share_sheet");
    } catch { /* user closed the share sheet */ }
  };

  const canShareVideo = () => {
    const file = videoFile.current;
    return !!file && typeof navigator.canShare === "function" && navigator.canShare({ files: [file] });
  };
  const shareVideo = async () => {
    if (!canShareVideo()) {
      // This device can't attach videos from the app: share the link, whose page plays the video.
      toast({ title: "Sharing the link instead", description: "Your device can't attach the video here, but the link opens a page that plays it." });
      return shareNative();
    }
    try {
      await navigator.share({ files: [videoFile.current!], title: challenge.title, text: message });
      track("video_share_sheet");
    } catch { /* user closed the share sheet */ }
  };
  const saveVideo = () => {
    if (!media) return;
    track("video_download");
    const a = document.createElement("a");
    a.href = videoFile.current ? URL.createObjectURL(videoFile.current) : media.video;
    a.download = media.fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    if (videoFile.current) setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  };

  return (
    <Card className="fi-card" data-testid="card-share-challenge">
      <CardHeader className="pb-2">
        <CardTitle className="text-base flex items-center gap-2"><Share2 size={18} /> Share this challenge</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 pt-0">
        <p className="text-sm text-muted-foreground">Invite friends and family to move with you.</p>
        {media && <>
          <video src={media.video} poster={media.poster} controls playsInline muted preload="none"
            className="w-full max-h-72 rounded-lg bg-black object-contain" aria-label={`${challenge.title} promo video`}
            data-testid="video-share-challenge" />
          <Button className="w-full" data-testid="button-share-challenge-video" disabled={videoState === "loading"}
            onClick={() => void shareVideo()}>
            <Video className="h-4 w-4 mr-2" /> {videoState === "loading" ? "Preparing video…" : "Share video"}
          </Button>
          <Button variant="outline" className="w-full fi-share-btn" data-testid="button-save-challenge-video" onClick={saveVideo}>
            <Download className="h-4 w-4 mr-2" /> Save video
          </Button>
          <p className="text-xs text-muted-foreground">Share the video to Instagram, TikTok, WhatsApp or Facebook, or save it and post it yourself. Links below also show the video.</p>
        </>}
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" className="fi-share-btn" data-testid="button-share-challenge-whatsapp"
            onClick={() => { track("whatsapp"); open(`https://wa.me/?text=${encodeURIComponent(message)}`); }}>
            <SiWhatsapp className="h-4 w-4 mr-2" /> WhatsApp
          </Button>
          <Button variant="outline" className="fi-share-btn" data-testid="button-share-challenge-facebook"
            onClick={() => { track("facebook"); open(`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(link)}`); }}>
            <SiFacebook className="h-4 w-4 mr-2" /> Facebook
          </Button>
          <Button variant="outline" className="fi-share-btn" data-testid="button-share-challenge-x"
            onClick={() => { track("x"); open(`https://twitter.com/intent/tweet?url=${encodeURIComponent(link)}&text=${encodeURIComponent(`${text} Get the app: ${APP_DOWNLOAD_URL}`)}`); }}>
            <SiX className="h-4 w-4 mr-2" /> X
          </Button>
          <Button variant="outline" className="fi-share-btn" data-testid="button-share-challenge-copy" onClick={() => void copy()}>
            <Link2 className="h-4 w-4 mr-2" /> Copy link
          </Button>
        </div>
        <Button className={media ? "w-full fi-share-btn" : "w-full"} variant={media ? "outline" : "default"} data-testid="button-share-challenge-more" onClick={() => void shareNative()}>
          <Share2 className="h-4 w-4 mr-2" /> More options
        </Button>
      </CardContent>
    </Card>
  );
}
