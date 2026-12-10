// Shared by every game's table.
// The table is upright (design width 430, height H). Other players sit around the rail of an oval poker
// table, clockwise from your left: up the left side, over the top, down the right side. You sit at the bottom.
export type Pos = { x: number; y: number; s: 'sl' | 'sr' };
export const CX = 215, RAIL_TOP = 84, RAIL_BOTTOM = 226, RAIL_R = 153, SEAT_R = 162; const EXTRA = (30 * Math.PI) / 180;
export const geo = (H: number) => {
  const top = RAIL_TOP + RAIL_R, bottom = Math.max(top, H - RAIL_BOTTOM - RAIL_R);
  return { top, bottom, cy: (top + bottom) / 2 };
};
export const posFor = (k: number, n: number, H: number): Pos | undefined => {
  if (k < 1 || k >= n) return undefined;
  const { top, bottom } = geo(H), R = SEAT_R, side = bottom - top;
  // path: a little of the bottom-left curve, up the left side, over the top, down the right side, a little of the bottom-right curve
  const parts = [R * EXTRA, side, Math.PI * R, side, R * EXTRA];
  const total = parts.reduce((a, b) => a + b, 0);
  let d = (total * (k - 0.5)) / (n - 1), x: number, y: number;
  if (d < parts[0]) { const a = Math.PI - EXTRA + d / R; x = CX + R * Math.cos(a); y = bottom + R * Math.sin(a); }
  else if ((d -= parts[0]) < side) { x = CX - R; y = bottom - d; }
  else if ((d -= side) < parts[2]) { const a = Math.PI + d / R; x = CX + R * Math.cos(a); y = top + R * Math.sin(a); }
  else if ((d -= parts[2]) < side) { x = CX + R; y = top + d; }
  else { d -= side; const a = d / R; x = CX + R * Math.cos(a); y = bottom + R * Math.sin(a); }
  return { x, y: Math.max(62, y), s: x <= CX + 1 ? 'sl' : 'sr' };
};
/** A point `f` of the way from a seat toward the middle of the table (clamped to lo..hi pixels). */
export const toward = (p: { x: number; y: number }, H: number, f: number, lo: number, hi: number) => {
  const dx = CX - p.x, dy = geo(H).cy - p.y, L = Math.hypot(dx, dy) || 1, d = Math.min(hi, Math.max(lo, L * f));
  return { x: p.x + (dx / L) * d, y: p.y + (dy / L) * d };
};
