import { createHash } from 'node:crypto'
import type { Analysis, Derivatives, OrderFlow, RobotState, Settings, TokenGuardStats } from '../../shared/types'

interface Persist { calls: number[]; hits: number; saved: number; cache: Record<string, { ts: number; text: string }> }
export interface ClaudeRequest { prompt: string; system: string; imagePath?: string; model: string }
export class TokenGuard {
  private s: Persist
  constructor(private cfg: () => Settings['tokenGuard'], load: () => Partial<Persist>, private save: (s: Persist) => void, private run: (r: ClaudeRequest) => Promise<string>, private now: () => number = Date.now) {
    this.s = { calls: [], hits: 0, saved: 0, cache: {}, ...load() }
  }
  private used(ms: number): number { return this.s.calls.filter((t) => t > this.now() - ms).length }
  stats(): TokenGuardStats { const c = this.cfg(); return { zeroTokens: c.zeroTokens, usedToday: this.used(864e5), dailyLimit: c.dailyLimit, usedHour: this.used(36e5), hourlyLimit: c.hourlyLimit, cacheHits: this.s.hits, tokensSaved: this.s.saved, ttlMin: c.ttlMin } }
  /** El orden importa: caché, modo 0 tokens, cuota. La consulta cuenta aunque falle, para no reintentar en bucle. */
  async ask(kind: string, system: string, prompt: string, image?: { path: string; hash: string }): Promise<{ text: string; cached: boolean }> {
    const c = this.cfg(); const id = createHash('sha256').update(`${kind}|${c.model}|${prompt}|${image?.hash ?? ''}`).digest('hex'); const hit = this.s.cache[id]
    if (hit && hit.ts > this.now() - c.ttlMin * 60e3) { this.s.hits++; this.s.saved += Math.ceil((prompt.length + system.length + hit.text.length) / 4); this.save(this.s); return { text: hit.text, cached: true } }
    if (c.zeroTokens) throw new Error('Modo 0 tokens activo: la capa IA está apagada.')
    if (this.used(36e5) >= c.hourlyLimit) throw new Error('Cuota por hora agotada.')
    if (this.used(864e5) >= c.dailyLimit) throw new Error('Cuota diaria agotada.')
    this.s.calls = [...this.s.calls.filter((t) => t > this.now() - 864e5), this.now()]; this.save(this.s)
    const text = await this.run({ prompt, system, model: c.model, imagePath: image?.path })
    this.s.cache = Object.fromEntries(Object.entries({ ...this.s.cache, [id]: { ts: this.now(), text } }).filter(([, v]) => v.ts > this.now() - c.ttlMin * 60e3).slice(-50)); this.save(this.s); return { text, cached: false }
  }
}
const n = (x: number, d = 2): number => (Number.isFinite(x) ? Number(x.toFixed(Math.abs(x) < 1 ? 6 : d)) : 0)
/** Resumen mínimo: nunca salen velas crudas de aquí. */
export function compact(a: Analysis, f: OrderFlow, d: Derivatives | null, robots: RobotState[], score: number): string {
  return JSON.stringify({
    s: a.symbol, tf: a.interval, p: n(a.price), ema: [n(a.ema20), n(a.ema50), n(a.ema200)], rsi: n(a.rsi, 1), macdH: n(a.macdHist), atr: n(a.atr), adx: n(a.adx, 1), vwap: n(a.vwap), rv: n(a.relVol, 1),
    sup: a.supports.map((x) => n(x)), res: a.resistances.map((x) => n(x)), pat: a.pattern, reg: a.regime, mtf: Object.fromEntries(a.mtf.map((m) => [m.interval, m.bias[0]])),
    of: { cvd: n(f.cvdSession), imb: n(f.imbalance) }, der: d && { fr: n(d.funding), oi4h: n(d.oiChg4h, 1), ls: n(d.longShort) }, rob: Object.fromEntries(robots.filter((r) => r.vote !== null).map((r) => [r.id, n(r.vote ?? 0, 1)])), score
  })
}
