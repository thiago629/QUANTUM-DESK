import { CandlestickSeries, createChart, LineSeries, type IChartApi, type ISeriesApi, type ISeriesPrimitive, type Logical, type SeriesAttachedParameter, type Time, type UTCTimestamp } from 'lightweight-charts'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { draw, type Drawing } from '../../../shared/draw'
import type { MarketCandle } from '../../../shared/types'
import { fmt, qd, useApp } from '../ui'

const LAYERS = { levels: 'Soportes y resistencias', breaks: 'Rupturas', zones: 'Zonas FVG', trends: 'Tendencias', plan: 'Estrategia' }
type Layers = Record<keyof typeof LAYERS, boolean>
const UP = '#00e5a0'; const DN = '#ff4d6d'; const AI = '#38bdf8'

/** Capa de dibujo sobre las velas. Coordenadas en píxeles CSS. */
class Ink implements ISeriesPrimitive<Time> {
  d: Drawing | null = null; on: Layers = { levels: true, breaks: true, zones: true, trends: true, plan: true }; private p: SeriesAttachedParameter<Time> | null = null
  attached(p: SeriesAttachedParameter<Time>): void { this.p = p }
  detached(): void { this.p = null }
  set(d: Drawing, on: Layers): void { this.d = d; this.on = on; this.p?.requestUpdate() }
  paneViews() { return [{ renderer: () => ({ draw: (t: { useMediaCoordinateSpace: (f: (s: { context: CanvasRenderingContext2D; mediaSize: { width: number; height: number } }) => void) => void }) => t.useMediaCoordinateSpace(({ context, mediaSize }) => this.paint(context, mediaSize.width)) }) }] }
  private paint(g: CanvasRenderingContext2D, W: number): void {
    const { d, p, on } = this; if (!d || !p) return
    const X = (i: number): number => p.chart.timeScale().logicalToCoordinate(i as Logical) ?? -1; const Y = (v: number): number => p.series.priceToCoordinate(v) ?? -99; const used: number[] = []
    const line = (x1: number, y1: number, x2: number, y2: number, c: string, w = 1, dash: number[] = []): void => { g.strokeStyle = c; g.lineWidth = w; g.setLineDash(dash); g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); g.setLineDash([]) }
    const side = (s: string, y: number, c: string): void => { while (used.some((u) => Math.abs(u - y) < 13)) y -= 13; used.push(y); g.fillStyle = c; g.textAlign = 'right'; g.fillText(s, W - 6, y - 4) }
    g.save(); g.font = '600 11px "Segoe UI", sans-serif'
    if (on.zones) for (const z of d.zones) { const x = X(z.i); const y = Y(z.top); const h = Y(z.bot) - y; const c = z.up ? UP : DN; g.fillStyle = `${c}26`; g.fillRect(x, y, W - x, h); g.fillStyle = c; g.textAlign = 'left'; g.fillText('FVG', Math.max(4, x + 4), y + h / 2 + 4) }
    if (on.plan && d.plan && d.plan.state !== 'fuera') { const { i, entry, stop, state } = d.plan; const x = X(i); const a = Y(entry); const b = Y(stop); const c = stop > entry ? UP : DN; g.fillStyle = `${c}1f`; g.fillRect(x, Math.min(a, b), W - x, Math.abs(b - a)); line(x, a, W, a, AI, 1.5, state === 'espera' ? [6, 4] : []); line(x, b, W, b, DN, 1.5); side(`${state === 'dentro' ? 'Entrada' : 'Compra si cierra por encima de'} ${fmt(entry)}`, a, AI); side(`Stop ${fmt(stop)}`, b, DN) }
    if (on.levels) for (const l of d.levels) { const y = Y(l.p); const c = l.up ? DN : UP; line(X(l.i), y, W, y, `${c}b0`); side(`${l.up ? 'Resistencia' : 'Soporte'} ${fmt(l.p)}`, y, c) }
    if (on.breaks) for (const b of d.breaks) { const y = Y(b.p); const c = b.up ? UP : DN; line(X(b.a), y, X(b.b), y, c, 1, [4, 3]); g.fillStyle = c; g.textAlign = 'center'; g.fillText(b.kind, (X(b.a) + X(b.b)) / 2, b.up ? y - 4 : y + 12) }
    if (on.trends) for (const t of d.trends) { const x = X(t.a); const y = Y(t.pa); const x2 = X(t.b); if (x2 !== x) line(x, y, W, y + ((Y(t.pb) - y) * (W - x)) / (x2 - x), t.up ? UP : DN, 2) }
    g.restore()
  }
}
interface Refs { chart: IChartApi; candles: ISeriesApi<'Candlestick'>; ema: ISeriesApi<'Line'>; ink: Ink; id: string }
/** Robot dibujante: relee las velas cada 2 s y vuelve a dibujar solo. No usa IA ni gasta tokens. */
export function RobotChart(): ReactNode {
  const { s } = useApp(); const { symbol, interval } = s.settings; const el = useRef<HTMLDivElement>(null); const ref = useRef<Refs | null>(null); const [d, setD] = useState<Drawing | null>(null); const [on, setOn] = useState<Layers>({ levels: true, breaks: true, zones: true, trends: true, plan: true })
  useEffect(() => {
    if (!el.current) return; const chart = createChart(el.current, { autoSize: true, layout: { background: { color: '#10141d' }, textColor: '#94a0b8' }, grid: { vertLines: { color: '#161d2b' }, horzLines: { color: '#161d2b' } }, timeScale: { timeVisible: true, borderColor: '#1e2636', rightOffset: 24 }, rightPriceScale: { borderColor: '#1e2636' } })
    const candles = chart.addSeries(CandlestickSeries, { upColor: UP, downColor: DN, wickUpColor: UP, wickDownColor: DN, borderVisible: false }); const ema = chart.addSeries(LineSeries, { color: '#ffb020', lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false }); const ink = new Ink(); candles.attachPrimitive(ink); ref.current = { chart, candles, ema, ink, id: '' }
    return () => { ref.current = null; chart.remove() }
  }, [])
  useEffect(() => {
    let live = true; let sig = ''
    const put = (k: MarketCandle[]): void => {
      const r = ref.current; if (!live || !r || !k.length) return; const T = (b: MarketCandle): UTCTimestamp => (b.t / 1000) as UTCTimestamp; const id = `${symbol}${interval}`; const now = `${k[0].t}-${k[0].o}-${k[0].v}-${k.length}-${k[k.length - 1].closed}`
      const bar = (b: MarketCandle): { time: UTCTimestamp; open: number; high: number; low: number; close: number } => ({ time: T(b), open: b.o, high: b.h, low: b.l, close: b.c })
      if (now === sig) { r.candles.update(bar(k[k.length - 1])); return }
      sig = now; const x = draw(k); const digits = k[0].c >= 100 ? 2 : k[0].c >= 1 ? 4 : 8; r.candles.applyOptions({ priceFormat: { type: 'price', precision: digits, minMove: 10 ** -digits } }); r.candles.setData(k.map(bar)); r.ema.setData(k.flatMap((b, i) => (Number.isFinite(x.ema[i]) ? [{ time: T(b), value: x.ema[i] }] : [])))
      if (r.id !== id) { r.id = id; r.chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, k.length - 170), to: k.length + 26 }) } setD(x)
    }
    const f = (): void => { void qd.call('candles:get', { interval }).then(put).catch(() => undefined) }; f(); const t = setInterval(f, 2000); return () => { live = false; clearInterval(t) }
  }, [symbol, interval])
  useEffect(() => { if (d) ref.current?.ink.set(d, on) }, [d, on])
  const p = d?.plan; const say = !p ? 'Leyendo velas…' : p.state === 'dentro' ? `La estrategia está comprada desde ${fmt(p.entry)}. Stop móvil en ${fmt(p.stop)}.` : p.state === 'espera' ? `La estrategia compraría con un cierre por encima de ${fmt(p.entry)}, con stop en ${fmt(p.stop)}.` : 'La estrategia está fuera: el precio está bajo la EMA 200.'
  return <div className="flex flex-col gap-2"><div className="flex flex-wrap items-center gap-x-4 gap-y-1">{(Object.keys(LAYERS) as (keyof Layers)[]).map((k) => <label key={k} className="flex items-center gap-1.5"><input type="checkbox" checked={on[k]} onChange={(e) => setOn({ ...on, [k]: e.target.checked })} />{LAYERS[k]}</label>)}</div>
    <div ref={el} style={{ height: 'max(300px, calc(100vh - 380px))' }} />
    <p><b className={p?.state === 'dentro' ? 'text-up' : 'text-ai'}>{say}</b>{interval !== '4h' && <span className="text-warn"> Solo está probada en 4h.</span>}</p><p className="text-dim">{d?.notes.join(' · ')}</p></div>
}
