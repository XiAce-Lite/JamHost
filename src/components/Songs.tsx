import { useEffect, useRef, useState } from "react";
import { api, ApiError } from "../api";
import { useAuth } from "../auth";
import { ErrorText, Sheet } from "./ui";
import { PART_OPTIONS, STANDARD_PARTS, STATUS_LABEL, formatJapaneseDate, isJoinUnlocked, partKey } from "../format";
import type { PartId, Song, SongStatus } from "../types";

interface DraftPart {
  part: PartId;
  label: string;
  selected: boolean;
  transferable: boolean;
  otherLabel: string;
}

function emptyDraft(): DraftPart[] {
  return PART_OPTIONS.map((part) => ({
    part: part.id,
    label: part.label,
    selected: false,
    transferable: false,
    otherLabel: "",
  }));
}

function selectedClaims(draft: DraftPart[]) {
  return draft
    .filter((part) => part.selected)
    .map((part) => ({
      part: part.part,
      otherLabel: part.part === "Other" ? part.otherLabel.trim() : null,
      transferable: part.transferable,
    }));
}

export function SongBoard({
  eventId,
  songs,
  isPast,
  isManager,
  myId,
  people,
  onChange,
  onConsult,
  list = "requests",
  estimatedSongMinutes = 10,
  joinUnlockDate = null,
}: {
  eventId: string;
  songs: Song[];
  isPast: boolean;
  isManager: boolean;
  myId: string;
  people: { userId: string; displayName: string }[];
  onChange: () => Promise<void>;
  onConsult?: (draft: { title: string; body: string }) => void;
  list?: "requests" | "confirmed";
  estimatedSongMinutes?: number;
  joinUnlockDate?: string | null;
}) {
  const [sheet, setSheet] = useState<
    null | { mode: "create" } | { mode: "edit"; song: Song } | { mode: "join"; song: Song; focus?: string }
  >(null);
  const [error, setError] = useState("");
  const [duplicateId, setDuplicateId] = useState("");
  const [toast, setToast] = useState("");
  const [handoff, setHandoff] = useState<Song | null>(null);
  const [minutes, setMinutes] = useState(String(estimatedSongMinutes));
  const [dragId, setDragId] = useState<string | null>(null);
  const [drop, setDrop] = useState<{ id: string; place: "before" | "after" } | null>(null);
  const listRef = useRef<HTMLOListElement>(null);
  useEffect(() => setMinutes(String(estimatedSongMinutes)), [estimatedSongMinutes]);
  const joinOpen = isJoinUnlocked(joinUnlockDate);
  const canReorder = list === "confirmed" && isManager && !isPast;
  const shown = songs
    .filter((song) => (list === "confirmed" ? song.status === "confirmed" : song.status !== "confirmed"))
    .sort((a, b) => (list === "confirmed" ? (a.setlistOrder ?? 0) - (b.setlistOrder ?? 0) : a.sortOrder - b.sortOrder));
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 2800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  return (
    <section>
      {toast ? (
        <p className="toast" role="status">
          {toast}
        </p>
      ) : null}
      <ErrorText>{error}</ErrorText>
      {list === "requests" && !isPast ? (
        <button type="button" className="btn btn-primary" onClick={() => setSheet({ mode: "create" })}>
          希望曲を挙げる
        </button>
      ) : null}
      {isPast ? <p className="banner">終了したセッションです。曲の追加や便乗はできません。</p> : null}
      {!isPast && !joinOpen && joinUnlockDate ? (
        <p className="banner">便乗は {formatJapaneseDate(joinUnlockDate)} からできます。それまでは希望曲の登録のみです。</p>
      ) : null}
      {list === "confirmed" && isManager && !isPast ? (
        <div className="minutes-bar">
          <label htmlFor={`estimated-song-minutes-${eventId}`}>1曲あたりの想定時間（分）</label>
          <div className="minutes-controls">
            <input
              id={`estimated-song-minutes-${eventId}`}
              inputMode="numeric"
              value={minutes}
              onChange={(event) => setMinutes(event.target.value)}
            />
            <button type="button" className="btn btn-secondary" onClick={() => void saveMinutes()}>
              保存
            </button>
          </div>
        </div>
      ) : list === "confirmed" ? (
        <p className="hint">1曲あたりの想定時間: {estimatedSongMinutes}分</p>
      ) : null}
      {shown.length === 0 ? <p className="muted">{list === "confirmed" ? "成立した曲はまだありません。" : "希望曲はまだありません。最初の1曲を挙げてみましょう。"}</p> : null}
      <ol className={list === "confirmed" ? "song-list setlist" : "song-list"} ref={list === "confirmed" ? listRef : undefined}>
        {shown.map((song, index) =>
          list === "confirmed" ? (
            <ConfirmedSongRow
              key={song.id}
              song={song}
              index={index}
              canManage={canReorder}
              dragging={dragId === song.id}
              dropPlace={drop?.id === song.id && dragId !== song.id ? drop.place : null}
              onRevert={() => void setStatus(song, "accepted")}
              onSaveTime={(time) => saveStart(song, time)}
              onHandlePointerDown={(event) => beginDrag(event, song.id)}
            />
          ) : (
          <li key={song.id} className={song.status === "declined" ? "card song declined" : "card song"}>
            <div className="song-id">
              <span className="song-num">{index + 1}</span>
              <div>
                <strong>{song.title}</strong>
                <p className="muted">
                  {[song.artist, song.musicalKey ? `キー ${song.musicalKey}` : ""].filter(Boolean).join(" ・ ") || "アーティスト未入力"}
                </p>
                <SongLinks song={song} />
              </div>
              {song.status === "open" ? null : <span className={`badge status-${song.status}`}>{STATUS_LABEL[song.status]}</span>}
            </div>
            <div className="chips">
              {STANDARD_PARTS.map((option) => {
                const claim = song.parts.find((part) => part.part === option.id);
                const mine = claim?.userId === myId;
                const canJoin = !isPast && joinOpen && song.status !== "declined" && !claim;
                const canAsk = !isPast && song.status !== "declined" && Boolean(claim) && !mine && Boolean(claim?.transferable);
                const locked = Boolean(claim) && !mine && !claim?.transferable;
                const who = claim ? claim.displayName : "空";
                return (
                  <button
                    key={option.id}
                    type="button"
                    className={`chip ${mine ? "mine" : canAsk ? "transfer" : claim ? "locked" : "empty"}`}
                    disabled={locked || isPast || song.status === "declined" || (!claim && !joinOpen)}
                    title={
                      mine
                        ? "クリックで外す"
                        : canAsk
                          ? "掲示板で譲渡を相談"
                          : !joinOpen && !claim
                            ? joinUnlockDate
                              ? `便乗は ${joinUnlockDate} から`
                              : "まだ便乗できません"
                            : canJoin
                              ? "このパートに便乗"
                              : "埋まっています"
                    }
                    onClick={() => {
                      if (canJoin) setSheet({ mode: "join", song, focus: option.id });
                      else if (canAsk && claim) {
                        onConsult?.({
                          title: "パート譲渡の相談",
                          body: `@${claim.displayName} さん 「${song.title}」の ${option.id} パートを譲っていただけますか？`,
                        });
                      } else if (mine && !isPast) void release(song, option.id, null);
                    }}
                  >
                    {canAsk ? "⇄ " : ""}
                    {option.id} {who}
                    {canAsk ? " 譲渡可" : ""}
                  </button>
                );
              })}
              {song.parts
                .filter((part) => part.part === "Other")
                .map((part) => {
                  const mine = part.userId === myId;
                  const canAsk = !isPast && song.status !== "declined" && !mine && part.transferable;
                  const key = partKey(part.part, part.otherLabel);
                  return (
                    <button
                      key={key}
                      type="button"
                      className={`chip ${mine ? "mine" : canAsk ? "transfer" : "locked"}`}
                      disabled={!mine && !canAsk}
                      title={mine ? "クリックで外す" : canAsk ? "掲示板で譲渡を相談" : "埋まっています"}
                      onClick={() => {
                        if (canAsk) {
                          onConsult?.({
                            title: "パート譲渡の相談",
                            body: `@${part.displayName} さん 「${song.title}」の ${part.otherLabel} パートを譲っていただけますか？`,
                          });
                        } else if (mine && !isPast) void release(song, "Other", part.otherLabel);
                      }}
                    >
                      {canAsk ? "⇄ " : ""}
                      {part.otherLabel} {part.displayName}
                      {canAsk ? " 譲渡可" : ""}
                    </button>
                  );
                })}
            </div>
            <div className="song-actions">
            {!isPast && joinOpen && song.status !== "declined" ? (
              <button type="button" className="btn btn-secondary btn-tiny" onClick={() => setSheet({ mode: "join", song })}>
                便乗する
              </button>
            ) : null}
            {!isPast && (isManager || song.parts.some((part) => part.userId === myId)) ? (
              <button type="button" className="btn btn-secondary btn-tiny" onClick={() => setHandoff(song)}>
                他の参加者に譲る
              </button>
            ) : null}
            {!isPast && (isManager || (song.createdBy === myId && (song.status === "accepted" || song.status === "open"))) ? (
              <button type="button" className="btn btn-secondary btn-tiny" onClick={() => setSheet({ mode: "edit", song })}>
                曲の内容を直す
              </button>
            ) : null}
            {isManager && !isPast ? (
              <>
                {song.status === "accepted" || song.status === "open" ? (
                  <button type="button" className="btn btn-secondary btn-tiny" onClick={() => void setStatus(song, "confirmed")}>
                    成立にする
                  </button>
                ) : null}
                <button type="button" className="btn btn-secondary btn-tiny" onClick={() => void setStatus(song, "declined")}>
                  見送り
                </button>
                {song.status === "declined" ? (
                  <button type="button" className="btn btn-secondary btn-tiny" onClick={() => void setStatus(song, "accepted")}>
                    希望に戻す
                  </button>
                ) : null}
              </>
            ) : null}
            {!isPast && (isManager || (song.createdBy === myId && (song.status === "accepted" || song.status === "open") && song.parts.every((part) => part.userId === myId))) ? (
              <button type="button" className="text-btn danger" onClick={() => void remove(song)}>
                削除
              </button>
            ) : null}
            </div>
          </li>
          ),
        )}
      </ol>
      {sheet?.mode === "create" ? (
        <SongForm
          title="希望曲を挙げる"
          requirePart={!isManager}
          duplicateId={duplicateId}
          onClose={() => {
            setSheet(null);
            setDuplicateId("");
          }}
          onDuplicateJoin={() => {
            const song = songs.find((item) => item.id === duplicateId);
            setDuplicateId("");
            if (song) setSheet({ mode: "join", song });
            else setSheet(null);
          }}
          onSubmit={async (input) => {
            try {
              await api(`/api/events/${eventId}/songs`, { method: "POST", body: JSON.stringify(input) });
              setSheet(null);
              setDuplicateId("");
              setError("");
              await onChange();
              setToast("反映されました！");
            } catch (caught) {
              if (caught instanceof ApiError && caught.code === "duplicate" && caught.existingSongId) {
                setDuplicateId(caught.existingSongId);
              }
              throw caught;
            }
          }}
        />
      ) : null}
      {sheet?.mode === "edit" ? (
        <SongForm
          title="曲の内容を直す"
          song={sheet.song}
          requirePart={false}
          partsOptional
          onClose={() => setSheet(null)}
          onSubmit={async (input) => {
            await api(`/api/events/${eventId}/songs/${sheet.song.id}`, {
              method: "PUT",
              body: JSON.stringify({
                title: input.title,
                artist: input.artist,
                musicalKey: input.musicalKey,
                notes: input.notes,
                referenceUrl: input.referenceUrl,
                chordSheetUrl: input.chordSheetUrl,
              }),
            });
            setSheet(null);
            await onChange();
          }}
        />
      ) : null}
      {sheet?.mode === "join" ? (
        <JoinSheet
          song={sheet.song}
          myId={myId}
          focus={sheet.focus}
          onConsult={onConsult}
          onClose={() => setSheet(null)}
          onSubmit={async (parts) => {
            await api(`/api/events/${eventId}/songs/${sheet.song.id}/join`, {
              method: "POST",
              body: JSON.stringify({ parts }),
            });
            setSheet(null);
            setError("");
            await onChange();
            setToast("反映されました！");
          }}
        />
      ) : null}
      {handoff ? (
        <HandoffSheet
          song={handoff}
          myId={myId}
          isManager={isManager}
          people={people}
          onClose={() => setHandoff(null)}
          onDone={async () => {
            setHandoff(null);
            await onChange();
            setToast("反映されました！");
          }}
        />
      ) : null}
    </section>
  );

  async function release(song: Song, part: PartId, otherLabel: string | null) {
    setError("");
    try {
      await api(`/api/events/${eventId}/songs/${song.id}/release`, {
        method: "POST",
        body: JSON.stringify({ part, otherLabel }),
      });
      await onChange();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "外せませんでした");
    }
  }

  async function saveMinutes() {
    setError("");
    const value = Number(minutes);
    try {
      await api(`/api/events/${eventId}/song-minutes`, {
        method: "PUT",
        body: JSON.stringify({ estimatedSongMinutes: value }),
      });
      await onChange();
      setToast("反映されました！");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "保存できませんでした");
    }
  }

  async function saveStart(song: Song, time: string) {
    setError("");
    try {
      await api(`/api/events/${eventId}/songs/${song.id}/planned-start`, {
        method: "PUT",
        body: JSON.stringify({ plannedStartTime: time }),
      });
      await onChange();
      setToast("反映されました！");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "時刻を保存できませんでした");
    }
  }

  function dropTarget(clientY: number, activeId: string): { id: string; place: "before" | "after" } | null {
    const rows = listRef.current?.querySelectorAll<HTMLElement>("[data-song-id]");
    if (!rows || rows.length === 0) return null;
    let choice: { id: string; place: "before" | "after" } | null = null;
    for (const row of rows) {
      const id = row.dataset.songId;
      if (!id) continue;
      const rect = row.getBoundingClientRect();
      if (clientY < rect.top + rect.height / 2) {
        choice = { id, place: "before" };
        break;
      }
      choice = { id, place: "after" };
    }
    if (!choice || choice.id === activeId) return null;
    return choice;
  }

  function beginDrag(event: React.PointerEvent<HTMLButtonElement>, id: string) {
    if (!canReorder || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    setDragId(id);
    setDrop(null);
    const move = (ev: PointerEvent) => setDrop(dropTarget(ev.clientY, id));
    const end = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      const target = dropTarget(ev.clientY, id);
      setDragId(null);
      setDrop(null);
      if (!target) return;
      const ids = shown.map((song) => song.id);
      const next = reorderIds(ids, id, target.id, target.place);
      if (next.join("|") === ids.join("|")) return;
      void persistConfirmedOrder(next);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  }

  async function persistConfirmedOrder(ids: string[]) {
    setError("");
    try {
      await api(`/api/events/${eventId}/confirmed-order`, { method: "PUT", body: JSON.stringify({ ids }) });
      await onChange();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "並べ替えできませんでした");
    }
  }

  async function setStatus(song: Song, status: SongStatus) {
    setError("");
    try {
      await api(`/api/events/${eventId}/songs/${song.id}`, { method: "PUT", body: JSON.stringify({ status }) });
      await onChange();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "状態を変更できませんでした");
    }
  }

  async function remove(song: Song) {
    if (!window.confirm(`「${song.title}」を削除しますか？`)) return;
    setError("");
    try {
      await api(`/api/events/${eventId}/songs/${song.id}`, { method: "DELETE" });
      await onChange();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "削除できませんでした");
    }
  }
}

