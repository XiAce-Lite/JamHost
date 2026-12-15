import { useEffect, useState } from "react";
import { api, ApiError } from "../../api";
import { useAuth } from "../../auth";
import { ErrorText, Sheet } from "../ui";
import type { PartId, Song } from "../../types";
import { emptyDraft, selectedClaims, type DraftPart } from "./draft";

export function SongForm({
  title,
  song,
  requirePart,
  partsOptional,
  duplicateId,
  onDuplicateJoin,
  onClose,
  onSubmit,
}: {
  title: string;
  song?: Song;
  requirePart: boolean;
  partsOptional?: boolean;
  duplicateId?: string;
  onDuplicateJoin?: () => void;
  onClose: () => void;
  onSubmit: (input: {
    title: string;
    artist: string;
    musicalKey: string;
    notes: string;
    referenceUrl: string;
    chordSheetUrl: string;
    parts: { part: PartId; otherLabel: string | null; transferable: boolean }[];
  }) => Promise<void>;
}) {
  const [songTitle, setSongTitle] = useState(song?.title ?? "");
  const [artist, setArtist] = useState(song?.artist ?? "");
  const [musicalKey, setMusicalKey] = useState(song?.musicalKey ?? "");
  const [notes, setNotes] = useState(song?.notes ?? "");
  const [referenceUrl, setReferenceUrl] = useState(song?.referenceUrl ?? "");
  const [chordSheetUrl, setChordSheetUrl] = useState(song?.chordSheetUrl ?? "");
  const [draft, setDraft] = useState<DraftPart[]>(emptyDraft);
  const [shareable, setShareable] = useState(false);
  const { profile, refresh } = useAuth();
  const [displayName, setDisplayName] = useState(profile?.displayName ?? "");
  useEffect(() => {
    if (profile && !displayName) setDisplayName(profile.displayName);
  }, [profile, displayName]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function submit() {
    setError("");
    const parts = partsOptional ? [] : selectedClaims(draft);
    if (!partsOptional && !displayName.trim()) {
      setError("表示名を入力してください");
      return;
    }
    if (requirePart && parts.length === 0) {
      setError("担当するパートを1つ以上選んでください");
      return;
    }
    if (parts.some((part) => part.part === "Other" && !part.otherLabel)) {
      setError("その他のパート名を入力してください");
      return;
    }
    setSaving(true);
    try {
      if (!partsOptional && displayName.trim()) {
        await api("/api/me", { method: "PUT", body: JSON.stringify({ displayName: displayName.trim() }) });
        await refresh();
      }
      await onSubmit({ title: songTitle, artist, musicalKey, notes, referenceUrl, chordSheetUrl, parts });
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "保存できませんでした");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet title={title} onClose={onClose}>
      <p className="hint">希望曲と担当パートを教えてください。</p>
      <ErrorText>{error}</ErrorText>
      {partsOptional ? null : (
        <label>
          表示名
          <input value={displayName} maxLength={40} onChange={(event) => setDisplayName(event.target.value)} />
        </label>
      )}
      {duplicateId && onDuplicateJoin ? (
        <button type="button" className="btn btn-primary" onClick={onDuplicateJoin}>
          その曲に便乗する
        </button>
      ) : null}
      <label>
        曲名
        <input value={songTitle} maxLength={80} onChange={(event) => setSongTitle(event.target.value)} />
      </label>
      <label>
        アーティスト（任意）
        <input value={artist} maxLength={80} onChange={(event) => setArtist(event.target.value)} />
      </label>
      <label>
        キー（任意）
        <input value={musicalKey} maxLength={32} placeholder="例: Am" onChange={(event) => setMusicalKey(event.target.value)} />
      </label>
      <label>
        メモ（任意）
        <textarea value={notes} maxLength={1000} onChange={(event) => setNotes(event.target.value)} />
      </label>
      <label>
        参考音源のURL（任意）
        <input value={referenceUrl} maxLength={500} placeholder="https://" onChange={(event) => setReferenceUrl(event.target.value)} />
      </label>
      <label>
        参考コード譜のURL（任意）
        <input value={chordSheetUrl} maxLength={500} placeholder="https://" onChange={(event) => setChordSheetUrl(event.target.value)} />
      </label>
      {partsOptional ? null : (
        <>
          <p className="field-label">担当パート（当てはまるものをすべて選択）</p>
          <div className="part-grid">
            {draft
              .filter((part) => part.part !== "Other")
              .map((part) => {
                const index = draft.findIndex((item) => item.part === part.part);
                return (
                  <label key={part.part} className={part.selected ? "part-choice on" : "part-choice"}>
                    <input
                      type="checkbox"
                      checked={part.selected}
                      onChange={(event) => {
                        const next = [...draft];
                        next[index] = { ...part, selected: event.target.checked, transferable: shareable };
                        setDraft(next);
                      }}
                    />
                    <span>{part.part}</span>
                  </label>
                );
              })}
          </div>
          <label className={draft.find((part) => part.part === "Other")?.selected ? "part-choice on other-choice" : "part-choice other-choice"}>
            <input
              type="checkbox"
              checked={Boolean(draft.find((part) => part.part === "Other")?.selected)}
              onChange={(event) => {
                const index = draft.findIndex((part) => part.part === "Other");
                const next = [...draft];
                next[index] = { ...next[index], selected: event.target.checked, transferable: shareable };
                setDraft(next);
              }}
            />
            <span>その他</span>
          </label>
          {draft.find((part) => part.part === "Other")?.selected ? (
            <label>
              その他のパート名
              <input
                value={draft.find((part) => part.part === "Other")?.otherLabel ?? ""}
                maxLength={30}
                placeholder="例: パーカッション"
                onChange={(event) => {
                  const index = draft.findIndex((part) => part.part === "Other");
                  const next = [...draft];
                  next[index] = { ...next[index], otherLabel: event.target.value };
                  setDraft(next);
                }}
              />
            </label>
          ) : null}
          <label className="switch-row">
            <span>
              譲渡可能
              <small>このパートを他の人に渡せるようにする</small>
            </span>
            <input
              type="checkbox"
              checked={shareable}
              onChange={(event) => {
                const checked = event.target.checked;
                setShareable(checked);
                setDraft((current) => current.map((part) => ({ ...part, transferable: checked })));
              }}
            />
          </label>
        </>
      )}
      <button type="button" className="btn btn-primary" disabled={saving || !songTitle.trim()} onClick={() => void submit()}>
        {saving ? "送信中…" : partsOptional ? "保存する" : "送信"}
      </button>
    </Sheet>
  );
}