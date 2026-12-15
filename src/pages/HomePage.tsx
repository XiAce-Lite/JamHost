import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, ApiError } from "../api";
import { useAuth } from "../auth";
import { PushNotifyPanel } from "../components/PushNotify";
import { ErrorText } from "../components/ui";
import { ROLE_LABEL, formatJapaneseDate } from "../format";
import type { EventLists, EventSummary } from "../types";

function EventCard({ event }: { event: EventSummary }) {
  return (
    <Link className="card event-card" to={`/events/${event.id}`}>
      <div className="card-top">
        <strong>{event.title}</strong>
        {event.isPast ? <span className="badge">終了</span> : <span className="badge">{ROLE_LABEL[event.myRole]}</span>}
      </div>
      <p>
        {formatJapaneseDate(event.date)}
        <br />
        開場 {event.openTime} / 開始 {event.startTime}
      </p>
      <p className="muted">{event.venueName || "会場未設定"} ・ {event.memberCount}人</p>
    </Link>
  );
}

export function HomePage() {
  const { profile, error: authError } = useAuth();
  const [includePast, setIncludePast] = useState(false);
  const [data, setData] = useState<EventLists | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancel = false;
    api<EventLists>(`/api/events?includePast=${includePast ? "true" : "false"}`)
      .then((lists) => {
        if (!cancel) setData(lists);
      })
      .catch((caught) => {
        if (!cancel) setError(caught instanceof ApiError ? caught.message : "読み込めませんでした");
      });
    return () => {
      cancel = true;
    };
  }, [includePast]);

  const past = [
    ...(data?.organizing ?? []).filter((event) => event.isPast),
    ...(data?.participating ?? []).filter((event) => event.isPast),
  ];

  return (
    <main>
      <p className="lead">こんにちは、{profile?.displayName ?? "…"}さん</p>
      <ErrorText>{authError || error}</ErrorText>
      <PushNotifyPanel />
      <Link className="btn btn-primary" to="/events/new">
        新しいイベントを作る
      </Link>
      {!data && !error ? <p className="center">読み込み中…</p> : null}

      <section>
        <h2>主催しているイベント</h2>
        {(data?.organizing ?? []).filter((event) => !event.isPast).length === 0 ? (
          <p className="muted">まだありません。</p>
        ) : (
          <div className="event-grid">
            {(data?.organizing ?? []).filter((event) => !event.isPast).map((event) => <EventCard key={event.id} event={event} />)}
          </div>
        )}
      </section>

      <section>
        <h2>参加しているイベント</h2>
        {(data?.participating ?? []).filter((event) => !event.isPast).length === 0 ? (
          <p className="muted">招待リンクをもらうと、ここに表示されます。</p>
        ) : (
          <div className="event-grid">
            {(data?.participating ?? [])
              .filter((event) => !event.isPast)
              .map((event) => (
                <EventCard key={event.id} event={event} />
              ))}
          </div>
        )}
      </section>

      <label className="check-row">
        <input type="checkbox" checked={includePast} onChange={(event) => setIncludePast(event.target.checked)} />
        <span>終了したイベントを表示</span>
      </label>
      {includePast ? (
        <section>
          <h2>終了したイベント</h2>
          <p className="hint">見るだけです。曲の追加や編集はできません。</p>
          {past.length === 0 ? <p className="muted">終了したイベントはありません。</p> : <div className="event-grid">{past.map((event) => <EventCard key={event.id} event={event} />)}</div>}
        </section>
      ) : null}

      <footer className="usage-note">
        <h2>ご利用上の注意</h2>
        <ul>
          <li>メールアドレスや本名などの個人情報は登録せず、掲示板にも書き込まないでください。サイト管理者およびイベント参加者から閲覧される可能性があります。</li>
          <li>イベントは招待された人のみが閲覧できますが、サイト管理者はデータベースを直接確認できる立場にあります。機密性の高い情報の投稿はお控えください。</li>
          <li>URL を知っていて Entra ID をお持ちの方は、どなたでも新規イベントを作成できます。</li>
          <li>本サービスは個人が無償で提供しています。投稿された内容やイベントの運営について、サイト管理者は責任を負いません。</li>
          <li>サービスの内容は予告なく変更・停止する場合があります。</li>
        </ul>
      </footer>
    </main>
  );
}
