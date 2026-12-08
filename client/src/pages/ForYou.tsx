import { useState, useRef, useCallback, useEffect, type ReactNode } from "react";
import { isVideoAttachment, videoPoster } from "@shared/timelineAnnouncement";
import { postFailureMessage } from "@/lib/post-feedback";
import { trackEvent } from "@/lib/analytics";
import { workoutShareSuggestionSchema, workoutShareResultSchema, workoutSharePrompt, type WorkoutShareCandidate } from "@shared/workoutSharing";
import { APP_DOWNLOAD_URL, workoutShareText } from "@/lib/workout-share";
import { visibleWorkoutRoute } from "@/lib/visible-workout-route";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest, getAuthHeaders, getApiUrl } from "@/lib/queryClient";
import { useAuth } from "@/hooks/use-auth";
import { formatDistanceToNow } from "date-fns";
import { UserAvatar } from "@/components/UserAvatar";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Card } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { WorkoutPostCard, isAutoWorkoutPost, isRunWorkoutPost, getWorkoutSummary } from "@/components/WorkoutPostCard";
import { GIF_TRAVEL_FRAMES, encodeRouteGif, readRenderedRoute, routeArrowPoses, routeClipRect } from "@/lib/route-gif";
import TeamFeed from "@/components/TeamFeed";
import { TeamBadge } from "@/components/TeamBadge";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useToast } from "@/hooks/use-toast";
import {
  MessageCircle,
  Trash2,
  ImagePlus,
  Send,
  X,
  ChevronDown,
  ChevronUp,
  Share2,
} from "lucide-react";
import { SiWhatsapp, SiFacebook, SiX as SiXIcon, SiTiktok } from "react-icons/si";

interface FeedUser {
  id: string;
  username: string;
  firstName?: string | null;
  lastName?: string | null;
  profileImageUrl?: string | null;
  avatarId?: string | null;
  /** Most-recent team membership; rendered as a tiny chip in the post header. */
  team?: { id: string; name: string } | null;
}

interface FeedPost {
  id: string;
  isOfficial?: boolean;
  canDelete?: boolean;
  userId: string;
  content: string;
  imageUrl?: string | null;
  createdAt: string;
  user: FeedUser;
  likeCount: number;
  commentCount: number;
  likedByMe: boolean;
  /** Set on auto-workout posts whose metric matches the user's all-time max. */
  personalBests?: {
    calories?: boolean;
    distance?: boolean;
    duration?: boolean;
    steps?: boolean;
    elevation?: boolean;
  };
  /** Google-encoded GPS polyline; already privacy-trimmed server-side. */
  routePolyline?: string | null;
  routePrivacy?: "exact" | "fuzzed" | "hidden" | null;
}

interface FeedComment {
  id: string;
  postId: string;
  userId: string;
  content: string;
  createdAt: string;
  user: FeedUser;
}

function displayName(u: FeedUser) {
  if (u.firstName || u.lastName) return [u.firstName, u.lastName].filter(Boolean).join(" ");
  return u.username;
}

// ── Individual post card ────────────────────────────────────────────────────

