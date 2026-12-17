'use client';

import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useState } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { queryClient, resetQueryCache } from '@/lib/query/queryClient';
import { ensureFreshSession } from '@/lib/api/client';
import { AuthUser, useAuthStore } from '@/store/useAuthStore';
import { playToastSound } from '@/utils/audioHelper';
import { cleanSpeakText, isImportantMessage, speakMessage } from '@/utils/speechHelper';
import { CheckCircle, XCircle, AlertCircle, Info } from 'lucide-react';

interface ToastItem {
  id: number;
  message: string;
  type: 'success' | 'error' | 'warning' | 'info' | string;
}

interface ToastContextValue {
  toast: (
    message: string,
    type?: string,
    options?: { silent?: boolean; forceSpeak?: boolean; speak?: boolean; [k: string]: any },
  ) => void;
}

interface ThemeContextValue {
  theme: 'light' | 'dark';
  toggleTheme: () => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);
const ThemeContext = createContext<ThemeContextValue | null>(null);

export function useAuth() {
  const user = useAuthStore((s) => s.user);
  const loading = useAuthStore((s) => s.loading || !s.isInitialized);
  const setUserState = useAuthStore((s) => s.setUser);
  const logoutUserAction = useAuthStore((s) => s.logoutUser);
  const initializeAuthAction = useAuthStore((s) => s.initializeAuth);
  const refreshSessionUserAction = useAuthStore((s) => s.refreshSessionUser);

  const login = useCallback(
    (userData: AuthUser, _token?: string) => {
      setUserState(userData);
    },
    [setUserState],
  );

  const logout = useCallback(async () => {
    await logoutUserAction();
    resetQueryCache();
  }, [logoutUserAction]);

  const checkAuth = useCallback(() => initializeAuthAction(), [initializeAuthAction]);
  const refreshUser = useCallback(() => refreshSessionUserAction(), [refreshSessionUserAction]);

  return { user, loading, login, logout, checkAuth, refreshUser };
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    return { toast: () => {} };
  }
  return ctx;
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    return { theme: 'light' as const, toggleTheme: () => {} };
  }
  return ctx;
}

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

function InnerProviders({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { user } = useAuth();
  const hydrateFromSessionSnapshotAction = useAuthStore((s) => s.hydrateFromSessionSnapshot);
  const initializeAuthAction = useAuthStore((s) => s.initializeAuth);
  const forceLogoutLocalAction = useAuthStore((s) => s.forceLogoutLocal);

  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const saved = localStorage.getItem('hrms_theme') === 'dark' ? 'dark' : 'light';
    setTheme(saved);
    document.documentElement.setAttribute('data-theme', saved);
    if (saved === 'dark') document.documentElement.classList.add('dark');
    else document.documentElement.classList.remove('dark');
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === 'light' ? 'dark' : 'light';
      if (typeof window !== 'undefined') {
        localStorage.setItem('hrms_theme', next);
        document.documentElement.setAttribute('data-theme', next);
        if (next === 'dark') document.documentElement.classList.add('dark');
        else document.documentElement.classList.remove('dark');
      }
      return next;
    });
  }, []);

  useIsomorphicLayoutEffect(() => {
    hydrateFromSessionSnapshotAction();
  }, [hydrateFromSessionSnapshotAction]);

  useEffect(() => {
    initializeAuthAction();
  }, [initializeAuthAction]);

  useEffect(() => {
    if (!user || typeof window === 'undefined' || typeof document === 'undefined') return;
    const refreshIfNeeded = () => {
      if (document.visibilityState === 'hidden') return;
      void ensureFreshSession(120_000);
    };
    refreshIfNeeded();
    const intervalId = window.setInterval(refreshIfNeeded, 60_000);
    window.addEventListener('focus', refreshIfNeeded);
    document.addEventListener('visibilitychange', refreshIfNeeded);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', refreshIfNeeded);
      document.removeEventListener('visibilitychange', refreshIfNeeded);
    };
  }, [user]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onUnauthorized = () => {
      forceLogoutLocalAction();
      resetQueryCache();
      router.replace('/login');
    };
    const onCustomToast = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      if (detail?.message) {
        const id = Date.now() + Math.floor(Math.random() * 1000);
        setToasts((prev) => [...prev, { id, message: detail.message, type: detail.type || 'info' }]);
        setTimeout(() => {
          setToasts((prev) => prev.filter((t) => t.id !== id));
        }, 4500);
      }
    };
    window.addEventListener('hrms:unauthorized', onUnauthorized);
    window.addEventListener('hrms:toast', onCustomToast);
    return () => {
      window.removeEventListener('hrms:unauthorized', onUnauthorized);
      window.removeEventListener('hrms:toast', onCustomToast);
    };
  }, [forceLogoutLocalAction, router]);

  const toast = useCallback(
    (message: string, type = 'info', options: { silent?: boolean; forceSpeak?: boolean } = {}) => {
      const id = Date.now() + Math.floor(Math.random() * 1000);
      setToasts((prev) => [...prev, { id, message, type }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);

      if (!options.silent && typeof window !== 'undefined') {
        const soundEnabled =
          user?.sound_enabled !== undefined
            ? Boolean(user.sound_enabled)
            : localStorage.getItem('hrms_sound_enabled') !== 'false';
        const voiceEnabled =
          user?.voice_enabled !== undefined
            ? Boolean(user.voice_enabled)
            : localStorage.getItem('hrms_voice_enabled') !== 'false';
        const volume = Number(
          user?.voice_volume ?? localStorage.getItem('hrms_voice_volume') ?? 1.0,
        );
        const voiceName = String(
          user?.selected_voice ?? localStorage.getItem('hrms_selected_voice') ?? '',
        );

        if (soundEnabled) {
          playToastSound(type, volume);
        }
        if (
          soundEnabled &&
          voiceEnabled &&
          (options.forceSpeak || isImportantMessage(message))
        ) {
          speakMessage(cleanSpeakText(message), volume, true, voiceName).catch(() => {});
        }
      }
    },
    [user],
  );

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme }}>
      <ToastContext.Provider value={{ toast }}>
        {children}
        {toasts.length > 0 && (
          <div className="toast-container">
            {toasts.map((t) => (
              <div key={t.id} className={`toast ${t.type}`}>
                {t.type === 'success' && <CheckCircle size={18} />}
                {t.type === 'error' && <XCircle size={18} />}
                {t.type === 'warning' && <AlertCircle size={18} />}
                {t.type === 'info' && <Info size={18} />}
                <span>{t.message}</span>
              </div>
            ))}
          </div>
        )}
      </ToastContext.Provider>
    </ThemeContext.Provider>
  );
}

export function AppProviders({ children }: { children: React.ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      <InnerProviders>{children}</InnerProviders>
    </QueryClientProvider>
  );
}
