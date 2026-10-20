import { decodePolyline, encodePolyline, fuzzEndpoints, type LatLng, type RoutePrivacy } from "../../../shared/polyline";

/** Validate the encoded stream before the permissive shared decoder sees it.
 * Never fall back to raw endpoints when a privacy trim removes the route.
 */
export function visibleWorkoutRoute(polyline: string | null | undefined, privacy: RoutePrivacy = "fuzzed"): LatLng[] {
  if (!polyline || privacy === "hidden") return [];
  let components = 0;
  let groups = 0;
  for (const character of polyline) {
    const value = character.charCodeAt(0) - 63;
    if (value < 0 || value > 63 || ++groups > 6) return [];
    if (value < 32) {
      components++;
      groups = 0;
    }
  }
  if (groups || components % 2 || components < 4) return [];
  try {
    const raw = decodePolyline(polyline);
    if (encodePolyline(raw) !== polyline) return [];
    if (raw.some(({ lat, lng }) => !Number.isFinite(lat) || !Number.isFinite(lng) ||
      Math.abs(lat) > 90 || Math.abs(lng) > 180)) return [];
    const points = privacy === "fuzzed" ? fuzzEndpoints(raw, 200) : raw;
    return points.length >= 2 ? points : [];
  } catch {
    return [];
  }
}
