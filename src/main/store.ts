import { app, safeStorage } from 'electron'
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { schemas } from '../shared/api'
import type { Settings } from '../shared/types'

export const DEFAULTS: Settings = {
  symbol: 'BTCUSDC', interval: '15m', mode: 'crypto', stockSymbol: 'AAPL', venue: 'TESTNET', liveUnlocked: false, layout: 'tv+binance', split: 50, tvMode: 'widget',
  risk: { capital: 5000, riskPct: 1, maxDailyLossPct: 3, maxConsecLosses: 2, cooldownMin: 45, maxTradesPerDay: 5, minRR: 1.5, hourFrom: 7, hourTo: 23, antiMartingale: true, macroGuardMin: 30, maxPositions: 3, maxExposurePct: 100, maxDrawdownPct: 10, ddSince: 0 },
  vision: { horizon: 'Day Trading', risk: 'Equilibrado', language: 'Español' },
  tokenGuard: { zeroTokens: false, dailyLimit: 20, hourlyLimit: 5, ttlMin: 15, model: 'sonnet' },
  telegram: { signals: true, orders: true, risk: true, consensus: false, consensusLevel: 75 },
  robots: {}, whaleUsd: 100000, secUserAgent: '', onboarded: false, liveStrategyId: ''
}
type SecretName = 'testnetKey' | 'testnetSecret' | 'liveKey' | 'liveSecret' | 'telegramToken' | 'telegramChat'

export const dataDir = (...p: string[]): string => { const d = join(app.getPath('userData'), ...p); mkdirSync(d, { recursive: true }); return d }
export function readJson<T>(file: string, fallback: T): T { try { return JSON.parse(readFileSync(file, 'utf8')) as T } catch { try { if (existsSync(file)) copyFileSync(file, `${file}.corrupto`) } catch { /* sin copia */ } return fallback } }
/** Escritura atómica: un corte de luz no deja el archivo a medias. */
export function writeJson(file: string, v: unknown): void { const tmp = `${file}.tmp`; writeFileSync(tmp, JSON.stringify(v), { mode: 0o600 }); renameSync(tmp, file) }

/** El archivo de ajustes pasa por las mismas reglas que la interfaz. Lo que no cumple vuelve a su valor seguro. */
export function cleanSettings(x: unknown): Partial<Settings> {
  if (!x || typeof x !== 'object') return {}; const raw = x as Record<string, unknown>; const out: Record<string, unknown> = {}; const shape = schemas['settings:set'].shape as Record<string, { safeParse: (v: unknown) => { success: boolean; data?: unknown } }>
  for (const k of Object.keys(DEFAULTS) as (keyof Settings)[]) {
    if (!Object.hasOwn(raw, k) || !Object.hasOwn(shape, k)) continue; const def = DEFAULTS[k]; const v = def && typeof def === 'object' ? { ...def, ...(raw[k] as object) } : raw[k]; const r = shape[k].safeParse(v); if (r.success && r.data !== undefined) out[k] = r.data
  }
  if (['PAPER', 'TESTNET'].includes(String(raw.venue))) out.venue = raw.venue; if (typeof raw.liveStrategyId === 'string') out.liveStrategyId = raw.liveStrategyId.slice(0, 80)
  if (raw.robots && typeof raw.robots === 'object') out.robots = Object.fromEntries(Object.entries(raw.robots).filter(([id, r]) => /^\d{1,2}$/.test(id) && !!r && typeof r.enabled === 'boolean' && Number.isFinite(r.weight)).map(([id, r]) => [id, { enabled: r.enabled, weight: Math.max(0, Math.min(5, r.weight)) }]))
  return out as Partial<Settings>
}
class Store {
  settings: Settings = structuredClone(DEFAULTS)
  private f = (n: string): string => join(dataDir('state'), n)
  load(): void {
    const s = cleanSettings(readJson<unknown>(this.f('settings.json'), {})); const d = DEFAULTS
    this.settings = { ...d, ...s, risk: { ...d.risk, ...s.risk }, vision: { ...d.vision, ...s.vision }, tokenGuard: { ...d.tokenGuard, ...s.tokenGuard }, telegram: { ...d.telegram, ...s.telegram } }
    // Seguridad: nunca se arranca en LIVE, aunque la sesión anterior terminara así.
    if (this.settings.venue === 'LIVE') this.settings.venue = 'TESTNET'
    this.settings.liveUnlocked = false
  }
  save(p: Partial<Settings>): void { this.settings = { ...this.settings, ...p }; writeJson(this.f('settings.json'), this.settings) }
  get<T>(name: string, fallback: T): T { return readJson(this.f(`${name}.json`), fallback) }
  set(name: string, v: unknown): void { writeJson(this.f(`${name}.json`), v) }
  secret(name: SecretName): string | null {
    const v = readJson<Record<string, string>>(this.f('secrets.json'), {})[name]
    try { return v ? safeStorage.decryptString(Buffer.from(v, 'base64')) : null } catch { return null }
  }
  setSecrets(v: Partial<Record<SecretName, string | null>>): void {
    if (!safeStorage.isEncryptionAvailable()) throw new Error('El sistema no ofrece cifrado; no se guardan claves.')
    // En Linux sin llavero, Chromium "cifra" con una contraseña conocida: es como guardarlo en claro.
    if (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text') throw new Error('Instala un llavero (gnome-keyring o KWallet) para poder guardar claves.')
    const all = readJson<Record<string, string>>(this.f('secrets.json'), {})
    for (const [k, x] of Object.entries(v)) { if (x) all[k] = safeStorage.encryptString(x).toString('base64'); else delete all[k] }
    writeJson(this.f('secrets.json'), all)
  }
}
export const store = new Store()

/** Tacha tokens de Telegram, firmas y claves que lleguen dentro de un texto, por ejemplo en un error. */
export const redact = (s: string): string => s.replace(/\d{6,}:[\w-]{30,}/g, '[oculto]').replace(/(signature|apiKey|secret|token)=[^&\s"]+/gi, '$1=[oculto]').replace(/\b(?=[A-Za-z0-9]*[A-Z])(?=[A-Za-z0-9]*[a-z])[A-Za-z0-9]{60,}\b/g, '[oculto]')
const HIDE = /key|secret|token|signature|authorization/i
/** Caja negra JSONL: rota por día, guarda 7 días y como mucho 50 MB. Oculta cualquier campo sensible. */
export function record(kind: string, data: Record<string, unknown> = {}): void {
  try {
    const dir = dataDir('logs'); const file = join(dir, `${new Date().toISOString().slice(0, 10)}.jsonl`)
    if (!existsSync(file)) {
      const old = readdirSync(dir).filter((x) => x.endsWith('.jsonl')).sort(); let size = old.reduce((a, x) => a + statSync(join(dir, x)).size, 0)
      while (old.length > 6 || size > 45e6) { const x = old.shift(); if (!x) break; size -= statSync(join(dir, x)).size; unlinkSync(join(dir, x)) }
    } else if (statSync(file).size > 45e6) return
    appendFileSync(file, JSON.stringify({ ts: Date.now(), kind, ...data }, (k, v: unknown) => (HIDE.test(k) ? '[oculto]' : typeof v === 'string' ? redact(v) : v)) + '\n')
  } catch { /* el registro nunca debe tumbar la app */ }
}
