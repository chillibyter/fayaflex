import type { Request, Response } from "express";
import { eq } from "drizzle-orm";
import { db } from "./db";
import { globalChallenges } from "../shared/schema";
import { APPLE_STORE, ANDROID_STORE } from "./appDownload";
import { shareVideoFor } from "../shared/decemberChallenge";

/** Public share links point at the production site so they work from the native apps too. */
export const SHARE_ORIGIN = "https://fayaflex.com";

export interface SharedChallenge {
  id: string;
  title: string;
  description: string;
  startDate: string;
  endDate: string;
  teamPrizeCents: number;
  individualPrizeCents: number;
  status: string;
}

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, ch =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]!));

const formatDate = (value: string) =>
  new Intl.DateTimeFormat("en-ZA", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(`${value}T12:00:00Z`));

const rand = (cents: number) => `R${(cents / 100).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;

/** Only published (or finished) challenges are shareable; drafts and cancelled ones stay private. */
export const isShareable = (status: string) => status === "published" || status === "finalized";

export function renderChallengeSharePage(c: SharedChallenge, origin = SHARE_ORIGIN) {
  const totalCents = c.teamPrizeCents + c.individualPrizeCents;
  const dates = `${formatDate(c.startDate)} – ${formatDate(c.endDate)}`;
  const prize = totalCents > 0 ? `${rand(totalCents)} in prizes` : "";
  const summary = [dates, prize].filter(Boolean).join(" · ");
  const title = escapeHtml(c.title);
  const description = escapeHtml(`${summary}. Join me on FayaFlex – move together, compete as a team and win.`);
  const url = `${origin}/share/challenge/${encodeURIComponent(c.id)}`;
  const appPath = `/global-challenges/${encodeURIComponent(c.id)}`;
  const media = shareVideoFor(c);
  const image = `${origin}${media ? media.image : "/challenge-share.jpg"}`;
  const [imageWidth, imageHeight] = media ? [1200, 630] : [1080, 500];
  const videoTags = media ? `
<meta property="og:video" content="${origin}${media.video}">
<meta property="og:video:secure_url" content="${origin}${media.video}">
<meta property="og:video:type" content="video/mp4">
<meta property="og:video:width" content="576">
<meta property="og:video:height" content="1024">` : "";
  const hero = media
    ? `<video src="${media.video}" poster="${media.poster}" controls playsinline autoplay muted loop preload="metadata" aria-label="${title} promo video"></video>`
    : `<img src="/challenge-share.jpg" alt="Runners training together">`;
  const finished = c.status === "finalized";
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · FayaFlex</title>
<meta name="description" content="${description}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="FayaFlex">
<meta property="og:url" content="${url}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:image" content="${image}">
<meta property="og:image:width" content="${imageWidth}">
<meta property="og:image:height" content="${imageHeight}">${videoTags}
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${title}">
<meta name="twitter:description" content="${description}">
<meta name="twitter:image" content="${image}">
<link rel="canonical" href="${url}">
<style>
body{font-family:system-ui,sans-serif;margin:0;background:#f5faf6;color:#16382a}
main{max-width:32rem;margin:0 auto;padding:20px}
img,video{width:100%;border-radius:16px;display:block;background:#0d2a1d}
video{max-height:70vh;object-fit:contain}
h1{font-size:1.75rem;margin:20px 0 6px}
.meta{font-weight:600;color:#176e3c;margin:0 0 12px}
.desc{white-space:pre-line;line-height:1.5}
a.btn{display:block;text-align:center;padding:16px;margin:12px 0;background:#176e3c;color:#fff;border-radius:12px;font-weight:600;text-decoration:none}
a.btn.alt{background:#fff;color:#176e3c;border:2px solid #176e3c}
a:focus-visible{outline:3px solid #16382a;outline-offset:4px}
small{color:#4b6457}
</style></head><body><main>
${hero}
<h1>${title}</h1>
<p class="meta">${escapeHtml(summary)}</p>
${c.description ? `<p class="desc">${escapeHtml(c.description)}</p>` : ""}
<a class="btn" href="${appPath}" data-umami-event="challenge_page_cta_clicked" data-umami-event-target="${finished ? "results" : "join"}">${finished ? "See the results on FayaFlex" : "Join the challenge on FayaFlex"}</a>
<a class="btn alt" href="/download" data-umami-event="challenge_page_cta_clicked" data-umami-event-target="download">Download the FayaFlex app</a>
<small>Or choose your store: <a href="${APPLE_STORE}" data-umami-event="challenge_page_cta_clicked" data-umami-event-target="app_store">iPhone</a> · <a href="${ANDROID_STORE}" data-umami-event="challenge_page_cta_clicked" data-umami-event-target="google_play">Android</a></small><br><br>
<small>New to FayaFlex? Download the app, create a free account, then open this challenge to enter.</small>
</main></body></html>`;
}

const notFound = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Challenge not available · FayaFlex</title></head>
<body style="font-family:system-ui,sans-serif;text-align:center;padding:48px 20px;color:#16382a"><h1>This challenge isn't available</h1><p>It may have been cancelled or isn't public yet.</p><p><a href="/download">Get FayaFlex</a></p></body></html>`;

export async function challengeSharePage(req: Request, res: Response) {
  try {
    const [row] = await db.select().from(globalChallenges).where(eq(globalChallenges.id, String(req.params.id)));
    res.set("Cache-Control", "public, max-age=300");
    if (!row || !isShareable(row.status)) return res.status(404).type("html").send(notFound);
    return res.type("html").send(renderChallengeSharePage(row));
  } catch (error) {
    console.error("[challengeShare] failed:", error);
    return res.status(500).type("html").send(notFound);
  }
}
