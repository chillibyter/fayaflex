import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "./RouteMap.css";
import { Layers, Share2, X, Maximize2, RotateCcw } from "lucide-react";
import { type LatLng, type RoutePrivacy } from "@shared/polyline";
import { visibleWorkoutRoute } from "@/lib/visible-workout-route";
import { mapTileUrl, MAP_ATTRIBUTION, type MapStyle as Style } from "@/lib/maptiler";
import { addRouteArrow } from "./route-arrow";

interface RouteMapProps {
  polyline: string;
  privacy?: RoutePrivacy;
  /** Retained for caller compatibility; routes use FayaFlex's brand green. */
  accent: string;
  /** Optional distance for the fullscreen header (e.g. "5.30 KM"). */
  distance?: string;
  /** Optional workout title for the fullscreen header (e.g. "Outdoor Run"). */
  title?: string;
  className?: string;
  /** Fill the enclosing workout card, with explicit map/replay controls. */
  background?: boolean;
  onFirstTraversalComplete?: () => void;
  onReplay?: () => void;
}

// Bright primary from the existing dark theme: readable on terrain and imagery.
const ROUTE_GREEN = "hsl(142, 85%, 45%)";

function renderRoute(
  map: L.Map,
  points: LatLng[],
  fitOnFirstRender: boolean,
  animationActive = true,
  onFirstTraversalComplete?: () => void,
) {
  const latlngs = points.map((p) => [p.lat, p.lng] as [number, number]);

  // A crisp dark casing keeps the bold green route distinct from roads/trails.
  const halo = L.polyline(latlngs, {
    color: "#122326",
    opacity: 0.95,
    weight: 10,
    lineCap: "round",
    lineJoin: "round",
    interactive: false,
  }).addTo(map);

  const line = L.polyline(latlngs, {
    color: ROUTE_GREEN,
    weight: 6,
    opacity: 1,
    lineCap: "round",
    lineJoin: "round",
    interactive: false,
  }).addTo(map);

  const startIcon = L.divIcon({
    className: "wpc-route-pin",
    html: `<span style="display:block;width:14px;height:14px;border-radius:9999px;background:#22c55e;border:2px solid #ffffff;box-shadow:0 0 0 1px rgba(0,0,0,0.35),0 2px 4px rgba(0,0,0,0.4)"></span>`,
    iconSize: [14, 14],
    iconAnchor: [7, 7],
  });
  const endIcon = L.divIcon({
    className: "wpc-route-pin",
    html: `<span style="display:block;width:14px;height:14px;border-radius:9999px;background:#ef4444;border:2px solid #ffffff;box-shadow:0 0 0 1px rgba(0,0,0,0.35),0 2px 4px rgba(0,0,0,0.4)"></span>`,
    iconSize: [14, 14],
    iconAnchor: [7, 7],
  });
  const startMarker = L.marker(latlngs[0], { icon: startIcon, interactive: false }).addTo(map);
  const endMarker = L.marker(latlngs[latlngs.length - 1], { icon: endIcon, interactive: false }).addTo(map);

  if (fitOnFirstRender) {
    map.fitBounds(line.getBounds(), { padding: [24, 24] });
  }

  let cleanupArrow = () => {};
  try {
    cleanupArrow = addRouteArrow(map, points, animationActive, onFirstTraversalComplete);
  } catch {
    // Static route is still useful if an embedded webview cannot animate.
    onFirstTraversalComplete?.();
  }
  return () => {
    cleanupArrow();
    halo.remove();
    line.remove();
    startMarker.remove();
    endMarker.remove();
  };
}

