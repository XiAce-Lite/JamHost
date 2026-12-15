import { parseClientPrincipal } from "../auth/principal";
import { HttpError } from "../domain/types";
import { JamService } from "../service/jam";
import type { Store } from "../store/types";
import { getStore } from "../store";

export interface ApiRequest {
  method: string;
  pathname: string;
  query: URLSearchParams;
  principalHeader: string | null;
  userAgent?: string | null;
  body: unknown;
}

export interface ApiResponse {
  status: number;
  body: unknown;
}

function normalizePath(pathname: string): string {
  let path = pathname.split("?")[0] || "/";
  if (path.startsWith("/api/")) path = path.slice(4);
  else if (path === "/api") path = "/";
  if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
  if (!path.startsWith("/")) path = `/${path}`;
  return path;
}

function dec(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

interface GeoHit {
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

export async function handleApi(request: ApiRequest, store?: Store): Promise<ApiResponse> {
  const service = new JamService(store ?? getStore());
  const method = request.method.toUpperCase();
  const path = normalizePath(request.pathname);
  const user = parseClientPrincipal(request.principalHeader);
  if (!user) return { status: 401, body: { error: "ログインが必要です", code: "unauthenticated" } };

  try {
    if (path === "/me" && method === "GET") return { status: 200, body: await service.getMe(user) };
    if (path === "/me" && method === "PUT") {
      const displayName =
        request.body && typeof request.body === "object" ? (request.body as { displayName?: unknown }).displayName : undefined;
      return { status: 200, body: await service.updateDisplayName(user, displayName) };
    }
    if (path === "/push/vapid-public-key" && method === "GET") {
      return { status: 200, body: service.getVapidPublicKey() };
    }
    if (path === "/push/subscriptions" && method === "GET") {
      return { status: 200, body: await service.listMyPushSubscriptions(user) };
    }
    if (path === "/push/subscriptions" && method === "POST") {
      return { status: 201, body: await service.savePushSubscription(user, request.body, request.userAgent ?? "") };
    }
    if (path === "/push/subscriptions" && method === "DELETE") {
      return { status: 200, body: await service.deletePushSubscription(user, request.body) };
    }
    if (path === "/geocode" && method === "GET") {
      const q = (request.query.get("q") || "").trim();
      if (!q || q.length > 200) {
        return { status: 400, body: { error: "検索する住所を入力してください", code: "validation" } };
      }
      const hit = await geocodeAddress(q);
      if (!hit) return { status: 404, body: { error: "住所の場所が見つかりませんでした", code: "not_found" } };
      return { status: 200, body: hit };
    }
    if (path === "/events" && method === "GET") {
      const includePast = request.query.get("includePast") === "true";
      return { status: 200, body: await service.listEvents(user, includePast) };
    }
    if (path === "/events" && method === "POST") {
      return { status: 201, body: await service.createEvent(user, request.body) };
    }

    let match = path.match(/^\/events\/([^/]+)$/);
    if (match) {
      const id = dec(match[1]);
      if (method === "GET") return { status: 200, body: await service.getEvent(user, id) };
      if (method === "PUT") return { status: 200, body: await service.updateEvent(user, id, request.body) };
      if (method === "DELETE") {
        await service.deleteEvent(user, id);
        return { status: 200, body: { ok: true } };
      }
    }

    match = path.match(/^\/events\/([^/]+)\/participants$/);
    if (match && method === "GET") {
      return { status: 200, body: await service.listParticipants(user, dec(match[1])) };
    }

    match = path.match(/^\/events\/([^/]+)\/participants\/([^/]+)$/);
    if (match) {
      const eventId = dec(match[1]);
      const userId = dec(match[2]);
      if (method === "PATCH") {
        const role = request.body && typeof request.body === "object" ? (request.body as { role?: unknown }).role : undefined;
        await service.setParticipantRole(user, eventId, userId, role);
        return { status: 200, body: { ok: true } };
      }
      if (method === "DELETE") {
        await service.removeParticipant(user, eventId, userId);
        return { status: 200, body: { ok: true } };
      }
    }

    match = path.match(/^\/events\/([^/]+)\/invites$/);
    if (match) {
      const eventId = dec(match[1]);
      if (method === "GET") return { status: 200, body: await service.listInvites(user, eventId) };
      if (method === "POST") return { status: 201, body: await service.createInvite(user, eventId, request.body ?? {}) };
    }

    match = path.match(/^\/events\/([^/]+)\/invites\/([^/]+)$/);
    if (match && method === "DELETE") {
      await service.revokeInvite(user, dec(match[1]), dec(match[2]));
      return { status: 200, body: { ok: true } };
    }

    match = path.match(/^\/invites\/([^/]+)$/);
    if (match && method === "GET") return { status: 200, body: await service.previewInvite(user, dec(match[1])) };

    match = path.match(/^\/invites\/([^/]+)\/accept$/);
    if (match && method === "POST") return { status: 200, body: await service.acceptInvite(user, dec(match[1])) };

    match = path.match(/^\/events\/([^/]+)\/songs$/);
    if (match) {
      const eventId = dec(match[1]);
      if (method === "GET") return { status: 200, body: await service.listSongs(user, eventId) };
      if (method === "POST") return { status: 201, body: await service.createSong(user, eventId, request.body) };
    }

    match = path.match(/^\/events\/([^/]+)\/song-minutes$/);
    if (match && method === "PUT") {
      return { status: 200, body: await service.setEstimatedSongMinutes(user, dec(match[1]), request.body) };
    }

    match = path.match(/^\/events\/([^/]+)\/confirmed-order$/);
    if (match && method === "PUT") {
      return { status: 200, body: await service.reorderConfirmed(user, dec(match[1]), request.body) };
    }

    match = path.match(/^\/events\/([^/]+)\/songs\/([^/]+)\/planned-start$/);
    if (match && method === "PUT") {
      return { status: 200, body: await service.setPlannedStart(user, dec(match[1]), dec(match[2]), request.body) };
    }

    match = path.match(/^\/events\/([^/]+)\/song-order$/);
    if (match && method === "PUT") {
      return { status: 200, body: await service.reorderSongs(user, dec(match[1]), request.body) };
    }

    match = path.match(/^\/events\/([^/]+)\/songs\/([^/]+)$/);
    if (match) {
      const eventId = dec(match[1]);
      const songId = dec(match[2]);
      if (method === "PUT") return { status: 200, body: await service.updateSong(user, eventId, songId, request.body) };
      if (method === "DELETE") {
        await service.deleteSong(user, eventId, songId);
        return { status: 200, body: { ok: true } };
      }
    }

    match = path.match(/^\/events\/([^/]+)\/songs\/([^/]+)\/join$/);
    if (match && method === "POST") {
      return { status: 200, body: await service.joinSong(user, dec(match[1]), dec(match[2]), request.body) };
    }

    match = path.match(/^\/events\/([^/]+)\/songs\/([^/]+)\/release$/);
    if (match && method === "POST") {
      return { status: 200, body: await service.releasePart(user, dec(match[1]), dec(match[2]), request.body) };
    }

    match = path.match(/^\/events\/([^/]+)\/songs\/([^/]+)\/handoff$/);
    if (match && method === "POST") {
      return { status: 200, body: await service.handoffPart(user, dec(match[1]), dec(match[2]), request.body) };
    }

    match = path.match(/^\/events\/([^/]+)\/board\/transfer-topic$/);
    if (match && method === "POST") {
      return { status: 200, body: await service.openTransferTopic(user, dec(match[1])) };
    }

    match = path.match(/^\/events\/([^/]+)\/board\/topics\/([^/]+)$/);
    if (match && method === "DELETE") {
      await service.deleteTopic(user, dec(match[1]), dec(match[2]));
      return { status: 200, body: { ok: true } };
    }

    match = path.match(/^\/events\/([^/]+)\/board\/topics$/);
    if (match) {
      const eventId = dec(match[1]);
      if (method === "GET") return { status: 200, body: await service.listBoard(user, eventId) };
      if (method === "POST") return { status: 201, body: await service.createTopic(user, eventId, request.body) };
    }

    match = path.match(/^\/events\/([^/]+)\/board\/topics\/([^/]+)\/messages$/);
    if (match) {
      const eventId = dec(match[1]);
      const topicId = dec(match[2]);
      if (method === "GET") return { status: 200, body: await service.listMessages(user, eventId, topicId) };
      if (method === "POST") return { status: 201, body: await service.postMessage(user, eventId, topicId, request.body) };
    }

    match = path.match(/^\/events\/([^/]+)\/board\/topics\/([^/]+)\/read$/);
    if (match && method === "POST") {
      return { status: 200, body: await service.markTopicRead(user, dec(match[1]), dec(match[2])) };
    }

    match = path.match(/^\/events\/([^/]+)\/songs\/([^/]+)\/transferable$/);
    if (match && method === "POST") {
      return { status: 200, body: await service.setPartTransferable(user, dec(match[1]), dec(match[2]), request.body) };
    }

    return { status: 404, body: { error: "見つかりません", code: "not_found" } };
  } catch (error) {
    if (error instanceof HttpError) {
      return { status: error.status, body: { error: error.message, code: error.code, ...error.extra } };
    }
    throw error;
  }
}
