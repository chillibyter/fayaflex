import L from "leaflet";
import type { LatLng } from "@shared/polyline";
import { buildRouteTrack, sampleRouteTrack } from "../lib/route-animation-geometry";
import { createRoutePlayback } from "../lib/route-playback";

/** Receives ONLY the same privacy-filtered points used by renderRoute. */
export function addRouteArrow(map: L.Map, points: readonly LatLng[], enabled = true, onFirstTraversalComplete?: () => void) {
  const playback = createRoutePlayback(onFirstTraversalComplete);
  const complete = playback.complete;
  // Fixed zoom projection is independent of pan/zoom, and matches the polyline.
  const track = buildRouteTrack(points.map(point => map.project([point.lat, point.lng], 0)));
  const initial = sampleRouteTrack(track, 0);
  if (!initial) { complete(); return () => {}; }

  const marker = L.marker(map.unproject(L.point(initial.x, initial.y), 0), {
    interactive: false,
    keyboard: false,
    zIndexOffset: 100,
    icon: L.divIcon({
      className: "fayaflex-route-arrow",
      iconSize: [26, 26],
      iconAnchor: [13, 13],
      html: '<svg viewBox="0 0 26 26" aria-hidden="true"><path d="M23 13 4 3 8 13 4 23Z" fill="hsl(142, 85%, 45%)" stroke="#122326" stroke-width="5" stroke-linejoin="round"/><path d="M23 13 4 3 8 13 4 23Z" fill="hsl(142, 85%, 45%)" stroke="#e4f9ed" stroke-width="1.5" stroke-linejoin="round"/></svg>',
    }),
  }).addTo(map);
  const artwork = marker.getElement()?.querySelector("svg");
  const draw = (progress: number) => {
    const sample = sampleRouteTrack(track, progress);
    if (!sample) return;
    marker.setLatLng(map.unproject(L.point(sample.x, sample.y), 0));
    if (artwork) artwork.style.transform = `rotate(${sample.angle}deg)`;
  };
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let inViewport = typeof IntersectionObserver === "undefined";
  let disposed = false;
  let frame: number | null = null;
  const supportsAnimation = typeof requestAnimationFrame === "function";
  const canRun = () => supportsAnimation && enabled && !disposed && inViewport && !document.hidden &&
    !motion.matches && track.length > 0;
  const tick = (now: number) => {
    frame = null;
    if (!canRun()) { playback.pause(); return; }
    // Notify on the real first arrival, before wrapping into the next lap.
    draw(playback.frame(now));
    frame = requestAnimationFrame(tick);
  };
  const sync = () => {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    playback.pause(); // Resuming never jumps over the time spent hidden.
    if (motion.matches) draw(0.5);
    if (motion.matches || !enabled || !supportsAnimation || track.length === 0) complete();
    if (canRun()) frame = requestAnimationFrame(tick);
  };
  const observer = typeof IntersectionObserver === "undefined" ? null :
    new IntersectionObserver(entries => {
      inViewport = entries.some(entry => entry.isIntersecting);
      sync();
    }, { threshold: 0 });
  observer?.observe(map.getContainer());
  document.addEventListener("visibilitychange", sync);
  motion.addEventListener("change", sync);
  draw(motion.matches ? 0.5 : 0);
  sync();

  return () => {
    disposed = true;
    if (frame !== null) cancelAnimationFrame(frame);
    observer?.disconnect();
    document.removeEventListener("visibilitychange", sync);
    motion.removeEventListener("change", sync);
    marker.remove();
  };
}
