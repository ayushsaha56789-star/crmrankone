import type { MeResponse } from '@rankone/shared';
import { createApiClient } from './api';
import { useAuth } from './auth-store';
import { queryClient } from './query-client';

/** The app-wide API client, wired to the in-memory auth store. */
export const api = createApiClient({
  session: {
    getAccessToken: () => useAuth.getState().accessToken,
    getExpiresAt: () => useAuth.getState().expiresAt,
    setAccessToken: (token, expiresIn) => useAuth.getState().setAccessToken(token, expiresIn),
    getOrgOverride: () => useAuth.getState().orgOverride,
    onAuthFailure: () => {
      // Clearing state makes <RequireAuth> redirect to /login?next=<current page>.
      if (useAuth.getState().status !== 'anonymous') {
        useAuth.getState().clear();
        queryClient.clear();
      }
    },
  },
});

/* ---------- Proactive refresh: renew ~60s before the access token expires ---------- */
let refreshTimer: ReturnType<typeof setTimeout> | undefined;

useAuth.subscribe((state, prev) => {
  if (state.expiresAt === prev.expiresAt && state.status === prev.status) return;
  clearTimeout(refreshTimer);
  if (state.status !== 'authenticated' || state.expiresAt === null) return;
  const delay = Math.max(state.expiresAt - Date.now() - 60_000, 5_000);
  refreshTimer = setTimeout(() => {
    api.refresh().catch(() => {
      // The next API call retries and signs out if the session is really gone.
    });
  }, delay);
});

/* ---------- Boot: restore the session from the refresh cookie ---------- */
let bootPromise: Promise<void> | null = null;

export function bootstrapSession(): Promise<void> {
  bootPromise ??= (async () => {
    try {
      await api.refresh();
      const me = await api.get<MeResponse>('/auth/me');
      useAuth.getState().setMe(me);
    } catch {
      useAuth.getState().clear();
    }
  })();
  return bootPromise;
}

export async function reloadMe(): Promise<MeResponse> {
  const me = await api.get<MeResponse>('/auth/me');
  useAuth.getState().setMe(me);
  return me;
}

export async function signOut(): Promise<void> {
  try {
    await api.post('/auth/logout', undefined, { auth: false });
  } catch {
    // Even if the server call fails, forget the session locally.
  } finally {
    useAuth.getState().clear();
    queryClient.clear();
  }
}
