import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { User } from "../shared/types";
import { api } from "./api";
import { savedCrawls } from "./storage";

interface AuthState {
  /** undefined while the first check is in flight */
  user: User | null | undefined;
  /** True for the owner account(s) allowed to see /stats. */
  isAdmin: boolean;
  /** Resolves to a challenge when two-step login needs a code next (then call loginWithCode). */
  login: (email: string, password: string) => Promise<string | null>;
  loginWithCode: (challenge: string, code: string) => Promise<void>;
  register: (name: string, email: string, password: string, username?: string) => Promise<void>;
  /** Sets a new password from a reset link and logs in (false: two-step login is on, so log in normally). */
  resetPassword: (token: string, password: string) => Promise<boolean>;
  logout: () => Promise<void>;
  /** Re-reads the logged-in user (e.g. after confirming the email address). */
  refresh: () => Promise<void>;
  /** Clears local state after the account has been deleted. */
  forget: () => void;
}

const AuthContext = createContext<AuthState | null>(null);

/** Moves crawls created on this device into the account (best effort). */
async function claimDeviceCrawls() {
  const local = savedCrawls.list().map(({ slug, editToken }) => ({ slug, editToken }));
  if (!local.length) return;
  try {
    await api.claimCrawls(local);
  } catch {
    // Not fatal: they stay editable on this device and can be claimed next login.
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [isAdmin, setIsAdmin] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const r = await api.me();
      setUser(r.user);
      setIsAdmin(r.isAdmin);
    } catch {
      setUser(null);
      setIsAdmin(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const login = useCallback(
    async (email: string, password: string) => {
      const r = await api.login(email, password);
      if (r.challenge) return r.challenge;
      await claimDeviceCrawls();
      setUser(r.user ?? null);
      await refresh();
      return null;
    },
    [refresh],
  );

  const loginWithCode = useCallback(
    async (challenge: string, code: string) => {
      const u = await api.loginTwoFactor(challenge, code);
      await claimDeviceCrawls();
      setUser(u);
      await refresh();
    },
    [refresh],
  );

  const register = useCallback(
    async (name: string, email: string, password: string, username = "") => {
      const u = await api.register(name, email, password, username);
      await claimDeviceCrawls();
      setUser(u);
      await refresh();
    },
    [refresh],
  );

  const resetPassword = useCallback(
    async (token: string, password: string) => {
      const u = await api.resetPassword(token, password);
      if (!u) return false;
      await claimDeviceCrawls();
      setUser(u);
      await refresh();
      return true;
    },
    [refresh],
  );

  /** After the account is deleted server-side: forget this device's crawls too. */
  const forget = useCallback(() => {
    savedCrawls.list().forEach((c) => savedCrawls.remove(c.slug));
    setUser(null);
    setIsAdmin(false);
  }, []);

  const logout = useCallback(async () => {
    // Forget this device's edit tokens for crawls that live in the account, so
    // the next person on this phone can't edit them after logging out.
    try {
      const mine = await api.myCrawls();
      mine.forEach((c) => savedCrawls.remove(c.slug));
    } catch {
      // ignore
    }
    await api.logout().catch(() => undefined);
    setUser(null);
    setIsAdmin(false);
  }, []);

  const value = useMemo(
    () => ({ user, isAdmin, login, loginWithCode, register, resetPassword, logout, refresh, forget }),
    [user, isAdmin, login, loginWithCode, register, resetPassword, logout, refresh, forget],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
