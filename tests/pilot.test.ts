import { tmpdir } from 'node:os'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_RISK } from './fixtures'
vi.mock('electron', () => ({ app: { getPath: () => `${tmpdir()}/qd-pilot`, isPackaged: false }, safeStorage: {} }))
const N = 150; const T0 = Math.floor(Date.now() / 9e5) * 9e5 - N * 9e5; const m1: object[] = []
vi.mock('../src/main/market/rest', () => ({ spotSymbols: async () => [], symbolFilters: async () => ({ tick: '0.01', step: '0.001', minNotional: 5, minQty: 0 }), getJson: async () => [], API: '' }))
vi.mock('../src/main/market/universe', async (orig) => ({ ...(await orig<object>()),
  topMarkets: async () => ['AUSDC', 'BUSDC', 'CUSDC', 'DUSDC'].map((symbol) => ({ symbol, price: 100, changePct: 1, volUsd: 1e6 })), lastPrice: async () => 104, books: async () => new Map(),
  // Rango tranquilo y ruptura con compradores en la última vela.
  flowKlines: async (_s: string, i: string) => i === '1m' ? m1 : Array.from({ length: N }, (_, k) => { const c = k === N - 1 ? 103.5 : 100 + k * 0.015 + Math.sin(k) * 0.6; const o = k === N - 1 ? 102.2 : c - 0.1; return { t: T0 + k * 9e5, o, h: Math.max(o, c) + 0.5, l: Math.min(o, c) - 0.5, c, v: 10, closed: true, q: 1000, n: 10, tb: 7 } }) }))
import { ExecutionEngine } from '../src/main/engine/execution'
import { Motor } from '../src/main/services/motor'

const setup = (killed = false): { m: Motor; e: ExecutionEngine } => {
  const e: ExecutionEngine = new ExecutionEngine([], { client: () => { throw new Error('el piloto tocó Binance') }, filters: async () => ({ tick: '0.01', step: '0.001' }), recheck: async () => [], save: () => undefined, notify: () => undefined, price: (s) => m.price(s) ?? 0, log: () => undefined })
  const m: Motor = new Motor({ exec: () => e, risk: () => ({ cfg: { ...DEFAULT_RISK, hourFrom: 0, hourTo: 0 }, tickets: [], killed, now: Date.now(), stale: false, macro: null }), idle: () => false, touch: () => undefined }); return { m, e }
}
describe('Piloto de principio a fin', () => {
  beforeEach(() => { m1.length = 0 })
  it('apagado no opera', async () => { const { m, e } = setup(); await m.scan(true); expect(m.view('PILOTO').best).toBe('AUSDC'); expect(e.tickets).toHaveLength(0) })
  it('encendido compra en simulado, respeta 3 posiciones y la exposición, y no repite vela', async () => {
    const { m, e } = setup(); m.setPilot(true); await m.scan(true); const open = e.tickets.filter((t) => t.state === 'OPEN'); expect(open).toHaveLength(3); expect(open.every((t) => t.venue === 'PAPER' && t.auto)).toBe(true); expect(open.reduce((a, t) => a + t.notional, 0)).toBeLessThanOrEqual(5000)
    await m.scan(true); expect(e.tickets).toHaveLength(3); expect(m.view('PAPER').tickets).toHaveLength(0)
  })
  it('con Kill Switch no compra', async () => { const { m, e } = setup(true); m.setPilot(true); await m.scan(true); expect(e.tickets).toHaveLength(0) })
  it('el repaso de velas aplica primero el stop', async () => { const { m, e } = setup(); m.setPilot(true); await m.scan(true); const p = e.tickets[0].plan; m1.push({ t: Date.now(), o: 104, h: p.target + 1, l: p.stop - 1, c: 104, v: 1, closed: true, q: 1, n: 1, tb: 1 }); await m.watch(); const t = e.tickets.filter((x) => x.state === 'CLOSED'); expect(t).toHaveLength(3); expect(t[0].note).toBe('Stop Loss'); expect(m.view('PILOTO').account.winRate).toBe(0) })
})
