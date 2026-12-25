// Smooth metal coins (rendered in 3D by scripts/art/coins.py, one sheet of 7: silver, red, blue, black, purple, gold, dealer).
const VAL: [number, number][] = [[25000, 5], [5000, 4], [1000, 5], [500, 4], [100, 3], [25, 2], [5, 1], [1, 0]];
const piece = (n: number) => `${(n / 6) * 100}% 0`;
/** An amount as up to three little piles, biggest chips first. */
export function piles(amount: number): number[][] {
  const out: number[][] = [];
  let left = amount;
  for (const [v, c] of VAL) {
    const n = Math.floor(left / v);
    if (n > 0 && out.length < 3) { out.push(Array.from({ length: Math.min(5, n) }, () => c)); left -= n * v; }
  }
  return out;
}
export function Chips({ amount, size = 24 }: { amount: number; size?: number }) {
  const h = size * 0.875, up = size * 0.15;
  return (
    <span className="pk-chips" aria-hidden="true">
      {piles(amount).map((p, i) => (
        <span key={i} style={{ width: size, height: h + up * 4, marginLeft: i ? -size * 0.16 : 0 }}>
          {p.map((c, k) => <i key={k} style={{ width: size, height: h, bottom: k * up, backgroundPosition: piece(c) }} />)}
        </span>
      ))}
    </span>
  );
}
export const chipHTML = (amount: number, size = 28): string => {
  const p = piles(amount)[0] ?? [1];
  return `<span class="g-poker"><span class="pk-chips"><span style="width:${size}px;height:${size * 1.5}px">${p.slice(0, 4).map((c, k) => `<i style="width:${size}px;height:${size * 0.875}px;bottom:${k * size * 0.15}px;background-position:${piece(c)}"></i>`).join('')}</span></span></span>`;
};
export const DealerButton = () => <span className="pk-dealer" role="img" aria-label="Dealer button" style={{ backgroundPosition: piece(6) }} />;
