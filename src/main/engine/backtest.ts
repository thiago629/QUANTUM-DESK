import type { BacktestRequest, BacktestResult, MarketCandle, Metrics, Regime, Trade } from '../../shared/types'
import { regimes } from './analysis'
import { rng } from './timemachine'

export interface Signal { stop: number; target: number }
/** Una entrada por vela: objeto = entrar largo, 'exit' = salir, null = nada. Se decide al cierre y se ejecuta en la apertura siguiente. */
export type Signals = (Signal | 'exit' | null)[]

export function metrics(trades: Trade[], capital: number, equity: { t: number; v: number }[]): Metrics {
  const wins = trades.filter((t) => t.pnl > 0); const losses = trades.filter((t) => t.pnl <= 0); const sum = (x: Trade[]): number => x.reduce((a, t) => a + t.pnl, 0)
  let peak = capital; let dd = 0; for (const e of equity) { peak = Math.max(peak, e.v); dd = Math.max(dd, 1 - e.v / peak) }
  // Ratios sobre retornos diarios (UTC), anualizados a 365 días porque cripto no cierra.
  const daily = new Map<number, number>(); for (const e of equity) daily.set(Math.floor(e.t / 864e5), e.v)
  const vals = [...daily.values()]; const ret = vals.map((v, i) => v / (i ? vals[i - 1] : capital) - 1)
  const mean = ret.reduce((a, b) => a + b, 0) / (ret.length || 1); const sd = Math.sqrt(ret.reduce((a, b) => a + (b - mean) ** 2, 0) / (ret.length || 1))
  const down = Math.sqrt(ret.reduce((a, b) => a + Math.min(0, b) ** 2, 0) / (ret.length || 1))
  let streak = 0; let worst = 0; for (const t of trades) { streak = t.pnl <= 0 ? streak + 1 : 0; worst = Math.max(worst, streak) }
  const net = sum(trades); const gl = -sum(losses)
  return {
    trades: trades.length, net, netPct: (net / capital) * 100, winRate: trades.length ? (wins.length / trades.length) * 100 : 0,
    profitFactor: gl > 0 ? sum(wins) / gl : wins.length ? 99 : 0, expectancy: trades.length ? net / trades.length : 0, maxDrawdownPct: dd * 100,
    sharpe: sd ? (mean / sd) * Math.sqrt(365) : 0, sortino: down ? (mean / down) * Math.sqrt(365) : 0, maxLossStreak: worst, fees: trades.reduce((a, t) => a + t.fees, 0)
  }
}

export function simulate(k: MarketCandle[], signals: Signals, q: Pick<BacktestRequest, 'capital' | 'riskPct' | 'feePct' | 'slippagePct'>, reg = regimes(k)): { trades: Trade[]; equity: { t: number; v: number }[] } {
  const fee = q.feePct / 100; const slip = q.slippagePct / 100; let cash = q.capital; const trades: Trade[] = []; const equity: { t: number; v: number }[] = []
  let pos: { entry: number; qty: number; stop: number; target: number; t: number; reg: Regime; risk: number; fee: number } | null = null
  const close = (raw: number, t: number, reason: Trade['reason']): void => {
    if (!pos) return
    const exit = raw * (1 - slip); const f = exit * pos.qty * fee; const pnl = (exit - pos.entry) * pos.qty - f - pos.fee
    cash += pnl; trades.push({ entryT: pos.t, exitT: t, entry: pos.entry, exit, qty: pos.qty, pnl, pnlPct: (pnl / (pos.entry * pos.qty)) * 100, r: pnl / pos.risk, fees: f + pos.fee, reason, regime: pos.reg }); pos = null
  }
  for (let i = 0; i < k.length; i++) {
    const b = k[i]; const s = i ? signals[i - 1] : null
    if (pos && s === 'exit') close(b.o, b.t, 'signal')
    if (!pos && s && s !== 'exit') {
      const entry = b.o * (1 + slip)
      if (s.stop < entry && s.target > entry && cash > 0) {
        const qty = Math.min((cash * q.riskPct) / 100 / (entry - s.stop), cash / (entry * (1 + fee)))
        pos = { entry, qty, stop: s.stop, target: s.target, t: b.t, reg: reg[i - 1], risk: (entry - s.stop) * qty, fee: entry * qty * fee }
      }
    }
    if (pos) { // Stop primero si ambos caen en la misma vela; un hueco se ejecuta a la apertura.
      if (b.l <= pos.stop) close(Math.min(pos.stop, b.o), b.t, 'stop')
      else if (b.h >= pos.target) close(Math.max(pos.target, b.o), b.t, 'target')
    }
    if (pos && i === k.length - 1) close(b.c, b.t, 'end')
    equity.push({ t: b.t, v: pos ? cash + (b.c - pos.entry) * pos.qty - pos.fee : cash })
  }
  return { trades, equity }
}

