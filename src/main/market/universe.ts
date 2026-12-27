import { INTERVAL_MS, type Interval, type MarketCandle } from '../../shared/types'
import { API, getJson, spotSymbols } from './rest'

/** Vela con lo que Binance ya regala: volumen en divisa, número de operaciones y volumen comprador agresivo. */
export interface FlowCandle extends MarketCandle { q: number; n: number; tb: number }
export interface Market { symbol: string; price: number; changePct: number; volUsd: number }
export interface Book { bid: number; ask: number; bidQty: number; askQty: number }
type Raw = [number, string, string, string, string, string, number, string, number, string, ...unknown[]]
const STABLE = /^(USDC|USDT|FDUSD|TUSD|USDP|DAI|EUR|EURI|AEUR|USDE|XUSD|USD1|BFUSD|RLUSD|U)$/

export async function flowKlines(symbol: string, interval: Interval, limit = 150, from?: number): Promise<FlowCandle[]> {
  const r = await getJson<Raw[]>(`${API}/klines?symbol=${symbol}&interval=${interval}&limit=${limit}${from ? `&startTime=${Math.ceil(from)}` : ''}`)
  return r.map((x) => ({ t: x[0], o: +x[1], h: +x[2], l: +x[3], c: +x[4], v: +x[5], closed: x[6] < Date.now(), q: +x[7], n: x[8], tb: +x[9] }))
}
/** Los pares con más volumen de una divisa, sin monedas estables. */
export async function topMarkets(quote: string, n = 80): Promise<Market[]> {
  const ok = new Set(await spotSymbols()); const all = await getJson<{ symbol: string; lastPrice: string; priceChangePercent: string; quoteVolume: string }[]>(`${API}/ticker/24hr`)
  return all.filter((x) => x.symbol.endsWith(quote) && ok.has(x.symbol) && !STABLE.test(x.symbol.slice(0, -quote.length)))
    .map((x) => ({ symbol: x.symbol, price: +x.lastPrice, changePct: +x.priceChangePercent, volUsd: +x.quoteVolume })).sort((a, b) => b.volUsd - a.volUsd).slice(0, n)
}
export async function lastPrice(symbol: string): Promise<number> { return +(await getJson<{ price: string }>(`${API}/ticker/price?symbol=${symbol}`)).price }
export async function books(symbols: string[]): Promise<Map<string, Book>> {
  const r = await getJson<{ symbol: string; bidPrice: string; askPrice: string; bidQty: string; askQty: string }[]>(`${API}/ticker/bookTicker?symbols=${encodeURIComponent(JSON.stringify(symbols))}`)
  return new Map(r.map((x) => [x.symbol, { bid: +x.bidPrice, ask: +x.askPrice, bidQty: +x.bidQty, askQty: +x.askQty }]))
}
/** Ejecuta tareas de red con un máximo simultáneo. Un fallo suelto devuelve null y no tumba el resto. */
export async function pool<T, R>(items: T[], size: number, f: (x: T) => Promise<R>): Promise<(R | null)[]> {
  const out: (R | null)[] = new Array<R | null>(items.length).fill(null); let i = 0
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => { while (i < items.length) { const k = i++; try { out[k] = await f(items[k]) } catch { /* se queda en null */ } } })); return out
}
export const bucket = (i: Interval, now = Date.now()): number => Math.floor(now / INTERVAL_MS[i])
