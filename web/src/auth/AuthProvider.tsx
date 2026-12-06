import { useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { apiFetch, onUnauthorized } from "../lib/api.ts";

export interface AdminUser {
  id: string;
  email: string;
  name: string;
}

export interface AuthContextValue {
  admin: AdminUser | null;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<AdminUser>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [admin, setAdmin] = useState<AdminUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let active = true;
    apiFetch<{ admin: AdminUser }>("/api/auth/me", { skipUnauthorizedEvent: true })
      .then((res) => {
        if (active) {
          setAdmin(res.admin);
        }
      })
      .catch(() => {
        if (active) {
          setAdmin(null);
        }
      })
      .finally(() => {
        if (active) {
          setIsLoading(false);
        }
      });

    const unsubscribe = onUnauthorized(() => {
      setAdmin(null);
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const login = useCallback(async (email: string, password: string): Promise<AdminUser> => {
    const res = await apiFetch<{ admin: AdminUser }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
      skipUnauthorizedEvent: true,
    });
    setAdmin(res.admin);
    return res.admin;
  }, []);

  const logout = useCallback(async (): Promise<void> => {
    try {
      await apiFetch<void>("/api/auth/logout", {
        method: "POST",
        skipUnauthorizedEvent: true,
      });
    } finally {
      setAdmin(null);
      queryClient.clear();
    }
  }, [queryClient]);

  return (
    <AuthContext.Provider value={{ admin, isLoading, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth harus dipakai di dalam AuthProvider.");
  }
  return ctx;
}
