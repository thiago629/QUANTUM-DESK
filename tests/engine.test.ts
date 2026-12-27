import { describe, expect, it } from 'vitest'
import { backtest, monteCarlo, simulate } from '../src/main/engine/backtest'
import { analyze, regimes } from '../src/main/engine/analysis'
import { runStrategy, TEMPLATES } from '../src/main/engine/strategy'
import { breakoutSignals, timeMachine } from '../src/main/engine/timemachine'
import { createIndicators, ind } from '../src/shared/indicators'
import { bar, plan, walk } from './fixtures'

const q = { capital: 1000, riskPct: 1, feePct: 0, slippagePct: 0 }
describe('indicadores', () => {
  it('valores conocidos', () => { expect(ind.sma([1, 2, 3, 4], 2).slice(1)).toEqual([1.5, 2.5, 3.5]); expect(ind.ema([1, 2, 3, 4, 5], 3).slice(2)).toEqual([2, 3, 4]); expect(ind.rsi([...Array(20)].map((_, i) => i), 14)[19]).toBe(100) })
  it('RSI de Wilder coincide con la serie de referencia', () => { const x = [44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.1, 45.42, 45.84, 46.08, 45.89, 46.03, 45.61, 46.28, 46.28]; expect(ind.rsi(x, 14)[14]).toBeCloseTo(70.46, 1) })
  it('ninguno mira al futuro: truncar la serie no cambia el pasado', () => {
    const k = walk(400); const cut = 300; const s = k.slice(0, cut); const c = (x: typeof k): number[] => x.map((b) => b.c)
    for (const f of [(x: typeof k) => ind.ema(c(x), 20), (x: typeof k) => ind.rsi(c(x)), (x: typeof k) => ind.macd(c(x)).hist, (x: typeof k) => ind.atr(x), (x: typeof k) => ind.adx(x), (x: typeof k) => ind.bollinger(c(x)).upper, (x: typeof k) => ind.vwap(x), (x: typeof k) => ind.relVol(x), (x: typeof k) => regimes(x), (x: typeof k) => breakoutSignals(x)] as ((x: typeof k) => unknown[])[]) expect(f(k).slice(0, cut)).toEqual(f(s))
  })
})
describe('backtest', () => {
  const k = [bar(0, 100, 101, 99, 100), bar(1, 102, 103, 101, 102), bar(2, 102, 110, 101, 109), bar(3, 109, 110, 108, 109)]
  it('ejecuta en la apertura siguiente, no en el cierre de la señal', () => { const r = simulate(k, [{ stop: 97, target: 107 }, null, null, null], q); expect(r.trades[0].entry).toBe(102); expect(r.trades[0].entryT).toBe(k[1].t); expect(r.trades[0].exit).toBe(107); expect(r.trades[0].pnl).toBeCloseTo(10) })
  it('una señal en la última vela no se ejecuta', () => expect(simulate(k, [null, null, null, { stop: 1, target: 999 }], q).trades).toHaveLength(0))
  it('si la vela toca stop y objetivo, cuenta el stop', () => expect(simulate([k[0], bar(1, 100, 120, 80, 100)], [{ stop: 95, target: 105 }, null], q).trades[0].reason).toBe('stop'))
  it('un hueco bajista sale a la apertura, peor que el stop', () => expect(simulate([k[0], bar(1, 100, 101, 99, 100), bar(2, 90, 91, 89, 90)], [{ stop: 95, target: 120 }, null, null], q).trades[0].exit).toBe(90))
  it('cobra comisión en los dos lados', () => { const t = simulate(k, [{ stop: 97, target: 107 }, null, null, null], { ...q, feePct: 0.1 }).trades[0]; expect(t.fees).toBeCloseTo(t.qty * (102 + 107) * 0.001, 8); expect(t.pnl).toBeCloseTo(t.qty * 5 - t.fees, 8) })
  it('el capital final cuadra con la suma de operaciones', () => { const w = walk(3000); const s = runStrategy(TEMPLATES[1].code, w, createIndicators); const r = backtest(w, s, { ...q, feePct: 0.1, slippagePct: 0.05, splitPct: 70, days: 30, interval: '15m', strategyId: 'x', symbol: 'X' }, 'x'); expect(r.metrics.trades).toBeGreaterThan(5); expect(r.equity[r.equity.length - 1].v).toBeCloseTo(1000 + r.metrics.net, 6) })
  it('Monte Carlo: el orden cambia la caída, no el resultado', () => { const t = simulate(walk(2000), runStrategy(TEMPLATES[1].code, walk(2000), createIndicators), q).trades; expect(t.length).toBeGreaterThan(5); const m = monteCarlo(t, 1000, 500); expect(m.p5.at(-1)).toBeCloseTo(m.p95.at(-1) ?? 0, 6); expect(m.ddP95).toBeGreaterThanOrEqual(m.ddP50) })
})
describe('estrategias', () => {
  it('leer una vela futura falla', () => expect(() => runStrategy('function onBar(c){return c.close(-1)}', walk(5), createIndicators)).toThrow('futura'))
  it('las señales pasadas no cambian al añadir velas', () => { const k = walk(900); for (const t of TEMPLATES) expect(runStrategy(t.code, k, createIndicators).slice(0, 700)).toEqual(runStrategy(t.code, k.slice(0, 700), createIndicators)) })
  it('se puede serializar para el sandbox', () => { const f = new Function(`return (${runStrategy.toString()})(${JSON.stringify(TEMPLATES[0].code)},${JSON.stringify(walk(300))},${createIndicators.toString()})`) as () => unknown[]; expect(f()).toHaveLength(300) })
})
describe('Time Machine y análisis', () => {
  it('es reproducible y suma 1', () => { const k = walk(600); const p = plan({ entry: k[599].c, stop: k[599].c - 3, target: k[599].c + 6 }); const a = timeMachine(k, p, 2000); expect(a).toEqual(timeMachine(k, p, 2000)); expect(a.target + a.stop + a.open).toBeCloseTo(1) })
  it('analiza una serie y ordena los niveles', () => { const k = walk(500); const a = analyze('X', '15m', k); expect(a?.supports.every((s) => s < k[499].c)).toBe(true); expect(a?.resistances.every((s) => s > k[499].c)).toBe(true) })
})
