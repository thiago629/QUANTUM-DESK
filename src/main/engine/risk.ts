import type { MacroEvent, RiskConfig, RiskStatus, RiskVerdict, Ticket, TradePlan } from '../../shared/types'

export const FEE = 0.001
const dec = (step: string): number => (step.includes('.') ? step.replace(/0+$/, '').split('.')[1].length : 0)
/** Redondeo hacia abajo al paso del mercado, sin arrastrar error binario ni notación exponencial. */
export function floorStep(x: number, step: string): string { const d = dec(step); const s = Number(step); return (Math.floor(x / s + 1e-9) * s).toFixed(d) }
export const roundTick = (x: number, tick: string): string => (Math.round(x / Number(tick)) * Number(tick)).toFixed(dec(tick))

export interface RiskContext { cfg: RiskConfig; tickets: Ticket[]; killed: boolean; now: number; stale: boolean; macro: MacroEvent | null; step: string; minNotional: number; available?: number; /** Qué tickets cuentan como la misma cartera. */ scope?: (t: Ticket) => boolean }

const done = (t: Ticket[]): Ticket[] => t.filter((x) => x.state === 'CLOSED' && x.pnl !== undefined).sort((a, b) => a.updatedAt - b.updatedAt)
const day = (ts: number): string => new Date(ts).toLocaleDateString('sv')

const live = (c: Pick<RiskContext, 'tickets' | 'scope'>): Ticket[] => c.tickets.filter((t) => (t.state === 'OPEN' || t.state === 'SUBMITTING') && (c.scope?.(t) ?? true))
const cost = (t: Ticket): number => Number(t.qty) * (t.fillPrice ?? t.plan.entry)
/** Caída desde el máximo del capital, contando solo operaciones cerradas. */
export function drawdown(t: Ticket[], capital: number): number { let v = capital; let peak = v; for (const x of done(t)) { v += x.pnl ?? 0; peak = Math.max(peak, v) } return (1 - v / peak) * 100 }

export function riskStatus(c: Pick<RiskContext, 'cfg' | 'tickets' | 'killed' | 'now' | 'stale' | 'macro' | 'scope'>): RiskStatus {
  const all = done(c.tickets); const closed = all.filter((t) => c.scope?.(t) ?? true); const today = closed.filter((t) => day(t.updatedAt) === day(c.now)); const dailyPnl = today.reduce((a, t) => a + (t.pnl ?? 0), 0)
  let consec = 0; for (let i = closed.length - 1; i >= 0 && (closed[i].pnl ?? 0) < 0; i--) consec++
  const lastLoss = consec ? closed[closed.length - 1].updatedAt : 0; const cooldownUntil = consec >= c.cfg.maxConsecLosses ? lastLoss + c.cfg.cooldownMin * 60e3 : 0
  const tradesToday = c.tickets.filter((t) => t.history.some((h) => h.state === 'SUBMITTING' && day(h.ts) === day(c.now))).length
  const h = new Date(c.now).getHours(); const { hourFrom: a, hourTo: b } = c.cfg; const inHours = a === b || (a < b ? h >= a && h < b : h >= a || h < b); const blocks: string[] = []
  if (c.killed) blocks.push('Kill Switch activado')
  if (dailyPnl <= (-c.cfg.capital * c.cfg.maxDailyLossPct) / 100) blocks.push(`Pérdida diaria máxima alcanzada (${dailyPnl.toFixed(2)})`)
  if (c.now < cooldownUntil) blocks.push(`Pausa tras ${consec} pérdidas seguidas`)
  if (tradesToday >= c.cfg.maxTradesPerDay) blocks.push('Máximo de operaciones diarias')
  if (!inHours) blocks.push(`Fuera de tu horario (${a}:00 a ${b}:00)`)
  const dd = drawdown(c.tickets.filter((t) => t.updatedAt >= c.cfg.ddSince && (c.scope?.(t) ?? true)), c.cfg.capital); if (dd >= c.cfg.maxDrawdownPct) blocks.push(`Caída máxima de cartera alcanzada (${dd.toFixed(1)}%)`)
  if (c.stale) blocks.push('Datos congelados: se espera a reconectar')
  if (c.macro && Math.abs(c.macro.ts - c.now) < c.cfg.macroGuardMin * 60e3) blocks.push(`Evento macro cercano: ${c.macro.title}`)
  const pos = live(c); return { drawdownPct: dd, positions: pos.length, exposure: pos.reduce((a, t) => a + cost(t), 0), killed: c.killed, cooldownUntil, dailyPnl, tradesToday, consecLosses: consec, blocks, indisciplineCost: all.reduce((s, t) => s + ((t.planPnl ?? t.pnl ?? 0) - (t.pnl ?? 0)), 0) }
}

/** Única puerta hacia la ejecución. Se evalúa al crear el ticket y otra vez justo antes de enviar. */
export function evaluate(plan: TradePlan, c: RiskContext): RiskVerdict {
  const reasons = [...riskStatus(c).blocks]; const risk = plan.entry - plan.stop; const rr = risk > 0 ? (plan.target - plan.entry) / risk : 0
  if (![plan.entry, plan.stop, plan.target].every((x) => Number.isFinite(x) && x > 0)) reasons.push('Plan incompleto: el Stop Loss es obligatorio')
  else if (risk <= 0) reasons.push('El Stop Loss debe estar por debajo de la entrada')
  else if (rr + 1e-9 < c.cfg.minRR) reasons.push(`Ratio R/B ${rr.toFixed(2)} menor que ${c.cfg.minRR}`)
  if (c.cfg.riskPct > 2) reasons.push('Riesgo por operación superior al 2 %')
  // El riesgo incluye las comisiones de entrada y salida, no solo la distancia al stop.
  const perUnit = risk > 0 ? risk + FEE * (plan.entry + plan.stop) : Infinity; const pos = live(c); const room = (c.cfg.capital * c.cfg.maxExposurePct) / 100 - pos.reduce((a, t) => a + cost(t), 0); const cash = Math.min(c.cfg.capital, room, c.available ?? Infinity)
  if (pos.length >= c.cfg.maxPositions) reasons.push(`Ya tienes ${pos.length} posiciones abiertas (máximo ${c.cfg.maxPositions})`); if (room <= 0) reasons.push('Exposición máxima de la cartera alcanzada')
  const qty = floorStep(Math.max(0, Math.min((c.cfg.capital * c.cfg.riskPct) / 100 / perUnit, cash / (plan.entry * (1 + FEE)) || 0)), c.step); const n = Number(qty); const notional = n * plan.entry; const riskUsd = risk > 0 ? n * perUnit : 0
  if (n <= 0 || notional < c.minNotional) reasons.push(`Tamaño por debajo del mínimo del mercado (${c.minNotional})`)
  const prev = done(c.tickets.filter((t) => c.scope?.(t) ?? true)).pop()
  if (c.cfg.antiMartingale && prev && (prev.pnl ?? 0) < 0 && riskUsd > prev.riskUsd * 1.02) reasons.push('Anti-martingala: arriesga más que la operación perdedora anterior')
  return { pass: reasons.length === 0, reasons, qty, notional, riskUsd, rr }
}
