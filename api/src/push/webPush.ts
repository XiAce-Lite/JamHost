import { createHash } from "crypto";
import * as webpush from "web-push";
import type { Store } from "../store/types";

export function hashEndpoint(endpoint: string): string {
  return createHash("sha256").update(endpoint).digest("hex");
}

export function getVapidConfig(): { publicKey: string; privateKey: string; subject: string } | null {
  const publicKey = (process.env.VAPID_PUBLIC_KEY || "").trim();
  const privateKey = (process.env.VAPID_PRIVATE_KEY || "").trim();
  const subject = (process.env.VAPID_SUBJECT || "").trim() || "mailto:admin@example.com";
  if (!publicKey || !privateKey) return null;
  return { publicKey, privateKey, subject };
}

export function parsePushSubscriptionBody(body: unknown): { endpoint: string; p256dh: string; auth: string } {
  if (!body || typeof body !== "object") throw new Error("validation");
  const raw = body as Record<string, unknown>;
  const endpoint = typeof raw.endpoint === "string" ? raw.endpoint.trim() : "";
  const keys = raw.keys && typeof raw.keys === "object" ? (raw.keys as Record<string, unknown>) : {};
  const p256dh = typeof keys.p256dh === "string" ? keys.p256dh.trim() : "";
  const auth = typeof keys.auth === "string" ? keys.auth.trim() : "";
  if (!endpoint || !endpoint.startsWith("https://") || endpoint.length > 2048) throw new Error("validation");
  if (!p256dh || p256dh.length > 200 || !auth || auth.length > 200) throw new Error("validation");
  return { endpoint, p256dh, auth };
}

export async function sendMentionPushes(
  store: Store,
  opts: {
    userIds: string[];
    title: string;
    body: string;
    url: string;
  },
): Promise<void> {
  const vapid = getVapidConfig();
  if (!vapid || opts.userIds.length === 0) return;
  webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
  const payload = JSON.stringify({
    title: opts.title,
    body: opts.body,
    url: opts.url,
  });

  for (const userId of opts.userIds) {
    const subs = await store.listPushSubscriptions(userId);
    for (const sub of subs) {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          payload,
          { TTL: 60 * 60 },
        );
      } catch (error) {
        const status = (error as { statusCode?: number })?.statusCode;
        if (status === 404 || status === 410) {
          await store.deletePushSubscription(sub.userId, sub.endpointHash);
        }
      }
    }
  }
}