/** Permuta el orden de las operaciones. El resultado final no cambia; lo que mide es el drawdown que pudo tocarte. */
export function monteCarlo(trades: Trade[], equityStart: number, runs = 5000, ruinAtPct = 30, seed = 7): BacktestResult['monteCarlo'] {
  let eq = equityStart; const r = trades.map((t) => { const x = t.pnl / eq; eq += t.pnl; return x }); const rand = rng(seed); const dds: number[] = []; const pts = 40
  const cols: number[][] = Array.from({ length: pts + 1 }, () => []); let ruin = 0
  for (let n = 0; n < runs && r.length; n++) {
    const a = r.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] }
    let v = 1; let peak = 1; let dd = 0; let c = 0; cols[0].push(1)
    for (let i = 0; i < a.length; i++) { v *= 1 + a[i]; peak = Math.max(peak, v); dd = Math.max(dd, 1 - v / peak); while (c < pts && i + 1 >= ((c + 1) * a.length) / pts) cols[++c].push(v) }
    dds.push(dd * 100); if (dd * 100 >= ruinAtPct) ruin++
  }
  const q = (x: number[], p: number): number => { const s = x.slice().sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : 0 }
  const line = (p: number): number[] => cols.map((c) => q(c, p) * equityStart)
  return { runs: r.length ? runs : 0, ddP50: q(dds, 0.5), ddP95: q(dds, 0.95), ruinPct: r.length ? (ruin / runs) * 100 : 0, ruinAtPct, p5: line(0.05), p50: line(0.5), p95: line(0.95) }
}

export function backtest(k: MarketCandle[], signals: Signals, request: BacktestRequest, strategyName: string): BacktestResult {
  const t0 = Date.now(); const reg = regimes(k); const { trades, equity } = simulate(k, signals, request, reg)
  const cut = Math.floor((k.length * request.splitPct) / 100)
  const part = (a: number, b: number): Metrics => { const s = simulate(k.slice(a, b), signals.slice(a, b), request, reg.slice(a, b)); return metrics(s.trades, request.capital, s.equity) }
  const inSample = part(0, cut); const outSample = part(cut, k.length)
  const drop = (a: number, b: number): boolean => a > 0 && b < a * 0.6
  const few = inSample.trades < 30 || outSample.trades < 15
  const overfit = drop(inSample.profitFactor, outSample.profitFactor) || drop(inSample.sharpe, outSample.sharpe)
  let peak = request.capital; const step = Math.max(1, Math.ceil(equity.length / 3000))
  const drawdown = equity.map((e) => { peak = Math.max(peak, e.v); return { t: e.t, v: -(1 - e.v / peak) * 100 } })
  const thin = <T,>(x: T[]): T[] => x.filter((_, i) => i % step === 0 || i === x.length - 1)
  const names: Regime[] = ['TENDENCIA_ALCISTA', 'TENDENCIA_BAJISTA', 'RANGO', 'ALTA_VOLATILIDAD']
  return {
    request, strategyName, metrics: metrics(trades, request.capital, equity), buyHoldPct: (k[k.length - 1].c / k[0].o - 1) * 100,
    equity: thin(equity), drawdown: thin(drawdown), trades,
    walkForward: { inSample, outSample, overfit, note: few ? 'Muestra pequeña: los resultados no son concluyentes.' : overfit ? 'El rendimiento cae más de un 40 % fuera de muestra.' : 'Se mantiene fuera de muestra.' },
    monteCarlo: monteCarlo(trades, request.capital),
    regimes: names.map((regime) => { const x = trades.filter((t) => t.regime === regime); return { regime, trades: x.length, net: x.reduce((a, t) => a + t.pnl, 0), winRate: x.length ? (x.filter((t) => t.pnl > 0).length / x.length) * 100 : 0 } }),
    candles: k.length, ms: Date.now() - t0
  }
}
