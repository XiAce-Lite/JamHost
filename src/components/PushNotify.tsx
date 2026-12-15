import { useCallback, useEffect, useState } from "react";
import { ApiError } from "../api";
import {
  diagnosePushSupport,
  disablePushNotifications,
  enablePushNotifications,
  ensureServiceWorker,
  pushSubscriptionActive,
} from "../push";

export function PushNotifyPanel() {
  const support = diagnosePushSupport();
  const [active, setActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    if (!support.ok) {
      setActive(false);
      return;
    }
    try {
      await ensureServiceWorker();
      setActive(await pushSubscriptionActive());
    } catch {
      setActive(false);
    }
  }, [support.ok]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function enable() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await enablePushNotifications();
      setActive(true);
      setMessage("この端末で受け取ります。");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : "有効にできませんでした");
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await disablePushNotifications();
      setActive(false);
      setMessage("この端末の通知を解除しました。");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : "解除できませんでした");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="push-panel">
      <h2>プッシュ通知</h2>
      <p className="hint">掲示板のメンション（@表示名 / @ALL）を、この端末に届けます。</p>
      {!support.ok ? <p className="banner">{support.message}</p> : null}
      {support.ok ? (
        <p className="hint">状態: {active ? "受け取り中" : Notification.permission === "denied" ? "拒否されています" : "オフ"}</p>
      ) : null}
      {error ? <p className="error">{error}</p> : null}
      {message ? <p className="ok">{message}</p> : null}
      {support.ok ? (
        <div className="push-actions">
          {active ? (
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void disable()}>
              {busy ? "処理中…" : "解除"}
            </button>
          ) : (
            <button type="button" className="btn btn-primary" disabled={busy || Notification.permission === "denied"} onClick={() => void enable()}>
              {busy ? "処理中…" : "この端末で受け取る"}
            </button>
          )}
        </div>
      ) : null}
    </section>
  );
}
