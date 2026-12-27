import { EventEmitter } from 'node:events'
import { INTERVALS, INTERVAL_MS, type Interval, type MarketCandle, type OrderFlow, type ReplayState, type Ticker } from '../../shared/types'
import { record } from '../store'
import { history, klines } from './rest'

/** Contrato común: el resto del sistema no sabe si los datos son en vivo o una repetición. */
export interface IMarketFeed {
  readonly kind: 'live' | 'replay'
  start(symbol: string, interval: Interval): Promise<void>
  stop(): void
  candles(interval: Interval): MarketCandle[]
}
export interface FeedEvents { candle: [Interval, MarketCandle]; ticker: [Ticker]; flow: [OrderFlow]; status: ['conectado' | 'reconectando' | 'desconectado'] }
export const bus = new EventEmitter<FeedEvents>()
export const emptyFlow = (): OrderFlow => ({ cvdBar: 0, cvdSession: 0, imbalance: 0, walls: [], whales: [] })

export function upsert(k: MarketCandle[], b: MarketCandle, max = 1000): void {
  const l = k[k.length - 1]
  if (l && b.t === l.t) k[k.length - 1] = b
  else if (!l || b.t > l.t) { if (l) l.closed = true; k.push(b); if (k.length > max) k.shift() }
}

export class OrderFlowEngine {
  flow = emptyFlow(); private bar = 0
  constructor(private whaleUsd: () => number, private step: number) {}
  trade(t: number, price: number, qty: number, buyerIsMaker: boolean): void {
    const b = Math.floor(t / this.step); if (b !== this.bar) { this.bar = b; this.flow.cvdBar = 0 }
    const d = buyerIsMaker ? -qty : qty; this.flow.cvdBar += d; this.flow.cvdSession += d; const usd = price * qty
    if (usd >= this.whaleUsd()) this.flow.whales = [{ t, side: buyerIsMaker ? 'sell' as const : 'buy' as const, price, usd }, ...this.flow.whales].slice(0, 30)
  }
  depth(bids: [string, string][], asks: [string, string][]): void {
    const usd = (x: [string, string][]): { price: number; usd: number }[] => x.map(([p, q]) => ({ price: +p, usd: +p * +q })); const B = usd(bids); const A = usd(asks)
    const s = (x: { usd: number }[]): number => x.reduce((a, y) => a + y.usd, 0); const sb = s(B); const sa = s(A); this.flow.imbalance = sb + sa ? (sb - sa) / (sb + sa) : 0
    // Muro: un nivel que concentra al menos 5 veces la media de los demás.
    const wall = (x: { price: number; usd: number }[], tot: number, side: 'bid' | 'ask'): OrderFlow['walls'] => x.filter((y) => y.usd > 5 * ((tot - y.usd) / Math.max(1, x.length - 1)) && y.usd > 20000).map((y) => ({ side, ...y }))
    this.flow.walls = [...wall(B, sb, 'bid'), ...wall(A, sa, 'ask')]
  }
}

