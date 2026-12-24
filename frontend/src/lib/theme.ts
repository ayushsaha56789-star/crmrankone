import { create } from 'zustand';

export type ThemePreference = 'light' | 'dark' | 'system';
const KEY = 'rankone-theme';

const media = () =>
  typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)') : null;

function readPreference(): ThemePreference {
  try {
    const saved = localStorage.getItem(KEY);
    return saved === 'light' || saved === 'dark' || saved === 'system' ? saved : 'system';
  } catch {
    return 'system';
  }
}

function resolve(pref: ThemePreference): 'light' | 'dark' {
  if (pref === 'system') return media()?.matches ? 'dark' : 'light';
  return pref;
}

function apply(pref: ThemePreference) {
  document.documentElement.classList.toggle('dark', resolve(pref) === 'dark');
}

interface ThemeState {
  preference: ThemePreference;
  resolved: 'light' | 'dark';
  setPreference: (pref: ThemePreference) => void;
  toggle: () => void;
}

export const useTheme = create<ThemeState>()((set, get) => ({
  preference: readPreference(),
  resolved: resolve(readPreference()),
  setPreference: (preference) => {
    try {
      localStorage.setItem(KEY, preference);
    } catch {
      // Storage unavailable: the choice lasts for this tab only.
    }
    apply(preference);
    set({ preference, resolved: resolve(preference) });
  },
  toggle: () => get().setPreference(get().resolved === 'dark' ? 'light' : 'dark'),
}));

/** Follow OS changes while the preference is "system". */
media()?.addEventListener('change', () => {
  const { preference } = useTheme.getState();
  if (preference === 'system') {
    apply('system');
    useTheme.setState({ resolved: resolve('system') });
  }
});
