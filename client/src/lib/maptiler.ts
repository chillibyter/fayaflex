export type MapStyle = "streets" | "satellite";

export const MAP_ATTRIBUTION =
  '<a href="https://www.maptiler.com/copyright/" target="_blank" rel="noopener noreferrer">&copy; MapTiler</a> ' +
  '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">&copy; OpenStreetMap contributors</a>';

export function mapTileUrl(style: MapStyle, key: string | undefined): string | null {
  const normalizedKey = key?.trim();
  if (!normalizedKey) return null;
  // Keep the existing style key for callers; use native dark outdoor terrain.
  const mapId = style === "satellite" ? "hybrid" : "outdoor-v4-dark";
  return `https://api.maptiler.com/maps/${mapId}/256/{z}/{x}/{y}.png?key=${encodeURIComponent(normalizedKey)}`;
}