// Shared map renderer — used by both the inline preview and the fullscreen
// modal. `interactive=false` locks panning/zoom for the preview thumbnail.
function LeafletMap({
  points,
  style,
  interactive,
  heightClass,
  animationActive = true,
  onFirstTraversalComplete,
  replay = 0,
  background = false,
}: {
  points: LatLng[];
  style: Style;
  interactive: boolean;
  heightClass: string;
  animationActive?: boolean;
  onFirstTraversalComplete?: () => void;
  replay?: number;
  background?: boolean;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const cleanupRouteRef = useRef<(() => void) | null>(null);
  const [tileState, setTileState] = useState<"loading" | "ready" | "error" | "unconfigured">("loading");
  const [retry, setRetry] = useState(0);
  const completeRef = useRef(onFirstTraversalComplete);
  completeRef.current = onFirstTraversalComplete;

  // Init map once.
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    let map: L.Map;
    try {
      map = L.map(containerRef.current, {
      zoomControl: false,
      attributionControl: true,
      minZoom: 1,
      maxZoom: 19,
      dragging: interactive,
      scrollWheelZoom: interactive,
      doubleClickZoom: interactive,
      touchZoom: interactive,
      boxZoom: interactive,
      keyboard: interactive,
      });
    } catch {
      setTileState("error");
      completeRef.current?.();
      return;
    }
    // Leaflet's library credit is optional; retain the map providers' attribution.
    map.attributionControl.setPrefix(false);
    mapRef.current = map;
    map.fitBounds(L.latLngBounds(points.map(p => [p.lat, p.lng] as [number, number])), { padding: [32, 32] });

    // Invalidate after mount so the size is correct (especially inside flex).
    const t = setTimeout(() => map.invalidateSize(), 50);
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => map.invalidateSize());
    resize?.observe(containerRef.current);

    return () => {
      clearTimeout(t);
      resize?.disconnect();
      cleanupRouteRef.current?.();
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A single layer per style. Never fall back to unlicensed anonymous tiles.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const url = mapTileUrl(style, import.meta.env.VITE_MAPTILER_API_KEY);
    if (!url) {
      setTileState("unconfigured");
      return;
    }
    let failed = false;
    let timer: ReturnType<typeof setTimeout>;
    const layer = L.tileLayer(url, {
      attribution: MAP_ATTRIBUTION,
      tileSize: 256,
      minZoom: 1,
      maxZoom: 19,
      crossOrigin: true,
      // Retina subdivision multiplies requests on every feed preview.
      detectRetina: false,
    });
    const startLoading = () => {
      failed = false;
      setTileState("loading");
      clearTimeout(timer);
      timer = setTimeout(() => setTileState("error"), 15000);
    };
    layer.on("loading", startLoading);
    layer.on("tileerror", () => {
      failed = true;
      setTileState("error");
    });
    layer.on("load", () => {
      clearTimeout(timer);
      setTileState(failed ? "error" : "ready");
    });
    startLoading();
    layer.addTo(map);
    return () => {
      clearTimeout(timer);
      layer.off();
      layer.remove();
    };
  }, [style, retry]);

  // Animation starts only after tiles settle; failures never hide workout data.
  const tilesLoading = tileState === "loading";
  useEffect(() => {
    const map = mapRef.current;
    if (!map || tilesLoading) return;
    cleanupRouteRef.current?.();
    cleanupRouteRef.current = renderRoute(map, points, false, animationActive,
      () => completeRef.current?.());
    return () => { cleanupRouteRef.current?.(); cleanupRouteRef.current = null; };
  }, [points, animationActive, replay, tilesLoading]);

  useEffect(() => {
    if (tileState === "error" || tileState === "unconfigured") completeRef.current?.();
  }, [tileState, replay]);

  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const settle = () => { if (motion.matches) completeRef.current?.(); };
    settle();
    motion.addEventListener("change", settle);
    return () => motion.removeEventListener("change", settle);
  }, [replay]);

  return (
    <div className={`relative w-full ${heightClass}`} data-map-state={tileState}>
      <div ref={containerRef} className="fayaflex-route-map h-full w-full" data-testid="route-leaflet" />
      {tileState !== "ready" && (
        <div className={background
          ? "absolute top-[106px] left-3 right-3 z-[450] rounded-md bg-[#112724]/90 px-3 py-2 text-center text-[11px] text-[#d6e9e0]"
          : "absolute inset-x-0 top-0 bottom-[22px] z-[450] flex items-center justify-center bg-background/85 px-4 text-center text-xs text-foreground"}>
          <div role="status">
            {tileState === "loading" ? "Loading map…" :
              tileState === "unconfigured" ? "Route maps are not configured yet." :
                "Map could not load. Please check your connection and try again."}
            {tileState === "error" && (
              <button type="button" className="ml-2 underline font-semibold"
                onClick={(event) => { event.stopPropagation(); setRetry(value => value + 1); }}>
                Retry map
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function RouteMap({
  polyline,
  privacy = "fuzzed",
  distance,
  title,
  className,
  background = false,
  onFirstTraversalComplete,
  onReplay,
}: RouteMapProps) {
  const points = useMemo(() => visibleWorkoutRoute(polyline, privacy), [polyline, privacy]);

  const [open, setOpen] = useState(false);
  const [style, setStyle] = useState<Style>("streets");
  const [replay, setReplay] = useState(0);

  // Lock body scroll while the fullscreen map is open.
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  // Close on Escape.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  // Lazy-mount the inline map: don't spin up a full Leaflet instance + tile
  // requests for every WorkoutPostCard in the feed. Wait until the preview is
  // close to (or inside) the viewport. Cards far down the feed render a
  // lightweight placeholder until the user scrolls near them.
  const previewRef = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (visible) return;
    const el = previewRef.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setVisible(true);
            io.disconnect();
            break;
          }
        }
      },
      { rootMargin: "200px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [visible, privacy, points.length]);

  if (privacy === "hidden" || points.length < 2) return null;

  const headerTitle = [distance, title].filter(Boolean).join(" ").trim() || "Workout route";

  // Inline preview uses a div with role="button" rather than a real <button>
  // because Leaflet's tile container hosts interactive descendants (attribution
  // links etc.), which would be invalid nested inside a <button>.
  const handlePreviewKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      setOpen(true);
    }
  };

  return (
    <>
      <div
        ref={previewRef}
        role={background ? undefined : "button"}
        tabIndex={background ? undefined : 0}
        onClick={background ? undefined : (event) => {
          if ((event.target as HTMLElement).closest("a, button")) return;
          setOpen(true);
        }}
        onKeyDown={background ? undefined : (event) => {
          if (event.target === event.currentTarget) handlePreviewKey(event);
        }}
        className={`relative block w-full overflow-hidden ${background ? "wpc-route-background" : "rounded-lg border bg-white/60 dark:bg-white/5 hover-elevate active-elevate-2 cursor-pointer"} ${className || ""}`}
        style={{ borderColor: "var(--wpc-border)" }}
        data-testid="workout-route-map"
        aria-label={background ? undefined : `Open full route map. ${headerTitle}`}
      >
        {visible ? (
          <LeafletMap
            points={points}
            style="streets"
            interactive={false}
            heightClass={background ? "h-full" : "h-32"}
            animationActive={!open}
            replay={replay}
            background={background}
            onFirstTraversalComplete={onFirstTraversalComplete}
          />
        ) : (
          <div className={`${background ? "h-full" : "h-32"} w-full bg-gradient-to-br from-muted/40 to-muted/10`} aria-hidden />
        )}
        {background && (
          <div className="wpc-route-controls">
            {privacy === "fuzzed" && <span className="mr-auto" data-testid="badge-route-privacy">Privacy on</span>}
            <button type="button" onClick={() => { onReplay?.(); setReplay(value => value + 1); }}
              data-testid="button-route-replay" aria-label="Replay route">
              <RotateCcw className="h-3 w-3" aria-hidden="true" /> Replay
            </button>
            <button type="button" onClick={() => setOpen(true)} data-testid="button-route-open">
              <Maximize2 className="h-3 w-3" aria-hidden="true" /> Open map
            </button>
          </div>
        )}
        {!background && privacy === "fuzzed" && (
          <span
            className="absolute top-1 right-1.5 text-[9px] font-medium uppercase tracking-wider text-foreground bg-background/80 backdrop-blur-sm rounded px-1 z-[400]"
            data-testid="badge-route-privacy"
          >
            Privacy on
          </span>
        )}
      </div>

      {open &&
        createPortal(
          <div
            className="fixed inset-0 z-[1000] bg-black"
            role="dialog"
            aria-modal="true"
            aria-label={headerTitle}
            data-testid="route-fullscreen"
          >
            <div className="absolute inset-0">
              <LeafletMap
                points={points}
                style={style}
                interactive={true}
                heightClass="h-full"
              />
            </div>

            {/* Top header — close · title · share */}
            <div className="absolute top-0 left-0 right-0 z-[1100] flex items-center gap-3 px-4 pt-[max(env(safe-area-inset-top),12px)] pb-3 bg-gradient-to-b from-black/70 to-transparent text-white">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="h-9 w-9 rounded-full bg-black/55 backdrop-blur-md flex items-center justify-center hover-elevate active-elevate-2"
                aria-label="Close map"
                data-testid="button-route-close"
              >
                <X className="h-5 w-5" />
              </button>
              <div className="flex-1 text-center text-[15px] font-semibold tracking-tight truncate">
                {headerTitle}
              </div>
              <button
                type="button"
                onClick={async () => {
                  try {
                    if (navigator.share) {
                      await navigator.share({ title: headerTitle, text: `Check out my route: ${headerTitle}` });
                    }
                  } catch {
                    /* user cancelled */
                  }
                }}
                className="h-9 w-9 rounded-full bg-black/55 backdrop-blur-md flex items-center justify-center hover-elevate active-elevate-2"
                aria-label="Share route"
                data-testid="button-route-share"
              >
                <Share2 className="h-4 w-4" />
              </button>
            </div>

            {/* Map style toggle (right side) */}
            <button
              type="button"
              onClick={() => setStyle((s) => (s === "streets" ? "satellite" : "streets"))}
              className="absolute right-4 top-[calc(max(env(safe-area-inset-top),12px)+56px)] z-[1100] h-10 w-10 rounded-full bg-black/55 backdrop-blur-md text-white flex items-center justify-center hover-elevate active-elevate-2"
              aria-label={style === "streets" ? "Switch to satellite view" : "Switch to outdoor view"}
              data-testid="button-route-style"
            >
              <Layers className="h-5 w-5" />
            </button>
          </div>,
          document.body,
        )}
    </>
  );
}
