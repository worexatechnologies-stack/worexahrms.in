import { create } from 'zustand';
import type { UserRole } from '@hrms/shared-types';
import { authAPI, hasCsrfSessionCookie } from '@/lib/api/client';
import {
  clearSensitiveDashboardCache,
  clearStoredAccessToken,
  getStoredAuthUserSnapshot,
  setStoredAuthUserSnapshot,
} from '@/lib/auth/token-storage';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  company_id: string;
  company_name: string;
  company_slug: string;
  company_db?: string;
  branch?: string | null;
  department?: string | null;
  profile_image?: string | null;
  sound_enabled?: boolean;
  voice_enabled?: boolean;
  voice_volume?: number;
  selected_voice?: string;
  [key: string]: any;
}

export interface AuthStoreState {
  user: AuthUser | null;
  loading: boolean;
  isInitialized: boolean;
  error: string | null;
  soundEnabled: boolean;
  voiceEnabled: boolean;
  voiceVolume: number;
  selectedVoice: string;

  hydrateFromSessionSnapshot: () => AuthUser | null;
  initializeAuth: () => Promise<AuthUser | null>;
  refreshSessionUser: () => Promise<AuthUser | null>;
  loginUser: (credentials: {
    email: string;
    password: string;
    company?: string;
    [key: string]: any;
  }) => Promise<AuthUser>;
  logoutUser: () => Promise<void>;
  setUser: (user: AuthUser | null) => void;
  setSoundEnabled: (enabled: boolean) => void;
  setVoiceEnabled: (enabled: boolean) => void;
  setVoiceVolume: (volume: number) => void;
  setSelectedVoice: (voice: string) => void;
  clearAuthError: () => void;
  forceLogoutLocal: () => void;
  addToast: (message: string, type?: string) => void;
}

function syncPreferencesToStorage(u: AuthUser | null) {
  if (typeof window === 'undefined' || !u) return;
  try {
    localStorage.setItem('hrms_sound_enabled', u.sound_enabled !== false ? 'true' : 'false');
    localStorage.setItem('hrms_voice_enabled', u.voice_enabled !== false ? 'true' : 'false');
    if (u.voice_volume !== undefined) {
      localStorage.setItem('hrms_voice_volume', String(u.voice_volume));
    }
    if (u.selected_voice !== undefined) {
      localStorage.setItem('hrms_selected_voice', u.selected_voice || '');
    }
  } catch {}
}

