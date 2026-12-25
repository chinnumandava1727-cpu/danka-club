// The twelve player pictures (one picture sheet, 6 × 2). The choice is kept on this phone and sent when joining a table.
export const AVATARS = 12;
const KEY = 'danka-avatar';
export function loadAvatar(): number {
  try { const v = localStorage.getItem(KEY); if (v !== null && Number(v) >= 0 && Number(v) < AVATARS) return Number(v); } catch { /* private mode */ }
  const n = Math.floor(Math.random() * AVATARS);
  saveAvatar(n);
  return n;
}
export function saveAvatar(n: number): void { try { localStorage.setItem(KEY, String(n)); } catch { /* private mode */ } }

export function Avatar({ n, size, className = '' }: { n: number; size?: number; className?: string }) {
  const i = ((n % AVATARS) + AVATARS) % AVATARS;
  return <span className={`k-ava ${className}`} aria-hidden="true" style={{ width: size, height: size, backgroundPosition: `${(i % 6) * 20}% ${Math.floor(i / 6) * 100}%` }} />;
}

/** Danka and Least Count computer players have names but no picture of their own. */
const CPU: Record<string, number> = { Chitti: 0, Bujji: 1, Pandu: 2, Lucky: 3, Raju: 4, Sunny: 5, Bablu: 6, Kittu: 7, Gopi: 8, Munna: 10 };
const initials = (name: string) => name.trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
/** A player's picture filling its round frame; someone on an older version of the app (no picture sent) shows their initials. */
export function Face({ p }: { p: { name: string; avatar?: number; bot?: boolean } | null | undefined }) {
  if (!p) return null;
  const n = p.avatar ?? (p.bot ? CPU[p.name.split(' ')[0]] : undefined);
  return n === undefined ? <>{initials(p.name)}</> : <Avatar n={n} className="fill" />;
}
