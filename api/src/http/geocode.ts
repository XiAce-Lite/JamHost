import { HttpError } from "../domain/types";

export interface GeoHit {
  lat: number;
  lon: number;
  displayName: string;
}

async function geocodeWithGsi(query: string): Promise<GeoHit | null> {
  const url = new URL("https://msearch.gsi.go.jp/address-search/AddressSearch");
  url.searchParams.set("q", query);
  const response = await fetch(url, {
    signal: AbortSignal.timeout(8000),
    headers: { Accept: "application/json" },
  });
  if (!response.ok) return null;
  const payload = (await response.json()) as {
    geometry?: { coordinates?: [number, number] };
    properties?: { title?: string };
  }[];
  const hit = payload[0];
  const coords = hit?.geometry?.coordinates;
  if (!Array.isArray(coords) || coords.length < 2) return null;
  const lon = Number(coords[0]);
  const lat = Number(coords[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  return { lat, lon, displayName: hit.properties?.title || query };
}

async function geocodeWithNominatim(query: string): Promise<GeoHit | null> {
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("limit", "1");
  url.searchParams.set("q", query);
  const response = await fetch(url, {
    signal: AbortSignal.timeout(8000),
    headers: {
      Accept: "application/json",
      "Accept-Language": "ja",
      "User-Agent": "Jam-Host/0.1 (event venue geocoding)",
    },
  });
  if (!response.ok) throw new HttpError(502, "地図の検索に失敗しました。住所はそのまま保存できます。", "geocode");
  const payload = (await response.json()) as { lat?: string; lon?: string; display_name?: string }[];
  const hit = payload[0];
  if (!hit?.lat || !hit.lon) return null;
  const lat = Number(hit.lat);
  const lon = Number(hit.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  return { lat, lon, displayName: hit.display_name || query };
}

export async function geocodeAddress(query: string): Promise<GeoHit | null> {
  try {
    const gsiHit = await geocodeWithGsi(query);
    if (gsiHit) return gsiHit;
  } catch {
    // 国土地理院 API が失敗した場合は Nominatim にフォールバックする
  }
  return geocodeWithNominatim(query);
}
