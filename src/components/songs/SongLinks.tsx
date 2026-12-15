import type { Song } from "../../types";

export function SongLinks({ song }: { song: Song }) {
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