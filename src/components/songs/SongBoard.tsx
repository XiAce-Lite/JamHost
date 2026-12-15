import { useEffect, useRef, useState } from "react";
import { api, ApiError } from "../../api";
import { formatJapaneseDate, isJoinUnlocked, partKey, STANDARD_PARTS, STATUS_LABEL } from "../../format";
import type { PartId, Song, SongStatus } from "../../types";
import { ErrorText } from "../ui";
import { ConfirmedSongRow } from "./ConfirmedSongRow";
import { HandoffSheet } from "./HandoffSheet";
import { JoinSheet } from "./JoinSheet";
import { reorderIds } from "./songOrder";
import { SongForm } from "./SongForm";
import { SongLinks } from "./SongLinks";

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