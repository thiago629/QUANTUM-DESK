import { createHmac, randomUUID } from 'node:crypto'
import type { Ticket, TicketState, TradePlan, TradeTag, Venue } from '../../shared/types'
import { FEE, floorStep, roundTick } from './risk'

const NEXT: Record<TicketState, TicketState[]> = {
  DRAFT: ['RISK_VALIDATED', 'REJECTED'], RISK_VALIDATED: ['AWAITING_HUMAN_CONFIRMATION', 'REJECTED'], AWAITING_HUMAN_CONFIRMATION: ['SUBMITTING', 'CANCELED', 'REJECTED'],
  SUBMITTING: ['OPEN', 'REJECTED', 'CANCELED', 'CLOSED'], OPEN: ['CLOSED', 'CANCELED'], CLOSED: [], CANCELED: [], REJECTED: []
}
export function transition(t: Ticket, state: TicketState, note?: string, now = Date.now()): void {
  if (!NEXT[t.state].includes(state)) throw new Error(`Transición no permitida: ${t.state} a ${state}`)
  t.state = state; t.updatedAt = now; if (note) t.note = note; t.history.push({ ts: now, state, note })
}
/** Binance admite 36 caracteres como máximo: "QD_" más un UUID con guiones serían 39, por eso va sin ellos. */
export const newClientOrderId = (): string => `QD_${randomUUID().replaceAll('-', '')}`

export interface Keys { key: string; secret: string }
export class BinanceError extends Error { constructor(public code: number, msg: string, public status = 400) { super(`Binance ${code}: ${msg}`) }
  /** Con un 5xx, -1006 o -1007 la orden pudo ejecutarse: no es un rechazo, hay que conciliar. */
  get unknown(): boolean { return this.status >= 500 || this.code === -1006 || this.code === -1007 }
}
export class BinanceSpot {
  constructor(private venue: 'TESTNET' | 'LIVE', private keys: Keys, private offset: () => number, private http: typeof fetch = fetch) {}
  private get base(): string { return this.venue === 'LIVE' ? 'https://api.binance.com' : 'https://testnet.binance.vision' }
  async signed<T>(method: 'GET' | 'POST' | 'DELETE', path: string, p: Record<string, string | number> = {}): Promise<T> {
    const q = new URLSearchParams({ ...Object.fromEntries(Object.entries(p).map(([k, v]) => [k, String(v)])), recvWindow: '5000', timestamp: String(Date.now() + this.offset()) }).toString()
    const sig = createHmac('sha256', this.keys.secret).update(q).digest('hex')
    const r = await this.http(`${this.base}${path}?${q}&signature=${sig}`, { method, headers: { 'X-MBX-APIKEY': this.keys.key }, redirect: 'error', signal: AbortSignal.timeout(10000) })
    const j = (await r.json()) as T & { code?: number; msg?: string }
    if (!r.ok) throw new BinanceError(j.code ?? r.status, j.msg ?? 'error', r.status); return j
  }
  /** Rechaza claves con retiros o transferencias. En Testnet ese endpoint no existe y los fondos son ficticios. */
  async validate(): Promise<void> {
    if (this.venue === 'LIVE') assertSafeKey(await this.signed<Record<string, unknown>>('GET', '/sapi/v1/account/apiRestrictions'))
    await this.signed('GET', '/api/v3/account')
  }
  async free(asset: string): Promise<number> { const a = await this.signed<{ balances: { asset: string; free: string }[] }>('GET', '/api/v3/account'); return Number(a.balances.find((b) => b.asset === asset)?.free ?? 0) }
  order(symbol: string, id: string): Promise<{ status: string; executedQty: string; cummulativeQuoteQty: string }> { return this.signed('GET', '/api/v3/order', { symbol, origClientOrderId: id }) }
  /** OTOCO: la entrada y sus dos protecciones viajan en una petición atómica. Binance activa las protecciones cuando la entrada se llena del todo; poll() cierra las parciales. */
  submit(t: Ticket, f: { tick: string; step: string }): Promise<unknown> {
    const id = t.clientOrderId; const p = t.plan
    return this.signed('POST', '/api/v3/orderList/otoco', {
      symbol: p.symbol, listClientOrderId: `${id}L`, workingType: 'LIMIT', workingSide: 'BUY', workingClientOrderId: id, workingPrice: roundTick(p.entry * 1.0005, f.tick), workingQuantity: t.qty, workingTimeInForce: 'GTC',
      // La comisión de compra se descuenta en la moneda base: se vende un poco menos de lo comprado.
      pendingSide: 'SELL', pendingQuantity: floorStep(Number(t.qty) * (1 - FEE), f.step),
      pendingAboveType: 'LIMIT_MAKER', pendingAboveClientOrderId: `${id}T`, pendingAbovePrice: roundTick(p.target, f.tick),
      pendingBelowType: 'STOP_LOSS', pendingBelowClientOrderId: `${id}S`, pendingBelowStopPrice: roundTick(p.stop, f.tick)
    })
  }
  cancel(t: Ticket): Promise<unknown> { return this.signed('DELETE', '/api/v3/orderList', { symbol: t.plan.symbol, listClientOrderId: `${t.clientOrderId}L` }) }
  marketSell(t: Ticket, step: string): Promise<{ cummulativeQuoteQty: string; executedQty: string }> { return this.signed('POST', '/api/v3/order', { symbol: t.plan.symbol, side: 'SELL', type: 'MARKET', quantity: floorStep(Number(t.qty) * (1 - FEE), step), newClientOrderId: `${t.clientOrderId}M` }) }
}
export function assertSafeKey(r: Record<string, unknown>): void {
  const bad = ['enableWithdrawals', 'enableInternalTransfer', 'permitsUniversalTransfer'].filter((k) => r[k] === true)
  if (r.enableWithdrawals !== false || bad.length) throw new Error(`Clave rechazada: tiene permisos peligrosos (${bad.join(', ') || 'no verificables'}). Crea una solo con lectura y trading Spot.`)
}

