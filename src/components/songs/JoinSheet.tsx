import { useState } from "react";
import { api, ApiError } from "../../api";
import { useAuth } from "../../auth";
import { partDisplayLabel, partKey, STANDARD_PARTS } from "../../format";
import { ErrorText, Sheet } from "../ui";
import type { PartId, Song } from "../../types";

export function JoinSheet({
  song,
  myId,
  focus,
  onClose,
  onSubmit,
  onConsult,
}: {
  song: Song;
  myId: string;
  focus?: string;
  onClose: () => void;
  onConsult?: (draft: { title: string; body: string }) => void;
  onSubmit: (parts: { part: PartId; otherLabel?: string | null; transferable: boolean }[]) => Promise<void>;
}) {
  const empty = STANDARD_PARTS.filter((option) => !song.parts.some((part) => part.part === option.id));
  const transferable = song.parts.filter((part) => part.transferable && part.userId !== myId);
  const [picked, setPicked] = useState<string[]>(focus ? [focus] : []);
  const [otherOn, setOtherOn] = useState(false);
  const [otherLabel, setOtherLabel] = useState("");
  const [shareable, setShareable] = useState(false);
  const { profile, refresh } = useAuth();
  const [displayName, setDisplayName] = useState(profile?.displayName ?? "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  function toggle(key: string) {
    setPicked((current) => (current.includes(key) ? current.filter((item) => item !== key) : [...current, key]));
  }

  async function submit() {
    const parts: { part: PartId; otherLabel?: string | null; transferable: boolean }[] = [];
    for (const option of empty) {
      if (picked.includes(option.id)) parts.push({ part: option.id, transferable: shareable });
    }
    if (otherOn) {
      if (!otherLabel.trim()) {
        setError("その他のパート名を入力してください");
        return;
      }
      parts.push({ part: "Other", otherLabel: otherLabel.trim(), transferable: shareable });
    }
    if (parts.length === 0) {
      setError("パートを1つ以上選んでください");
      return;
    }
    if (!displayName.trim()) {
      setError("表示名を入力してください");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await api("/api/me", { method: "PUT", body: JSON.stringify({ displayName: displayName.trim() }) });
      await refresh();
      await onSubmit(parts);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "便乗できませんでした");
      setSaving(false);
    }
  }

  return (
    <Sheet title="便乗する" onClose={onClose}>
      <p className="hint">既存の曲の空いているパートに参加します。</p>
      <div className="join-song">
        <strong>{song.title}</strong>
        <span>{song.artist || "アーティスト未入力"}</span>
      </div>
      <ErrorText>{error}</ErrorText>
      <p className="field-label">便乗するパート</p>
      <div className="part-grid">
        {empty.length === 0 ? <p className="muted">空いているパートはありません。</p> : null}
        {empty.map((option) => (
          <label key={option.id} className={picked.includes(option.id) ? "part-choice on" : "part-choice"}>
            <input type="checkbox" checked={picked.includes(option.id)} onChange={() => toggle(option.id)} />
            <span>{option.id}</span>
          </label>
        ))}
      </div>
      {transferable.length > 0 ? (
        <div className="consult-list">
          <p className="field-label">譲渡できるパート（相談が必要です）</p>
          {transferable.map((part) => {
            const label = partDisplayLabel(part.part, part.otherLabel);
            return (
              <button
                key={partKey(part.part, part.otherLabel)}
                type="button"
                className="chip transfer"
                onClick={() =>
                  onConsult?.({
                    title: "パート譲渡の相談",
                    body: `@${part.displayName} さん 「${song.title}」の ${label} パートを譲っていただけますか？`,
                  })
                }
              >
                ⇄ {label} {part.displayName} 譲渡可
              </button>
            );
          })}
        </div>
      ) : null}
      <label className="part-choice other-choice">
        <input type="checkbox" checked={otherOn} onChange={(event) => setOtherOn(event.target.checked)} />
        <span>その他</span>
      </label>
      {otherOn ? (
        <label>
          その他のパート名
          <input value={otherLabel} maxLength={30} placeholder="例: パーカッション" onChange={(event) => setOtherLabel(event.target.value)} />
        </label>
      ) : null}
      <label>
        表示名
        <input value={displayName} maxLength={40} onChange={(event) => setDisplayName(event.target.value)} />
      </label>
      <label className="switch-row">
        <span>
          譲渡可能
          <small>このパートを他の人に渡せるようにする</small>
        </span>
        <input type="checkbox" checked={shareable} onChange={(event) => setShareable(event.target.checked)} />
      </label>
      <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void submit()}>
        {saving ? "送信中…" : "便乗を申し込む"}
      </button>
    </Sheet>
  );
}