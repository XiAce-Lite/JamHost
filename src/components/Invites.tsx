import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { api, ApiError } from "../api";
import { ErrorText, Sheet } from "./ui";
import type { Invite } from "../types";

function QrImage({ text, onReady }: { text: string; onReady?: (url: string) => void }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    let cancel = false;
    QRCode.toDataURL(text, { width: 280, margin: 1 })
      .then((url) => {
        if (!cancel) {
          setSrc(url);
          onReady?.(url);
        }
      })
      .catch(() => {
        if (!cancel) setSrc("");
      });
    return () => {
      cancel = true;
    };
  }, [text]);
  if (!src) return <p className="hint">QRコードを作っています…</p>;
  return <img className="qr" src={src} alt="招待用のQRコード" />;
}

export function InvitePanel({
  eventId,
  invites,
  isPast,
  canManage,
  onChange,
}: {
  eventId: string;
  invites: Invite[];
  isPast: boolean;
  canManage: boolean;
  onChange: () => Promise<void>;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState("");
  const [advanced, setAdvanced] = useState(false);
  const [days, setDays] = useState("");
  const [maxUses, setMaxUses] = useState("");
  const [email, setEmail] = useState("");
  const [revokeToken, setRevokeToken] = useState("");
  const [qrSrc, setQrSrc] = useState("");

  const active = invites.find((invite) => invite.active) ?? null;
  const link = active ? `${window.location.origin}/invite/${active.token}` : "";

  async function createInvite() {
    setBusy(true);
    setError("");
    const body: { expiresInDays?: number; maxUses?: number; email?: string } = {};
    if (days.trim()) {
      const value = Number(days);
      if (!Number.isInteger(value) || value < 1 || value > 60) {
        setError("有効期限は1〜60日で入力してください");
        setBusy(false);
        return;
      }
      body.expiresInDays = value;
    }
    if (maxUses.trim()) {
      const value = Number(maxUses);
      if (!Number.isInteger(value) || value < 1 || value > 30) {
        setError("回数の上限は1〜30です");
        setBusy(false);
        return;
      }
      body.maxUses = value;
    }
    if (email.trim()) body.email = email.trim();
    try {
      await api(`/api/events/${eventId}/invites`, { method: "POST", body: JSON.stringify(body) });
      setDays("");
      setMaxUses("");
      setEmail("");
      await onChange();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "招待リンクを作れませんでした");
    } finally {
      setBusy(false);
    }
  }

  async function copy(text: string, token: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(token);
    } catch {
      window.prompt("このリンクをコピーしてください", text);
    }
  }

  async function revoke() {
    setBusy(true);
    setError("");
    try {
      await api(`/api/events/${eventId}/invites/${revokeToken}`, { method: "DELETE" });
      setRevokeToken("");
      await onChange();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "無効にできませんでした");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <p className="lead">このQRコードかリンクを渡した人だけが参加できます。</p>
      <ErrorText>{error}</ErrorText>
      {isPast ? <p className="banner">終了したセッションの招待は使えません。</p> : null}
      {active ? (
        <div className="card invite-hero">
          <h2>参加者を招待しましょう</h2>
          <p className="hint">QRコードまたは招待リンクを共有して、参加者を募集します。</p>
          <QrImage text={link} onReady={setQrSrc} />
          <p className="field-label">招待URL</p>
          <p className="url-pill">{link}</p>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={!qrSrc}
            onClick={() => {
              const anchor = document.createElement("a");
              anchor.href = qrSrc;
              anchor.download = "jam-invite-qr.png";
              anchor.click();
            }}
          >
            QRコードを保存
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => void copy(link, active.token)}>
            {copied === active.token ? "コピーしました" : "リンクをコピー"}
          </button>
          <p className="hint">
            このリンクから {active.useCount} 人参加
            {active.expiresAt ? ` ・ 期限 ${new Date(active.expiresAt).toLocaleString("ja-JP")}` : ""}
            {active.maxUses ? ` ・ 上限 ${active.maxUses} 回` : ""}
            {active.emailRestriction ? ` ・ ${active.emailRestriction} 専用` : ""}
          </p>
          {canManage && !isPast ? (
            <button type="button" className="btn btn-danger" onClick={() => setRevokeToken(active.token)}>
              このリンクを無効にする
            </button>
          ) : null}
        </div>
      ) : (
        <p className="muted">有効な招待リンクはまだありません。</p>
      )}
      {canManage && !isPast ? (
        <>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setAdvanced((value) => !value)}>
            {advanced ? "詳しい設定を閉じる" : "詳しい設定（期限・回数・メール限定）"}
          </button>
          {advanced ? (
            <div className="card">
              <label>
                有効期限（日数、空欄なら期限なし）
                <input inputMode="numeric" value={days} onChange={(event) => setDays(event.target.value)} />
              </label>
              <label>
                参加できる人数の上限（空欄なら定員まで）
                <input inputMode="numeric" value={maxUses} onChange={(event) => setMaxUses(event.target.value)} />
              </label>
              <label>
                このメールアドレスだけ参加できる（空欄ならリンクを知っている人）
                <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} />
              </label>
            </div>
          ) : null}
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void createInvite()}>
            {busy ? "作成中…" : "招待リンクを作る"}
          </button>
        </>
      ) : null}
      {invites.filter((invite) => invite !== active).length > 0 ? (
        <>
          <h2>ほかのリンク</h2>
          {invites
            .filter((invite) => invite !== active)
            .map((invite) => {
              const href = `${window.location.origin}/invite/${invite.token}`;
              return (
                <div key={invite.token} className="card">
                  <p>{invite.active ? "有効" : "無効"} ・ {invite.useCount}人参加</p>
                  {invite.emailRestriction ? <p className="hint">{invite.emailRestriction} 専用</p> : null}
                  {invite.active ? (
                    <>
                      <p className="invite-link">{href}</p>
                      <button type="button" className="btn btn-secondary" onClick={() => void copy(href, invite.token)}>
                        {copied === invite.token ? "コピーしました" : "リンクをコピー"}
                      </button>
                      {canManage && !isPast ? (
                        <button type="button" className="btn btn-danger" onClick={() => setRevokeToken(invite.token)}>
                          無効にする
                        </button>
                      ) : null}
                    </>
                  ) : null}
                </div>
              );
            })}
        </>
      ) : null}
      {canManage && revokeToken ? (
        <Sheet title="招待リンクを無効にしますか？" onClose={() => setRevokeToken("")}>
          <p>無効にすると、そのリンクからは参加できなくなります。すでに参加している人はそのままです。</p>
          <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void revoke()}>
            無効にする
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => setRevokeToken("")}>
            やめる
          </button>
        </Sheet>
      ) : null}
    </section>
  );
}
