import { ind } from '../../shared/indicators'
import type { AccountStats, ArbRow, MotorModule, ScanRow, Ticket, TradePlan, Interval } from '../../shared/types'
import type { Book, FlowCandle, Market } from '../market/universe'
import { analyze } from './analysis'
import { FEE } from './risk'

const clamp = (x: number, a = -1, b = 1): number => (Number.isFinite(x) ? Math.max(a, Math.min(b, x)) : 0)
const sum = (x: number[]): number => x.reduce((a, b) => a + b, 0)
export const WHALE_X = 2.5; export const MIN_SCORE = 65

/** Puntúa un mercado usando solo velas cerradas. */
export function scoreRow(m: Market, interval: Interval, all: FlowCandle[]): ScanRow | null {
  const k = all.filter((b) => b.closed); const a = analyze(m.symbol, interval, k); if (!a || !(a.atr > 0)) return null
  const last = k[k.length - 1]; const w = k.slice(-10); const vol = sum(w.map((b) => b.v)); const atrPct = a.atr / last.c
  const momentum = clamp((last.c / k[k.length - 11].c - 1) / (atrPct * Math.sqrt(10)) / 1.5)
  const flow = vol > 0 ? clamp((2 * sum(w.map((b) => b.tb))) / vol - 1) : 0
  const size = (x: FlowCandle[]): number => { const n = sum(x.map((b) => b.n)); return n ? sum(x.map((b) => b.q)) / n : 0 }; const base = size(k.slice(-53, -3)); const whale = base ? size(k.slice(-3)) / base : 0
  const atr = ind.atr(k).slice(-60).filter((x) => !Number.isNaN(x)); const volX = atr.length ? a.atr / (sum(atr) / atr.length) : 1
  const hit = a.pattern.includes('ruptura de máximos') ? 'ruptura alcista' : a.pattern.includes('ruptura de mínimos') ? 'ruptura bajista' : a.rsi < 30 ? 'rebote alcista por sobreventa' : ''
  const brk = hit === 'ruptura alcista' ? 1 : hit === 'ruptura bajista' ? -1 : 0
  const score = Math.round(50 + 50 * clamp(0.4 * momentum + 0.3 * clamp(flow * 5) + 0.2 * ((a.score - 50) / 50) + 0.1 * brk))
  return { ...m, price: last.c, t: last.t, atr: a.atr, atrPct: atrPct * 100, volX, momentum, flow, whale, regime: a.regime, hit, score }
}
/** Router: solo largos, con ruptura confirmada, compradores dominando y sin volatilidad disparada. */
export const candidates = (rows: ScanRow[]): ScanRow[] => rows.filter((r) => r.hit === 'ruptura alcista' && r.score >= MIN_SCORE && r.flow > 0 && r.regime !== 'ALTA_VOLATILIDAD').sort((a, b) => b.score - a.score)
export const planFor = (r: ScanRow, interval: Interval, entry: number): TradePlan => ({ symbol: r.symbol, interval, side: 'buy', setup: 'router-ruptura', entry, stop: entry - 1.5 * r.atr, target: entry + 3 * r.atr, createdAt: r.t, source: 'Piloto (simulado)' })

