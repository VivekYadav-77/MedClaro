"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState
} from "react";
import { ApiError, accountsApi } from "@/lib/api";

const SESSION_KEY = "medclaro.session";

export type SessionUser = {
  id?: number;
  username?: string;
  email?: string;
  name?: string;
  first_name?: string;
  last_name?: string;
  full_name?: string;
  display_name?: string;
  avatar_url?: string | null;
  phone_number?: string;
  bio?: string;
  timezone?: string;
  is_staff?: boolean;
  is_superuser?: boolean;
  date_joined?: string;
  last_login?: string | null;
  account_updated_at?: string | null;
};

type StoredSession = {
  token: string;
  user?: SessionUser | null;
};

type SessionContextValue = {
  token: string | null;
  user: SessionUser | null;
  isReady: boolean;
  isSignedIn: boolean;
  signIn: (token: string, user?: SessionUser | null) => void;
  updateUser: (nextUser: SessionUser) => void;
  refreshUser: () => Promise<SessionUser | null>;
  signOut: () => void;
};

const SessionContext = createContext<SessionContextValue | undefined>(undefined);

function readStoredSession(): StoredSession | null {
  if (typeof window === "undefined") return null;

  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as StoredSession) : null;
  } catch {
    window.localStorage.removeItem(SESSION_KEY);
    return null;
  }
}

function writeStoredSession(token: string, user: SessionUser | null) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(SESSION_KEY, JSON.stringify({ token, user }));
}

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [isReady, setIsReady] = useState(false);

  const signOut = useCallback(() => {
    if (token) {
      accountsApi.logout(token).catch(() => {
        // Best-effort server token cleanup.
      });
    }
    setToken(null);
    setUser(null);
    if (typeof window !== "undefined") {
      window.localStorage.removeItem(SESSION_KEY);
    }
  }, [token]);

  useEffect(() => {
    const stored = readStoredSession();
    setToken(stored?.token ?? null);
    setUser(stored?.user ?? null);
    setIsReady(true);

    if (!stored?.token) return;

    let active = true;
    accountsApi
      .me<SessionUser>(stored.token)
      .then((freshUser) => {
        if (!active) return;
        setUser(freshUser);
        writeStoredSession(stored.token, freshUser);
      })
      .catch((error) => {
        if (!active) return;
        if (error instanceof ApiError && error.status === 401) {
          setToken(null);
          setUser(null);
          if (typeof window !== "undefined") {
            window.localStorage.removeItem(SESSION_KEY);
          }
        }
      });

    return () => {
      active = false;
    };
  }, []);

  const signIn = useCallback((nextToken: string, nextUser?: SessionUser | null) => {
    const trimmedToken = nextToken.trim();
    const resolvedUser = nextUser ?? null;
    setToken(trimmedToken);
    setUser(resolvedUser);
    writeStoredSession(trimmedToken, resolvedUser);
  }, []);

  const updateUser = useCallback((nextUser: SessionUser) => {
    setUser(nextUser);
    setToken((currentToken) => {
      if (currentToken) {
        writeStoredSession(currentToken, nextUser);
      }
      return currentToken;
    });
  }, []);

  const refreshUser = useCallback(async () => {
    if (!token) return null;
    const freshUser = await accountsApi.me<SessionUser>(token);
    setUser(freshUser);
    writeStoredSession(token, freshUser);
    return freshUser;
  }, [token]);

  const value = useMemo(
    () => ({
      token,
      user,
      isReady,
      isSignedIn: Boolean(token),
      signIn,
      updateUser,
      refreshUser,
      signOut
    }),
    [isReady, refreshUser, signIn, signOut, token, updateUser, user]
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const context = useContext(SessionContext);
  if (!context) {
    throw new Error("useSession must be used inside SessionProvider");
  }
  return context;
}

export function getUserDisplayName(user?: SessionUser | null): string {
  if (!user) return "Account";
  const full = `${user.first_name ?? ""} ${user.last_name ?? ""}`.trim();
  return user.display_name?.trim() || user.full_name?.trim() || full || user.username || user.email || "Account";
}

export function getUserFirstName(user?: SessionUser | null): string {
  if (!user) return "";
  if (user.first_name?.trim()) return user.first_name.trim();
  if (user.display_name?.trim()) return user.display_name.trim().split(/\s+/)[0] ?? "";
  return user.username?.trim() ?? "";
}

export function isAdminUser(user?: SessionUser | null): boolean {
  return Boolean(user?.is_staff || user?.is_superuser);
}
