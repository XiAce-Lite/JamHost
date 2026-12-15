import { api, ApiError } from "./api";

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) output[i] = raw.charCodeAt(i);
  return output;
}

export type PushSupport =
  | { ok: true }
  | { ok: false; reason: "unsupported" | "ios-needs-pwa" | "unconfigured" | "denied" | "error"; message: string };

export function isIosDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  const ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  return ios;
}

export function isStandaloneDisplay(): boolean {
  if (typeof window === "undefined") return false;
  const media = window.matchMedia?.("(display-mode: standalone)")?.matches;
  const legacy = "standalone" in navigator && Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
  return Boolean(media || legacy);
}

export function diagnosePushSupport(): PushSupport {
  if (typeof window === "undefined" || !("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    if (isIosDevice() && !isStandaloneDisplay()) {
      return {
        ok: false,
        reason: "ios-needs-pwa",
        message: "iPhone / iPad で通知を受け取るには、共有メニューから「ホーム画面に追加」したアプリとして開いてください。",
      };
    }
    return { ok: false, reason: "unsupported", message: "このブラウザではプッシュ通知に対応していません。" };
  }
  if (isIosDevice() && !isStandaloneDisplay()) {
    return {
      ok: false,
      reason: "ios-needs-pwa",
      message: "iPhone / iPad で通知を受け取るには、共有メニューから「ホーム画面に追加」したアプリとして開いてください。",
    };
  }
  return { ok: true };
}

export async function ensureServiceWorker(): Promise<ServiceWorkerRegistration> {
  return navigator.serviceWorker.register("/sw.js", { scope: "/" });
}

export async function getCurrentPushSubscription(): Promise<PushSubscription | null> {
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager.getSubscription();
}

export async function enablePushNotifications(): Promise<void> {
  const support = diagnosePushSupport();
  if (!support.ok) throw new Error(support.message);
  await ensureServiceWorker();
  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    throw new Error(permission === "denied" ? "通知が拒否されています。ブラウザの設定から許可してください。" : "通知の許可が必要です。");
  }
  const { publicKey } = await api<{ publicKey: string }>("/api/push/vapid-public-key");
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey) as BufferSource,
    });
  }
  await api("/api/push/subscriptions", { method: "POST", body: JSON.stringify(sub.toJSON()) });
}

export async function disablePushNotifications(): Promise<void> {
  const reg = await navigator.serviceWorker.ready.catch(() => null);
  if (!reg) return;
  const sub = await reg.pushManager.getSubscription();
  if (!sub) return;
  try {
    await api("/api/push/subscriptions", { method: "DELETE", body: JSON.stringify({ endpoint: sub.endpoint }) });
  } catch (caught) {
    if (!(caught instanceof ApiError && caught.status === 404)) {
      /* サーバ側が無くても端末の購読は外す */
    }
  }
  await sub.unsubscribe();
}

export async function pushSubscriptionActive(): Promise<boolean> {
  try {
    if (!diagnosePushSupport().ok) return false;
    await ensureServiceWorker();
    const sub = await getCurrentPushSubscription();
    return Boolean(sub);
  } catch {
    return false;
  }
}
