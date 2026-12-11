// TCP proxy that adds one-way delay (ms) each direction: node lagproxy.mjs 8788 8787 75
import net from 'node:net';
const [lp, tp, d] = process.argv.slice(2).map(Number);
const pipe = (a, b) => { let last = 0; a.on('data', (buf) => { const at = Math.max(Date.now() + d, last); last = at; setTimeout(() => b.write(buf), at - Date.now()); }); a.on('end', () => setTimeout(() => b.end(), d)); a.on('error', () => b.destroy()); };
net.createServer((c) => { const s = net.connect(tp, '127.0.0.1'); pipe(c, s); pipe(s, c); c.on('close', () => s.destroy()); s.on('close', () => c.destroy()); }).listen(lp, '127.0.0.1');
console.log('lag proxy', lp, '->', tp, 'one-way', d, 'ms');
