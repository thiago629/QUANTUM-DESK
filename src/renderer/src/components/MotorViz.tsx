import { type ReactNode } from 'react'
import type { MotorModule, MotorView } from '../../../shared/types'
import { fmt, time } from '../ui'

export const COLOR: Record<string, string> = { flow: '#00e5a0', momentum: '#b57bff', volatility: '#38bdf8', whales: '#ffb020', arbitrage: '#ff4d6d', router: '#e6ebf5' }
/** Curva de capital real. Con menos de dos puntos no se dibuja nada: no se inventan datos. */
export function Growth({ points, capital }: { points: { t: number; v: number }[]; capital: number }): ReactNode {
  if (points.length < 2) return <div className="grid h-64 place-items-center text-center text-dim">La curva aparecerá con la primera operación.</div>
  const W = 640; const H = 240; const v = points.map((p) => p.v); const pad = Math.max((Math.max(...v, capital) - Math.min(...v, capital)) * 0.12, capital * 0.001); const lo = Math.min(...v, capital) - pad; const hi = Math.max(...v, capital) + pad
  const t0 = points[0].t; const dt = points[points.length - 1].t - t0 || 1; const x = (t: number): number => ((t - t0) / dt) * W; const y = (n: number): number => H - ((n - lo) / (hi - lo)) * H
  const line = points.map((p) => `${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join(' '); const end = points[points.length - 1]; const c = end.v >= capital ? 'var(--color-up)' : 'var(--color-down)'
  return <figure><svg viewBox={`0 0 ${W} ${H}`} className="h-60 w-full" preserveAspectRatio="none" role="img" aria-label={`Capital: de ${fmt(points[0].v, 2)} a ${fmt(end.v, 2)}`}>
    <defs><linearGradient id="g" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={c} stopOpacity="0.3" /><stop offset="1" stopColor={c} stopOpacity="0" /></linearGradient></defs>
    <line x1="0" x2={W} y1={y(capital)} y2={y(capital)} stroke="var(--color-dim)" strokeDasharray="4 5" vectorEffect="non-scaling-stroke" /><polygon points={`0,${H} ${line} ${W},${H}`} fill="url(#g)" /><polyline points={line} fill="none" stroke={c} strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" /></svg>
    <figcaption className="num flex justify-between text-xs text-dim"><span>{time(t0)}</span><span>Línea discontinua: capital inicial</span><span>{time(end.t)}</span></figcaption></figure>
}
const POS: Record<string, [number, number]> = { flow: [300, 60], momentum: [500, 105], volatility: [455, 262], whales: [145, 262], arbitrage: [100, 105] }
/** Cinco módulos alimentan al router. El trazo se anima solo si el módulo tiene señales ahora. */
export function Nodes({ m, best }: { m: MotorModule[]; best: string | null }): ReactNode {
  const core = m.find((x) => x.key === 'router')
  return <svg viewBox="0 0 600 330" className="h-[272px] w-full" role="img" aria-label="Módulos conectados al router">
    {m.filter((x) => POS[x.key]).map((x) => { const [a, b] = POS[x.key]; return <line key={x.key} x1={a} y1={b} x2="300" y2="180" stroke={COLOR[x.key]} strokeWidth="1.6" strokeOpacity={x.signals ? 0.9 : 0.25} strokeDasharray="5 6">{x.signals > 0 && <animate attributeName="stroke-dashoffset" from="22" to="0" dur="1.2s" repeatCount="indefinite" />}</line> })}
    <circle cx="300" cy="180" r="50" fill="var(--color-bg)" stroke={core?.signals ? 'var(--color-up)' : 'var(--color-dim)'} strokeWidth="2.5" /><text x="300" y="176" textAnchor="middle" fill="var(--color-txt)" fontSize="15" fontWeight="700">ROUTER</text><text x="300" y="195" textAnchor="middle" fill="var(--color-dim)" fontSize="12">{best ?? 'sin señal'}</text>
    {m.filter((x) => POS[x.key]).map((x) => { const [a, b] = POS[x.key]; return <g key={x.key}><title>{x.text}</title><circle cx={a} cy={b} r="33" fill="var(--color-bg)" stroke={COLOR[x.key]} strokeWidth="2" /><text x={a} y={b + 6} textAnchor="middle" className="num" fill={COLOR[x.key]} fontSize="17" fontWeight="700">{x.signals}</text><text x={a} y={x.key === 'flow' ? b - 42 : b + 51} textAnchor="middle" fill="var(--color-txt)" fontSize="13">{x.name}</text></g> })}</svg>
}
export function Signals({ h, m }: { h: MotorView['history']; m: MotorModule[] }): ReactNode {
  const max = Math.max(1, ...h.map((x) => x.n.slice(0, 5).reduce((a, b) => a + b, 0)))
  return <div><div className="flex h-36 items-end gap-1" role="img" aria-label="Señales por escaneo">{h.map((x) => <div key={x.t} title={`${time(x.t)}\n${m.slice(0, 5).map((y, i) => `${y.name}: ${x.n[i]}`).join('\n')}`} className="flex h-full max-w-6 flex-1 flex-col justify-end gap-0.5">{x.n.slice(0, 5).map((n, i) => n > 0 && <i key={m[i]?.key ?? i} className="block rounded-xs" style={{ height: `${(n / max) * 92}%`, background: COLOR[m[i]?.key ?? 'router'] }} />)}</div>)}{!h.length && <p className="self-center text-dim">Esperando el primer escaneo.</p>}</div>
    <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-dim">{m.slice(0, 5).map((x) => <span key={x.key} className="flex items-center gap-1"><i className="h-2 w-2 rounded-full" style={{ background: COLOR[x.key] }} />{x.name}</span>)}</div></div>
}
