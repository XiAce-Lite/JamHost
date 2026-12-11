// swa start 起動中に、モックユーザー3人で招待・希望曲・拒否を確認する。
const base = process.env.SWA_BASE || "http://127.0.0.1:4280";

function cookie(user) {
  const payload = {
    identityProvider: "aad",
    userId: user.id,
    userDetails: user.email,
    userRoles: ["anonymous", "authenticated"],
    claims: [
      { typ: "name", val: user.name },
      { typ: "email", val: user.email },
    ],
  };
  return `StaticWebAppsAuthCookie=${Buffer.from(JSON.stringify(payload)).toString("base64")}`;
}

async function call(user, method, path, body) {
  const headers = { "content-type": "application/json" };
  if (user) headers.cookie = cookie(user);
  const response = await fetch(base + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "manual",
  });
  const text = await response.text();
  let json = text;
  try {
    json = JSON.parse(text);
  } catch {
    json = text.slice(0, 180);
  }
  return { status: response.status, location: response.headers.get("location"), json };
}

const organizer = { id: "organizer-1", email: "organizer@example.com", name: "主催太郎" };
const member = { id: "member-1", email: "member@example.com", name: "参加花" };
const stranger = { id: "stranger-1", email: "stranger@example.com", name: "他人" };

const eventBody = {
  title: "金曜ジャム",
  date: "2026-12-20",
  openTime: "18:30",
  startTime: "19:00",
  endTime: "22:00",
  venueName: "渋谷スタジオ",
  address: "東京都渋谷区道玄坂2-1",
  lat: 35.658,
  lon: 139.698,
  participationFee: 1500,
  firstDrinkPrice: 600,
  requiredOrder: "1drink",
  otherFees: "",
  description: "初心者歓迎",
  capacity: 30,
};

function assert(condition, message, extra) {
  if (!condition) {
    console.error("FAIL", message, extra ?? "");
    process.exit(1);
  }
  console.log("OK", message);
}

const anonHome = await call(null, "GET", "/");
assert(anonHome.status === 302 && (anonHome.location || "").includes("/login"), "未ログインの画面はログインへ", anonHome);

const created = await call(organizer, "POST", "/api/events", eventBody);
assert(created.status === 201 && created.json?.id, "主催者がセッションを作成", created);
const eventId = created.json.id;

const invite = await call(organizer, "POST", `/api/events/${eventId}/invites`, {});
assert(invite.status === 201 && invite.json?.token, "招待リンクを発行", invite);
const token = invite.json.token;

const accepted = await call(member, "POST", `/api/invites/${token}/accept`, {});
assert(accepted.status === 200 && accepted.json?.eventId === eventId, "2人目が招待を受諾", accepted);

const song = await call(member, "POST", `/api/events/${eventId}/songs`, {
  title: "夜に駆ける",
  artist: "YOASOBI",
  musicalKey: "Am",
  notes: "",
  referenceUrl: "",
  parts: [{ part: "Vo", transferable: false }],
});
assert(song.status === 201, "希望曲を登録", song);

const joined = await call(organizer, "POST", `/api/events/${eventId}/songs/${song.json.id}/join`, {
  parts: [{ part: "Gt1", transferable: true }],
});
assert(joined.status === 200 && joined.json.parts.some((part) => part.part === "Gt1"), "空いているパートに便乗", joined);

const blockedPart = await call(organizer, "POST", `/api/events/${eventId}/songs/${song.json.id}/join`, {
  parts: [{ part: "Vo" }],
});
assert(blockedPart.status === 409, "埋まっているパートは拒否", blockedPart);

const hidden = await call(stranger, "GET", `/api/events/${eventId}`);
assert(hidden.status === 404, "未招待は詳細 404", hidden);

const list = await call(stranger, "GET", "/api/events?includePast=true");
assert(
  list.status === 200 && list.json.organizing.length === 0 && list.json.participating.length === 0,
  "未招待の一覧には出ない",
  list,
);

console.log("local flow passed", { eventId, token });
