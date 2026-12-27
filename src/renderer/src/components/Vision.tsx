import logo from '../assets/logo.png'
import { Camera, Copy, Download, ImageUp, Send, ShieldCheck, Sparkles, Zap } from 'lucide-react'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import type { ChartVisionAnalysis, JournalEntry, Settings } from '../../../shared/types'
import { biasTone, Btn, Card, fmt, qd, Row, time, useApp, useTask } from '../ui'

const nums = (x: number[]): string => (x.length ? x.map((n) => fmt(n)).join(' · ') : 'n/d')
export function AnalysisView({ a }: { a: ChartVisionAnalysis }): ReactNode {
  return <div className="sel flex flex-col gap-3">
    <div className="rounded-lg border border-line bg-raise p-3"><div className="flex items-baseline justify-between"><b className={`text-lg ${biasTone(a.verdict.bias)}`}>{a.verdict.bias}</b><span className="num">{fmt(a.verdict.confidence, 0)}/100</span></div><Row k="Riesgo">{a.verdict.risk}</Row><p className="mt-1 leading-relaxed text-dim">{a.verdict.why}</p></div>
    <div><Row k="Activo">{a.reading.asset} · {a.reading.timeframe}</Row><Row k="Estructura">{a.reading.structure}</Row><Row k="Patrón">{a.reading.pattern}</Row><Row k="Soportes" cls="text-up">{nums(a.reading.supports)}</Row><Row k="Resistencias" cls="text-down">{nums(a.reading.resistances)}</Row><Row k="Invalidación">{fmt(a.reading.invalidation)}</Row></div>
    <div className="grid grid-cols-2 gap-2">{([['Alcista', a.bull, 'text-up'], ['Bajista', a.bear, 'text-down']] as const).map(([n, s, c]) => <div key={n} className="rounded-lg border border-line p-2"><div className={`flex justify-between font-semibold ${c}`}>{n}<span className="num">{fmt(s.probability, 0)}%</span></div><p className="mt-1 text-dim">{s.trigger}</p><Row k="R/B">{s.rr ? fmt(s.rr, 2) : 'n/d'}</Row></div>)}</div>
    {a.plan ? <div className="rounded-lg border border-ai/40 p-3"><b>Plan de operación</b><p className="text-dim">{a.plan.trigger}</p><Row k="Entrada">{fmt(a.plan.entry)}</Row><Row k="Stop Loss" cls="text-down">{fmt(a.plan.stop)}</Row><Row k="Take Profit 1" cls="text-up">{fmt(a.plan.tp1)}</Row><Row k="Take Profit 2" cls="text-up">{fmt(a.plan.tp2)}</Row><Row k="R/B calculado">{fmt(a.plan.rr, 2)}</Row></div> : <p className="text-warn">Sin plan: no hay un setup limpio.</p>}
  </div>
}
/** Tarjeta compartible dibujada en canvas. */
export async function card(j: JournalEntry): Promise<string> {
  const c = document.createElement('canvas'); c.width = 1200; c.height = 675; const x = c.getContext('2d') as CanvasRenderingContext2D; const a = j.analysis
  const t = (s: string, px: number, py: number, size = 20, col = '#e6ebf5', w = 400, bold = ''): void => { x.fillStyle = col; x.font = `${bold} ${size}px "Segoe UI", sans-serif`; x.fillText(s, px, py, w) }
  x.fillStyle = '#090b10'; x.fillRect(0, 0, 1200, 675); x.fillStyle = '#10141d'; x.fillRect(24, 90, 700, 480); x.fillRect(744, 90, 432, 480); const col = a.verdict.bias === 'ALCISTA' ? '#00e5a0' : a.verdict.bias === 'BAJISTA' ? '#ff4d6d' : '#ffb020'
  const l = new Image(); l.src = logo; await l.decode(); x.drawImage(l, 24, 16, 58, 58)
  t('QUANTUM DESK', 96, 55, 26, '#e6ebf5', 400, 'bold'); t(`${a.reading.asset} · ${a.reading.timeframe} · ${time(j.ts)}`, 744, 55, 20, '#94a0b8')
  if (j.image) { const i = new Image(); i.src = j.image; await i.decode(); const k = Math.min(680 / i.width, 460 / i.height); x.drawImage(i, 374 - (i.width * k) / 2, 330 - (i.height * k) / 2, i.width * k, i.height * k) }
  else { x.font = '20px "Segoe UI"'; let line = ''; let y = 150; for (const w of a.verdict.why.split(' ')) { if (x.measureText(line + w).width > 640) { t(line, 50, y, 20, '#c4cee0', 660); line = ''; y += 32 } line += `${w} ` } t(line, 50, y, 20, '#c4cee0', 660) }
  t(a.verdict.bias, 768, 140, 34, col, 380, 'bold'); t(`Confianza ${Math.round(a.verdict.confidence)}/100 · Riesgo ${a.verdict.risk}`, 768, 172, 18, '#94a0b8')
  const rows: [string, string][] = [['Alcista', `${Math.round(a.bull.probability)}%`], ['Bajista', `${Math.round(a.bear.probability)}%`], ['Soporte', fmt(a.reading.supports[0])], ['Resistencia', fmt(a.reading.resistances[0])], ...(a.plan ? ([['Entrada', fmt(a.plan.entry)], ['Stop Loss', fmt(a.plan.stop)], ['Take Profit 1', fmt(a.plan.tp1)], ['Take Profit 2', fmt(a.plan.tp2)], ['Ratio R/B', fmt(a.plan.rr, 2)]] as [string, string][]) : [])]
  rows.forEach(([k, v], i) => { t(k, 768, 222 + i * 36, 19, '#94a0b8', 180); t(v, 960, 222 + i * 36, 19, '#e6ebf5', 200, 'bold') }); t('Análisis automático con fines informativos. No es consejo financiero.', 24, 630, 17, '#94a0b8', 1100); return c.toDataURL('image/png')
}
const shrink = async (b: Blob): Promise<string> => { const i = await createImageBitmap(b); const k = Math.min(1, 1400 / i.width); const c = document.createElement('canvas'); c.width = i.width * k; c.height = i.height * k; c.getContext('2d')?.drawImage(i, 0, 0, c.width, c.height); return c.toDataURL('image/png') }

