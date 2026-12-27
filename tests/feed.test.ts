import { afterEach, beforeEach, expect, it, vi } from 'vitest'
vi.mock('electron', () => ({ app: { getPath: () => 'unused' }, safeStorage: {} }))
vi.mock('../src/main/store', () => ({ record: () => undefined, dataDir: () => 'unused' }))
vi.mock('../src/main/market/rest', () => ({ klines: async () => [], history: async () => [] }))
import { bus, LiveMarketFeed, OrderFlowEngine } from '../src/main/market/feed'

const socks: Fake[] = []
class Fake { onopen: (() => void) | null = null; onclose: (() => void) | null = null; onmessage: ((e: { data: string }) => void) | null = null; onerror = null; constructor(public url: string) { socks.push(this) } close(): void { this.onclose?.() } }
beforeEach(() => { socks.length = 0; vi.useFakeTimers(); vi.stubGlobal('WebSocket', Fake) }); afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })
it('reconecta tras un corte y tras un silencio prolongado, y no revive al parar', async () => {
  const st: string[] = []; bus.on('status', (s) => st.push(s)); const f = new LiveMarketFeed(() => 1e5); await f.start('BTCUSDC', '15m'); socks[0].onopen?.(); socks[0].onclose?.(); await vi.advanceTimersByTimeAsync(1000); expect(socks).toHaveLength(2); socks[1].onopen?.()
  await vi.advanceTimersByTimeAsync(25000); expect(socks.length).toBeGreaterThanOrEqual(3); expect(st).toContain('reconectando'); f.stop(); const n = socks.length; await vi.advanceTimersByTimeAsync(60000); expect(socks).toHaveLength(n)
})
it('CVD, ballenas y muros', () => {
  const o = new OrderFlowEngine(() => 1000, 60000); o.trade(0, 100, 5, false); o.trade(1, 100, 20, true); expect(o.flow.cvdSession).toBe(-15); expect(o.flow.whales).toHaveLength(1); expect(o.flow.whales[0].side).toBe('sell'); o.trade(60000, 100, 1, false); expect(o.flow.cvdBar).toBe(1)
  o.depth([['100', '1000'], ['99', '10'], ['98', '10']], [['101', '10'], ['102', '10']]); expect(o.flow.imbalance).toBeGreaterThan(0.9); expect(o.flow.walls).toMatchObject([{ side: 'bid', price: 100 }])
})
