/**
 * Fábrica autocontenida: se serializa con toString() y se inyecta en el sandbox de estrategias,
 * por eso no puede usar nada externo. Todo es causal: el valor i solo depende de 0..i.
 */
export function createIndicators() {
  type C = { h: number; l: number; c: number; v: number; t: number }
  const nan = (n: number): number[] => new Array<number>(n).fill(NaN)
  const sma = (x: number[], p: number): number[] => {
    const out = nan(x.length); let s = 0
    for (let i = 0; i < x.length; i++) { s += x[i]; if (i >= p) s -= x[i - p]; if (i >= p - 1) out[i] = s / p }
    return out
  }
  const ema = (x: number[], p: number): number[] => {
    const out = nan(x.length); const k = 2 / (p + 1); let prev = NaN; let s = 0; let n = 0
    for (let i = 0; i < x.length; i++) {
      if (Number.isNaN(x[i])) continue
      if (n < p) { s += x[i]; n++; if (n === p) { prev = s / p; out[i] = prev } } else { prev = x[i] * k + prev * (1 - k); out[i] = prev }
    }
    return out
  }
  const wilder = (x: number[], p: number, from = 0): number[] => {
    const out = nan(x.length); let s = 0; let prev = 0
    for (let i = from; i < x.length; i++) {
      if (i < from + p) { s += x[i]; if (i === from + p - 1) { prev = s / p; out[i] = prev } } else { prev = (prev * (p - 1) + x[i]) / p; out[i] = prev }
    }
    return out
  }
  const rsi = (x: number[], p = 14): number[] => {
    const up = x.map((v, i) => (i ? Math.max(0, v - x[i - 1]) : 0)); const dn = x.map((v, i) => (i ? Math.max(0, x[i - 1] - v) : 0))
    const u = wilder(up, p, 1); const d = wilder(dn, p, 1)
    return x.map((_, i) => (Number.isNaN(u[i]) ? NaN : u[i] + d[i] === 0 ? 50 : (100 * u[i]) / (u[i] + d[i])))
  }
  const macd = (x: number[], f = 12, s = 26, g = 9) => {
    const a = ema(x, f); const b = ema(x, s); const line = x.map((_, i) => a[i] - b[i]); const signal = ema(line, g)
    return { line, signal, hist: line.map((v, i) => v - signal[i]) }
  }
  const tr = (k: C[]): number[] => k.map((b, i) => (i ? Math.max(b.h - b.l, Math.abs(b.h - k[i - 1].c), Math.abs(b.l - k[i - 1].c)) : b.h - b.l))
  const atr = (k: C[], p = 14): number[] => wilder(tr(k), p)
  const adx = (k: C[], p = 14): number[] => {
    const up = k.map((b, i) => (i ? b.h - k[i - 1].h : 0)); const dn = k.map((b, i) => (i ? k[i - 1].l - b.l : 0))
    const pd = wilder(up.map((u, i) => (u > dn[i] && u > 0 ? u : 0)), p, 1); const md = wilder(dn.map((d, i) => (d > up[i] && d > 0 ? d : 0)), p, 1)
    const dx = pd.map((v, i) => (v + md[i] === 0 ? 0 : (100 * Math.abs(v - md[i])) / (v + md[i])))
    return wilder(dx, p, p)
  }
  const bollinger = (x: number[], p = 20, m = 2) => {
    const mid = sma(x, p)
    const sd = x.map((_, i) => { if (i < p - 1) return NaN; let s = 0; for (let j = i - p + 1; j <= i; j++) s += (x[j] - mid[i]) ** 2; return Math.sqrt(s / p) })
    return { mid, upper: mid.map((v, i) => v + m * sd[i]), lower: mid.map((v, i) => v - m * sd[i]) }
  }
  /** VWAP anclado al inicio de cada día UTC. */
  const vwap = (k: C[]): number[] => {
    let pv = 0; let v = 0; let day = -1
    return k.map((b) => { const d = Math.floor(b.t / 86400000); if (d !== day) { day = d; pv = 0; v = 0 } pv += ((b.h + b.l + b.c) / 3) * b.v; v += b.v; return v ? pv / v : b.c })
  }
  /** Máximo/mínimo de las p velas ANTERIORES a i (excluye la actual). */
  const highest = (x: number[], p: number): number[] => x.map((_, i) => (i < p ? NaN : Math.max(...x.slice(i - p, i))))
  const lowest = (x: number[], p: number): number[] => x.map((_, i) => (i < p ? NaN : Math.min(...x.slice(i - p, i))))
  const relVol = (k: C[], p = 20): number[] => { const m = sma(k.map((b) => b.v), p); return k.map((b, i) => (i && m[i - 1] ? b.v / m[i - 1] : NaN)) }
  return { sma, ema, rsi, macd, atr, adx, bollinger, vwap, highest, lowest, relVol }
}
export type Indicators = ReturnType<typeof createIndicators>
export const ind = createIndicators()
