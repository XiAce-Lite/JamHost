import { useEffect } from "react";
import { Link, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { useAuth } from "./auth";
import { safeReturnPath } from "./format";
import { EventFormPage } from "./pages/EventFormPage";
import { EventPage } from "./pages/EventPage";
import { HomePage } from "./pages/HomePage";
import { InvitePage } from "./pages/InvitePage";
import { LoginPage } from "./pages/LoginPage";
import { ProfilePage } from "./pages/ProfilePage";

function Shell({ children }: { children: React.ReactNode }) {
  const { profile } = useAuth();
  const local =
    typeof window !== "undefined" && /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname);
  return (
    <div className="app">
      <header className="header">
        <Link to="/" className="brand">
          Jam Host
        </Link>
        {profile ? (
          <div className="who-wrap">
            <Link to="/profile" className="who" aria-describedby="who-tip">
              {profile.displayName}
            </Link>
            <div className="who-tip" id="who-tip" role="tooltip">
              表示名の変更と、この端末の通知オン／オフはここから
            </div>
          </div>
        ) : null}
      </header>
      {local && profile ? (
        <p className="dev-note">
          開発用ログイン: {profile.email || profile.id}
          <a href="/.auth/logout?post_logout_redirect_uri=/login">別のユーザーに切り替える</a>
        </p>
      ) : null}
      {children}
    </div>
  );
}

function RequireAuth({ children }: { children: React.ReactNode }) {
  const auth = useAuth();
  const location = useLocation();
  useEffect(() => {
    if (!auth.loading && !auth.principal) {
      const back = safeReturnPath(`${location.pathname}${location.search}`);
      const local = /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname);
      const target = local
        ? `/login?return=${encodeURIComponent(back)}`
        : `/.auth/login/aad?post_login_redirect_uri=${encodeURIComponent(back)}`;
      window.location.replace(target);
    }
  }, [auth.loading, auth.principal, location.pathname, location.search]);

  if (auth.loading) return <p className="center">読み込み中…</p>;
  if (!auth.principal) return <p className="center">ログイン画面へ移動しています…</p>;
  return <Shell>{children}</Shell>;
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        path="/"
        element={
          <RequireAuth>
            <HomePage />
          </RequireAuth>
        }
      />
      <Route
        path="/profile"
        element={
          <RequireAuth>
            <ProfilePage />
          </RequireAuth>
        }
      />
      <Route
        path="/events/new"
        element={
          <RequireAuth>
            <EventFormPage />
          </RequireAuth>
        }
      />
      <Route
        path="/events/:id/edit"
        element={
          <RequireAuth>
            <EventFormPage />
          </RequireAuth>
        }
      />
      <Route
        path="/events/:id"
        element={
          <RequireAuth>
            <EventPage />
          </RequireAuth>
        }
      />
      <Route
        path="/invite/:token"
        element={
          <RequireAuth>
            <InvitePage />
          </RequireAuth>
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
