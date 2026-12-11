import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, ApiError } from "../api";
import { ErrorText, VenueMap } from "../components/ui";
import { formatJapaneseDate, formatYen, orderLabel } from "../format";
import type { InvitePreview } from "../types";

export function InvitePage() {
  const { token = "" } = useParams();
  const navigate = useNavigate();
  const [preview, setPreview] = useState<InvitePreview | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [joining, setJoining] = useState(false);

  useEffect(() => {
    let cancel = false;
    api<InvitePreview>(`/api/invites/${token}`)
      .then((next) => {
        if (!cancel) setPreview(next);
      })
      .catch((caught) => {
        if (!cancel) setError(caught instanceof ApiError ? caught.message : "招待を確認できませんでした");
      })
      .finally(() => {
        if (!cancel) setLoading(false);
      });
    return () => {
      cancel = true;
    };
  }, [token]);

  async function accept() {
    setJoining(true);
    setError("");
    try {
      const result = await api<{ eventId: string }>(`/api/invites/${token}/accept`, { method: "POST", body: "{}" });
      navigate(`/events/${result.eventId}`);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "参加できませんでした");
      setJoining(false);
    }
  }

  if (loading) return <p className="center">読み込み中…</p>;
  if (!preview) {
    return (
      <main>
        <h1>招待を確認できません</h1>
        <p>リンクが無効か、期限が切れているか、すでに使えなくなっています。主催者に新しいリンクを聞いてください。</p>
        <ErrorText>{error}</ErrorText>
        <Link className="btn btn-secondary" to="/">
          ホームへ
        </Link>
      </main>
    );
  }

  const event = preview.event;
  return (
    <main>
      <p className="eyebrow">招待されています</p>
      <h1>{event.title}</h1>
      <p className="lead">{formatJapaneseDate(event.date)}</p>
      <div className="card">
        <p>
          開場 {event.openTime} / 開始 {event.startTime} / 終了 {event.endTime}
        </p>
        <p>
          <strong>{event.venueName || "会場未設定"}</strong>
          <br />
          {event.address || "住所未設定"}
        </p>
        <p>主催: {preview.organizerName || "未設定"}</p>
        <p>
          参加 {preview.memberCount} / {event.capacity}人
        </p>
      </div>
      {event.lat !== null && event.lon !== null ? <VenueMap lat={event.lat} lon={event.lon} name={event.venueName || event.title} /> : null}
      <div className="card">
        <p>参加費: {formatYen(event.participationFee)}</p>
        <p>1杯目: {formatYen(event.firstDrinkPrice)}</p>
        <p>オーダー: {orderLabel(event.requiredOrder)}</p>
        <p>その他: {event.otherFees || "なし"}</p>
      </div>
      {event.description ? <p className="pre card">{event.description}</p> : null}
      <ErrorText>{error}</ErrorText>
      {preview.emailRestriction && !preview.emailAllowed ? (
        <p className="banner">この招待は {preview.emailRestriction} 専用です。そのアカウントでログインしてください。</p>
      ) : null}
      {preview.isPast ? <p className="banner">このセッションは終了しています。</p> : null}
      {preview.full && !preview.alreadyJoined ? <p className="banner">定員に達しています。</p> : null}
      {preview.alreadyJoined ? (
        <Link className="btn btn-primary" to={`/events/${event.id}`}>
          セッションを開く
        </Link>
      ) : (
        <button
          type="button"
          className="btn btn-primary"
          disabled={joining || preview.isPast || !preview.emailAllowed || preview.full}
          onClick={() => void accept()}
        >
          {joining ? "参加処理中…" : "参加する"}
        </button>
      )}
    </main>
  );
}