export interface ExecDeps {
  /** forNew exige el modo Real desbloqueado. Vigilar, cancelar y cerrar lo ya enviado solo necesita la clave. */
  client: (v: Venue, forNew?: boolean) => BinanceSpot | null; filters: (s: string) => Promise<{ tick: string; step: string }>
  recheck: (t: Ticket) => Promise<string[]>; save: (t: Ticket[]) => void; notify: (text: string) => void; /** Lanza un error si el símbolo no es el que se está siguiendo. */ price: (symbol: string) => number; log: (k: string, d: Record<string, unknown>) => void; killed?: () => boolean
}
export class ExecutionEngine {
  private polling = false; private inFlight = new Set<string>()
  constructor(public tickets: Ticket[], private d: ExecDeps) {}
  private commit(t: Ticket): void { this.d.save(this.tickets); this.d.log('ticket', { id: t.id, state: t.state, venue: t.venue, note: t.note, qty: t.qty, symbol: t.plan.symbol }) }
  find(id: string): Ticket { const t = this.tickets.find((x) => x.id === id); if (!t) throw new Error('Ticket no encontrado'); return t }
  create(plan: TradePlan, v: { qty: string; notional: number; riskUsd: number; rr: number }, venue: Venue, market: Ticket['market'], auto = false): Ticket {
    const now = Date.now(); const t: Ticket = { id: randomUUID(), clientOrderId: newClientOrderId(), venue, market, state: 'DRAFT', plan, ...(auto ? { auto } : {}), ...v, createdAt: now, updatedAt: now, history: [{ ts: now, state: 'DRAFT' }] }
    transition(t, 'RISK_VALIDATED'); transition(t, 'AWAITING_HUMAN_CONFIRMATION'); this.tickets.unshift(t); this.trim(); this.commit(t); return t
  }
  /** Descarta los más antiguos ya terminados. Una posición viva no se olvida nunca. */
  private trim(max = 1000): void { for (let i = this.tickets.length - 1; i >= 0 && this.tickets.length > max; i--) if (['CLOSED', 'CANCELED', 'REJECTED'].includes(this.tickets[i].state)) this.tickets.splice(i, 1) }
  /** Única vía sin confirmación humana. El destino va fijo en PAPER y no es un parámetro a propósito. */
  auto(plan: TradePlan, v: { qty: string; notional: number; riskUsd: number; rr: number }): Promise<Ticket> { return this.confirm(this.create(plan, v, 'PAPER', 'binance', true).id) }
  /** El cambio a SUBMITTING es síncrono: un segundo clic encuentra el ticket en otro estado y falla. */
  async confirm(id: string): Promise<Ticket> { if (this.inFlight.has(id)) throw new Error('Este ticket ya se está enviando'); this.inFlight.add(id); try { return await this.send(id) } finally { this.inFlight.delete(id) } }
  private async send(id: string): Promise<Ticket> {
    const t = this.find(id); transition(t, 'SUBMITTING'); this.commit(t); if (t.auto && t.venue !== 'PAPER') { transition(t, 'REJECTED', 'El piloto solo opera en simulado'); this.commit(t); return t }
    const bad = await this.d.recheck(t).catch((e: unknown) => [String(e)]); if (bad.length) { transition(t, 'REJECTED', bad.join('. ')); this.commit(t); return t }
    if (t.market === 'xtb') { t.fillPrice = t.plan.entry; transition(t, 'OPEN', 'Introducido a mano en xStation 5') }
    else if (t.venue === 'PAPER') { try { t.fillPrice = this.d.price(t.plan.symbol) * 1.0005; transition(t, 'OPEN', 'Simulado') } catch (e) { transition(t, 'REJECTED', String(e)) } }
    else {
      const c = this.d.client(t.venue, true)
      if (!c) transition(t, 'REJECTED', `Binance ${t.venue} sin claves o sin desbloquear`)
      else {
        try { const f = await this.d.filters(t.plan.symbol); if (this.d.killed?.()) { transition(t, 'REJECTED', 'Kill Switch activado'); this.commit(t); return t } await c.submit(t, f); transition(t, 'OPEN', 'Entrada enviada con stop y objetivo') }
        catch (e) { if (e instanceof BinanceError && !e.unknown) transition(t, 'REJECTED', e.message); else { t.note = 'Sin respuesta clara de Binance: comprobando si la orden llegó'; t.updatedAt = Date.now() } }
      }
    }
    // El Kill Switch pudo pulsarse con la orden en vuelo: se deshace al llegar.
    this.commit(t); if (t.state === 'OPEN' && this.d.killed?.()) await this.panic(); this.d.notify(`${t.state === 'OPEN' ? '🟢 Orden' : '⚠️ Ticket'} ${t.venue} ${t.plan.symbol}: ${t.state}\n${t.note ?? ''}\nEntrada ${t.plan.entry} · SL ${t.plan.stop} · TP ${t.plan.target}`); return t
  }
  cancelDraft(id: string): Ticket { const t = this.find(id); transition(t, 'CANCELED', 'Descartado'); this.commit(t); return t }
  tag(id: string, tag: TradeTag): void { this.find(id).tag = tag; this.d.save(this.tickets) }
  private net(t: Ticket, exit: number): number { const q = Number(t.qty); const e = t.fillPrice ?? t.plan.entry; return (exit - e) * q - FEE * q * (exit + e) }
  private finish(t: Ticket, exit: number, note: string, manual = false): void {
    t.exitPrice = exit; t.pnl = this.net(t, exit); if (!manual) t.planPnl = t.pnl
    transition(t, 'CLOSED', note); this.commit(t); this.d.notify(`${t.pnl >= 0 ? '✅' : '🔻'} Cierre ${t.venue} ${t.plan.symbol}: ${note}\nPnL ${t.pnl.toFixed(2)}`)
  }
  async close(id: string, exit?: number): Promise<Ticket> {
    const t = this.find(id); if (t.state !== 'OPEN') throw new Error('El ticket no está abierto')
    if (t.market === 'xtb') { if (!exit) throw new Error('Indica el precio de salida de xStation'); this.finish(t, exit, 'Cierre manual', true) }
    else if (t.venue === 'PAPER') this.finish(t, this.d.price(t.plan.symbol) * 0.9995, 'Cierre manual', true)
    else {
      const c = this.d.client(t.venue); if (!c) throw new Error('Sin claves'); await c.cancel(t); const w = await c.order(t.plan.symbol, t.clientOrderId) // se lee tras cancelar: pudo ejecutarse algo entre medias
      if (Number(w.executedQty) > 0) { t.fillPrice = +w.cummulativeQuoteQty / +w.executedQty; t.qty = w.executedQty; const { step } = await this.d.filters(t.plan.symbol); let r: Awaited<ReturnType<BinanceSpot['marketSell']>>
        try { r = await c.marketSell(t, step) } catch (e) { t.note = `SIN PROTECCIÓN: se canceló el stop pero la venta falló (${String(e)}). Véndela en Binance ahora.`; this.commit(t); this.d.notify(`🚨 ${t.plan.symbol}: ${t.note}`); throw new Error(t.note) }
        this.finish(t, +r.cummulativeQuoteQty / +r.executedQty, 'Cierre manual a mercado', true) }
      else { transition(t, 'CANCELED', 'Entrada cancelada sin ejecutar'); this.commit(t) }
    }
    return t
  }
  /** Broker simulado y seguimiento de lo que habría dado el plan cuando cierras a mano. */
  onPrice(symbol: string, price: number, low = price, high = price, only?: string): void {
    for (const t of this.tickets) {
      if (t.plan.symbol !== symbol || (only && t.id !== only)) continue
      const hit = low <= t.plan.stop ? t.plan.stop * 0.9995 : high >= t.plan.target ? t.plan.target : 0; if (!hit) continue
      if (t.state === 'OPEN' && t.venue === 'PAPER' && t.market === 'binance') this.finish(t, hit, low <= t.plan.stop ? 'Stop Loss' : 'Take Profit')
      else if (t.state === 'CLOSED' && t.planPnl === undefined) { t.planPnl = this.net(t, hit); this.d.save(this.tickets) }
    }
  }
  /** Concilia con Binance: también resuelve los envíos cuya respuesta se perdió, sin reenviar nunca. */
  async poll(expiryMs = 45 * 60e3): Promise<void> {
    if (this.polling) return; this.polling = true
    try {
      for (const t of this.tickets.filter((x) => (x.state === 'OPEN' || x.state === 'SUBMITTING') && x.market === 'binance' && x.venue !== 'PAPER' && !this.inFlight.has(x.id))) {
        const c = this.d.client(t.venue); if (!c) continue
        try {
          const w = await c.order(t.plan.symbol, t.clientOrderId); if (t.state === 'SUBMITTING') { transition(t, 'OPEN', 'Confirmada por conciliación'); this.commit(t) }
          if (+w.executedQty > 0) t.fillPrice = +w.cummulativeQuoteQty / +w.executedQty
          if (w.status === 'FILLED') {
            for (const [sfx, note] of [['T', 'Take Profit'], ['S', 'Stop Loss']] as const) { const o = await c.order(t.plan.symbol, t.clientOrderId + sfx); if (o.status === 'FILLED') { this.finish(t, +o.cummulativeQuoteQty / +o.executedQty, note); break } }
          } else if (['CANCELED', 'EXPIRED', 'REJECTED'].includes(w.status) && +w.executedQty === 0) { transition(t, 'CANCELED', `Entrada ${w.status}`); this.commit(t) }
          else if (w.status === 'PARTIALLY_FILLED' && Date.now() - t.createdAt > 60e3) await this.close(t.id) // parcial sin stop: se deshace
          else if (w.status === 'NEW' && (this.d.killed?.() || Date.now() - t.createdAt > expiryMs)) { await c.cancel(t); transition(t, 'CANCELED', this.d.killed?.() ? 'Kill Switch' : 'La entrada caducó sin ejecutarse'); this.commit(t) }
        } catch (e) { if (e instanceof BinanceError && e.code === -2013 && t.state === 'SUBMITTING' && Date.now() - t.updatedAt > 15000) { transition(t, 'REJECTED', 'La orden no llegó a Binance'); this.commit(t) } else this.d.log('poll_error', { id: t.id, msg: String(e) }) }
      }
    } finally { this.polling = false }
  }
  /** Descarta tickets pendientes y cancela entradas sin ejecutar. Conserva stop y objetivo de lo ya comprado. */
  async panic(): Promise<string[]> {
    const out: string[] = []
    for (const t of this.tickets) {
      if (t.state === 'AWAITING_HUMAN_CONFIRMATION') { transition(t, 'CANCELED', 'Kill Switch'); this.commit(t) }
      if (t.state !== 'OPEN' || t.market !== 'binance' || t.venue === 'PAPER') continue
      try { const c = this.d.client(t.venue); if (!c) throw new Error('sin claves'); const w = await c.order(t.plan.symbol, t.clientOrderId); if (+w.executedQty === 0) { await c.cancel(t); transition(t, 'CANCELED', 'Kill Switch'); this.commit(t) } else if (w.status === 'PARTIALLY_FILLED') await this.close(t.id); else out.push(`${t.plan.symbol}: posición abierta, conserva su stop`) }
      catch (e) { out.push(`${t.plan.symbol}: no se pudo cancelar (${String(e)})`) }
    }
    return out
  }
}