export const useAuthStore = create<AuthStoreState>((set, get) => ({
  user: null,
  loading: true,
  isInitialized: false,
  error: null,
  soundEnabled: true,
  voiceEnabled: true,
  voiceVolume: 0.8,
  selectedVoice: '',

  hydrateFromSessionSnapshot: () => {
    if (typeof window === 'undefined') return null;
    if (!hasCsrfSessionCookie()) {
      clearSensitiveDashboardCache();
      set({ user: null, loading: false, isInitialized: true });
      return null;
    }
    const snap = getStoredAuthUserSnapshot<AuthUser>();
    if (!snap || !snap.id) return null;
    set({
      user: snap,
      loading: false,
      isInitialized: true,
      soundEnabled: snap.sound_enabled !== false,
      voiceEnabled: snap.voice_enabled !== false,
      voiceVolume: Number(snap.voice_volume ?? 0.8),
      selectedVoice: String(snap.selected_voice || ''),
    });
    return snap;
  },

  initializeAuth: async () => {
    clearStoredAccessToken();
    if (typeof document !== 'undefined' && !hasCsrfSessionCookie()) {
      clearSensitiveDashboardCache();
      set({ user: null, loading: false, isInitialized: true });
      return null;
    }
    const hasWarmSnapshot = Boolean(get().user?.id);
    if (!hasWarmSnapshot) {
      set({ loading: true });
    }
    try {
      const res = await authAPI.me();
      const u = (res.data?.data?.user || res.data?.user || res.data?.data) as AuthUser | undefined;
      if (!u || !u.id) {
        clearSensitiveDashboardCache();
        set({ user: null, loading: false, isInitialized: true });
        return null;
      }
      syncPreferencesToStorage(u);
      setStoredAuthUserSnapshot(u);
      set({
        user: u,
        loading: false,
        isInitialized: true,
        soundEnabled: u.sound_enabled !== false,
        voiceEnabled: u.voice_enabled !== false,
        voiceVolume: Number(u.voice_volume ?? 0.8),
        selectedVoice: String(u.selected_voice || ''),
      });
      return u;
    } catch {
      clearSensitiveDashboardCache();
      set({ user: null, loading: false, isInitialized: true });
      return null;
    }
  },

  refreshSessionUser: async () => {
    try {
      const res = await authAPI.me();
      const u = (res.data?.data?.user || res.data?.user || res.data?.data) as AuthUser | undefined;
      if (!u || !u.id) return null;
      syncPreferencesToStorage(u);
      setStoredAuthUserSnapshot(u);
      set({ user: u });
      return u;
    } catch {
      return null;
    }
  },

  loginUser: async (credentials) => {
    set({ error: null });
    try {
      const res = await authAPI.login(credentials);
      const data = res.data?.data || res.data;
      clearStoredAccessToken();
      const u = data?.user as AuthUser;
      syncPreferencesToStorage(u);
      setStoredAuthUserSnapshot(u);
      set({
        user: u,
        loading: false,
        isInitialized: true,
        error: null,
        soundEnabled: u?.sound_enabled !== false,
        voiceEnabled: u?.voice_enabled !== false,
        voiceVolume: Number(u?.voice_volume ?? 0.8),
        selectedVoice: String(u?.selected_voice || ''),
      });
      return u;
    } catch (err: any) {
      const message = String(err?.response?.data?.message || 'Invalid credentials.');
      set({ error: message });
      throw err;
    }
  },

  logoutUser: async () => {
    try {
      await authAPI.logout();
    } catch {}
    clearStoredAccessToken();
    clearSensitiveDashboardCache();
    set({ user: null, loading: false, isInitialized: true });
  },

  setUser: (u) => {
    syncPreferencesToStorage(u);
    setStoredAuthUserSnapshot(u);
    set((state) => ({
      user: u,
      isInitialized: true,
      loading: false,
      soundEnabled: u ? u.sound_enabled !== false : state.soundEnabled,
      voiceEnabled: u ? u.voice_enabled !== false : state.voiceEnabled,
      voiceVolume: u ? Number(u.voice_volume ?? 0.8) : state.voiceVolume,
      selectedVoice: u ? String(u.selected_voice || '') : state.selectedVoice,
    }));
  },

  setSoundEnabled: (enabled) => {
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('hrms_sound_enabled', enabled ? 'true' : 'false');
      } catch {}
    }
    set((state) => ({
      soundEnabled: enabled,
      user: state.user ? { ...state.user, sound_enabled: enabled } : null,
    }));
  },

  setVoiceEnabled: (enabled) => {
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('hrms_voice_enabled', enabled ? 'true' : 'false');
      } catch {}
    }
    set((state) => ({
      voiceEnabled: enabled,
      user: state.user ? { ...state.user, voice_enabled: enabled } : null,
    }));
  },

  setVoiceVolume: (volume) => {
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('hrms_voice_volume', String(volume));
      } catch {}
    }
    set((state) => ({
      voiceVolume: volume,
      user: state.user ? { ...state.user, voice_volume: volume } : null,
    }));
  },

  setSelectedVoice: (voice) => {
    const cleanVoice = voice || '';
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('hrms_selected_voice', cleanVoice);
      } catch {}
    }
    set((state) => ({
      selectedVoice: cleanVoice,
      user: state.user ? { ...state.user, selected_voice: cleanVoice } : null,
    }));
  },

  clearAuthError: () => set({ error: null }),

  forceLogoutLocal: () => {
    clearStoredAccessToken();
    clearSensitiveDashboardCache();
    set({ user: null, loading: false, isInitialized: true });
  },

  addToast: (message, type = 'info') => {
    if (typeof window !== 'undefined' && message) {
      try {
        window.dispatchEvent(new CustomEvent('hrms:toast', { detail: { message, type } }));
      } catch {}
    }
  },
}));
