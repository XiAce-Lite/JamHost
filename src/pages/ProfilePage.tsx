import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, ApiError } from "../api";
import { useAuth } from "../auth";
import { ErrorText } from "../components/ui";
import type { Profile } from "../types";

export function ProfilePage() {
  const { profile, refresh } = useAuth();
  const [name, setName] = useState(profile?.displayName ?? "");
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (profile) setName(profile.displayName);
  }, [profile]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function save() {
    setSaving(true);
    setError("");
    setMessage("");
    try {
      await api<Profile>("/api/me", { method: "PUT", body: JSON.stringify({ displayName: name }) });
      await refresh();
      setMessage("表示名を保存しました。");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "保存できませんでした");
    } finally {
      setSaving(false);
    }
  }

  return (
    <main>
      <Link className="back" to="/">
        ← ホーム
      </Link>
      <h1>表示名</h1>
      <p className="lead">ログインIDとは別に、セッションで見える名前です。</p>
      <label>
        名前
        <input value={name} maxLength={40} onChange={(event) => setName(event.target.value)} />
      </label>
      <p className="hint">ログイン: {profile?.email || "メールアドレスなし"}</p>
      {profile?.id ? (
        <p className="hint">
          ユーザー ID: <code>{profile.id}</code>
          {profile.siteAdmin ? "（サイト管理者）" : ""}
        </p>
      ) : null}
      <p className="hint">
        サイト管理者にするときは、このユーザー ID を Azure の <code>SITE_ADMIN_USER_IDS</code> に設定します。
      </p>
      <ErrorText>{error}</ErrorText>
      {message ? <p className="ok">{message}</p> : null}
      <button type="button" className="btn btn-primary" disabled={saving || !name.trim()} onClick={() => void save()}>
        {saving ? "保存中…" : "保存する"}
      </button>
    </main>
  );
}
