import { ind } from '../../shared/indicators'
import type { MarketCandle, TimeMachineResult, TradePlan } from '../../shared/types'

/** Generador con semilla: misma entrada, mismo resultado. */
export function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}

/** Setup cripto 24/7: primer cierre por encima del máximo de las 20 velas previas, con precio sobre EMA50. */
export function breakoutSignals(k: MarketCandle[], look = 20): boolean[] {
  const hi = ind.highest(k.map((b) => b.h), look); const e = ind.ema(k.map((b) => b.c), 50)
  return k.map((b, i) => i > 0 && b.c > hi[i] && !(k[i - 1].c > hi[i - 1]) && b.c > e[i])
}

/** Si una misma vela toca stop y objetivo, cuenta como stop: no se sabe el orden y se asume lo peor. */
export function timeMachine(k: MarketCandle[], plan: TradePlan, sims = 10000, horizon = 48, seed = 19): TimeMachineResult {
  const bars = k.filter((b) => b.closed); const n = bars.length
  const pool = bars.slice(1).map((b, i) => { const p = bars[i].c; return [b.h / p, b.l / p, b.c / p] as const })
  const rand = rng(seed); let tgt = 0; let stp = 0; let openR = 0; const risk = plan.entry - plan.stop
  for (let s = 0; s < sims && pool.length; s++) {
    let p = plan.entry; let done = false
    for (let i = 0; i < horizon; i++) {
      const [h, l, c] = pool[Math.floor(rand() * pool.length)]
      if (p * l <= plan.stop) { stp++; done = true; break }
      if (p * h >= plan.target) { tgt++; done = true; break }
      p *= c
    }
    if (!done) openR += (p - plan.entry) / risk
  }
  const sig = breakoutSignals(bars); const history = { fired: 0, target: 0, stop: 0, open: 0 }
  const sd = risk / plan.entry; const td = (plan.target - plan.entry) / plan.entry
  for (let i = 0; i < n - horizon; i++) {
    if (!sig[i]) continue
    history.fired++; const e = bars[i].c; let r: 'target' | 'stop' | 'open' = 'open'
    for (let j = i + 1; j <= i + horizon; j++) { if (bars[j].l <= e * (1 - sd)) { r = 'stop'; break } if (bars[j].h >= e * (1 + td)) { r = 'target'; break } }
    history[r]++
  }
  const T = tgt / sims; const S = stp / sims
  return { target: T, stop: S, open: 1 - T - S, sims, horizonBars: horizon, history, expectancyR: T * ((plan.target - plan.entry) / risk) - S + openR / sims }
}
