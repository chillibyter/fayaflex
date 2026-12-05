import { buildRouteTrack, sampleRouteTrack, type RoutePoint } from "./route-animation-geometry";

export interface ArrowPose { x: number; y: number; angle: number }
export interface Rect { x: number; y: number; width: number; height: number }

export const GIF_TRAVEL_FRAMES = 40;
const FRAME_MS = 100;
const FIRST_FRAME_MS = 400;
const FINAL_HOLD_MS = 2000;
// How much of the arrow shows through the stats panel when it passes beneath.
const UNDER_PANEL_ALPHA = 0.6;
const ARROW_SIZE = 26; // CSS px, matches the live map arrow
const ARROW_PATH = "M23 13 4 3 8 13 4 23Z";

/** Evenly spaced arrow positions from route start to finish. */
export function routeArrowPoses(points: readonly RoutePoint[], frames: number): ArrowPose[] {
  const track = buildRouteTrack(points);
  if (track.points.length < 2 || frames < 1) return [];
  return Array.from({ length: frames }, (_, i) =>
    sampleRouteTrack(track, frames === 1 ? 1 : i / (frames - 1))!);
}

/**
 * Read the privacy-filtered route exactly as Leaflet drew it, in CSS px
 * relative to `root`. The last overlay path is the green line (above its halo).
 */
export function readRenderedRoute(root: HTMLElement, samples = 240): RoutePoint[] {
  const paths = root.querySelectorAll<SVGPathElement>(".leaflet-overlay-pane path");
  const line = paths[paths.length - 1];
  if (!line || typeof line.getTotalLength !== "function") return [];
  const total = line.getTotalLength();
  const ctm = line.getScreenCTM();
  if (!total || !ctm) return [];
  const origin = root.getBoundingClientRect();
  const points: RoutePoint[] = [];
  for (let i = 0; i < samples; i++) {
    const p = line.getPointAtLength((total * i) / (samples - 1));
    const s = new DOMPoint(p.x, p.y).matrixTransform(ctm);
    points.push({ x: s.x - origin.left, y: s.y - origin.top });
  }
  return points;
}

/** Map area below the card headers, so the arrow never covers header text. */
export function routeClipRect(root: HTMLElement): Rect | null {
  const map = root.querySelector<HTMLElement>(".leaflet-container");
  if (!map) return null;
  const origin = root.getBoundingClientRect();
  const m = map.getBoundingClientRect();
  let top = m.top;
  root.querySelectorAll<HTMLElement>(".wpc-feed-header, .wpc-header").forEach(el => {
    const r = el.getBoundingClientRect();
    if (r.height > 0 && r.top <= top + 1) top = Math.max(top, r.bottom);
  });
  const height = m.bottom - top;
  if (height <= 0) return null;
  return { x: m.left - origin.left, y: top - origin.top, width: m.width, height };
}

function drawArrow(ctx: CanvasRenderingContext2D, pose: ArrowPose, scale: number) {
  const path = new Path2D(ARROW_PATH);
  ctx.save();
  ctx.translate(pose.x * scale, pose.y * scale);
  ctx.rotate((pose.angle * Math.PI) / 180);
  ctx.scale(scale, scale);
  ctx.translate(-ARROW_SIZE / 2, -ARROW_SIZE / 2);
  ctx.lineJoin = "round";
  ctx.fillStyle = "hsl(142, 85%, 45%)";
  ctx.strokeStyle = "#122326";
  ctx.lineWidth = 5;
  ctx.stroke(path);
  ctx.fill(path);
  ctx.strokeStyle = "#e4f9ed";
  ctx.lineWidth = 1.5;
  ctx.stroke(path);
  ctx.fill(path);
  ctx.restore();
}

function arrowBox(pose: ArrowPose, scale: number, width: number, height: number) {
  const half = Math.ceil(ARROW_SIZE * 0.75 * scale);
  const x0 = Math.max(0, Math.floor(pose.x * scale) - half);
  const y0 = Math.max(0, Math.floor(pose.y * scale) - half);
  const x1 = Math.min(width, Math.ceil(pose.x * scale) + half);
  const y1 = Math.min(height, Math.ceil(pose.y * scale) + half);
  return { x0, y0, x1, y1 };
}

