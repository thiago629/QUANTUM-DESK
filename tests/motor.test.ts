import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_RISK, plan, ticket, walk } from './fixtures'
import { account, arbitrage, candidates, planFor, scoreRow } from '../src/main/engine/motor'
import { ExecutionEngine, type ExecDeps } from '../src/main/engine/execution'
import { evaluate, type RiskContext } from '../src/main/engine/risk'
import type { FlowCandle } from '../src/main/market/universe'

const M = { symbol: 'XUSDC', price: 1, changePct: 0, volUsd: 1 }; const flow = (tb = 0.5, n = 150): FlowCandle[] => walk(n).map((b) => ({ ...b, q: b.v * b.c, n: 10, tb: b.v * tb }))
const NOW = new Date(2026, 5, 10, 12).getTime(); const ctx = (p: Partial<RiskContext> = {}): RiskContext => ({ cfg: DEFAULT_RISK, tickets: [], killed: false, now: NOW, stale: false, macro: null, step: '0.00001', minNotional: 5, ...p })
const deps = (d: Partial<ExecDeps> = {}): ExecDeps => ({ client: () => { throw new Error('no debe pedir cliente') }, filters: async () => ({ tick: '0.01', step: '0.00001' }), recheck: async () => [], save: () => undefined, notify: () => undefined, price: () => 50000, log: () => undefined, ...d })
const V = { qty: '0.01', notional: 500, riskUsd: 10, rr: 2 }
describe('Motor', () => {
  it('la vela sin cerrar no cambia la puntuación', () => { const k = flow(); const a = scoreRow(M, '15m', k); const wild = { ...k[149], t: k[149].t + 9e5, c: 9999, h: 9999, closed: false }; expect(scoreRow(M, '15m', [...k, wild])).toEqual(a) })
  it('mide la compra agresiva y las operaciones grandes', () => { const k = flow(0.75); expect(scoreRow(M, '15m', k)?.flow).toBeCloseTo(0.5); for (const b of k.slice(-3)) b.q *= 4; expect(scoreRow(M, '15m', k)?.whale).toBeGreaterThan(2.5) })
  it('con pocas velas no puntúa', () => expect(scoreRow(M, '15m', flow(0.5, 40))).toBeNull())
  it('el router descarta volatilidad disparada y falta de compradores', () => { const r = { ...scoreRow(M, '15m', flow())!, hit: 'ruptura alcista', score: 80, flow: 0.1, regime: 'RANGO' as const }; expect(candidates([r])).toHaveLength(1); expect(candidates([{ ...r, regime: 'ALTA_VOLATILIDAD' }, { ...r, flow: -0.1 }, { ...r, score: 60 }])).toHaveLength(0); const p = planFor(r, '15m', 100); expect((p.target - 100) / (100 - p.stop)).toBeCloseTo(2) })
  it('el arbitraje descuenta tres comisiones', () => { const b = (bid: number, ask: number): { bid: number; ask: number; bidQty: number; askQty: number } => ({ bid, ask, bidQty: 1, askQty: 1 }); const [r] = arbitrage(new Map([['USDCUSDT', b(1, 1)], ['XUSDC', b(100.2, 100.3)], ['XUSDT', b(99.9, 100)]]), ['X']); expect(r.grossPct).toBeCloseTo(0.2); expect(r.netPct).toBeLessThan(0) })
  it('la cuenta sin operaciones no inventa métricas', () => { const a = account([], 5000, () => undefined); expect(a.value).toBe(5000); expect([a.winRate, a.profitFactor, a.maxDrawdownPct, a.latencyMs]).toEqual([null, null, null, null]) })
  it('la caída se mide desde el máximo', () => expect(account([ticket({ pnl: 1000, updatedAt: 1 }), ticket({ pnl: -600, updatedAt: 2 })], 5000, () => undefined).maxDrawdownPct).toBeCloseTo(10))
})
describe('Piloto', () => {
  it('siempre crea PAPER y nunca pide un cliente de Binance', async () => { const e = new ExecutionEngine([], deps()); const t = await e.auto(plan(), V); expect([t.venue, t.state, t.auto]).toEqual(['PAPER', 'OPEN', true]) })
  it('un ticket del piloto manipulado hacia LIVE se rechaza', async () => { const client = vi.fn(() => null); const e = new ExecutionEngine([], deps({ client })); const t = e.create(plan(), V, 'LIVE', 'binance', true); await e.confirm(t.id); expect(t.state).toBe('REJECTED'); expect(client).not.toHaveBeenCalled() })
  it('el repaso por ticket no cierra otro del mismo par', async () => { const e = new ExecutionEngine([], deps()); const a = await e.auto(plan(), V); const b = await e.auto(plan(), V); e.onPrice('BTCUSDC', 48000, 48000, 48000, a.id); expect([a.state, b.state]).toEqual(['CLOSED', 'OPEN']) })
  it('al recortar el historial conserva las posiciones abiertas', async () => { const e = new ExecutionEngine([], deps()); const t = await e.auto(plan(), V); for (let i = 0; i < 1005; i++) e.cancelDraft(e.create(plan(), V, 'PAPER', 'binance').id); expect(e.tickets).toContain(t); expect(e.tickets.length).toBeLessThanOrEqual(1001) })
})
describe('Límites de cartera', () => {
  it('ganar en simulado no levanta el bloqueo de Real', () => { const t = [ticket({ venue: 'LIVE', pnl: -200, updatedAt: NOW - 2000 }), ticket({ venue: 'PAPER', pnl: 300, updatedAt: NOW - 1000 })]; expect(evaluate(plan(), ctx({ tickets: t, scope: (x) => x.venue === 'LIVE' })).reasons.join()).toContain('diaria') })
  const open = (n: number, p = {}): ReturnType<typeof ticket>[] => Array.from({ length: n }, () => ticket({ state: 'OPEN', qty: '0.02', ...p }))
  it('máximo de posiciones', () => expect(evaluate(plan(), ctx({ tickets: open(3) })).reasons.join()).toContain('posiciones abiertas'))
  it('la exposición recorta el tamaño', () => { const v = evaluate(plan({ stop: 49900, target: 50300 }), ctx({ tickets: open(2) })); expect(v.pass).toBe(true); expect(v.notional).toBeLessThanOrEqual(3000) })
  it('otra cartera no cuenta', () => expect(evaluate(plan(), ctx({ tickets: open(5, { venue: 'PAPER' }), scope: (t) => t.venue === 'LIVE' })).pass).toBe(true))
  it('caída de cartera bloquea y se puede reiniciar', () => { const t = [ticket({ pnl: -600, updatedAt: NOW - 3 * 864e5 })]; expect(evaluate(plan(), ctx({ tickets: t })).reasons.join()).toContain('Caída máxima'); expect(evaluate(plan({}), ctx({ tickets: t, cfg: { ...DEFAULT_RISK, ddSince: NOW, antiMartingale: false } })).pass).toBe(true) })
  it('Kill Switch con la orden en vuelo: no llega a enviarse', async () => { const submit = vi.fn(); const e = new ExecutionEngine([], deps({ client: () => ({ submit }) as never, killed: () => true })); const t = e.create(plan(), V, 'TESTNET', 'binance'); await e.confirm(t.id); expect(t.state).toBe('REJECTED'); expect(submit).not.toHaveBeenCalled() })
})
