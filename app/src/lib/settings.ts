export interface Settings {
  sound: boolean;
  vol: number;
  haptics: boolean;
  /** Rummy and Poker: the voice that calls "All in!", "Rummy!" … */
  announcer: boolean;
  intensity: number;
  four: boolean;
  warn: boolean;
  /** The chosen table and card design (lib/looks.ts); empty = each game's own. */
  table: string;
  deck: string;
  reduce: boolean;
}

export const DEFAULT_SETTINGS: Settings = { sound: true, vol: 0.7, haptics: true, announcer: true, intensity: 1, four: false, warn: true, table: '', deck: '', reduce: false };

function load(): Settings {
  const s = { ...DEFAULT_SETTINGS };
  try { if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) s.reduce = true; } catch { /* ignore */ }
  try {
    const old = JSON.parse(localStorage.getItem('danka-settings') || '{}');
    if (old.theme === 'maroon' && old.table === undefined) old.table = 'maroon'; // chosen before the five designs (Dec 2026)
    delete old.theme;
    Object.assign(s, old);
  } catch { /* ignore */ }
  return s;
}

/** Live settings object, read by sound/haptics/fx without re-rendering. */
export const settings: Settings = load();

export function saveSettings(next: Partial<Settings>): Settings {
  Object.assign(settings, next);
  try { localStorage.setItem('danka-settings', JSON.stringify(settings)); } catch { /* ignore */ }
  applySettings();
  return { ...settings };
}

export function applySettings(): void {
  const app = document.getElementById('app');
  app?.classList.toggle('four', settings.four);
  app?.classList.toggle('reduce', settings.reduce);
}
