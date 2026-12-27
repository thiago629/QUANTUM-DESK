import { ind } from '../../shared/indicators'
import { ROBOTS } from '../../shared/robots'
import type { Analysis, Consensus, Derivatives, MarketCandle, OrderFlow, RiskVerdict, RobotState, RobotStatus, TimeMachineResult, TradePlan } from '../../shared/types'
import { breakoutSignals, timeMachine } from './timemachine'

export interface CryptoCtx {
  symbol: string; candles: MarketCandle[]; analysis: Analysis; flow: OrderFlow; deriv: Derivatives | null
  scan: { symbol: string; hit: string }[]; news: { title: string; ts: number; tags: string[] }[]; evaluate: (p: TradePlan) => RiskVerdict
}
export interface RunResult { plan: TradePlan; tm: TimeMachineResult; verdict: RiskVerdict; triggered: boolean }
const clamp = (x: number): number => Math.max(-1, Math.min(1, x))
export function newRobots(saved: Record<string, { enabled: boolean; weight: number }>): RobotState[] {
  return ROBOTS.map((r) => { const s = saved[r.id]; const enabled = s?.enabled ?? true; return { id: r.id, status: enabled ? 'IDLE' : 'PAUSED', enabled, telemetry: enabled ? 'En espera' : 'Pausado', vote: null, confidence: 0, weight: s?.weight ?? r.weight, output: null, log: [] } })
}
export function consensus(rs: RobotState[], blocked: boolean): Consensus {
  const v = rs.filter((r) => r.enabled && r.vote !== null && r.weight > 0); const w = v.reduce((a, r) => a + r.weight, 0); const score = w ? Math.round(50 + (50 * v.reduce((a, r) => a + (r.vote ?? 0) * r.weight, 0)) / w) : 50
  return { score, voters: v.length, verdict: blocked ? 'BLOQUEADO POR RIESGO' : score >= 60 ? 'ALCISTA' : score <= 40 ? 'BAJISTA' : 'NEUTRAL' }
}
export function set(r: RobotState, status: RobotStatus, telemetry: string, vote: number | null, output: unknown, now = Date.now()): void {
  if (!r.enabled) { r.status = 'PAUSED'; r.telemetry = 'Pausado'; r.vote = null; return }
  r.status = status; r.telemetry = telemetry; r.vote = vote === null ? null : clamp(vote); r.confidence = Math.round(Math.abs(r.vote ?? 0) * 100); r.output = output
  r.log = [{ ts: now, vote: r.vote ?? 0, text: telemetry }, ...r.log].slice(0, 50)
}
/** Cadena completa en cripto, 100 % local. Cada paso usa solo velas cerradas. */
export function runCrypto(rs: RobotState[], c: CryptoCtx): RunResult {
  const R = (id: number): RobotState => rs[id - 1]; const k = c.candles.filter((b) => b.closed); const last = k[k.length - 1]; const now = last.t; const a = c.analysis
  const up = c.scan.filter((s) => s.hit.includes('alcista')).length; const dn = c.scan.filter((s) => s.hit.includes('bajista')).length
  set(R(1), c.scan.length ? 'SIGNAL' : 'SCANNING', c.scan.length ? `${c.scan.length} setups` : 'Sin setups', c.scan.length ? (up - dn) / c.scan.length : 0, c.scan, now)
  const fresh = c.news.filter((n) => Date.now() - n.ts < 24 * 36e5); const tagged = fresh.filter((n) => n.tags.length); set(R(2), tagged.length ? 'SIGNAL' : 'SCANNING', tagged.length ? `Riesgo: ${tagged[0].tags[0]}` : `${fresh.length} titulares`, null, fresh.slice(0, 12), now)
  const sig = breakoutSignals(k); const n = k.length - 1; const ago = sig.slice(-6).reverse().indexOf(true); const triggered = sig[n]; const level = ind.highest(k.map((b) => b.h), 20)[n]
  set(R(3), triggered ? 'SIGNAL' : 'SCANNING', triggered ? 'TRIGGERED' : ago > 0 ? 'EXPIRED' : 'WAITING', triggered ? 1 : ago > 0 ? 0.2 : 0, { nivel: level, cierre: last.c, estado: triggered ? 'TRIGGERED' : ago > 0 ? 'EXPIRED' : 'WAITING', regla: 'primer cierre sobre el máximo de 20 velas, con precio sobre EMA50' }, now)
  const risk = a.atr * 1.5; const plan: TradePlan = { symbol: c.symbol, interval: a.interval, side: 'buy', setup: 'ruptura-20', entry: last.c, stop: last.c - risk, target: last.c + 2 * risk, createdAt: now, source: 'Robots 03 y 04' }
  set(R(4), 'SCANNING', 'SL 1,5 ATR · TP 2R', (a.score - 50) / 50, plan, now)
  const tm = timeMachine(k, plan); set(R(5), Math.abs(tm.expectancyR) > 0.15 ? 'SIGNAL' : 'SCANNING', `Prob: ${(tm.target * 100).toFixed(0)}%`, tm.expectancyR * 2, tm, now)
  const verdict = c.evaluate(plan); set(R(6), 'SCANNING', `${verdict.qty} uds`, null, { cantidad: verdict.qty, nominal: verdict.notional, riesgo: verdict.riskUsd }, now)
  set(R(7), verdict.pass ? 'SCANNING' : 'BLOCKED', verdict.pass ? 'PASS' : 'BLOCK', null, verdict, now); set(R(8), triggered && verdict.pass ? 'SIGNAL' : 'IDLE', triggered && verdict.pass ? 'Ticket listo' : 'Sin ticket', null, { esperaConfirmacion: true }, now)
  const f = c.flow; const vol = k.slice(-20).reduce((s, b) => s + b.v, 0) / 20 || 1; const fv = clamp(f.imbalance * 0.5 + clamp(f.cvdBar / vol) * 0.5); set(R(9), Math.abs(fv) > 0.4 ? 'SIGNAL' : 'SCANNING', `Libro ${(f.imbalance * 100).toFixed(0)}%`, fv, { cvdVela: f.cvdBar, desequilibrio: f.imbalance, muros: f.walls }, now)
  // Lectura contraria: financiación o largos extremos restan, no suman.
  const d = c.deriv; const dv = d ? clamp(-d.funding * 15) * 0.6 + clamp((1.2 - d.longShort) / 1.5) * 0.4 : null; set(R(10), 'SCANNING', d ? `Funding ${d.funding.toFixed(4)}%` : 'Sin derivados', dv, d, now)
  set(R(11), 'IDLE', 'Solo acciones', null, { nota: 'Las declaraciones del Congreso solo cubren acciones. Cambia a modo Acciones para usarlo.' }, now); return { plan, tm, verdict, triggered }
}

