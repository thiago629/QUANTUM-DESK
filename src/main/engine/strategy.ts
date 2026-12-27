import type { MarketCandle } from '../../shared/types'
import type { Indicators } from '../../shared/indicators'
import type { Signals } from './backtest'

/** Autocontenida: viaja serializada al sandbox. ctx solo mira hacia atrás; pedir una vela futura lanza un error. */
export function runStrategy(code: string, k: MarketCandle[], makeIndicators: () => Indicators): Signals {
  const lib = makeIndicators(); const onBar = new Function(`"use strict";${code}\n;return onBar`)() as (ctx: unknown) => unknown
  if (typeof onBar !== 'function') throw new Error('La estrategia debe definir function onBar(ctx)')
  const series = { open: k.map((b) => b.o), high: k.map((b) => b.h), low: k.map((b) => b.l), close: k.map((b) => b.c), volume: k.map((b) => b.v) }
  const memo: Record<string, number[]> = {}; const m = (key: string, f: () => number[]): number[] => (memo[key] ??= f()); let i = 0
  const at = (x: number[], n = 0): number => { if (!Number.isInteger(n) || n < 0) throw new Error('No se puede leer una vela futura'); return i - n < 0 ? NaN : x[i - n] }
  const c = series.close
  const ctx = Object.freeze({
    index: () => i, time: (n = 0) => at(m('t', () => k.map((b) => b.t)), n),
    open: (n = 0) => at(series.open, n), high: (n = 0) => at(series.high, n), low: (n = 0) => at(series.low, n), close: (n = 0) => at(c, n), volume: (n = 0) => at(series.volume, n),
    sma: (p: number, n = 0) => at(m(`s${p}`, () => lib.sma(c, p)), n), ema: (p: number, n = 0) => at(m(`e${p}`, () => lib.ema(c, p)), n), rsi: (p = 14, n = 0) => at(m(`r${p}`, () => lib.rsi(c, p)), n),
    atr: (p = 14, n = 0) => at(m(`a${p}`, () => lib.atr(k, p)), n), adx: (p = 14, n = 0) => at(m(`x${p}`, () => lib.adx(k, p)), n), macdHist: (n = 0) => at(m('mh', () => lib.macd(c).hist), n),
    bbUpper: (p = 20, d = 2, n = 0) => at(m(`bu${p},${d}`, () => lib.bollinger(c, p, d).upper), n), bbLower: (p = 20, d = 2, n = 0) => at(m(`bl${p},${d}`, () => lib.bollinger(c, p, d).lower), n),
    vwap: (n = 0) => at(m('vw', () => lib.vwap(k)), n), highest: (p: number, n = 0) => at(m(`h${p}`, () => lib.highest(series.high, p)), n), lowest: (p: number, n = 0) => at(m(`l${p}`, () => lib.lowest(series.low, p)), n), relVol: (p = 20, n = 0) => at(m(`v${p}`, () => lib.relVol(k, p)), n)
  })
  const out: Signals = []
  for (i = 0; i < k.length; i++) {
    const r = onBar(ctx) as { stop?: unknown; target?: unknown } | string | null | undefined
    out.push(r === 'exit' ? 'exit' : r && typeof r === 'object' && Number.isFinite(r.stop) && Number.isFinite(r.target) ? { stop: Number(r.stop), target: Number(r.target) } : null)
  }
  return out
}

export const TEMPLATES = [
  { id: 'tpl-pullback', name: 'Tendencia + retroceso', description: 'Compra retrocesos a la EMA20 dentro de una tendencia confirmada por EMA50, EMA200 y ADX.', code: `// Decide al cierre; el motor ejecuta en la apertura siguiente.
// Devuelve { stop, target } para comprar, 'exit' para salir o null.
function onBar(ctx) {
  const c = ctx.close(), atr = ctx.atr(14)
  if (!(ctx.ema(200) > 0)) return null
  if (c < ctx.ema(200)) return 'exit'
  const trend = ctx.ema(50) > ctx.ema(200) && ctx.adx(14) > 20
  const pullback = ctx.low(1) <= ctx.ema(20, 1) && c > ctx.ema(20) && c > ctx.high(1)
  if (trend && pullback) return { stop: c - 2 * atr, target: c + 4 * atr }
  return null
}` },
  { id: 'tpl-breakout', name: 'Ruptura con volumen', description: 'Compra el primer cierre sobre el máximo de 48 velas con volumen relativo alto.', code: `function onBar(ctx) {
  const c = ctx.close(), atr = ctx.atr(14)
  const fresh = c > ctx.highest(48) && !(ctx.close(1) > ctx.highest(48, 1))
  if (fresh && c > ctx.ema(200) && ctx.relVol(20) > 1.5) return { stop: c - 2.5 * atr, target: c + 5 * atr }
  if (c < ctx.lowest(24)) return 'exit'
  return null
}` }
]
