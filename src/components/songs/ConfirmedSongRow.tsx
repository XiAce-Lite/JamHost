import { useEffect, useState } from "react";
import { partDisplayLabel, partKey } from "../../format";
import type { Song } from "../../types";
import { GripIcon } from "./GripIcon";
import { SongLinks } from "./SongLinks";

export function ConfirmedSongRow({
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
          const label = partDisplayLabel(part.part, part.otherLabel);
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