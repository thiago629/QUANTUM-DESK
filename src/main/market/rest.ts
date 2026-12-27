import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { INTERVAL_MS, type Derivatives, type Interval, type MacroEvent, type MarketCandle } from '../../shared/types'
import { dataDir, record } from '../store'

export const API = 'https://api.binance.com/api/v3'; const FAPI = 'https://fapi.binance.com'
/** Pausa por servidor: un límite del calendario macro no debe frenar a Binance. */
const paused = new Map<string, number>()
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** Lee una respuesta con tope de tamaño: un servidor comprometido no puede agotar la memoria. */
export async function limited(r: Response, max = 30e6): Promise<string> {
  if (!r.body) return ''; const parts: Uint8Array[] = []; let n = 0; const rd = r.body.getReader()
  for (;;) { const { done, value } = await rd.read(); if (done) break; n += value.length; if (n > max) { await rd.cancel(); throw Object.assign(new Error('Respuesta demasiado grande'), { fatal: true }) } parts.push(value) }
  return Buffer.concat(parts).toString('utf8')
}
export async function getJson<T>(url: string, tries = 3): Promise<T> {
  const host = new URL(url).host
  for (let i = 0; ; i++) {
    const left = (paused.get(host) ?? 0) - Date.now(); if (left > 0) await sleep(left)
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(15000) })
      if (r.status === 429 || r.status === 418) { paused.set(host, Date.now() + (Number(r.headers.get('retry-after')) || 30) * 1000); throw new Error(`límite de peticiones (${r.status})`) }
      if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status} en ${new URL(url).pathname}`), { fatal: r.status < 500 })
      return JSON.parse(await limited(r)) as T
    } catch (e) { if (i >= tries - 1 || (e as { fatal?: boolean }).fatal) throw e; await sleep(500 * 2 ** i + Math.random() * 300) }
  }
}
type Raw = [number, string, string, string, string, string, number, ...unknown[]]
const toCandle = (r: Raw): MarketCandle => ({ t: r[0], o: +r[1], h: +r[2], l: +r[3], c: +r[4], v: +r[5], closed: r[6] < Date.now() })
export const klines = async (symbol: string, interval: Interval, limit = 500): Promise<MarketCandle[]> => (await getJson<Raw[]>(`${API}/klines?symbol=${symbol}&interval=${interval}&limit=${limit}`)).map(toCandle)

const W = 6
function readCache(file: string): MarketCandle[] {
  if (!existsSync(file)) return []
  const b = readFileSync(file); const f = new Float64Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength - (b.byteLength % (8 * W)))); const out: MarketCandle[] = []
  for (let i = 0; i < f.length; i += W) out.push({ t: f[i], o: f[i + 1], h: f[i + 2], l: f[i + 3], c: f[i + 4], v: f[i + 5], closed: true })
  return out
}
/** Historial paginado con caché binaria. Solo descarga lo que falta por delante y por detrás; solo guarda velas cerradas. */
export async function history(symbol: string, interval: Interval, from: number, to = Date.now(), onProgress?: (pct: number) => void): Promise<MarketCandle[]> {
  const file = join(dataDir('candles'), `${symbol}-${interval}.bin`); let k = readCache(file); const step = INTERVAL_MS[interval]
  const fetchRange = async (a: number, b: number): Promise<MarketCandle[]> => {
    const out: MarketCandle[] = []; let cur = a
    while (cur < b) {
      const page = (await getJson<Raw[]>(`${API}/klines?symbol=${symbol}&interval=${interval}&startTime=${cur}&endTime=${b}&limit=1000`)).map(toCandle)
      if (!page.length) break
      out.push(...page.filter((x) => x.closed)); cur = page[page.length - 1].t + step; onProgress?.(Math.min(99, ((cur - a) / (b - a)) * 100)); await sleep(60)
    }
    return out
  }
  const before = k.length
  if (!k.length) k = await fetchRange(from, to)
  else {
    if (from < k[0].t - step) k = [...(await fetchRange(from, k[0].t - 1)), ...k]
    if (to > k[k.length - 1].t + 2 * step) k = [...k, ...(await fetchRange(k[k.length - 1].t + step, to))]
  }
  if (k.length !== before) {
    const f = new Float64Array(k.length * W); k.forEach((b, i) => f.set([b.t, b.o, b.h, b.l, b.c, b.v], i * W)); writeFileSync(`${file}.tmp`, Buffer.from(f.buffer)); renameSync(`${file}.tmp`, file)
    record('history', { symbol, interval, candles: k.length })
  }
  return k.filter((b) => b.t >= from && b.t <= to)
}

export interface Filters { tick: string; step: string; minNotional: number; minQty: number }
const filters = new Map<string, Filters>()
export async function symbolFilters(symbol: string): Promise<Filters> {
  const hit = filters.get(symbol); if (hit) return hit
  const r = await getJson<{ symbols: { filters: Record<string, string>[] }[] }>(`${API}/exchangeInfo?symbol=${symbol}`); const f = (t: string): Record<string, string> => r.symbols[0].filters.find((x) => x.filterType === t) ?? {}
  const v = { tick: f('PRICE_FILTER').tickSize, step: f('LOT_SIZE').stepSize, minQty: +f('LOT_SIZE').minQty, minNotional: +(f('NOTIONAL').minNotional ?? f('MIN_NOTIONAL').minNotional ?? 5) }
  filters.set(symbol, v); return v
}
let symbols: string[] = []
export async function spotSymbols(): Promise<string[]> {
  if (!symbols.length) symbols = (await getJson<{ symbols: { symbol: string; status: string }[] }>(`${API}/exchangeInfo?permissions=SPOT`)).symbols.filter((s) => s.status === 'TRADING').map((s) => s.symbol)
  return symbols
}
/** Desfase con el reloj de Binance, corregido por media latencia. Evita el error -1021. */
export async function clockOffset(base = API): Promise<number> { const a = Date.now(); const { serverTime } = await getJson<{ serverTime: number }>(`${base}/time`); return Math.round(serverTime - (a + Date.now()) / 2) }

export async function derivatives(symbol: string): Promise<Derivatives> {
  const s = symbol.replace(/(USDC|EUR|FDUSD)$/, 'USDT')
  const [p, oi, ls] = await Promise.all([
    getJson<{ lastFundingRate: string; nextFundingTime: number }>(`${FAPI}/fapi/v1/premiumIndex?symbol=${s}`),
    getJson<{ sumOpenInterestValue: string }[]>(`${FAPI}/futures/data/openInterestHist?symbol=${s}&period=1h&limit=5`),
    getJson<{ longShortRatio: string }[]>(`${FAPI}/futures/data/globalLongShortAccountRatio?symbol=${s}&period=1h&limit=1`)
  ])
  const v = oi.map((x) => +x.sumOpenInterestValue); const n = v[v.length - 1]; const chg = (b: number | undefined): number => (b ? (n / b - 1) * 100 : 0)
  return { funding: +p.lastFundingRate * 100, nextFunding: p.nextFundingTime, oi: n, oiChg1h: chg(v[v.length - 2]), oiChg4h: chg(v[0]), longShort: +(ls[0]?.longShortRatio ?? 1), ts: Date.now() }
}
export async function macroCalendar(): Promise<MacroEvent[]> {
  const r = await getJson<{ title: string; country: string; date: string; impact: string }[]>('https://nfs.faireconomy.media/ff_calendar_thisweek.json', 1)
  return r.filter((e) => e.impact === 'High' && ['USD', 'EUR'].includes(e.country)).map((e) => ({ title: e.title, country: e.country, impact: e.impact, ts: Date.parse(e.date) }))
}
export async function cryptoNews(): Promise<{ title: string; ts: number; tags: string[] }[]> {
  const urls = ['https://www.coindesk.com/arc/outboundfeeds/rss/', 'https://cointelegraph.com/rss']; const xml = (await Promise.all(urls.map(async (u) => { try { return await limited(await fetch(u, { signal: AbortSignal.timeout(15000) }), 3e6) } catch { return '' } }))).join('')
  const risk: [string, RegExp][] = [['regulación', /\b(SEC|regulat|law|ban|court|lawsuit)/i], ['hackeo', /hack|exploit|breach|stolen/i], ['macro', /\b(Fed|CPI|inflation|rate cut|rates|jobs)\b/i], ['ETF', /\bETF/], ['liquidaciones', /liquidat|plunge|crash|tumble/i]]
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 60).map((m) => {
    const pick = (t: string): string => (m[1].match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`))?.[1] ?? '').replace(/<!\[CDATA\[|\]\]>/g, '').trim()
    const title = pick('title').slice(0, 200); return { title, ts: Date.parse(pick('pubDate')), tags: risk.filter(([, x]) => x.test(title)).map(([t]) => t) }
  }).sort((a, b) => b.ts - a.ts)
}
