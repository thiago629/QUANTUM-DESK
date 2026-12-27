import type { ArbRow, Interval, MotorAccount, MotorView, ScanRow, Ticket } from '../../shared/types'
import type { ExecutionEngine } from '../engine/execution'
import { account, arbitrage, candidates, modules, planFor, scoreRow } from '../engine/motor'
import { evaluate, type RiskContext } from '../engine/risk'
import { books, bucket, flowKlines, lastPrice, pool, topMarkets } from '../market/universe'
import { spotSymbols, symbolFilters } from '../market/rest'
import { record, store } from '../store'

interface Pilot { on: boolean; since: number; btc: number }
export interface MotorDeps { exec: () => ExecutionEngine; risk: () => Omit<RiskContext, 'step' | 'minNotional'>; idle: () => boolean; touch: () => void }
const SIZE = 80; const MIN_GAP = 180e3
export class Motor {
  rows: ScanRow[] = []; private arb: ArbRow[] = []; private ts = 0; private ms = 0; private total = 0; private key = ''; private run: Promise<void> | null = null; private runKey = ''
  private hist: MotorView['history'] = []; private prices = new Map<string, number>(); private seen = new Map<string, number>(); private watching = false; private note = ''; private pilot: Pilot = { on: false, since: 0, btc: 0 }
  constructor(private d: MotorDeps) {}
  load(): void { this.pilot = store.get<Pilot>('pilot', this.pilot) }
  private get quote(): string { return store.settings.symbol.endsWith('USDT') ? 'USDT' : 'USDC' }
  price = (s: string): number | undefined => this.prices.get(s)
  async fresh(symbol: string): Promise<number> { const p = await lastPrice(symbol); if (!(p > 0)) throw new Error(`Sin precio para ${symbol}`); this.prices.set(symbol, p); return p }

  /** Un escaneo por vela cerrada y nunca más de uno cada 3 minutos, salvo que lo pidas. */
  async scan(force = false): Promise<void> {
    if (this.d.idle()) return; const i = store.settings.interval; const key = `${this.quote}|${i}|${bucket(i)}`; const same = this.key.startsWith(`${this.quote}|${i}|`)
    if (this.run) { await this.run; if (this.runKey === key) return }
    if (!force && (key === this.key || (same && Date.now() - this.ts < MIN_GAP))) return
    this.runKey = key; this.run = this.doScan(i, this.quote, key).finally(() => { this.run = null; this.d.touch() }); await this.run
  }
  private async doScan(i: Interval, quote: string, key: string): Promise<void> {
    const t0 = Date.now(); const top = await topMarkets(quote, SIZE); const rows = (await pool(top, 10, async (m) => scoreRow(m, i, await flowKlines(m.symbol, i)))).filter((r) => r !== null)
    if (!rows.length) throw new Error('El escáner no recibió datos.')
    for (const m of top) this.prices.set(m.symbol, m.price)
    const known = new Set(await spotSymbols()); const bases = top.map((m) => m.symbol.slice(0, -quote.length)).filter((b) => known.has(`${b}USDC`) && known.has(`${b}USDT`)).slice(0, 40)
    this.arb = arbitrage(await books(['USDCUSDT', ...bases.flatMap((b) => [`${b}USDC`, `${b}USDT`])]).catch(() => new Map()), bases)
    this.rows = rows.sort((a, b) => b.score - a.score); this.total = top.length; this.ts = Date.now(); this.ms = this.ts - t0; this.key = key
    this.hist = [...this.hist, { t: this.ts, n: modules(this.rows, this.arb).map((m) => m.signals) }].slice(-24); await this.trade(i).catch((e: unknown) => record('pilot_error', { msg: String(e) }))
  }
  setPilot(on: boolean): void { const btc = this.prices.get(`BTC${this.quote}`) ?? 0; this.pilot = { on, since: this.pilot.since || Date.now(), btc: this.pilot.btc || btc }; store.set('pilot', this.pilot); this.note = on ? 'Esperando la próxima señal' : ''; record('pilot', { on }); this.d.touch() }
  private mine(): Ticket[] { return this.d.exec().tickets.filter((t) => t.auto) }
  /** El piloto solo conoce ExecutionEngine.auto(), que crea siempre tickets PAPER: no hay camino hacia Binance. */
  private async trade(i: Interval): Promise<void> {
    if (!this.pilot.on || this.d.idle()) return; const c = candidates(this.rows); this.note = c.length ? '' : 'Sin oportunidades válidas en el último escaneo'
    for (const r of c) {
      const mine = this.mine(); const open = mine.filter((t) => t.state === 'OPEN'); if (open.some((t) => t.plan.symbol === r.symbol) || mine.some((t) => t.plan.symbol === r.symbol && t.plan.createdAt === r.t)) continue
      const base = this.d.risk(); const cfg = { ...base.cfg, antiMartingale: false }; const used = open.reduce((a, t) => a + Number(t.qty) * (t.fillPrice ?? t.plan.entry), 0); const slots = cfg.maxPositions - open.length
      const entry = await this.fresh(r.symbol); const ctx: RiskContext = { ...base, cfg, tickets: mine, scope: undefined, available: Math.max(0, (cfg.capital * cfg.maxExposurePct) / 100 - used) / Math.max(1, slots), ...(await symbolFilters(r.symbol)) }
      const p = planFor(r, i, entry); const v = evaluate(p, ctx); if (!v.pass) { this.note = `${r.symbol} descartado: ${v.reasons[0]}`; if (slots <= 0) return; continue }
      const t = await this.d.exec().auto(p, v); this.note = `${r.symbol}: ${t.state === 'OPEN' ? 'compra simulada' : (t.note ?? t.state)}`
    }
  }
  /** Repasa minuto a minuto las posiciones simuladas, también lo ocurrido con la app cerrada. */
  async watch(): Promise<void> {
    if (this.watching || this.d.idle()) return; this.watching = true
    try {
      const ex = this.d.exec()
      for (const t of ex.tickets.filter((x) => x.state === 'OPEN' && x.venue === 'PAPER' && x.market === 'binance')) {
        const from = this.seen.get(t.id) ?? t.updatedAt; const k = await flowKlines(t.plan.symbol, '1m', 1000, from).catch(() => [])
        for (const b of k) { if (t.state !== 'OPEN') break; if (b.closed) { ex.onPrice(t.plan.symbol, b.c, b.l, b.h, t.id); this.seen.set(t.id, b.t + 60e3) } }
        const last = k[k.length - 1]; if (last) this.prices.set(t.plan.symbol, last.c); if (t.state !== 'OPEN') this.seen.delete(t.id)
      }
    } finally { this.watching = false; this.d.touch() }
  }
  view(acc: MotorAccount): MotorView {
    const all = this.d.exec().tickets; const list = acc === 'PILOTO' ? all.filter((t) => t.auto) : all.filter((t) => !t.auto && t.venue === acc && t.market === 'binance'); const now = this.prices.get(`BTC${this.quote}`)
    return { ts: this.ts, ms: this.ms, scanned: this.rows.length, total: this.total, scanning: !!this.run, rows: this.rows, arb: this.arb, modules: modules(this.rows, this.arb), history: this.hist, best: candidates(this.rows)[0]?.symbol ?? null, account: account(list, store.settings.risk.capital, this.price), tickets: list.slice(0, 20), pilot: { on: this.pilot.on, since: this.pilot.since, note: this.note, btcPct: this.pilot.btc && now ? (now / this.pilot.btc - 1) * 100 : null } }
  }
}
