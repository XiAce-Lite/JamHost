import { useEffect } from "react";
import { CircleMarker, MapContainer, Popup, TileLayer } from "react-leaflet";

export function Sheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="grabber" />
        <div className="sheet-head">
          <h2>{title}</h2>
          <button type="button" className="text-btn" onClick={onClose}>
            閉じる
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function timeRank(value: string): number {
  const [hour, minute] = value.split(":").map(Number);
  const minutes = hour * 60 + minute;
  const ten = 10 * 60;
  return minutes >= ten ? minutes - ten : minutes + (24 * 60 - ten);
}

const TIMES: string[] = [];
for (let hour = 0; hour < 24; hour += 1) {
  for (let minute = 0; minute < 60; minute += 5) {
    const total = hour * 60 + minute;
    if (total >= 60 && total <= 7 * 60) continue;
    TIMES.push(`${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`);
  }
}
TIMES.sort((a, b) => timeRank(a) - timeRank(b));

export function TimeField({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  return (
    <label>
      {label}
      <select value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
        {!TIMES.includes(value) && value ? <option value={value}>{value}</option> : null}
        {TIMES.map((time) => (
          <option key={time} value={time}>
            {time}
          </option>
        ))}
      </select>
    </label>
  );
}

export function VenueMap({ lat, lon, name }: { lat: number; lon: number; name: string }) {
  const osm = `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=17/${lat}/${lon}`;
  return (
    <div className="map-wrap">
      <div className="map">
        <MapContainer
          key={`${lat},${lon}`}
          center={[lat, lon]}
          zoom={16}
          scrollWheelZoom={false}
          style={{ height: "100%", width: "100%" }}
        >
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          <CircleMarker
            center={[lat, lon]}
            radius={12}
            pathOptions={{ color: "#0f6b4c", fillColor: "#0f6b4c", fillOpacity: 0.9 }}
          >
            <Popup>{name || "会場"}</Popup>
          </CircleMarker>
        </MapContainer>
      </div>
      <a className="map-link" href={osm} target="_blank" rel="noreferrer">
        OpenStreetMap で開く
      </a>
    </div>
  );
}

export function ErrorText({ children }: { children: React.ReactNode }) {
  if (!children) return null;
  return <p className="error">{children}</p>;
}