/** Triángulo X/USDC, X/USDT y USDC/USDT. El neto descuenta tres comisiones; no incluye el retraso entre órdenes. */
export function arbitrage(b: Map<string, Book>, bases: string[]): ArbRow[] {
  const s = b.get('USDCUSDT'); if (!s || !s.bid || !s.ask) return []; const out: ArbRow[] = []; const net = (g: number): number => (g * (1 - FEE) ** 3 - 1) * 100
  for (const x of bases) {
    const c = b.get(`${x}USDC`); const t = b.get(`${x}USDT`); if (!c?.ask || !t?.ask || !c.bid || !t.bid) continue
    const g1 = (c.bid * s.bid) / t.ask; const g2 = t.bid / s.ask / c.ask
    out.push(g1 >= g2 ? { route: `USDT → ${x} → USDC → USDT`, grossPct: (g1 - 1) * 100, netPct: net(g1), maxUsd: Math.min(t.askQty * t.ask, c.bidQty * c.bid) } : { route: `USDC → ${x} → USDT → USDC`, grossPct: (g2 - 1) * 100, netPct: net(g2), maxUsd: Math.min(c.askQty * c.ask, t.bidQty * t.bid) })
  }
  return out.sort((a, z) => z.netPct - a.netPct).slice(0, 6)
}
export function modules(rows: ScanRow[], arb: ArbRow[]): MotorModule[] {
  const n = rows.length; const p = (f: (r: ScanRow) => boolean): number => (n ? Math.round((rows.filter(f).length / n) * 100) : 0); const c = (f: (r: ScanRow) => boolean): number => rows.filter(f).length; const best = arb[0]
  const up = p((r) => r.flow > 0); const mo = p((r) => r.momentum > 0); const vo = p((r) => r.volX > 1.3); const wh = c((r) => r.whale >= WHALE_X); const go = candidates(rows).length
  return [
    { key: 'flow', name: 'Flujo de órdenes', pct: up, text: `${up}% de mercados con más compra`, signals: c((r) => Math.abs(r.flow) > 0.15) },
    { key: 'momentum', name: 'Momentum', pct: mo, text: `${mo}% de mercados subiendo`, signals: c((r) => Math.abs(r.momentum) > 0.7) },
    { key: 'volatility', name: 'Volatilidad', pct: vo, text: `${vo}% por encima de lo normal`, signals: c((r) => r.volX > 1.3) },
    { key: 'whales', name: 'Ballenas', pct: n ? Math.round((wh / n) * 100) : 0, text: `${wh} mercados con operaciones muy grandes`, signals: wh },
    { key: 'arbitrage', name: 'Arbitraje', pct: arb.length ? Math.round((arb.filter((x) => x.netPct > 0).length / arb.length) * 100) : 0, text: best ? `Mejor ruta ${best.netPct.toFixed(2)}% neto` : 'Sin rutas', signals: arb.filter((x) => x.netPct > 0).length },
    { key: 'router', name: 'Router', pct: n ? Math.round((go / n) * 100) : 0, text: `${go} oportunidades válidas`, signals: go }
  ]
}
/** Resultado real de una cuenta a partir de sus tickets. Sin operaciones devuelve null en lo que no se puede medir. */
export function account(tickets: Ticket[], capital: number, price: (s: string) => number | undefined, now = Date.now()): AccountStats {
  const closed = tickets.filter((t) => t.state === 'CLOSED' && t.pnl !== undefined).sort((a, b) => a.updatedAt - b.updatedAt); const open = tickets.filter((t) => t.state === 'OPEN')
  let v = capital; const first = tickets.reduce((a, t) => Math.min(a, t.createdAt), now); const equity = [{ t: first, v }]; for (const t of closed) equity.push({ t: t.updatedAt, v: (v += t.pnl ?? 0) })
  const unreal = sum(open.map((t) => { const p = price(t.plan.symbol); const e = t.fillPrice ?? t.plan.entry; const q = Number(t.qty); return p ? (p - e) * q - FEE * q * (p + e) : 0 })); if (tickets.length) equity.push({ t: now, v: v + unreal })
  let peak = capital; let dd = 0; for (const e of equity) { peak = Math.max(peak, e.v); dd = Math.max(dd, 1 - e.v / peak) }
  const win = closed.filter((t) => (t.pnl ?? 0) > 0); const gain = sum(win.map((t) => t.pnl ?? 0)); const loss = -sum(closed.filter((t) => (t.pnl ?? 0) <= 0).map((t) => t.pnl ?? 0))
  const lat = tickets.filter((t) => t.venue !== 'PAPER' && t.market === 'binance').map((t) => { const a = t.history.find((h) => h.state === 'SUBMITTING'); const b = t.history.find((h) => h.state === 'OPEN'); return a && b ? b.ts - a.ts : -1 }).filter((x) => x >= 0)
  return {
    capital, equity, value: v + unreal, unreal, trades: closed.length, wins: win.length, open: open.length, winRate: closed.length ? (win.length / closed.length) * 100 : null, profitFactor: loss > 0 ? gain / loss : null, maxDrawdownPct: closed.length ? dd * 100 : null,
    fees: sum(tickets.filter((t) => t.state === 'OPEN' || t.state === 'CLOSED').map((t) => FEE * Number(t.qty) * ((t.fillPrice ?? t.plan.entry) + (t.exitPrice ?? 0)))), latencyMs: lat.length ? sum(lat) / lat.length : null
  }
}
