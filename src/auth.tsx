import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api, ApiError } from "./api";
import type { ClientPrincipal, Profile } from "./types";

interface AuthState {
  loading: boolean;
  principal: ClientPrincipal | null;
  profile: Profile | null;
  error: string;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [principal, setPrincipal] = useState<ClientPrincipal | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    const me = await fetch("/.auth/me", { credentials: "include" })
      .then((response) => response.json() as Promise<{ clientPrincipal?: ClientPrincipal | null }>)
      .catch(() => null);
    const next = me?.clientPrincipal ?? null;
    if (!next?.userRoles?.includes("authenticated")) {
      setPrincipal(null);
      setProfile(null);
      setLoading(false);
      return;
    }
    setPrincipal(next);
    try {
      setProfile(await api<Profile>("/api/me"));
      setError("");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "プロフィールを読み込めませんでした");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return <AuthContext.Provider value={{ loading, principal, profile, error, refresh }}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const value = useContext(AuthContext);
  if (!value) throw new Error("AuthProvider が必要です");
  return value;
}
