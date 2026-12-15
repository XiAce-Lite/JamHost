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
      setMessage("この端末でプッシュ通知を受け取ります。");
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
      setMessage("この端末のプッシュ通知を解除しました。");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : "解除できませんでした");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="push-panel">
      <h2>プッシュ通知</h2>
      <p className="hint">
        掲示板で自分宛のメンション（個別の @表示名 と @ALL）があると、ブラウザから通知します。メールは使いません。PC とスマホそれぞれで許可が必要です。
      </p>
      <p className="hint">
        iPhone / iPad では、Safari の共有メニューから「ホーム画面に追加」したアプリとして開いたうえで、下のボタンから通知を許可してください。通常のタブ表示では通知できません。
      </p>
      {!support.ok ? <p className="banner">{support.message}</p> : null}
      {support.ok ? (
        <p className="hint">この端末: {active ? "受け取り中" : Notification.permission === "denied" ? "ブラウザで拒否されています" : "未設定"}</p>
      ) : null}
      {error ? <p className="error">{error}</p> : null}
      {message ? <p className="ok">{message}</p> : null}
      {support.ok ? (
        <div className="push-actions">
          {active ? (
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void disable()}>
              {busy ? "処理中…" : "この端末の通知を解除"}
            </button>
          ) : (
            <button type="button" className="btn btn-primary" disabled={busy || Notification.permission === "denied"} onClick={() => void enable()}>
              {busy ? "処理中…" : "この端末で通知を受け取る"}
            </button>
          )}
        </div>
      ) : null}
    </section>
  );
}