export class LiveMarketFeed implements IMarketFeed {
  readonly kind = 'live' as const
  lastMsg = 0; private ws: WebSocket | null = null; private data = new Map<Interval, MarketCandle[]>(); private gen = 0; private tries = 0
  private watchdog: NodeJS.Timeout | null = null; private retry: NodeJS.Timeout | null = null; private of: OrderFlowEngine | null = null
  constructor(private whaleUsd: () => number) {}
  candles(i: Interval): MarketCandle[] { return this.data.get(i) ?? [] }
  async start(symbol: string, interval: Interval): Promise<void> {
    this.stop(); const g = this.gen; this.of = new OrderFlowEngine(this.whaleUsd, INTERVAL_MS[interval])
    this.connect(symbol, g); await this.backfill(symbol, g)
    this.watchdog = setInterval(() => { if (this.lastMsg && Date.now() - this.lastMsg > 15000) { record('ws_stale', { symbol }); this.lastMsg = Date.now(); this.ws?.close() } }, 3000)
  }
  private async backfill(symbol: string, g: number): Promise<void> {
    await Promise.all(INTERVALS.map(async (i) => { try { const k = await klines(symbol, i, 1000); if (g === this.gen) { for (const b of this.data.get(i) ?? []) upsert(k, b); this.data.set(i, k) } } catch (e) { record('backfill_error', { i, msg: String(e) }) } }))
  }
  stop(): void {
    this.gen++; if (this.watchdog) clearInterval(this.watchdog); if (this.retry) clearTimeout(this.retry); this.watchdog = this.retry = null
    const w = this.ws; this.ws = null; this.lastMsg = 0; if (w) { w.onmessage = w.onclose = w.onerror = w.onopen = null; try { w.close() } catch { /* ya cerrado */ } } this.data.clear()
  }
  private connect(symbol: string, g: number): void {
    const s = symbol.toLowerCase(); const streams = [...INTERVALS.map((i) => `${s}@kline_${i}`), `${s}@ticker`, `${s}@aggTrade`, `${s}@depth20@100ms`].join('/')
    const w = new WebSocket(`wss://stream.binance.com:9443/stream?streams=${streams}`); this.ws = w
    w.onopen = () => { if (this.tries) void this.backfill(symbol, g); this.tries = 0; this.lastMsg = Date.now(); bus.emit('status', 'conectado'); record('ws_open', { symbol }) }
    w.onmessage = (e) => { this.lastMsg = Date.now(); this.handle(JSON.parse(String(e.data)) as { stream: string; data: Record<string, unknown> }) }
    w.onclose = () => {
      if (g !== this.gen) return
      bus.emit('status', 'reconectando'); const wait = Math.min(30000, 500 * 2 ** this.tries++) * (0.5 + Math.random()); record('ws_retry', { wait })
      this.retry = setTimeout(() => { if (g === this.gen) this.connect(symbol, g) }, wait)
    }
  }
  private handle({ stream, data: d }: { stream: string; data: Record<string, unknown> }): void {
    const kind = stream.split('@')[1]
    if (kind.startsWith('kline')) {
      const k = d.k as Record<string, string | number | boolean>; const i = k.i as Interval; const b: MarketCandle = { t: k.t as number, o: +k.o, h: +k.h, l: +k.l, c: +k.c, v: +k.v, closed: k.x as boolean }
      let a = this.data.get(i); if (!a) this.data.set(i, (a = [])); upsert(a, b); bus.emit('candle', i, b)
    } else if (kind === 'ticker') bus.emit('ticker', { symbol: d.s as string, price: +(d.c as string), changePct: +(d.P as string), high: +(d.h as string), low: +(d.l as string), quoteVolume: +(d.q as string), ts: d.E as number })
    else if (kind === 'aggTrade') { this.of?.trade(d.T as number, +(d.p as string), +(d.q as string), d.m as boolean); if (this.of) bus.emit('flow', this.of.flow) }
    else if (kind === 'depth20') this.of?.depth(d.bids as [string, string][], d.asks as [string, string][])
  }
}

/** Bar Replay: emite por el mismo bus velas históricas. La ejecución detecta kind==='replay' y usa solo el broker simulado. */
export class ReplayMarketFeed implements IMarketFeed {
  readonly kind = 'replay' as const
  state: ReplayState = { active: false, playing: false, speed: 1, index: 0, total: 0, ts: 0 }
  private all: MarketCandle[] = []; private seen: MarketCandle[] = []; private interval: Interval = '15m'; private symbol = ''; private timer: NodeJS.Timeout | null = null; private warm = 300
  constructor(private from: number, private to: number) {}
  candles(i: Interval): MarketCandle[] { return i === this.interval ? this.seen : [] }
  async start(symbol: string, interval: Interval): Promise<void> {
    this.symbol = symbol; this.interval = interval; this.all = await history(symbol, interval, this.from - this.warm * INTERVAL_MS[interval], this.to)
    if (this.all.length <= this.warm) throw new Error('No hay velas suficientes en ese rango.')
    this.reset()
  }
  reset(): void { this.pause(); this.seen = this.all.slice(0, this.warm); this.state = { active: true, playing: false, speed: this.state.speed, index: 0, total: this.all.length - this.warm, ts: this.seen[this.seen.length - 1].t }; this.emit() }
  private emit(): void {
    const b = this.seen[this.seen.length - 1]; const day = this.seen.filter((x) => x.t > b.t - 864e5); const o = day[0].o
    bus.emit('ticker', { symbol: this.symbol, price: b.c, changePct: (b.c / o - 1) * 100, high: Math.max(...day.map((x) => x.h)), low: Math.min(...day.map((x) => x.l)), quoteVolume: day.reduce((a, x) => a + x.v * x.c, 0), ts: b.t }); bus.emit('candle', this.interval, b)
  }
  step(): void { if (this.state.index >= this.state.total) return this.pause(); const b = this.all[this.warm + this.state.index]; this.seen.push(b); this.state.index++; this.state.ts = b.t; this.emit() }
  play(speed: number): void { this.pause(); this.state.playing = true; this.state.speed = speed; this.timer = setInterval(() => this.step(), 1000 / speed) }
  pause(): void { if (this.timer) clearInterval(this.timer); this.timer = null; this.state.playing = false }
  stop(): void { this.pause(); this.state.active = false }
}
