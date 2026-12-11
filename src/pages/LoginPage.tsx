import { Link, Navigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../auth";
import { safeReturnPath } from "../format";

const LOCAL_USERS = [
  { id: "organizer-1", email: "organizer@example.com", name: "主催太郎", label: "主催者として入る" },
  { id: "member-1", email: "member@example.com", name: "参加花", label: "参加者として入る" },
  { id: "stranger-1", email: "stranger@example.com", name: "他人", label: "招待されていない人として入る" },
];

function utf8ToBase64(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function loginLocal(user: { id: string; email: string; name: string }, back: string) {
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
  document.cookie = `StaticWebAppsAuthCookie=${utf8ToBase64(JSON.stringify(payload))}; path=/`;
  window.location.assign(back);
}

export function LoginPage() {
  const auth = useAuth();
  const [params] = useSearchParams();
  const back = safeReturnPath(params.get("return"));
  const local = typeof window !== "undefined" && /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname);
  if (!auth.loading && auth.principal) return <Navigate to={back} replace />;

  const loginHref = `/.auth/login/aad?post_login_redirect_uri=${encodeURIComponent(back)}`;
  return (
    <main className="app login">
      <p className="eyebrow">招待された人だけ</p>
      <h1>Jam Host</h1>
      <p className="lead">希望曲の登録と、空いているパートへの便乗ができます。</p>
      {local ? (
        <>
          <p className="hint">これはローカル開発用のログインです。本番では Microsoft アカウントを使います。</p>
          {LOCAL_USERS.map((user) => (
            <button key={user.id} type="button" className="btn btn-primary" onClick={() => loginLocal(user, back)}>
              {user.label}
            </button>
          ))}
          <p className="hint">表示名はログイン後に変更できます。最初はメールアドレスの @ より前になります。</p>
        </>
      ) : (
        <a className="btn btn-primary" href={loginHref}>
          Microsoft アカウントでログイン
        </a>
      )}
      <p className="hint">
        <Link to="/">ホームへ</Link>
      </p>
    </main>
  );
}
