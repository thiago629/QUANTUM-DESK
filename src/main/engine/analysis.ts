import { ind } from '../../shared/indicators'
import type { Analysis, Bias, Interval, MarketCandle, Regime } from '../../shared/types'

const last = (x: number[]): number => x[x.length - 1]

export function regimes(k: MarketCandle[]): Regime[] {
  const c = k.map((b) => b.c); const e200 = ind.ema(c, 200); const adx = ind.adx(k); const atr = ind.atr(k)
  const pct = atr.map((a, i) => a / c[i]); const base = ind.sma(pct.map((v) => (Number.isNaN(v) ? 0 : v)), 100)
  return k.map((b, i) => {
    if (pct[i] > base[i] * 1.8) return 'ALTA_VOLATILIDAD'
    if (adx[i] >= 22 && !Number.isNaN(e200[i])) return b.c >= e200[i] ? 'TENDENCIA_ALCISTA' : 'TENDENCIA_BAJISTA'
    return 'RANGO'
  })
}

/** Pivotes confirmados (w velas a cada lado) agrupados por cercanía de medio ATR. */
export function levels(k: MarketCandle[], w = 3): { supports: number[]; resistances: number[] } {
  if (k.length < 30) return { supports: [], resistances: [] }
  const tol = (last(ind.atr(k)) || k[0].c * 0.002) * 0.5; const price = k[k.length - 1].c
  const zones: { p: number; n: number }[] = []
  const add = (p: number): void => { const z = zones.find((q) => Math.abs(q.p - p) < tol); if (z) { z.p = (z.p * z.n + p) / (z.n + 1); z.n++ } else zones.push({ p, n: 1 }) }
  for (let i = w; i < k.length - w; i++) {
    const win = k.slice(i - w, i + w + 1)
    if (k[i].h === Math.max(...win.map((b) => b.h))) add(k[i].h)
    if (k[i].l === Math.min(...win.map((b) => b.l))) add(k[i].l)
  }
  const pick = (f: (p: number) => boolean, dir: number): number[] => zones.filter((z) => f(z.p)).sort((a, b) => dir * (a.p - b.p)).slice(0, 3).map((z) => z.p)
  return { supports: pick((p) => p < price, -1), resistances: pick((p) => p > price, 1) }
}

export function candlePattern(k: MarketCandle[]): string {
  const [a, b] = k.slice(-2); if (!a || !b) return 'sin patrón'
  const body = Math.abs(b.c - b.o); const range = b.h - b.l || 1e-9; const up = b.h - Math.max(b.c, b.o); const dn = Math.min(b.c, b.o) - b.l
  if (b.c > b.o && a.c < a.o && b.c >= a.o && b.o <= a.c) return 'envolvente alcista'
  if (b.c < b.o && a.c > a.o && b.c <= a.o && b.o >= a.c) return 'envolvente bajista'
  if (body / range < 0.1) return 'doji'
  if (dn > body * 2 && up < body) return 'martillo'
  if (up > body * 2 && dn < body) return 'estrella fugaz'
  const hi = Math.max(...k.slice(-21, -1).map((x) => x.h)); const lo = Math.min(...k.slice(-21, -1).map((x) => x.l))
  if (b.c > hi) return 'ruptura de máximos de 20 velas'
  if (b.c < lo) return 'ruptura de mínimos de 20 velas'
  return 'sin patrón'
}

export function quickBias(k: MarketCandle[]): Bias {
  const c = k.map((b) => b.c); const e20 = last(ind.ema(c, 20)); const e50 = last(ind.ema(c, 50)); const p = last(c)
  return p > e20 && e20 > e50 ? 'ALCISTA' : p < e20 && e20 < e50 ? 'BAJISTA' : 'NEUTRAL'
}

export function analyze(symbol: string, interval: Interval, all: MarketCandle[], mtf: Analysis['mtf'] = []): Analysis | null {
  const k = all.filter((b) => b.closed); if (k.length < 60) return null
  const c = k.map((b) => b.c); const price = all[all.length - 1].c
  const e20 = last(ind.ema(c, 20)); const e50 = last(ind.ema(c, 50)); const e200 = last(ind.ema(c, 200))
  const rsi = last(ind.rsi(c)); const macdHist = last(ind.macd(c).hist); const atr = last(ind.atr(k)); const bb = ind.bollinger(c)
  const vwap = last(ind.vwap(k)); const rv = last(ind.relVol(k)); const { supports, resistances } = levels(k.slice(-300))
  const reasons: string[] = []; let s = 0
  const vote = (cond: boolean, w: number, up: string, down: string): void => { s += cond ? w : -w; reasons.push(cond ? up : down) }
  vote(price > e20, 10, 'Precio sobre EMA20', 'Precio bajo EMA20')
  vote(e20 > e50, 12, 'EMA20 sobre EMA50', 'EMA20 bajo EMA50')
  if (!Number.isNaN(e200)) vote(price > e200, 12, 'Precio sobre EMA200', 'Precio bajo EMA200')
  vote(macdHist > 0, 8, 'MACD con impulso positivo', 'MACD con impulso negativo')
  vote(price > vwap, 6, 'Sobre el VWAP del día', 'Bajo el VWAP del día')
  if (rsi > 70) { s -= 5; reasons.push('RSI en sobrecompra') } else if (rsi < 30) { s += 5; reasons.push('RSI en sobreventa') }
  const score = Math.max(0, Math.min(100, Math.round(50 + s)))
  return {
    symbol, interval, ts: k[k.length - 1].t, price, ema20: e20, ema50: e50, ema200: e200, rsi, macdHist, atr, adx: last(ind.adx(k)), vwap,
    bbUpper: last(bb.upper), bbLower: last(bb.lower), relVol: rv, supports, resistances, pattern: candlePattern(k),
    regime: last(regimes(k) as unknown as number[]) as unknown as Regime, bias: score >= 62 ? 'ALCISTA' : score <= 38 ? 'BAJISTA' : 'NEUTRAL', score, mtf, reasons
  }
}
