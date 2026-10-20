export interface RoutePoint {
  x: number;
  y: number;
}

export interface RouteTrack {
  points: RoutePoint[];
  cumulative: number[];
  length: number;
}

/** Projected coordinates keep interpolation on Leaflet's rendered segments. */
export function buildRouteTrack(points: readonly RoutePoint[]): RouteTrack {
  const distinct: RoutePoint[] = [];
  const cumulative: number[] = [];
  let length = 0;
  for (const point of points) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
    const previous = distinct[distinct.length - 1];
    const distance = previous ? Math.hypot(point.x - previous.x, point.y - previous.y) : 0;
    if (previous && distance === 0) continue;
    length += distance;
    distinct.push({ x: point.x, y: point.y });
    cumulative.push(length);
  }
  return { points: distinct, cumulative, length };
}

/** Binary search makes a frame O(log n), even for long GPS recordings. */
export function sampleRouteTrack(track: RouteTrack, progress: number) {
  if (track.points.length === 0) return null;
  if (track.points.length === 1) return { ...track.points[0], angle: 0 };
  const distance = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0)) * track.length;
  let low = 1;
  let high = track.points.length - 1;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (track.cumulative[mid] <= distance) low = mid + 1;
    else high = mid;
  }
  const start = track.points[low - 1];
  const end = track.points[low];
  const fraction = (distance - track.cumulative[low - 1]) /
    (track.cumulative[low] - track.cumulative[low - 1]);
  return {
    x: start.x + (end.x - start.x) * fraction,
    y: start.y + (end.y - start.y) * fraction,
    angle: Math.atan2(end.y - start.y, end.x - start.x) * 180 / Math.PI,
  };
}
