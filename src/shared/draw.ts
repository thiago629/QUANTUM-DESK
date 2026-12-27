import { ind } from './indicators'
import type { MarketCandle } from './types'

export interface Level { i: number; p: number; up: boolean }
export interface Break { a: number; b: number; p: number; up: boolean; kind: 'BOS' | 'CHoCH' }
export interface Zone { i: number; top: number; bot: number; up: boolean }
export interface Trend { a: number; pa: number; b: number; pb: number; up: boolean }
export interface Plan { state: 'dentro' | 'espera' | 'fuera'; i: number; entry: number; stop: number }
export interface Drawing { levels: Level[]; breaks: Break[]; zones: Zone[]; trends: Trend[]; ema: number[]; don: number[]; plan: Plan | null; bias: 1 | -1 | 0; notes: string[] }
export const RULE = { don: 40, ema: 200, atr: 14, mult: 3 }

/** Dibuja la estructura del mercado. Solo usa velas cerradas y pivotes ya confirmados: lo dibujado no cambia a posteriori. Los índices son los de `all`. */
export function draw(all: MarketCandle[], w = 5, keep = 3): Drawing {
  const k = all.filter((b) => b.closed); const n = k.length; const c = k.map((b) => b.c); const ema = ind.ema(c, RULE.ema); const atr = ind.atr(k, RULE.atr)
  const out: Drawing = { levels: [], breaks: [], zones: [], trends: [], ema, don: k.map(() => NaN), plan: null, bias: 0, notes: [] }; if (n < RULE.don + 2) return out
  const hi: Level[] = []; const lo: Level[] = []; let hOpen = false; let lOpen = false; let pos: { i: number; entry: number; stop: number; top: number } | null = null
  for (let i = 0; i < n; i++) {
    const b = k[i]; out.levels = out.levels.filter((l) => (l.up ? b.h <= l.p : b.l >= l.p)); out.zones = out.zones.filter((z) => (z.up ? b.l > z.bot : b.h < z.top))
    const p = i - w
    if (p >= w) {
      const win = k.slice(p - w, i + 1)
      if (win.every((x) => x.h <= k[p].h)) { const l = { i: p, p: k[p].h, up: true }; hi.push(l); out.levels.push(l); hOpen = true }
      if (win.every((x) => x.l >= k[p].l)) { const l = { i: p, p: k[p].l, up: false }; lo.push(l); out.levels.push(l); lOpen = true }
    }
    const H = hi[hi.length - 1]; const L = lo[lo.length - 1]
    if (hOpen && b.c > H.p) { out.breaks.push({ a: H.i, b: i, p: H.p, up: true, kind: out.bias === -1 ? 'CHoCH' : 'BOS' }); out.bias = 1; hOpen = false }
    if (lOpen && b.c < L.p) { out.breaks.push({ a: L.i, b: i, p: L.p, up: false, kind: out.bias === 1 ? 'CHoCH' : 'BOS' }); out.bias = -1; lOpen = false }
    if (i >= 2 && atr[i] > 0) { const x = k[i - 2]; if (b.l - x.h > atr[i] * 0.3) out.zones.push({ i: i - 1, top: b.l, bot: x.h, up: true }); if (x.l - b.h > atr[i] * 0.3) out.zones.push({ i: i - 1, top: x.l, bot: b.h, up: false }) }
    if (i >= RULE.don) out.don[i] = Math.max(...k.slice(i - RULE.don, i).map((x) => x.h))
    // Misma regla que pine/apex-elite-v2.pine: decide al cierre, entra en la apertura siguiente.
    if (pos && i > pos.i) { if (i === pos.i + 1) pos.entry = b.o; if (b.l <= pos.stop) pos = null; else { pos.top = Math.max(pos.top, b.h); pos.stop = Math.max(pos.stop, pos.top - RULE.mult * atr[i]) } }
    if (!pos && b.c > out.don[i] && b.c > ema[i] && atr[i] > 0) pos = { i, entry: b.c, stop: b.c - RULE.mult * atr[i], top: 0 }
  }
  const price = c[n - 1]; const near = (x: Level[]): Level[] => x.sort((a, b) => Math.abs(a.p - price) - Math.abs(b.p - price)).slice(0, keep)
  out.levels = [...near(out.levels.filter((l) => l.up)), ...near(out.levels.filter((l) => !l.up))]; out.breaks = out.breaks.slice(-6); out.zones = [...out.zones.filter((z) => z.up).slice(-keep), ...out.zones.filter((z) => !z.up).slice(-keep)]
  for (const [x, up] of [[hi, false], [lo, true]] as const) { // Una línea vale mientras ningún cierre la haya cruzado.
    const [a, b] = x.slice(-2); if (!a || !b || (up ? b.p <= a.p : b.p >= a.p)) continue
    const at = (i: number): number => a.p + ((b.p - a.p) * (i - a.i)) / (b.i - a.i); if (k.slice(b.i).every((q, j) => (up ? q.c >= at(b.i + j) : q.c <= at(b.i + j)))) out.trends.push({ a: a.i, pa: a.p, b: b.i, pb: b.p, up })
  }
  const next = Math.max(...k.slice(-RULE.don).map((x) => x.h))
  out.plan = pos ? { state: 'dentro', i: pos.i, entry: pos.entry, stop: pos.stop } : { state: price > ema[n - 1] ? 'espera' : 'fuera', i: n - 1, entry: next, stop: next - RULE.mult * atr[n - 1] }
  const lb = out.breaks[out.breaks.length - 1]; const up = out.levels.filter((l) => l.up).length
  out.notes = [`${up} resistencias y ${out.levels.length - up} soportes sin tocar`, lb ? `Última ruptura: ${lb.kind} ${lb.up ? 'alcista' : 'bajista'}, hace ${n - 1 - lb.b} velas` : 'Sin rupturas recientes', `${out.zones.length} zonas FVG sin rellenar`, `${out.trends.length} líneas de tendencia vigentes`]
  return out
}
