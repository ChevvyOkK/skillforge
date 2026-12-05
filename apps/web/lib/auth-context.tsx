"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";
import type { LoginInput, PublicUser, RegisterInput } from "@skillforge/shared";
import { apiPost, createAuthClient } from "./api";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

type AuthStatus = "loading" | "authenticated" | "unauthenticated";

type AuthContextValue = {
  status: AuthStatus;
  user: PublicUser | null;
  login: (input: LoginInput) => Promise<void>;
  register: (input: RegisterInput) => Promise<void>;
  logout: () => Promise<void>;
  api: ReturnType<typeof createAuthClient>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

async function refreshAccessToken(): Promise<string | null> {
  try {
    const res = await fetch(`${API_URL}/api/auth/refresh`, {
      method: "POST",
      credentials: "include",
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data.accessToken as string;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [user, setUser] = useState<PublicUser | null>(null);
  const accessTokenRef = useRef<string | null>(null);
  const refreshInFlight = useRef<Promise<string | null> | null>(null);

  const getAccessToken = useCallback(() => accessTokenRef.current, []);

  const refresh = useCallback(() => {
    refreshInFlight.current ??= refreshAccessToken()
      .then((token) => {
        accessTokenRef.current = token;
        return token;
      })
      .finally(() => { refreshInFlight.current = null; });
    return refreshInFlight.current;
  }, []);

  const api = useMemo(() => createAuthClient(getAccessToken, refresh), [getAccessToken, refresh]);

  useEffect(() => {
    (async () => {
      const token = await refresh();
      if (!token) {
        setStatus("unauthenticated");
        return;
      }
      try {
        const { user: me } = await api.get<{ user: PublicUser }>("/auth/me");
        setUser(me);
        setStatus("authenticated");
      } catch {
        setStatus("unauthenticated");
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const login = useCallback(async (input: LoginInput) => {
    const data = await apiPost<{ user: PublicUser; accessToken: string }>("/auth/login", input);
    accessTokenRef.current = data.accessToken;
    setUser(data.user);
    setStatus("authenticated");
  }, []);

  const register = useCallback(async (input: RegisterInput) => {
    const data = await apiPost<{ user: PublicUser; accessToken: string }>(
      "/auth/register",
      input,
    );
    accessTokenRef.current = data.accessToken;
    setUser(data.user);
    setStatus("authenticated");
  }, []);

  const logout = useCallback(async () => {
    await apiPost("/auth/logout", {}).catch(() => undefined);
    accessTokenRef.current = null;
    setUser(null);
    setStatus("unauthenticated");
  }, []);

  const value = useMemo(
    () => ({ status, user, login, register, logout, api }),
    [status, user, login, register, logout, api],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
