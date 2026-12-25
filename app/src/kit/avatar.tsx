// The ten player characters (one picture sheet, 5 × 2). The choice is kept on this phone and sent when joining a table.
export const AVATARS = 10;
const KEY = 'danka-avatar';
export function loadAvatar(): number {
  try { const v = localStorage.getItem(KEY); if (v !== null && Number(v) >= 0 && Number(v) < AVATARS) return Number(v); } catch { /* private mode */ }
  const n = Math.floor(Math.random() * AVATARS);
  saveAvatar(n);
  return n;
}
export function saveAvatar(n: number): void { try { localStorage.setItem(KEY, String(n)); } catch { /* private mode */ } }

export function Avatar({ n, size, className = '' }: { n: number; size: number; className?: string }) {
  const i = ((n % AVATARS) + AVATARS) % AVATARS;
  return <span className={`k-ava ${className}`} aria-hidden="true" style={{ width: size, height: size, backgroundPosition: `${(i % 5) * 25}% ${Math.floor(i / 5) * 100}%` }} />;
}