/**
 * Encode a looping GIF: the arrow travels the route while the full card,
 * stats included, stays on screen. Where the arrow passes under the stats
 * panel it is drawn faintly, so it never covers the numbers. The finish
 * frame holds before the loop restarts. Only the arrow's area changes
 * between frames, which keeps files small.
 */
export async function encodeRouteGif(opts: {
  card: HTMLCanvasElement;
  poses: ArrowPose[];
  scale: number;
  clip: Rect;
  /** Stats panel area; the arrow goes beneath it. */
  panel?: Rect | null;
}): Promise<Blob> {
  const { quantize, applyPalette, GIFEncoder } = await import("gifenc");
  const { card: travel, poses, scale, clip, panel } = opts;
  const width = travel.width;
  const height = travel.height;
  const baseCtx = travel.getContext("2d", { willReadFrequently: true })!;
  const baseData = baseCtx.getImageData(0, 0, width, height).data;
  const palette = quantize(baseData, 255);
  // Reserved transparent slot duplicates colour 0, so no real pixel maps to it.
  const transparentIndex = palette.length;
  palette.push([...palette[0]]);
  const baseIndex = applyPalette(baseData, palette);

  const work = document.createElement("canvas");
  work.width = width;
  work.height = height;
  const ctx = work.getContext("2d", { willReadFrequently: true })!;
  const gif = GIFEncoder();
  let previous: ReturnType<typeof arrowBox> | null = null;

  for (let i = 0; i < poses.length; i++) {
    const box = arrowBox(poses[i], scale, width, height);
    // Redraw the union of the old and new arrow areas.
    const x0 = previous ? Math.min(previous.x0, box.x0) : box.x0;
    const y0 = previous ? Math.min(previous.y0, box.y0) : box.y0;
    const x1 = previous ? Math.max(previous.x1, box.x1) : box.x1;
    const y1 = previous ? Math.max(previous.y1, box.y1) : box.y1;
    previous = box;
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(travel, 0, 0);
    const rect = (r: Rect) => [r.x * scale, r.y * scale, r.width * scale, r.height * scale] as const;
    // Full arrow on the open map, outside the stats panel.
    ctx.save();
    ctx.beginPath();
    ctx.rect(...rect(clip));
    if (panel) ctx.rect(...rect(panel));
    ctx.clip("evenodd");
    drawArrow(ctx, poses[i], scale);
    ctx.restore();
    if (panel) {
      // Faint arrow beneath the panel, like the live card's see-through glass.
      ctx.save();
      ctx.beginPath();
      ctx.rect(...rect(clip));
      ctx.clip();
      ctx.beginPath();
      ctx.rect(...rect(panel));
      ctx.clip();
      ctx.globalAlpha = UNDER_PANEL_ALPHA;
      drawArrow(ctx, poses[i], scale);
      ctx.restore();
    }

    const frame = i === 0 ? baseIndex.slice() : new Uint8Array(width * height).fill(transparentIndex);
    const rw = x1 - x0;
    const rh = y1 - y0;
    if (rw > 0 && rh > 0) {
      const region = applyPalette(ctx.getImageData(x0, y0, rw, rh).data, palette);
      for (let row = 0; row < rh; row++) {
        frame.set(region.subarray(row * rw, (row + 1) * rw), (y0 + row) * width + x0);
      }
    }
    gif.writeFrame(frame, width, height, {
      palette,
      delay: i === 0 ? FIRST_FRAME_MS : i === poses.length - 1 ? FINAL_HOLD_MS : FRAME_MS,
      repeat: 0,
      transparent: i > 0,
      transparentIndex,
      dispose: 1,
    });
    // Keep the page responsive while encoding.
    if (i % 8 === 7) await new Promise(resolve => setTimeout(resolve, 0));
  }

  gif.finish();
  return new Blob([gif.bytes()], { type: "image/gif" });
}