export function FeedCard({ post, currentUserId, isTopBurner, reactions }: {
  post: FeedPost; currentUserId: string; isTopBurner?: boolean; reactions: ReactNode;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [showComments, setShowComments] = useState(false);
  const [commentText, setCommentText] = useState("");
  const commentInputRef = useRef<HTMLTextAreaElement>(null);

  const { data: comments = [], isLoading: loadingComments } = useQuery<FeedComment[]>({
    queryKey: ["/api/feed/posts", post.id, "comments"],
    queryFn: () => apiRequest("GET", `/api/feed/posts/${post.id}/comments`).then((r) => r.json()),
    enabled: showComments,
  });

  const deleteMutation = useMutation({
    mutationFn: () => apiRequest("DELETE", `/api/feed/posts/${post.id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/feed"] }),
    onError: () => toast({ title: "Could not delete post", variant: "destructive" }),
  });

  const addCommentMutation = useMutation({
    mutationFn: (content: string) =>
      apiRequest("POST", `/api/feed/posts/${post.id}/comments`, { content }).then((r) => r.json()),
    onSuccess: () => {
      trackEvent("comment_added", { location: "team_feed" });
      setCommentText("");
      qc.invalidateQueries({ queryKey: ["/api/feed/posts", post.id, "comments"] });
      qc.invalidateQueries({ queryKey: ["/api/feed"] });
    },
    onError: () => toast({ title: "Could not add comment", variant: "destructive" }),
  });

  const deleteCommentMutation = useMutation({
    mutationFn: (commentId: string) =>
      apiRequest("DELETE", `/api/feed/posts/${post.id}/comments/${commentId}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/feed/posts", post.id, "comments"] });
      qc.invalidateQueries({ queryKey: ["/api/feed"] });
    },
  });

  const handleComment = () => {
    const trimmed = commentText.trim();
    if (!trimmed) return;
    addCommentMutation.mutate(trimmed);
  };

  const openComments = () => {
    setShowComments(true);
    setTimeout(() => commentInputRef.current?.focus(), 150);
  };

  // Share helpers — only rendered for auto-generated workout posts owned by
  // the current user. Shared captions include both store links.
  const isOwner = post.userId === currentUserId;
  const isWorkout = isAutoWorkoutPost(post.content);
  const canShare = isOwner && isWorkout;
  // Use the same validated/privacy-filtered route gate as WorkoutPostCard.
  // Hidden, malformed and fully trimmed routes keep the ordinary feed layout.
  const hasRouteBackground = isWorkout &&
    visibleWorkoutRoute(post.routePolyline, post.routePrivacy ?? "fuzzed").length >= 2;
  const isRunRoute = hasRouteBackground && isRunWorkoutPost(post.content);

  // Ref to the wrapper around the rendered workout card — we screenshot this
  // element (using html-to-image) so the share sheet attaches an actual
  // visual of the workout, not just text.
  const cardCaptureRef = useRef<HTMLDivElement>(null);
  const [isCapturing, setIsCapturing] = useState(false);

  // Use identical text for native sharing and social/clipboard fallbacks.
  const buildShareCaption = useCallback(() => {
    return workoutShareText(getWorkoutSummary(post.content));
  }, [post.content]);


  // Wait for every <img> in the capture region to finish loading so the
  // snapshot doesn't fire while an image is still streaming. We deliberately
  // do NOT mutate the live DOM image (e.g. force crossOrigin) — html-to-image
  // re-fetches images itself and falls back to `imagePlaceholder` on failure,
  // so touching the live element risks blanking a Google profile avatar if
  // its origin rejects anonymous CORS.
  const prepareImagesForCapture = async (root: HTMLElement) => {
    const imgs = Array.from(root.querySelectorAll("img"));
    await Promise.all(
      imgs.map(
        (img) =>
          new Promise<void>((resolve) => {
            if (img.complete && img.naturalWidth > 0) {
              resolve();
              return;
            }
            const done = () => resolve();
            img.addEventListener("load", done, { once: true });
            img.addEventListener("error", done, { once: true });
            // Safety timeout — never let one stuck image block the capture.
            setTimeout(done, 2500);
          })
      )
    );
  };

  // 1×1 transparent PNG used as a stand-in for any image that still fails to
  // load — keeps the capture from blowing up on a single bad src.
  const TRANSPARENT_PIXEL =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

  // Render the card to a canvas. `hide` drops extra elements from the copy.
  const captureCardCanvas = useCallback(async (pixelRatio: number, hide?: (n: HTMLElement) => boolean) => {
    const node = cardCaptureRef.current!;
    const { toCanvas } = await import("html-to-image");
    // Use the page's actual background so the screenshot looks consistent
    // in both light and dark mode.
    const bg =
      getComputedStyle(document.body).backgroundColor &&
      getComputedStyle(document.body).backgroundColor !== "rgba(0, 0, 0, 0)"
        ? getComputedStyle(document.body).backgroundColor
        : "#ffffff";

    // Pre-warm images (CORS reload + wait for load) so the canvas isn't
    // tainted by an avatar from a third-party CDN.
    await prepareImagesForCapture(node);

    const baseFilter = (n: Node) => {
      if (n instanceof HTMLElement && (n.dataset.shareHide === "true" || hide?.(n))) {
        return false;
      }
      return true;
    };

    const baseOpts = {
      cacheBust: true,
      pixelRatio,
      backgroundColor: bg,
      // If any single image fails the inline-fetch, swap in a transparent
      // pixel instead of throwing the whole capture away.
      imagePlaceholder: TRANSPARENT_PIXEL,
      filter: baseFilter,
    };

    try {
      return await toCanvas(node, baseOpts);
    } catch (err) {
      console.warn("[Share] capture failed, retrying without <img> elements", err);
      // Last-chance retry: drop every <img> from the snapshot. The Avatar
      // fallback (initials) and the rest of the card still render fine and
      // the user gets a usable image instead of a text-only share.
      return await toCanvas(node, {
        ...baseOpts,
        filter: (n: Node) => {
          if (!baseFilter(n)) return false;
          if (n instanceof HTMLImageElement) return false;
          return true;
        },
      });
    }
  }, []);

  const captureCardAsFile = useCallback(async (): Promise<File | null> => {
    if (!cardCaptureRef.current) return null;
    const canvas = await captureCardCanvas(2);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png"));
    return blob ? new File([blob], "fayaflex-workout.png", { type: "image/png" }) : null;
  }, [captureCardCanvas]);

  // Runs with a map become a GIF of the arrow travelling the route.
  const captureRunGifFile = useCallback(async (): Promise<File | null> => {
    const node = cardCaptureRef.current;
    if (!node || !isRunRoute) return null;
    const poses = routeArrowPoses(readRenderedRoute(node), GIF_TRAVEL_FRAMES);
    const clip = routeClipRect(node);
    if (poses.length === 0 || !clip) return null;
    // Keep GIFs small enough for messaging apps.
    const scale = Math.min(2, 600 / Math.max(1, node.getBoundingClientRect().width));
    // Leave out the arrow (drawn per frame) and the feed's buttons.
    const isArrow = (n: HTMLElement) => n.classList.contains("fayaflex-route-arrow") ||
      (n.tagName === "BUTTON" && !!n.parentElement?.classList.contains("wpc-route-controls"));
    const actions = node.querySelector<HTMLElement>(".wpc-feed-actions");
    const metrics = node.querySelector<HTMLElement>('[data-testid="workout-metrics-overlay"]');
    // Temporarily restyle live elements; layout is unchanged, so arrow positions hold.
    const withStyles = async <T,>(changes: Array<[HTMLElement | null, Partial<CSSStyleDeclaration>]>, run: () => Promise<T>) => {
      const saved = changes.map(([el]) => el?.getAttribute("style") ?? null);
      changes.forEach(([el, style]) => { if (el) Object.assign(el.style, style); });
      try {
        return await run();
      } finally {
        changes.forEach(([el], i) => {
          if (!el) return;
          if (saved[i] === null) el.removeAttribute("style"); else el.setAttribute("style", saved[i]!);
        });
      }
    };
    // Show the stats for the whole GIF while the arrow runs beneath them.
    let panel: { x: number; y: number; width: number; height: number } | null = null;
    const card = await withStyles([[actions, { visibility: "hidden" }], [metrics, {
      visibility: "visible", opacity: "1", transform: "none", transition: "none",
    }]], async () => {
      if (metrics) {
        const origin = node.getBoundingClientRect();
        const r = metrics.getBoundingClientRect();
        panel = { x: r.left - origin.left, y: r.top - origin.top, width: r.width, height: r.height };
      }
      return captureCardCanvas(scale, isArrow);
    });
    const blob = await encodeRouteGif({ card, poses, scale, clip, panel });
    return new File([blob], "fayaflex-run.gif", { type: "image/gif" });
  }, [captureCardCanvas, isRunRoute]);

  // Prefer the animated GIF when the share target accepts it; otherwise PNG.
  const captureShareFile = useCallback(async (): Promise<File | null> => {
    const nav = navigator as any;
    if (isRunRoute) {
      const gif = await captureRunGifFile().catch((err) => {
        console.warn("[Share] GIF capture failed, using a still image", err);
        return null;
      });
      if (gif && (!nav.canShare || nav.canShare({ files: [gif] }))) return gif;
    }
    return captureCardAsFile();
  }, [isRunRoute, captureRunGifFile, captureCardAsFile]);

  // Primary share path: capture the workout card as an image and hand it to
  // the OS-native share sheet (mobile) so users can post the visual to any
  // app — WhatsApp, Instagram, Messages, etc. Falls back to text-only share
  // when the platform can't accept files.
  const workoutKind = isRunRoute ? "run_with_map" : hasRouteBackground ? "route" : "workout";
  const trackShare = (channel: string, format: "gif" | "png" | "text") =>
    trackEvent("workout_shared", { channel, format, workout: workoutKind });

  const shareWorkoutWithImage = async () => {
    setIsCapturing(true);
    try {
      const caption = buildShareCaption();
      const file = await captureShareFile().catch((err) => {
        console.warn("[Share] image capture failed, falling back to text", err);
        return null;
      });

      const nav = navigator as any;
      // The download link is already in the caption; do not duplicate it as `url`.
      if (file && nav.canShare && nav.canShare({ files: [file] })) {
        try {
          await nav.share({
            title: "My FayaFlex workout",
            text: caption,
            files: [file],
          });
          trackShare("share_sheet", file.type === "image/gif" ? "gif" : "png");
          return;
        } catch (err: any) {
          if (err?.name === "AbortError") return; // user dismissed sheet
          console.warn("[Share] native file share failed, trying text-only", err);
        }
      }

      // Next best: native share without image.
      if (nav.share) {
        try {
          await nav.share({
            title: "My FayaFlex workout",
            text: caption,
          });
          trackShare("share_sheet", "text");
          return;
        } catch (err: any) {
          if (err?.name === "AbortError") return;
          console.warn("[Share] native text share failed, trying clipboard", err);
        }
      }

      // Last resort on desktop: copy to clipboard.
      try {
        await navigator.clipboard.writeText(buildShareCaption());
        trackShare("clipboard", "text");
        toast({ title: "Copied to clipboard", description: "Paste it anywhere to share." });
      } catch {
        toast({
          title: "Sharing not supported here",
          description: "Try one of the quick-link buttons below instead.",
          variant: "destructive",
        });
      }
    } finally {
      setIsCapturing(false);
    }
  };

  // Try the native share sheet (with the workout card image attached) first —
  // on mobile this lets the user pick WhatsApp / IG / Messages and the image
  // travels with the message. Returns true if the native share fired (or the
  // user cancelled it), false if we should fall back to the platform URL.
  const tryNativeImageShare = async (channel: string): Promise<boolean> => {
    const nav = navigator as any;
    if (!nav.share || !nav.canShare) return false;
    setIsCapturing(true);
    try {
      const caption = buildShareCaption();
      const file = await captureShareFile().catch((err) => {
        console.warn("[Share] image capture failed", err);
        return null;
      });
      if (file && nav.canShare({ files: [file] })) {
        try {
          await nav.share({
            title: "My FayaFlex workout",
            text: caption,
            files: [file],
          });
          trackShare(channel, file.type === "image/gif" ? "gif" : "png");
          return true;
        } catch (err: any) {
          if (err?.name === "AbortError") return true; // user dismissed
          console.warn("[Share] native file share failed", err);
        }
      }
      return false;
    } finally {
      setIsCapturing(false);
    }
  };

  const shareWorkoutWhatsApp = async () => {
    if (await tryNativeImageShare("whatsapp")) return;
    trackShare("whatsapp", "text");
    // Desktop fallback: WhatsApp web intent (text only).
    window.open(`https://wa.me/?text=${encodeURIComponent(buildShareCaption())}`, "_blank", "noopener,noreferrer");
  };
  const shareWorkoutFacebook = async () => {
    if (await tryNativeImageShare("facebook")) return;
    trackShare("facebook", "text");
    const quote = buildShareCaption();
    // Facebook may ignore prefilled quotes. Offer the complete caption for paste.
    try {
      await navigator.clipboard.writeText(quote);
      toast({ title: "Caption copied", description: "Paste it into Facebook to include the app download link." });
    } catch {
      toast({ title: "Couldn't copy the caption", description: "Use the main Share button to share the app download link.", variant: "destructive" });
    }
    window.open(
      `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(APP_DOWNLOAD_URL)}&quote=${encodeURIComponent(quote)}`,
      "_blank",
      "noopener,noreferrer"
    );
  };
  const shareWorkoutX = async () => {
    if (await tryNativeImageShare("x")) return;
    trackShare("x", "text");
    const text = buildShareCaption();
    window.open(
      `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}`,
      "_blank",
      "noopener,noreferrer"
    );
  };
  const shareWorkoutTikTok = async () => {
    if (await tryNativeImageShare("tiktok")) return;
    trackShare("tiktok", "text");
    // TikTok has no public web share intent; copy the complete caption.
    try {
      await navigator.clipboard.writeText(buildShareCaption());
    } catch {
      toast({ title: "Couldn't copy the caption", description: "Use the main Share button instead.", variant: "destructive" });
      return;
    }
    toast({
      title: "Caption and links copied",
      description: "Paste it into your TikTok bio, comment, or DM.",
    });
    window.open("https://www.tiktok.com/", "_blank", "noopener,noreferrer");
  };

  const header = (
        <div className="flex items-center justify-between gap-2 px-4 pt-4 pb-2">
          <div className="flex min-w-0 items-center gap-3">
            <UserAvatar user={post.user} className="h-10 w-10" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <p className="font-semibold text-sm leading-tight" data-testid={`text-author-${post.id}`}>
                  {displayName(post.user)}
                </p>
                {post.user.team && (
                  <TeamBadge id={post.user.team.id} name={post.user.team.name} />
                )}
                {post.isOfficial && <span className="text-xs font-medium text-primary">Official</span>}
              </div>
              <p className="text-xs text-muted-foreground">
                @{post.user.username} &middot;{" "}
                {formatDistanceToNow(new Date(post.createdAt), { addSuffix: true })}
              </p>
            </div>
          </div>
          {(post.canDelete ?? post.userId === currentUserId) && (
            <div data-share-hide="true">
              <Button
                size="icon"
                variant="ghost"
                data-testid={`button-delete-post-${post.id}`}
                onClick={() => deleteMutation.mutate()}
                disabled={deleteMutation.isPending}
              >
                <Trash2 className="h-4 w-4 text-muted-foreground" />
              </Button>
            </div>
          )}
        </div>
  );
  const attachment = post.imageUrl && isVideoAttachment(post.imageUrl) ? (
          <div className="flex h-[28rem] w-full items-center justify-center overflow-hidden bg-black">
            <video
              src={post.imageUrl}
              poster={videoPoster(post.imageUrl)}
              controls
              playsInline
              muted
              preload="metadata"
              className="h-full w-full object-contain"
              aria-label="Post video"
              onPlay={e => {
                // Count the first play only, not every pause/resume.
                if (e.currentTarget.dataset.tracked) return;
                e.currentTarget.dataset.tracked = "1";
                trackEvent("feed_video_played", { post_kind: post.isOfficial ? "official" : "member" });
              }}
              data-testid={`video-feed-${post.id}`}
            />
          </div>
  ) : post.imageUrl ? (
          <div className="flex h-96 w-full items-center justify-center overflow-hidden bg-muted/30">
            <img
              src={post.imageUrl}
              alt="Post attachment"
              className="h-full w-full object-contain"
              data-testid={`img-feed-${post.id}`}
            />
          </div>
  ) : null;
  const actions = (
    <>
      <Separator />
      <div className="flex flex-wrap items-center gap-1 px-3 py-2">
        {reactions}
        <span className="text-xs text-muted-foreground">Earlier likes</span>
        <LikersPopover postId={post.id} count={post.likeCount} />

        <Button
          variant="ghost"
          size="sm"
          data-testid={`button-comments-${post.id}`}
          onClick={() => (showComments ? setShowComments(false) : openComments())}
          className="flex items-center gap-1.5 px-2"
        >
          <MessageCircle className="h-5 w-5 text-muted-foreground" />
          <span className="text-sm tabular-nums">{post.commentCount}</span>
          {showComments ? (
            <ChevronUp className="h-3 w-3 text-muted-foreground" />
          ) : (
            <ChevronDown className="h-3 w-3 text-muted-foreground" />
          )}
        </Button>

        {canShare && (
          <div className="ml-auto">
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  className="flex items-center gap-1.5 px-2"
                  data-testid={`button-share-workout-${post.id}`}
                >
                  <Share2 className="h-5 w-5 text-muted-foreground" />
                  <span className="text-sm">Share</span>
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-72 p-3">
                <p className="text-xs text-muted-foreground mb-2">
                  Share your workout card image. Friends who tap the link in
                  the message will be invited to join you on FayaFlex.
                </p>
                <Button
                  onClick={shareWorkoutWithImage}
                  size="sm"
                  className="w-full"
                  disabled={isCapturing}
                  data-testid={`button-share-workout-image-${post.id}`}
                >
                  <Share2 className="h-4 w-4 mr-2" />
                  {isCapturing ? "Preparing image…" : "Share workout image"}
                </Button>
                <div className="my-3 flex items-center gap-2">
                  <Separator className="flex-1" />
                  <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
                    Quick links
                  </span>
                  <Separator className="flex-1" />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    onClick={shareWorkoutWhatsApp}
                    variant="outline"
                    size="sm"
                    data-testid={`button-share-workout-whatsapp-${post.id}`}
                  >
                    <SiWhatsapp className="h-4 w-4 mr-2 text-green-600" />
                    WhatsApp
                  </Button>
                  <Button
                    onClick={shareWorkoutFacebook}
                    variant="outline"
                    size="sm"
                    data-testid={`button-share-workout-facebook-${post.id}`}
                  >
                    <SiFacebook className="h-4 w-4 mr-2 text-blue-600" />
                    Facebook
                  </Button>
                  <Button
                    onClick={shareWorkoutX}
                    variant="outline"
                    size="sm"
                    data-testid={`button-share-workout-x-${post.id}`}
                  >
                    <SiXIcon className="h-4 w-4 mr-2" />
                    X
                  </Button>
                  <Button
                    onClick={shareWorkoutTikTok}
                    variant="outline"
                    size="sm"
                    data-testid={`button-share-workout-tiktok-${post.id}`}
                  >
                    <SiTiktok className="h-4 w-4 mr-2" />
                    TikTok
                  </Button>
                </div>
                <p className="text-[10px] text-muted-foreground mt-2 leading-snug">
                  Quick links share text only. Use “Share workout image” to
                  attach the card to a post or message.
                </p>
              </PopoverContent>
            </Popover>
          </div>
        )}
      </div>
    </>
  );

  return (
    <Card
      className={hasRouteBackground ? "overflow-hidden" : "overflow-visible [&>img]:rounded-none"}
      data-testid={`feed-card-${post.id}`}
    >
      <div ref={cardCaptureRef}>
        {hasRouteBackground ? (
          <WorkoutPostCard
            content={post.content}
            isTopBurner={isTopBurner}
            personalBests={post.personalBests}
            routePolyline={post.routePolyline}
            routePrivacy={post.routePrivacy}
            header={<>{header}{attachment}</>}
            footer={actions}
          />
        ) : (
          <>
            {header}
            {attachment}
            <div className="px-4 py-3">
              <WorkoutPostCard
                content={post.content}
                isTopBurner={isTopBurner}
                personalBests={post.personalBests}
                routePolyline={post.routePolyline}
                routePrivacy={post.routePrivacy}
              />
            </div>
          </>
        )}
      </div>
      {!hasRouteBackground && actions}
      {/* Comments section */}
      {showComments && (
        <div className="border-t border-border">
          {/* Comment input */}
          <div className="flex gap-2 p-3">
            <Textarea
              ref={commentInputRef}
              placeholder="Add a comment…"
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleComment();
                }
              }}
              rows={1}
              // text-base (16px) prevents iOS Safari from auto-zooming the
              // viewport when the textarea is focused. Smaller font sizes
              // trigger a zoom-in that the user then can't easily reverse.
              className="resize-none text-base min-h-0"
              data-testid={`input-comment-${post.id}`}
            />
            <Button
              size="icon"
              onClick={handleComment}
              disabled={!commentText.trim() || addCommentMutation.isPending}
              data-testid={`button-submit-comment-${post.id}`}
            >
              <Send className="h-4 w-4" />
            </Button>
          </div>

          {/* Comment list */}
          {loadingComments ? (
            <div className="px-4 pb-3 text-xs text-muted-foreground">Loading comments…</div>
          ) : comments.length === 0 ? (
            <div className="px-4 pb-3 text-xs text-muted-foreground">No comments yet. Be the first!</div>
          ) : (
            <div className="space-y-3 px-4 pb-4">
              {comments.map((c) => (
                <div key={c.id} className="flex items-start gap-2" data-testid={`comment-${c.id}`}>
                  <UserAvatar user={c.user} className="h-7 w-7 shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-semibold">{displayName(c.user)}</span>
                      <span className="text-xs text-muted-foreground">
                        {formatDistanceToNow(new Date(c.createdAt), { addSuffix: true })}
                      </span>
                    </div>
                    <p className="text-sm mt-0.5 break-words">{c.content}</p>
                  </div>
                  {c.userId === currentUserId && (
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-6 w-6 shrink-0"
                      onClick={() => deleteCommentMutation.mutate(c.id)}
                      data-testid={`button-delete-comment-${c.id}`}
                    >
                      <Trash2 className="h-3 w-3 text-muted-foreground" />
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

// ── Compose box ─────────────────────────────────────────────────────────────

function ComposeBox({ currentUser }: { currentUser: any }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [content, setContent] = useState("");
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "success" | "error" | "notice"; message: string } | null>(null);
  const [selectedWorkout, setSelectedWorkout] = useState<WorkoutShareCandidate | null>(null);
  const [dismissedWorkouts, setDismissedWorkouts] = useState<Set<string>>(() => new Set());
  const [needsNormalChoice, setNeedsNormalChoice] = useState(false);
  const draftTouched = useRef(false);
  const activeComposer = useRef(true);
  const [checkingTimeline, setCheckingTimeline] = useState(false);
  const postLock = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const composeRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    activeComposer.current = true;
    return () => { activeComposer.current = false; };
  }, []);
  const suggestions = useQuery({
    queryKey: ["/api/workout-share-candidates", currentUser.id],
    queryFn: async () => workoutShareSuggestionSchema.parse(
      await (await apiRequest("GET", "/api/workout-share-candidates")).json(),
    ),
    retry: false,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
  });
  const { refetch: refetchSuggestions } = suggestions;
  const availableWorkout = !suggestions.isError && suggestions.data?.candidate &&
    !dismissedWorkouts.has(suggestions.data.candidate.id) ? suggestions.data.candidate : null;
  const suggestedWorkout = selectedWorkout ?? availableWorkout;

  useEffect(() => {
    if (availableWorkout && !suggestions.isFetching && !draftTouched.current && !content && !imageFile &&
        !selectedWorkout && !needsNormalChoice && !postLock.current) {
      // Only an untouched, empty draft may be filled by an asynchronous result.
      draftTouched.current = true;
      setSelectedWorkout(availableWorkout);
      setContent(availableWorkout.content);
    }
  }, [availableWorkout, suggestions.isFetching, content, imageFile, selectedWorkout, needsNormalChoice]);

  useEffect(() => {
    const onFocus = () => { if (!postLock.current) void refetchSuggestions(); };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refetchSuggestions]);

  const dismissSuggestion = (writeNormal: boolean) => {
    if (postLock.current) return;
    draftTouched.current = true;
    if (suggestedWorkout) setDismissedWorkouts(previous => new Set(previous).add(suggestedWorkout.id));
    const editedWorkoutDraft = !!selectedWorkout && (content !== selectedWorkout.content || !!imageFile);
    // An untouched prefill had an empty generic draft before it arrived.
    if (selectedWorkout && content === selectedWorkout.content) setContent("");
    setSelectedWorkout(null);
    setNeedsNormalChoice(!writeNormal && editedWorkoutDraft);
    setFeedback(editedWorkoutDraft && !writeNormal
      ? { kind: "notice", message: "Workout suggestion dismissed. Your edited draft is kept. Choose Write a normal update to post it separately." }
      : null);
  };

  const clearDraft = () => {
    if (postLock.current) return;
    draftTouched.current = true;
    if (selectedWorkout) setDismissedWorkouts(previous => new Set(previous).add(selectedWorkout.id));
    setSelectedWorkout(null);
    setNeedsNormalChoice(false);
    setContent("");
    setImageFile(null);
    setImagePreview(null);
    setFeedback(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
    composeRef.current?.focus();
  };

  const createMutation = useMutation({
    mutationFn: async ({ content, imageUrl, candidateId }: { content: string; imageUrl?: string | null; candidateId: string | null }) => {
      if (!activeComposer.current) throw new Error("Composer changed");
      const endpoint = candidateId !== null
        ? `/api/workout-share-candidates/${encodeURIComponent(candidateId)}/share`
        : "/api/feed/posts";
      const result = await (await apiRequest("POST", endpoint, { content, imageUrl })).json();
      if (candidateId !== null) return workoutShareResultSchema.parse(result);
      if (typeof result?.id !== "string" || !result.id) throw new Error("Post confirmation unavailable");
      return { id: result.id as string, created: true };
    },
    retry: false,
    onSuccess: (result, variables) => {
      if (!activeComposer.current) return;
      draftTouched.current = true;
      const candidateId = variables.candidateId;
      if (candidateId !== null) {
        setDismissedWorkouts(previous => new Set(previous).add(candidateId));
      }
      setSelectedWorkout(null);
      void qc.invalidateQueries({ queryKey: ["/api/feed"] });
      void refetchSuggestions();
      if (!result.created) {
        // Never silently turn an already-shared workout into a generic repost.
        setNeedsNormalChoice(true);
        setFeedback({ kind: "notice", message: "This workout is already shared. Your draft is still here. Check the timeline, clear the draft, or choose Write a normal update to post separately." });
        return;
      }
      setNeedsNormalChoice(false);
      trackEvent("post_created", { location: "team_feed" });
      setContent("");
      setImageFile(null);
      setImagePreview(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      setFeedback({ kind: "success", message: "Posted successfully. Your update is visible to you and your teammates." });
      toast({ title: "Posted successfully" });
      // Dismiss the keyboard on mobile so the viewport restores correctly
      composeRef.current?.blur();
    },
    onError: error => {
      if (!activeComposer.current) return;
      const message = postFailureMessage(error, "post");
      setFeedback({ kind: "error", message });
      toast({ title: "Post not confirmed", description: message, variant: "destructive" });
    },
    onSettled: () => { postLock.current = false; },
  });

  useEffect(() => () => { if (imagePreview) URL.revokeObjectURL(imagePreview); }, [imagePreview]);
  const handleImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (postLock.current) return;
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/") || file.size > 20 * 1024 * 1024) {
      setFeedback({ kind: "error", message: !file.type.startsWith("image/") ? "Choose an image file, such as JPG, PNG, or WebP." : "This photo is too large. Choose an image smaller than 20 MB." });
      e.target.value = "";
      return;
    }
    setFeedback(null);
    draftTouched.current = true;
    setImageFile(file);
    setImagePreview(URL.createObjectURL(file));
  };

  const removeImage = () => {
    if (postLock.current) return;
    setImageFile(null);
    setImagePreview(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handlePost = async () => {
    if (postLock.current || needsNormalChoice) return;
    draftTouched.current = true;
    const trimmed = content.trim();
    if (!trimmed && !imageFile) {
      setFeedback({ kind: "error", message: "Write a caption or attach a photo before posting." });
      composeRef.current?.focus();
      return;
    }
    if (trimmed.length > 2000) {
      setFeedback({ kind: "error", message: "Your caption is too long. Shorten it to 2,000 characters before posting." });
      return;
    }
    if (!navigator.onLine) {
      setFeedback({ kind: "error", message: "You're offline. Reconnect before posting. Your draft has been kept." });
      return;
    }
    postLock.current = true;
    setFeedback(null);

    let imageUrl: string | null = null;

    if (imageFile) {
      setUploading(true);
      try {
        const formData = new FormData();
        formData.append("file", imageFile);
        // Use getApiUrl so native apps hit https://fayaflex.com; include the
        // JWT Bearer token via getAuthHeaders() so the request isn't rejected
        // with 401 on native platforms (which don't send session cookies).
        const res = await fetch(getApiUrl("/api/upload/feed-image"), {
          method: "POST",
          body: formData,
          credentials: "include",
          headers: getAuthHeaders(),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(`${res.status}: ${err.message || "Upload failed"}`);
        }
        const data = await res.json();
        if (typeof data.url !== "string" || !data.url) throw new Error("Upload confirmation unavailable");
        imageUrl = data.url;
      } catch (err: any) {
        if (!activeComposer.current) return;
        const message = postFailureMessage(err, "upload");
        setFeedback({ kind: "error", message });
        toast({ title: "Image upload failed", description: message, variant: "destructive" });
        setUploading(false);
        postLock.current = false;
        return;
      }
      if (!activeComposer.current) return;
      setUploading(false);
    }

    createMutation.mutate({ content: trimmed, imageUrl, candidateId: selectedWorkout?.id ?? null });
  };

  const isBusy = uploading || createMutation.isPending;

  return (
    <Card className="p-4 space-y-3" aria-busy={isBusy} data-testid="compose-box">
      <h2 className="text-sm font-semibold">Share with your team</h2>
      <div id="compose-suggestion" className="space-y-2">
        {suggestions.isPending && <p role="status" className="text-sm text-muted-foreground">Checking for a recorded workout to share… You can write an update now.</p>}
        {suggestions.isError && (
          <div className="space-y-2">
            <p role="status" className="text-sm text-muted-foreground">Workout suggestions couldn't be loaded. You can still write a normal update.</p>
            <Button size="sm" variant="outline" disabled={suggestions.isFetching || isBusy} onClick={() => void refetchSuggestions()}>Retry workout suggestions</Button>
          </div>
        )}
        {suggestedWorkout && (
          <div className="rounded-md border border-border bg-muted/30 p-3 space-y-2" data-testid="workout-suggestion">
            <p className="text-sm font-semibold">{workoutSharePrompt(suggestedWorkout)}</p>
            <p className="text-xs text-muted-foreground">From activity already saved in FayaFlex.</p>
            {!selectedWorkout && (content.trim() || imageFile) && <p className="text-xs text-muted-foreground">Clear your current draft to use this workout. Your draft won't be replaced.</p>}
            <div className="flex flex-wrap gap-2">
              {!selectedWorkout && <Button size="sm" variant="outline" disabled={isBusy || !!content.trim() || !!imageFile || needsNormalChoice} onClick={() => {
                if (postLock.current || content.trim() || imageFile) return;
                draftTouched.current = true;
                setSelectedWorkout(suggestedWorkout);
                setContent(suggestedWorkout.content);
                setFeedback(null);
              }}>Use workout</Button>}
              <Button size="sm" variant="ghost" disabled={isBusy} onClick={() => dismissSuggestion(false)}>Not now</Button>
              <Button size="sm" variant="ghost" disabled={isBusy} onClick={() => dismissSuggestion(true)}>Write a normal update</Button>
            </div>
          </div>
        )}
        {needsNormalChoice && !suggestedWorkout && <Button size="sm" variant="outline" disabled={isBusy} onClick={() => dismissSuggestion(true)}>Write a normal update</Button>}
      </div>
      <div className="flex items-start gap-3">
        <UserAvatar user={currentUser} className="h-10 w-10" />
        <div className="flex-1 min-w-0">
          <Textarea
            ref={composeRef}
            placeholder="Share an achievement, workout, or update…"
            value={content}
            onChange={(e) => { draftTouched.current = true; setContent(e.target.value); setFeedback(null); }}
            disabled={isBusy}
            aria-label="Post caption"
            aria-describedby="compose-help compose-feedback compose-suggestion"
            rows={3}
            className="resize-none text-sm"
            data-testid="input-compose"
          />
        </div>
      </div>
      <p id="compose-help" className="text-xs text-muted-foreground">{content.trim().length.toLocaleString()} / 2,000 characters · Posts are visible to you and your teammates.</p>
      <div id="compose-feedback">
        {isBusy && <p role="status" className="text-sm font-medium">{uploading ? "Uploading your photo… Please keep this screen open." : "Publishing your post… Waiting for confirmation."}</p>}
        {!isBusy && feedback && <p role={feedback.kind === "error" ? "alert" : "status"} className={`text-sm ${feedback.kind === "error" ? "text-destructive" : "font-medium text-primary"}`}>{feedback.message}</p>}
      </div>
      {!isBusy && feedback?.kind === "error" && <Button variant="outline" size="sm" disabled={checkingTimeline} onClick={async () => {
        setCheckingTimeline(true);
        try {
          await qc.refetchQueries({ queryKey: ["/api/feed"] }, { throwOnError: true });
          setFeedback({ kind: "error", message: "Timeline refreshed. Check below for your post before trying again. Your draft is still here." });
        } catch {
          setFeedback({ kind: "error", message: "The timeline could not be refreshed. Check your connection or sign in again. Your draft is still here." });
        } finally { setCheckingTimeline(false); }
      }}>{checkingTimeline ? "Refreshing timeline…" : "Refresh timeline without losing draft"}</Button>}

      {imagePreview && (
        <div className="relative flex h-60 w-full items-center justify-center overflow-hidden rounded-md bg-muted/30">
          <img src={imagePreview} alt="Preview" className="h-full w-full object-contain" />
          <Button
            size="icon"
            variant="secondary"
            className="absolute top-2 right-2 h-7 w-7"
            onClick={removeImage}
            disabled={isBusy}
            aria-label="Remove attached photo"
            data-testid="button-remove-image"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => fileInputRef.current?.click()}
          disabled={isBusy}
          data-testid="button-attach-image"
          className="flex items-center gap-1.5"
        >
          <ImagePlus className="h-4 w-4" />
          <span>Photo</span>
        </Button>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handleImageSelect}
          disabled={isBusy}
          data-testid="input-file-feed"
        />
        <Button variant="ghost" size="sm" onClick={clearDraft} disabled={isBusy || (!content && !imageFile && !needsNormalChoice)}>Clear draft</Button>
        <Button
          onClick={handlePost}
          disabled={isBusy || needsNormalChoice}
          data-testid="button-post"
          size="sm"
        >
          {uploading ? "Uploading…" : createMutation.isPending ? "Posting…" : selectedWorkout ? "Share workout" : "Post"}
        </Button>
      </div>
    </Card>
  );
}

// ── Likers popover ──────────────────────────────────────────────────────────

function LikersPopover({ postId, count }: { postId: string; count: number }) {
  const [open, setOpen] = useState(false);
  const { data: likers, isLoading } = useQuery<FeedUser[]>({
    queryKey: ["/api/feed/posts", postId, "likers"],
    queryFn: () => apiRequest("GET", `/api/feed/posts/${postId}/likers`).then((r) => r.json()),
    enabled: open,
  });

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          disabled={count === 0}
          aria-label={`Earlier likes, ${count}`}
          data-testid={`button-likers-${postId}`}
          className="px-2 -ml-1"
        >
          <span className="text-sm tabular-nums">{count}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-64 p-2" align="start">
        <div className="text-xs font-semibold text-muted-foreground px-3 py-1">
          Earlier likes by
        </div>
        {isLoading ? (
          <div className="text-sm text-muted-foreground p-2">Loading…</div>
        ) : !likers || likers.length === 0 ? (
          <div className="text-sm text-muted-foreground p-2">No one yet</div>
        ) : (
          <div className="max-h-64 overflow-y-auto">
            {likers.map((u) => (
              <div
                key={u.id}
                className="flex items-center gap-3 px-3 py-2 rounded-md hover-elevate"
                data-testid={`liker-${postId}-${u.id}`}
              >
                <UserAvatar user={u} className="h-8 w-8" />
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">{displayName(u)}</p>
                  <p className="text-xs text-muted-foreground truncate">@{u.username}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

// ── Main page ────────────────────────────────────────────────────────────────

type FeedTab = "everyone" | "mine";
const FEED_TAB_KEY = "fayaflex_feed_tab";

function initialFeedTab(): FeedTab {
  if (typeof window === "undefined") return "everyone";
  const fromLink = new URLSearchParams(window.location.search).get("tab");
  if (fromLink === "mine" || fromLink === "everyone") return fromLink;
  try { return localStorage.getItem(FEED_TAB_KEY) === "mine" ? "mine" : "everyone"; } catch { return "everyone"; }
}

export default function ForYou() {
  const { user } = useAuth();
  const [tab, setTabState] = useState<FeedTab>(initialFeedTab);
  const setTab = (next: FeedTab) => {
    setTabState(next);
    try { localStorage.setItem(FEED_TAB_KEY, next); } catch { /* storage unavailable */ }
    trackEvent("feed_tab_selected", { tab: next });
  };

  // Today's top calorie burner across the user's teams. The server figures
  // out who burned most today across everyone the user shares a team with;
  // we then highlight that user's most recent post on the feed (if any).
  const { data: topBurner } = useQuery<{ userId: string | null; calories: number }>({
    queryKey: ["/api/feed/top-burner-today", user?.id],
    queryFn: () => apiRequest("GET", "/api/feed/top-burner-today").then((r) => r.json()),
    refetchInterval: 60_000,
    enabled: !!user?.id,
  });

  if (!user) return null;

  return (
    <div className="pb-24">
      {/* Header */}
      <div className="sticky top-0 z-40 bg-background border-b border-border px-4 py-3">
        <h1 className="text-xl font-bold tracking-tight">For You</h1>
        <p className="text-xs text-muted-foreground">
          {tab === "mine" ? "Only your own posts" : "Your team's fitness feed"}
        </p>
        <div role="tablist" aria-label="Choose feed" className="mt-3 grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
          {([["everyone", "Everyone"], ["mine", "Mine"]] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={tab === value}
              onClick={() => setTab(value)}
              className={`min-h-9 rounded-md text-sm font-semibold transition-colors ${
                tab === value ? "bg-background text-foreground shadow-sm" : "text-muted-foreground"
              }`}
              data-testid={`tab-feed-${value}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="max-w-xl mx-auto px-4 py-4 space-y-4">
        {/* Compose */}
        <ComposeBox key={user.id} currentUser={user} />

        {/* Feed */}
        <TeamFeed
          currentUserId={user.id}
          authorId={tab === "mine" ? user.id : undefined}
          title={tab === "mine" ? "My posts" : undefined}
          emptyText={tab === "mine" ? "You haven't posted yet. Share an update above or log a workout, and it will show here." : undefined}
          renderPost={(post, reactions, { isLatestPostToday }) => (
            <FeedCard
              post={post}
              currentUserId={user.id}
              isTopBurner={isLatestPostToday && post.userId === topBurner?.userId}
              reactions={reactions}
            />
          )}
        />
      </div>
    </div>
  );
}
