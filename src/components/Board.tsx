import { useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError } from "../api";
import { useAuth } from "../auth";
import { ErrorText } from "./ui";

const PART_TRANSFER_TOPIC_ID = "part-transfer";
const PART_TRANSFER_TOPIC_TITLE = "パート譲渡の相談";

interface Topic {
  id: string;
  title: string;
  createdByName: string;
  updatedAt: string;
  unreadMentions: number;
  pinned?: boolean;
  canDelete?: boolean;
}

interface BoardList {
  topics: Topic[];
  unreadCount: number;
  unreadTopicIds: string[];
}

interface Message {
  id: string;
  userId: string;
  displayName: string;
  body: string;
  mentionUserIds: string[];
  createdAt: string;
}

export function Board({
  eventId,
  people,
  isPast,
  seed,
  onSeedConsumed,
  onUnread,
}: {
  eventId: string;
  people: { userId: string; displayName: string }[];
  isPast: boolean;
  seed: { title: string; body: string } | null;
  onSeedConsumed: () => void;
  onUnread: (count: number) => void;
}) {
  const { profile } = useAuth();
  const [topics, setTopics] = useState<Topic[]>([]);
  const [activeId, setActiveId] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [title, setTitle] = useState("");
  const [draft, setDraft] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const composerRef = useRef<HTMLTextAreaElement>(null);

  async function loadTopics(preferId?: string) {
    const data = await api<BoardList>(`/api/events/${eventId}/board/topics`);
    setTopics(data.topics);
    onUnread(data.unreadCount);
    const next = preferId && data.topics.some((topic) => topic.id === preferId) ? preferId : data.topics[0]?.id ?? "";
    setActiveId(next);
    return data;
  }

  useEffect(() => {
    let cancel = false;
    loadTopics()
      .catch((caught) => {
        if (!cancel) setError(caught instanceof ApiError ? caught.message : "掲示板を読み込めませんでした");
      });
    return () => {
      cancel = true;
    };
    // load once per event
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId]);

  useEffect(() => {
    if (!seed) return;
    const fixed =
      topics.find((topic) => topic.id === PART_TRANSFER_TOPIC_ID) ??
      topics.find((topic) => topic.title === PART_TRANSFER_TOPIC_TITLE);
    if (!fixed) return;
    setCreating(false);
    setActiveId(fixed.id);
    setDraft(seed.body);
    onSeedConsumed();
    requestAnimationFrame(() => {
      composerRef.current?.focus();
      composerRef.current?.scrollIntoView({ block: "nearest" });
    });
  }, [seed, topics, onSeedConsumed]);

  function clearDraft() {
    setDraft("");
    setTitle("");
    onSeedConsumed();
  }

  useEffect(() => {
    if (!activeId) {
      setMessages([]);
      return;
    }
    let cancel = false;
    api<{ messages: Message[] }>(`/api/events/${eventId}/board/topics/${activeId}/messages`)
      .then(async (data) => {
        if (cancel) return;
        setMessages(data.messages);
        await api(`/api/events/${eventId}/board/topics/${activeId}/read`, { method: "POST", body: "{}" });
        const list = await api<BoardList>(`/api/events/${eventId}/board/topics`);
        if (!cancel) {
          setTopics(list.topics);
          onUnread(list.unreadCount);
        }
      })
      .catch((caught) => {
        if (!cancel) setError(caught instanceof ApiError ? caught.message : "メッセージを読み込めませんでした");
      });
    return () => {
      cancel = true;
    };
  }, [activeId, eventId, onUnread]);

  const names = useMemo(() => people.map((person) => person.displayName).filter(Boolean), [people]);

  function renderBody(body: string) {
    const parts = body.split(/(@[^\s@]+)/g);
    return parts.map((part, index) =>
      part.startsWith("@") && (part.toLowerCase() === "@all" || names.some((name) => part === `@${name}`)) ? (
        <span key={index} className="mention">
          {part}
        </span>
      ) : (
        <span key={index}>{part}</span>
      ),
    );
  }

  async function createTopic() {
    setError("");
    try {
      const created = await api<{ topic: { id: string } }>(`/api/events/${eventId}/board/topics`, {
        method: "POST",
        body: JSON.stringify({ title, body: draft }),
      });
      setCreating(false);
      setTitle("");
      setDraft("");
      await loadTopics(created.topic.id);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "トピックを作れませんでした");
    }
  }

  async function send() {
    if (!activeId || !draft.trim()) return;
    setError("");
    try {
      await api(`/api/events/${eventId}/board/topics/${activeId}/messages`, {
        method: "POST",
        body: JSON.stringify({ body: draft }),
      });
      setDraft("");
      const data = await api<{ messages: Message[] }>(`/api/events/${eventId}/board/topics/${activeId}/messages`);
      setMessages(data.messages);
      await loadTopics(activeId);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "送信できませんでした");
    }
  }

  async function removeTopic(topic: Topic) {
    if (!window.confirm(`「${topic.title}」を削除しますか？このトピックのメッセージも消えます。`)) return;
    setError("");
    try {
      await api(`/api/events/${eventId}/board/topics/${topic.id}`, { method: "DELETE" });
      const data = await api<BoardList>(`/api/events/${eventId}/board/topics`);
      setTopics(data.topics);
      onUnread(data.unreadCount);
      if (activeId !== topic.id) return;
      const next = data.topics[0];
      setActiveId(next?.id ?? "");
      if (!next) setMessages([]);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "削除できませんでした");
    }
  }

  function insertMention(name: string) {
    setDraft((current) => `${current}${current && !current.endsWith(" ") ? " " : ""}@${name} `);
  }

  return (
    <section className="board">
      <div className="topic-list">
        <button type="button" className="btn btn-primary" disabled={isPast} onClick={() => setCreating(true)}>
          + 新しいトピック
        </button>
        {topics.length === 0 ? <p className="muted">まだトピックはありません。</p> : null}
        {topics.map((topic) => (
          <div key={topic.id} className={topic.id === activeId ? "topic on" : "topic"}>
            <button type="button" className="topic-open" onClick={() => setActiveId(topic.id)}>
              <strong>{topic.title}</strong>
              {topic.pinned ? <small>固定</small> : null}
              {topic.unreadMentions > 0 ? <span className="tab-badge">{topic.unreadMentions}</span> : null}
              {!topic.pinned && topic.createdByName ? <small>{topic.createdByName}</small> : null}
            </button>
            {topic.canDelete ? (
              <button type="button" className="text-btn danger" onClick={() => void removeTopic(topic)}>
                削除
              </button>
            ) : null}
          </div>
        ))}
      </div>
      <div className="thread">
        <ErrorText>{error}</ErrorText>
        {creating ? (
          <div className="card">
            <h2>新しいトピック</h2>
            <label>
              タイトル
              <input value={title} maxLength={80} placeholder="例: 全体連絡" onChange={(event) => setTitle(event.target.value)} />
            </label>
            <label>
              最初のメッセージ（任意）
              <textarea value={draft} maxLength={2000} onChange={(event) => setDraft(event.target.value)} />
            </label>
            <MentionBar people={people} myId={profile?.id ?? ""} onPick={insertMention} />
            <button type="button" className="btn btn-primary" disabled={!title.trim()} onClick={() => void createTopic()}>
              作成する
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setCreating(false);
                clearDraft();
              }}
            >
              やめる
            </button>
          </div>
        ) : (
          <>
            <div className="messages">
              {messages.map((message) => {
                const mine = message.userId === profile?.id;
                return (
                  <div key={message.id} className={mine ? "bubble-row mine" : "bubble-row"}>
                    <div className={mine ? "bubble mine" : "bubble"}>
                      {mine ? null : <strong>{message.displayName}</strong>}
                      <p>{renderBody(message.body)}</p>
                      <small>{new Date(message.createdAt).toLocaleString("ja-JP")}</small>
                    </div>
                  </div>
                );
              })}
            </div>
            {isPast ? (
              <p className="hint">終了したセッションの掲示板は見るだけです。</p>
            ) : activeId ? (
              <div className="composer">
                <textarea
                  ref={composerRef}
                  value={draft}
                  maxLength={2000}
                  placeholder="メッセージ"
                  onChange={(event) => setDraft(event.target.value)}
                />
                <MentionBar people={people} myId={profile?.id ?? ""} onPick={insertMention} />
                <button type="button" className="btn btn-primary" disabled={!draft.trim()} onClick={() => void send()}>
                  送信
                </button>
                {draft ? (
                  <button type="button" className="btn btn-secondary" onClick={clearDraft}>
                    やめる
                  </button>
                ) : null}
              </div>
            ) : (
              <p className="muted">トピックを選ぶか、新しく作ってください。</p>
            )}
          </>
        )}
      </div>
    </section>
  );
}

function MentionBar({
  people,
  myId,
  onPick,
}: {
  people: { userId: string; displayName: string }[];
  myId: string;
  onPick: (name: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mention-bar">
      <button type="button" className="text-btn" onClick={() => onPick("all")}>
        @all
      </button>
      <button type="button" className="text-btn" onClick={() => setOpen((value) => !value)}>
        @メンション
      </button>
      {open ? (
        <div className="mention-menu">
          {people
            .filter((person) => person.userId !== myId)
            .map((person) => (
              <button
                key={person.userId}
                type="button"
                onClick={() => {
                  onPick(person.displayName);
                  setOpen(false);
                }}
              >
                @{person.displayName}
              </button>
            ))}
        </div>
      ) : null}
    </div>
  );
}
