import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, ApiError } from "../api";
import { ErrorText, Sheet, TimeField, VenueMap } from "../components/ui";
import { ORDER_OPTIONS, defaultEventDate } from "../format";
import type { EventDetail, GeoHit, RequiredOrder } from "../types";

function moneyText(value: number | null): string {
  return value === null ? "" : String(value);
}

function parseMoney(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (!/^\d+$/.test(trimmed) || Number(trimmed) > 1_000_000) {
    throw new ApiError(400, "料金は0以上の整数で入力してください", {});
  }
  return Number(trimmed);
}

export function EventFormPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const editing = Boolean(id);
  const [loading, setLoading] = useState(editing);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(defaultEventDate());
  const [openTime, setOpenTime] = useState("18:30");
  const [startTime, setStartTime] = useState("19:00");
  const [endTime, setEndTime] = useState("22:00");
  const [venueName, setVenueName] = useState("");
  const [address, setAddress] = useState("");
  const [lat, setLat] = useState<number | null>(null);
  const [lon, setLon] = useState<number | null>(null);
  const [geoLabel, setGeoLabel] = useState("");
  const [fee, setFee] = useState("");
  const [drink, setDrink] = useState("");
  const [requiredOrder, setRequiredOrder] = useState<RequiredOrder>("1drink");
  const [otherFees, setOtherFees] = useState("");
  const [description, setDescription] = useState("");
  const [capacity, setCapacity] = useState("30");
  const [minutes, setMinutes] = useState("10");
  const [joinUnlockDate, setJoinUnlockDate] = useState("");
  const [myRole, setMyRole] = useState<EventDetail["myRole"] | null>(null);
  const [isPast, setIsPast] = useState(false);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    if (!id) return;
    let cancel = false;
    api<EventDetail>(`/api/events/${id}`)
      .then((event) => {
        if (cancel) return;
        setTitle(event.title);
        setDate(event.date);
        setOpenTime(event.openTime);
        setStartTime(event.startTime);
        setEndTime(event.endTime);
        setVenueName(event.venueName);
        setAddress(event.address);
        setLat(event.lat);
        setLon(event.lon);
        setFee(moneyText(event.participationFee));
        setDrink(moneyText(event.firstDrinkPrice));
        setRequiredOrder(event.requiredOrder);
        setOtherFees(event.otherFees);
        setDescription(event.description);
        setCapacity(String(event.capacity));
        setMinutes(String(event.estimatedSongMinutes ?? 10));
        setJoinUnlockDate(event.joinUnlockDate ?? "");
        setMyRole(event.myRole);
        setIsPast(event.isPast);
      })
      .catch((caught) => {
        if (!cancel) setError(caught instanceof ApiError ? caught.message : "読み込めませんでした");
      })
      .finally(() => {
        if (!cancel) setLoading(false);
      });
    return () => {
      cancel = true;
    };
  }, [id]);

  async function searchMap() {
    setError("");
    setSearching(true);
    try {
      const hit = await api<GeoHit>(`/api/geocode?q=${encodeURIComponent(address)}`);
      setLat(hit.lat);
      setLon(hit.lon);
      setGeoLabel(hit.displayName);
    } catch (caught) {
      setLat(null);
      setLon(null);
      setGeoLabel("");
      setError(caught instanceof ApiError ? caught.message : "地図を検索できませんでした");
    } finally {
      setSearching(false);
    }
  }

  async function save() {
    setError("");
    setSaving(true);
    try {
      const capacityNumber = Number(capacity);
      if (!Number.isInteger(capacityNumber) || capacityNumber < 1 || capacityNumber > 30) {
        throw new ApiError(400, "定員は1〜30人です", {});
      }
      const body = {
        title,
        date,
        openTime,
        startTime,
        endTime,
        venueName,
        address,
        lat,
        lon,
        participationFee: parseMoney(fee),
        firstDrinkPrice: parseMoney(drink),
        requiredOrder,
        otherFees,
        description,
        capacity: capacityNumber,
        estimatedSongMinutes: Number(minutes),
        joinUnlockDate: joinUnlockDate.trim() || null,
      };
      const saved = editing
        ? await api<EventDetail>(`/api/events/${id}`, { method: "PUT", body: JSON.stringify(body) })
        : await api<EventDetail>("/api/events", { method: "POST", body: JSON.stringify(body) });
      navigate(`/events/${saved.id}`);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "保存できませんでした");
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!id) return;
    setSaving(true);
    setError("");
    try {
      await api(`/api/events/${id}`, { method: "DELETE" });
      navigate("/");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "削除できませんでした");
      setSaving(false);
    }
  }

  if (loading) return <p className="center">読み込み中…</p>;
  const locked = isPast || (editing && myRole !== "organizer" && myRole !== "co-organizer");

  return (
    <main>
      <Link className="back" to={id ? `/events/${id}` : "/"}>
        ← 戻る
      </Link>
      <h1>{editing ? "セッションを編集" : "新しいセッション"}</h1>
      {isPast ? <p className="banner">終了したセッションは変更できません。</p> : null}
      {editing && myRole === "participant" ? <p className="banner">編集は管理者だけができます。</p> : null}
      <ErrorText>{error}</ErrorText>

      <section className="form-section">
        <h2>基本情報</h2>
        <label>
          タイトル
          <input value={title} disabled={locked} maxLength={80} placeholder="金曜アコースティック" onChange={(event) => setTitle(event.target.value)} />
        </label>
        <label>
          日付
          <input type="date" value={date} disabled={locked} onChange={(event) => setDate(event.target.value)} />
        </label>
        <div className="time-grid">
          <TimeField label="OPEN" value={openTime} disabled={locked} onChange={setOpenTime} />
          <TimeField label="START" value={startTime} disabled={locked} onChange={setStartTime} />
          <TimeField label="END" value={endTime} disabled={locked} onChange={setEndTime} />
        </div>
        <p className="hint">5分単位です。1:00〜7:00は選べません。一覧は10:00から始まります。</p>
      </section>

      <section className="form-section">
        <h2>場所</h2>
        <label>
          会場名
          <input value={venueName} disabled={locked} maxLength={80} placeholder="会場名を入力してください" onChange={(event) => setVenueName(event.target.value)} />
        </label>
        <label>
          住所
          <input
            value={address}
            disabled={locked}
            maxLength={200}
            placeholder="住所を入力してください"
            onChange={(event) => {
              setAddress(event.target.value);
              setLat(null);
              setLon(null);
              setGeoLabel("");
            }}
          />
        </label>
        <button type="button" className="btn btn-secondary" disabled={locked || searching || !address.trim()} onClick={() => void searchMap()}>
          {searching ? "検索中…" : "地図で探す"}
        </button>
        {geoLabel ? <p className="hint">見つかった場所: {geoLabel}</p> : null}
        {lat !== null && lon !== null ? <VenueMap lat={lat} lon={lon} name={venueName || title} /> : <p className="hint">地図は、住所を検索すると表示されます。</p>}
      </section>

      <section className="form-section">
        <h2>費用</h2>
        <label>
          参加費（円）
          <input inputMode="numeric" value={fee} disabled={locked} placeholder="例: 2000" onChange={(event) => setFee(event.target.value)} />
        </label>
        <label>
          1stドリンク料金（円）
          <input inputMode="numeric" value={drink} disabled={locked} placeholder="例: 600" onChange={(event) => setDrink(event.target.value)} />
        </label>
        <label>
          要オーダー
          <select value={requiredOrder} disabled={locked} onChange={(event) => setRequiredOrder(event.target.value as RequiredOrder)}>
            {ORDER_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          その他料金
          <input value={otherFees} disabled={locked} maxLength={200} placeholder="例: 会場費、機材費など" onChange={(event) => setOtherFees(event.target.value)} />
        </label>
        <label>
          定員（最大30人）
          <input inputMode="numeric" value={capacity} disabled={locked} onChange={(event) => setCapacity(event.target.value)} />
        </label>
        <label>
          1曲あたりの想定時間（分）
          <input inputMode="numeric" value={minutes} disabled={locked} onChange={(event) => setMinutes(event.target.value)} />
        </label>
        <label>
          便乗解禁日（任意）
          <input type="date" value={joinUnlockDate} disabled={locked} onChange={(event) => setJoinUnlockDate(event.target.value)} />
        </label>
        <p className="hint">空欄ならいつでも便乗できます。日付を入れると、その日（日本時間の 0:00）以降に空パートへの便乗ができます。希望曲の列挙だけ先に進める運用向けです。</p>
      </section>

      <section className="form-section">
        <h2>備考</h2>
        <label>
          説明・備考
          <textarea value={description} disabled={locked} maxLength={4000} placeholder="参加費に含まれるもの、キャンセルなど" onChange={(event) => setDescription(event.target.value)} />
        </label>
      </section>

      {locked ? null : (
        <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void save()}>
          {saving ? "保存中…" : "保存する"}
        </button>
      )}
      {editing && myRole === "organizer" ? (
        <button type="button" className="btn btn-danger" onClick={() => setConfirmDelete(true)}>
          このセッションを削除
        </button>
      ) : null}
      {confirmDelete ? (
        <Sheet title="セッションを削除しますか？" onClose={() => setConfirmDelete(false)}>
          <p>参加者の一覧からも消えます。記録は残りますが、この画面から元に戻すことはできません。</p>
          <button type="button" className="btn btn-danger" disabled={saving} onClick={() => void remove()}>
            削除する
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => setConfirmDelete(false)}>
            やめる
          </button>
        </Sheet>
      ) : null}
    </main>
  );
}