function SongForm({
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

function JoinSheet({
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
            const label = part.part === "Other" ? part.otherLabel ?? "その他" : part.part;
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

function SongLinks({ song }: { song: Song }) {
  if (!song.referenceUrl && !song.chordSheetUrl) return null;
  return (
    <p className="song-links">
      {song.referenceUrl ? (
        <a href={song.referenceUrl} target="_blank" rel="noreferrer">
          参考音源
        </a>
      ) : null}
      {song.chordSheetUrl ? (
        <a href={song.chordSheetUrl} target="_blank" rel="noreferrer">
          コード譜
        </a>
      ) : null}
    </p>
  );
}

function reorderIds(ids: string[], dragId: string, overId: string, place: "before" | "after"): string[] {
  if (dragId === overId) return ids;
  const next = ids.filter((id) => id !== dragId);
  let index = next.indexOf(overId);
  if (index < 0) return ids;
  if (place === "after") index += 1;
  next.splice(index, 0, dragId);
  return next;
}

function ConfirmedSongRow({
  song,
  index,
  canManage,
  dragging,
  dropPlace,
  onRevert,
  onSaveTime,
  onHandlePointerDown,
}: {
  song: Song;
  index: number;
  canManage: boolean;
  dragging: boolean;
  dropPlace: "before" | "after" | null;
  onRevert: () => void;
  onSaveTime: (time: string) => Promise<void>;
  onHandlePointerDown: (event: React.PointerEvent<HTMLButtonElement>) => void;
}) {
  const [time, setTime] = useState(song.plannedStartTime ?? "");
  useEffect(() => setTime(song.plannedStartTime ?? ""), [song.plannedStartTime]);
  const dropClass = dropPlace === "before" ? "drop-before" : dropPlace === "after" ? "drop-after" : "";
  return (
    <li data-song-id={song.id} className={`set-row ${dragging ? "dragging" : ""} ${dropClass}`.trim()}>
      {canManage ? (
        <button type="button" className="drag-handle" aria-label="並べ替え" onPointerDown={onHandlePointerDown}>
          <GripIcon />
        </button>
      ) : null}
      <span className="set-num">{index + 1}</span>
      <div className="set-time">
        <span className="set-time-label" title="演奏開始想定時間">
          開始
        </span>
        {canManage ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void onSaveTime(time);
            }}
          >
            <input
              aria-label="演奏開始想定時間"
              value={time}
              placeholder="14:00"
              onChange={(event) => setTime(event.target.value)}
            />
            <button type="submit" className="btn btn-secondary btn-tiny">
              保存
            </button>
          </form>
        ) : (
          <strong>{song.plannedStartTime ?? "未設定"}</strong>
        )}
      </div>
      <div className="set-main">
        <strong className="set-title">{song.title}</strong>
        {song.artist ? <span className="muted">{song.artist}</span> : null}
        {song.musicalKey ? <span className="muted">キー {song.musicalKey}</span> : null}
        <SongLinks song={song} />
      </div>
      <div className="set-parts">
        {song.parts.map((part) => {
          const label = part.part === "Other" ? part.otherLabel ?? "その他" : part.part;
          return (
            <span key={partKey(part.part, part.otherLabel)} className="part-badge">
              {label}: {part.displayName}
            </span>
          );
        })}
      </div>
      {canManage ? (
        <button type="button" className="btn btn-secondary btn-tiny set-revert" onClick={onRevert}>
          未成立に戻す
        </button>
      ) : null}
    </li>
  );
}

function GripIcon() {
  return (
    <svg className="grip-icon" width="14" height="18" viewBox="0 0 14 18" aria-hidden="true">
      {[3, 9, 15].flatMap((cy) =>
        [4, 10].map((cx) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="1.35" fill="currentColor" />),
      )}
    </svg>
  );
}

function HandoffSheet({
  song,
  myId,
  isManager,
  people,
  onClose,
  onDone,
}: {
  song: Song;
  myId: string;
  isManager: boolean;
  people: { userId: string; displayName: string }[];
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const mine = song.parts.filter((part) => isManager || part.userId === myId);
  const [partKeyValue, setPartKeyValue] = useState(mine[0] ? partKey(mine[0].part, mine[0].otherLabel) : "");
  const [toUserId, setToUserId] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const selected = mine.find((part) => partKey(part.part, part.otherLabel) === partKeyValue);

  async function submit() {
    if (!selected || !toUserId) {
      setError("パートと相手を選んでください");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await api(`/api/events/${song.eventId}/songs/${song.id}/handoff`, {
        method: "POST",
        body: JSON.stringify({ part: selected.part, otherLabel: selected.otherLabel, toUserId }),
      });
      await onDone();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "譲れませんでした");
      setSaving(false);
    }
  }

  return (
    <Sheet title="他の参加者に譲る" onClose={onClose}>
      <p className="hint">合意した相手に、今の担当をそのまま渡します。</p>
      <ErrorText>{error}</ErrorText>
      <label>
        パート
        <select value={partKeyValue} onChange={(event) => setPartKeyValue(event.target.value)}>
          {mine.map((part) => {
            const key = partKey(part.part, part.otherLabel);
            const label = part.part === "Other" ? part.otherLabel : part.part;
            return (
              <option key={key} value={key}>
                {label}（{part.displayName}）
              </option>
            );
          })}
        </select>
      </label>
      <label>
        譲る相手
        <select value={toUserId} onChange={(event) => setToUserId(event.target.value)}>
          <option value="">選んでください</option>
          {people
            .filter((person) => person.userId !== selected?.userId)
            .map((person) => (
              <option key={person.userId} value={person.userId}>
                {person.displayName}
              </option>
            ))}
        </select>
      </label>
      <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void submit()}>
        {saving ? "送信中…" : "この人に譲る"}
      </button>
    </Sheet>
  );
}