export function VisionPanel(): ReactNode {
  const { s, toast } = useApp(); const [busy, run] = useTask(); const [entry, setEntry] = useState<JournalEntry | null>(null); const [img, setImg] = useState<string | null>(null); const v = s.settings.vision; const l = s.settings.layout
  const go = (source: 'live' | 'tradingview' | 'binance' | 'xtb' | 'image', deep: boolean): Promise<void> => run(async () => setEntry(await qd.call('vision:run', { source, deep, ...(source === 'image' && img ? { image: img } : {}) })))
  const take = useCallback((b?: Blob | null) => { if (!b?.type.startsWith('image/')) return toast('Eso no es una imagen.', true); void shrink(b).then(setImg).catch(() => toast('No se pudo leer la imagen.', true)) }, [toast])
  useEffect(() => { const h = (e: ClipboardEvent): void => { const f = [...(e.clipboardData?.files ?? [])][0]; if (f) take(f) }; addEventListener('paste', h); return () => removeEventListener('paste', h) }, [take])
  const set = (p: Partial<Settings['vision']>): void => { void run(() => qd.call('settings:set', { vision: { ...v, ...p } })) }
  const share = (to: 'clipboard' | 'file' | 'telegram', ok: string): Promise<void> => run(async () => { if (entry) await qd.call('card:share', { png: await card(entry), to }) }, ok)
  const panels = ([['tradingview', 'TradingView', l !== 'binance'], ['binance', 'Binance', ['tv+binance', 'triple', 'binance'].includes(l)], ['xtb', 'XTB', ['tv+xtb', 'triple'].includes(l)]] as const).filter((p) => p[2])
  return <div className="flex flex-col gap-3" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); take(e.dataTransfer.files[0]) }}>
    <div className="grid grid-cols-2 gap-2"><select aria-label="Horizonte" value={v.horizon} onChange={(e) => set({ horizon: e.target.value as 'Day Trading' })}><option>Day Trading</option><option>Swing Trading</option></select><select aria-label="Perfil de riesgo" value={v.risk} onChange={(e) => set({ risk: e.target.value as 'Equilibrado' })}><option>Conservador</option><option>Equilibrado</option><option>Agresivo</option></select><select aria-label="Idioma de los análisis con Claude" className="col-span-2" value={v.language} onChange={(e) => set({ language: e.target.value })}>{['Español', 'English', 'Português', 'Français'].map((x) => <option key={x}>{x}</option>)}</select></div>
    <Btn kind="pri" disabled={busy || s.settings.mode === 'stocks'} onClick={() => void go('live', false)}><Zap size={15} />Lectura local (0 tokens)</Btn>
    <div className="flex flex-wrap gap-2">{panels.map(([id, n]) => <Btn key={id} kind="ai" disabled={busy || s.guard.zeroTokens} onClick={() => void go(id, true)}><Camera size={15} />{n} con Claude</Btn>)}</div>
    {img ? <div><img src={img} alt="Gráfica externa" className="max-h-40 w-full rounded border border-line object-contain" /><div className="mt-2 flex gap-2"><Btn kind="ai" disabled={busy || s.guard.zeroTokens} onClick={() => void go('image', true)}><Sparkles size={15} />Analizar imagen</Btn><Btn onClick={() => setImg(null)}>Quitar</Btn></div></div>
      : <label className="flex cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed border-line p-3 text-dim hover:border-dim"><ImageUp size={16} />Arrastra, pega o elige una gráfica<input type="file" accept="image/*" hidden onChange={(e) => take(e.target.files?.[0])} /></label>}
    {busy && <p className="text-ai">Analizando…</p>}
    {entry && <><AnalysisView a={entry.analysis} /><Btn kind="good" disabled={busy || !entry.analysis.plan} onClick={() => void run(async () => { const r = await qd.call('vision:validate', entry.id); toast(r, r.startsWith('BLOCK')) })}><ShieldCheck size={15} />Validar plan en la Oficina de Robots</Btn>
      <div className="grid grid-cols-3 gap-2"><Btn onClick={() => void share('clipboard', 'Tarjeta copiada')}><Copy size={14} />Copiar</Btn><Btn onClick={() => void share('file', 'Listo')}><Download size={14} />PNG</Btn><Btn disabled={!s.secrets.telegram} onClick={() => void share('telegram', 'Enviada a Telegram')}><Send size={14} />Telegram</Btn></div></>}
  </div>
}
export function Journal(): ReactNode {
  const [list, setList] = useState<JournalEntry[]>([]); const [q, setQ] = useState(''); const [st, setSt] = useState(''); const [open, setOpen] = useState(''); const [, run] = useTask(); const load = useCallback(() => run(async () => setList(await qd.call('journal:list'))), [run]); useEffect(() => { void load() }, [load])
  const rows = list.filter((j) => j.symbol.toLowerCase().includes(q.toLowerCase()) && (!st || j.outcome === st))
  return <Card title="Diario visual" right={<div className="flex gap-2"><input placeholder="Buscar activo" value={q} onChange={(e) => setQ(e.target.value)} className="w-32" /><select aria-label="Resultado" value={st} onChange={(e) => setSt(e.target.value)}><option value="">Todos</option>{['PENDIENTE', 'GANADA', 'PERDIDA', 'DESCARTADA'].map((o) => <option key={o}>{o}</option>)}</select></div>}>
    {!rows.length && <p className="text-dim">Aún no hay análisis. Haz una lectura en el Terminal y aparecerá aquí.</p>}
    <div className="flex flex-col gap-2">{rows.map((j) => <div key={j.id} className="rounded-lg border border-line p-2"><div className="flex items-center gap-3"><button className="flex flex-1 items-center gap-3 text-left" onClick={() => setOpen(open === j.id ? '' : j.id)}><span className="num text-dim">{time(j.ts)}</span><b>{j.symbol}</b><span>{j.interval}</span><b className={biasTone(j.analysis.verdict.bias)}>{j.analysis.verdict.bias}</b><span className="text-dim">{j.deep ? 'Claude' : 'Local'}</span></button>
      <select aria-label="Resultado de la idea" value={j.outcome} onChange={(e) => void run(() => qd.call('journal:outcome', { id: j.id, outcome: e.target.value as 'GANADA' })).then(load)}>{['PENDIENTE', 'GANADA', 'PERDIDA', 'DESCARTADA'].map((o) => <option key={o}>{o}</option>)}</select></div>{open === j.id && <div className="mt-2 grid gap-3 lg:grid-cols-2">{j.image && <img src={j.image} alt={`Gráfica de ${j.symbol}`} className="rounded border border-line" />}<AnalysisView a={j.analysis} /></div>}</div>)}</div></Card>
}
