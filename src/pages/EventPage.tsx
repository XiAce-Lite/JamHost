import { useCallback, useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { api, ApiError } from "../api";
import { useAuth } from "../auth";
import { Board } from "../components/Board";
import { InvitePanel } from "../components/Invites";
import { SongBoard } from "../components/songs/index";
import { ErrorText, Sheet, VenueMap } from "../components/ui";
import { ROLE_LABEL, costSummary, formatJapaneseDate } from "../format";
import type { EventDetail, Invite, Participant, Song } from "../types";

type Tab = "guide" | "songs" | "confirmed" | "board" | "invite";

function CostSummary({ event }: { event: EventDetail }) {
  const summary = costSummary(event.participationFee, event.firstDrinkPrice, event.requiredOrder);
  return (
    <div className="cost-card">
      <p className="field-label">参加費（税込）</p>
      <p className="yen">{summary.headline}</p>
      <p className="total">合計: {summary.total}（税込）</p>
    </div>
  );
}

export function EventPage() {
  const { id = "" } = useParams();
  const { profile } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab = (params.get("tab") as Tab) || "guide";
  const [event, setEvent] = useState<EventDetail | null>(null);
  const [songs, setSongs] = useState<Song[]>([]);
  const [people, setPeople] = useState<Participant[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [songsReady, setSongsReady] = useState(false);
  const [invitesReady, setInvitesReady] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [showPeople, setShowPeople] = useState(false);
  const [unread, setUnread] = useState(0);
  const [consult, setConsult] = useState<{ title: string; body: string } | null>(null);
  const [actionError, setActionError] = useState("");

  const loadCore = useCallback(async () => {
    const nextEvent = await api<EventDetail>(`/api/events/${id}`);
    const [nextPeople, board] = await Promise.all([
      api<Participant[]>(`/api/events/${id}/participants`),
      api<{ unreadCount: number }>(`/api/events/${id}/board/topics`).catch(() => ({ unreadCount: 0 })),
    ]);
    setEvent(nextEvent);
    setPeople(nextPeople);
    setUnread(board.unreadCount);
    setError("");
    return nextEvent;
  }, [id]);

  const loadSongs = useCallback(async () => {
    const nextSongs = await api<Song[]>(`/api/events/${id}/songs`);
    setSongs(nextSongs);
    setSongsReady(true);
  }, [id]);

  const loadInvites = useCallback(async () => {
    const nextInvites = await api<Invite[]>(`/api/events/${id}/invites`);
    setInvites(nextInvites);
    setInvitesReady(true);
  }, [id]);

  useEffect(() => {
    let cancel = false;
    setLoading(true);
    setEvent(null);
    setSongs([]);
    setInvites([]);
    setSongsReady(false);
    setInvitesReady(false);
    setError("");
    loadCore()
      .catch((caught) => {
        if (cancel) return;
        if (caught instanceof ApiError && caught.status === 404) return;
        setError(caught instanceof ApiError ? caught.message : "読み込めませんでした");
      })
      .finally(() => {
        if (!cancel) setLoading(false);
      });
    return () => {
      cancel = true;
    };
  }, [loadCore]);

  const manager = event ? event.myRole === "organizer" || event.myRole === "co-organizer" : false;
  const visibleTab: Tab =
    tab === "songs"
      ? "songs"
      : tab === "confirmed"
        ? "confirmed"
        : tab === "board"
          ? "board"
          : tab === "invite" && manager
            ? "invite"
            : "guide";

  useEffect(() => {
    if (!event) return;
    let cancel = false;
    if (visibleTab === "songs" || visibleTab === "confirmed") {
      loadSongs().catch((caught) => {
        if (!cancel) setActionError(caught instanceof ApiError ? caught.message : "曲を読み込めませんでした");
      });
    }
    if (visibleTab === "invite") {
      loadInvites().catch((caught) => {
        if (!cancel) setActionError(caught instanceof ApiError ? caught.message : "招待を読み込めませんでした");
      });
    }
    return () => {
      cancel = true;
    };
  }, [event, visibleTab, loadSongs, loadInvites]);

  async function reload() {
    setActionError("");
    try {
      await loadCore();
      if (visibleTab === "songs" || visibleTab === "confirmed") await loadSongs();
      if (visibleTab === "invite") await loadInvites();
    } catch (caught) {
      setActionError(caught instanceof ApiError ? caught.message : "更新できませんでした");
    }
  }

  async function setRole(userId: string, role: "co-organizer" | "participant") {
    setActionError("");
    try {
      await api(`/api/events/${id}/participants/${userId}`, { method: "PATCH", body: JSON.stringify({ role }) });
      await reload();
    } catch (caught) {
      setActionError(caught instanceof ApiError ? caught.message : "変更できませんでした");
    }
  }

  async function removePerson(userId: string) {
    setActionError("");
    try {
      await api(`/api/events/${id}/participants/${userId}`, { method: "DELETE" });
      if (userId === profile?.id) {
        window.location.assign("/");
        return;
      }
      await reload();
    } catch (caught) {
      setActionError(caught instanceof ApiError ? caught.message : "外せませんでした");
    }
  }

  if (loading) return <p className="center">読み込み中…</p>;
  if (!event) {
    return (
      <main>
        <Link className="back" to="/">
          ← ホーム
        </Link>
        {error ? (
          <>
            <h1>読み込めませんでした</h1>
            <ErrorText>{error}</ErrorText>
          </>
        ) : (
          <>
            <h1>セッションが見つかりません</h1>
            <p>招待されていないか、削除されています。</p>
          </>
        )}
      </main>
    );
  }

  const tabs: { id: Tab; label: string }[] = [
    { id: "guide", label: "案内" },
    { id: "songs", label: "希望曲" },
    { id: "confirmed", label: "成立曲" },
    { id: "board", label: "掲示板" },
    ...(manager ? [{ id: "invite" as const, label: "招待" }] : []),
  ];
  const songBoardCommon = {
    eventId: event.id,
    songs,
    isPast: event.isPast,
    isManager: manager,
    myId: profile?.id ?? "",
    people,
    onChange: reload,
    estimatedSongMinutes: event.estimatedSongMinutes ?? 10,
    joinUnlockDate: event.joinUnlockDate ?? null,
  };

  return (
    <main>
      <Link className="back" to="/">
        ← ホーム
      </Link>
      <h1>{event.title}</h1>
      <p className="lead">{formatJapaneseDate(event.date)}</p>
      {event.isPast ? <p className="banner">このセッションは終了しています。内容の変更はできません。</p> : null}
      <ErrorText>{error || actionError}</ErrorText>
      <div className="tabs" role="tablist">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            className={visibleTab === item.id ? "tab active" : "tab"}
            onClick={() => setParams(item.id === "guide" ? {} : { tab: item.id })}
          >
            {item.label}
            {item.id === "board" && unread > 0 ? <span className="corner-badge">{unread}</span> : null}
          </button>
        ))}
      </div>

      {visibleTab === "songs" ? (
        songsReady ? (
          <SongBoard
            {...songBoardCommon}
            list="requests"
            onConsult={(draft: { title: string; body: string }) => {
              void (async () => {
                try {
                  await api(`/api/events/${event.id}/board/transfer-topic`, { method: "POST", body: "{}" });
                  setConsult(draft);
                  setParams({ tab: "board" });
                } catch (caught) {
                  setActionError(caught instanceof ApiError ? caught.message : "掲示板を開けませんでした");
                }
              })();
            }}
          />
        ) : (
          <p className="center">読み込み中…</p>
        )
      ) : null}

      {visibleTab === "confirmed" ? (
        songsReady ? <SongBoard {...songBoardCommon} list="confirmed" /> : <p className="center">読み込み中…</p>
      ) : null}

      {visibleTab === "board" ? (
        <Board
          eventId={event.id}
          people={people}
          isPast={event.isPast}
          seed={consult}
          onSeedConsumed={() => setConsult(null)}
          onUnread={setUnread}
        />
      ) : null}

      {visibleTab === "invite" ? (
        invitesReady ? (
          <InvitePanel eventId={event.id} invites={invites} isPast={event.isPast} canManage={manager} onChange={reload} />
        ) : (
          <p className="center">読み込み中…</p>
        )
      ) : null}

      {visibleTab === "guide" ? (
        <section className="detail-grid">
          <div>
            <CostSummary event={event} />
            <div className="card info-row">
              <span className="info-icon">日</span>
              <div>
                <p className="field-label">日時</p>
                <strong>{formatJapaneseDate(event.date)}</strong>
                <p>
                  {event.startTime}〜{event.endTime}
                </p>
                <p className="hint">
                  開場 {event.openTime} / 開始 {event.startTime}
                </p>
                {event.joinUnlockDate ? (
                  <p className="hint">便乗解禁: {formatJapaneseDate(event.joinUnlockDate)} から</p>
                ) : (
                  <p className="hint">便乗: いつでも可</p>
                )}
              </div>
            </div>
            <div className="card info-row">
              <span className="info-icon">場</span>
              <div>
                <p className="field-label">会場</p>
                <strong>{event.venueName || "会場未設定"}</strong>
                <p>{event.address || "住所未設定"}</p>
              </div>
            </div>
            {event.lat !== null && event.lon !== null ? <VenueMap lat={event.lat} lon={event.lon} name={event.venueName || event.title} /> : null}
          </div>
          <div>
            {event.description ? (
              <div className="card">
                <h2>説明</h2>
                <p className="pre">{event.description}</p>
                {event.otherFees ? <p className="hint">その他: {event.otherFees}</p> : null}
              </div>
            ) : null}
            <button type="button" className="btn btn-secondary" onClick={() => setParams({ tab: "songs" })}>
              希望曲リストを見る
            </button>
            <button type="button" className="btn btn-primary" onClick={() => setParams({ tab: "songs" })}>
              希望曲を挙げる
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => setShowPeople(true)}>
              参加者 {event.memberCount} / {event.capacity}人
            </button>
            {manager && !event.isPast ? (
              <Link className="btn btn-secondary" to={`/events/${event.id}/edit`}>
                内容を編集
              </Link>
            ) : null}
          </div>
        </section>
      ) : null}

      {showPeople ? (
        <Sheet title="参加者" onClose={() => setShowPeople(false)}>
          <ErrorText>{actionError}</ErrorText>
          <ul className="people">
            {people.map((person) => (
              <li key={person.userId}>
                <strong>{person.displayName}</strong>
                <span className="badge">{ROLE_LABEL[person.role]}</span>
                {person.email ? <p className="hint">{person.email}</p> : null}
                {!event.isPast && event.myRole === "organizer" && person.role !== "organizer" ? (
                  <div className="row-buttons">
                    {person.role === "participant" ? (
                      <button type="button" className="btn btn-secondary" onClick={() => void setRole(person.userId, "co-organizer")}>
                        共同管理者にする
                      </button>
                    ) : (
                      <button type="button" className="btn btn-secondary" onClick={() => void setRole(person.userId, "participant")}>
                        参加者に戻す
                      </button>
                    )}
                    <button type="button" className="btn btn-danger" onClick={() => void removePerson(person.userId)}>
                      外す
                    </button>
                  </div>
                ) : null}
                {!event.isPast && event.myRole === "co-organizer" && person.role === "participant" ? (
                  <button type="button" className="btn btn-danger" onClick={() => void removePerson(person.userId)}>
                    外す
                  </button>
                ) : null}
                {!event.isPast && person.userId === profile?.id && person.role !== "organizer" ? (
                  <button type="button" className="btn btn-secondary" onClick={() => void removePerson(person.userId)}>
                    参加をやめる
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
          {event.myRole === "organizer" ? (
            <p className="hint">参加した人を共同管理者にできます。招待は「招待」タブから渡せます。</p>
          ) : null}
        </Sheet>
      ) : null}
    </main>
  );
}
