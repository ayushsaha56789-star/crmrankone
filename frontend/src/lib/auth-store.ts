import type { AuthResponse, MeResponse } from '@rankone/shared';
import { create } from 'zustand';

export type AuthStatus = 'booting' | 'authenticated' | 'anonymous';

const ORG_OVERRIDE_KEY = 'rankone-org-override';

function readOrgOverride(): string | null {
  try {
    const value = sessionStorage.getItem(ORG_OVERRIDE_KEY);
    return value && /^[a-f\d]{24}$/i.test(value) ? value : null;
  } catch {
    return null;
  }
}

interface AuthState {
  status: AuthStatus;
  /** Kept in memory only. Never written to localStorage/sessionStorage. */
  accessToken: string | null;
  /** Epoch ms. */
  expiresAt: number | null;
  me: MeResponse | null;
  /** Platform admins only: the workspace they're acting in (x-org-id). */
  orgOverride: string | null;

  setAccessToken: (token: string, expiresInSeconds: number) => void;
  signIn: (res: AuthResponse) => void;
  setMe: (me: MeResponse) => void;
  patchMe: (fn: (me: MeResponse) => MeResponse) => void;
  setOrgOverride: (orgId: string | null) => void;
  clear: () => void;
}

export const useAuth = create<AuthState>()((set) => ({
  status: 'booting',
  accessToken: null,
  expiresAt: null,
  me: null,
  orgOverride: readOrgOverride(),

  setAccessToken: (token, expiresInSeconds) =>
    set({ accessToken: token, expiresAt: Date.now() + expiresInSeconds * 1000 }),

  signIn: (res) =>
    set({
      status: 'authenticated',
      accessToken: res.accessToken,
      expiresAt: Date.now() + res.expiresIn * 1000,
      me: res.me,
    }),

  setMe: (me) => set({ me, status: 'authenticated' }),

  patchMe: (fn) => set((state) => (state.me ? { me: fn(state.me) } : {})),

  setOrgOverride: (orgId) => {
    try {
      if (orgId) sessionStorage.setItem(ORG_OVERRIDE_KEY, orgId);
      else sessionStorage.removeItem(ORG_OVERRIDE_KEY);
    } catch {
      // Storage unavailable (private mode): keep it in memory only.
    }
    set({ orgOverride: orgId });
  },

  clear: () => set({ status: 'anonymous', accessToken: null, expiresAt: null, me: null }),
}));

export const useMe = () => useAuth((s) => s.me);