type J = Record<string, unknown>
export type Skill = (folder: string, script: string, args: string[], timeout?: number) => Promise<{ json: unknown; text: string; code: number }>
/** Modo acciones: ejecuta los 11 scripts originales y traduce su JSON al mismo estado visual. */
export async function runStocks(rs: RobotState[], sym: string, run: Skill, only = 0, hasUA = false, tick: () => void = () => undefined): Promise<TradePlan | null> {
  let plan: TradePlan | null = null; let ok = true
  const step = async (id: number, args: string[], read: (j: J, code: number) => [RobotStatus, string, number | null], needsChain = false): Promise<J | null> => {
    const r = rs[id - 1]; if (!r.enabled || (only && only !== id)) return null
    if (needsChain && !ok && !only) { set(r, 'IDLE', 'Espera al robot 03', null, null); return null }
    r.status = 'SCANNING'; tick(); const d = ROBOTS[id - 1]
    try { const x = await run(d.skill, d.script, args, 60000); if (x.json === null) { set(r, 'IDLE', 'Sin datos', null, x.text); return null } const [s, t, v] = read(x.json as J, x.code); set(r, s, t, v, x.json); return x.json as J } catch (e) { set(r, 'ERROR', 'Error', null, String(e)); return null } finally { tick() }
  }
  const arr = (x: unknown): J[] => (Array.isArray(x) ? (x as J[]) : []); const at = (o: unknown, ...p: string[]): unknown => p.reduce<unknown>((a, k) => (a as J | undefined)?.[k], o)
  const scan = step(1, ['orb', '--symbols', sym, '--json', '--no-write'], (j) => { const h = arr(j.hits ?? j); return [h.length ? 'SIGNAL' : 'SCANNING', `${h.length} setups`, h.length ? 0.6 : 0] })
  const news = step(2, ['--tickers', sym, '--json', '--dry-run', ...(hasUA ? [] : ['--no-sec'])], (j) => { const m = arr(j.moves)[0]; return ['SCANNING', `${arr(j.items).length} noticias, ${Number(m?.pct ?? 0).toFixed(1)}%`, null] })
  const entry = await step(3, ['check', sym, '--json', '--write'], (j) => { const s = String(j.status); return [s === 'triggered' ? 'SIGNAL' : 'SCANNING', s.toUpperCase(), s === 'triggered' ? 1 : 0] }); ok = entry?.status === 'triggered'
  const p = await step(4, ['plan', '--json', '--write', '--target', '2R'], (j) => ['SCANNING', `SL ${String(j.stop)}`, null], true); ok &&= !!p
  if (p) plan = { symbol: sym, interval: '5m', side: 'buy', setup: String(p.setup), entry: Number(p.entry), stop: Number(p.stop), target: Number(p.target), createdAt: Date.now(), source: 'day-trader-skill' }
  await step(5, ['run', '--json', '--write'], (j) => { const e = Number(at(j, 'mc', 'avg_R')); return [Math.abs(e) > 0.15 ? 'SIGNAL' : 'SCANNING', `Prob: ${(Number(at(j, 'mc', 'p_target')) * 100).toFixed(0)}%`, e * 2] }, true)
  await step(6, ['--json', '--write'], (j) => ['SCANNING', `${String(at(j, 'sizing', 'shares') ?? at(j, 'sizing', 'qty') ?? 'Calculado')}`, null], true)
  await step(7, ['--json'], (j) => (Number(j.block) > 0 ? ['BLOCKED', 'BLOCK', null] : ['SCANNING', 'PASS', null]), true)
  await step(8, ['show', '--json'], (j) => { const t = arr(j)[0]; return t?.ready ? ['SIGNAL', 'Ticket listo', null] : ['IDLE', 'Sin ticket', null] }, true)
  await Promise.all([scan, news, step(9, ['clock', '--json'], (j) => ['SCANNING', j.open ? 'NYSE abierta' : 'NYSE cerrada', null]),
    hasUA ? step(10, [sym, '--json'], (j) => { const rows = arr(at(arr(j)[0], 'result', 'rows')); return ['SCANNING', `${rows.length} trimestres`, null] }) : Promise.resolve(set(rs[9], 'IDLE', 'Falta User-Agent', null, 'La SEC exige identificarse con nombre y correo. Escríbelo en Riesgo y alertas si quieres usar este robot.')),
    step(11, ['index', '--json', '--limit', '20'], (j) => ['SCANNING', `${arr(j).length} PTR`, null])]); return plan
}
