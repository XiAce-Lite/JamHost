import { useState } from "react";
import { api, ApiError } from "../../api";
import { partDisplayLabel, partKey } from "../../format";
import { ErrorText, Sheet } from "../ui";
import type { Song } from "../../types";

export function HandoffSheet({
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
            const label = partDisplayLabel(part.part, part.otherLabel);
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