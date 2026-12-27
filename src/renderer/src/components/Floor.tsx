import { BellRing, Calculator, Landmark, LineChart, Newspaper, Orbit, Radar, Send, ShieldAlert, Target, Timer, type LucideIcon } from 'lucide-react'
import { memo, useEffect, useMemo, useState, type ReactNode } from 'react'
import { ROBOTS, type RobotDef } from '../../../shared/robots'
import type { Consensus, Interval, MarketCandle, RobotState } from '../../../shared/types'
import { qd } from '../ui'

const ICONS: Record<string, LucideIcon> = { BellRing, Calculator, Landmark, LineChart, Newspaper, Orbit, Radar, Send, ShieldAlert, Target, Timer }
const CX = 600; const CY = 352; const RX = 462; const RY = 252; const Q = 0.56 // Q: achatado de la perspectiva
interface P { x: number; y: number }
const f = (n: number): string => n.toFixed(1); const poly = (p: P[]): string => p.map((q, i) => `${i ? 'L' : 'M'}${f(q.x)} ${f(q.y)}`).join('')
const place = (i: number): P => { const a = -Math.PI / 2 + (i * 2 * Math.PI) / 11; return { x: CX + RX * Math.cos(a), y: CY + RY * Math.sin(a) } }
/** Mesa curva orientada al Núcleo: superficie superior y canto, calculados sobre el plano del suelo. */
function desk(c: P): { top: string; side: string; edge: string; tip: P } {
  const dir = Math.atan2((CY - c.y) / Q, CX - c.x); const N = 16; const at = (r: number, k: number, h: number): P => { const a = dir - 1.25 + (2.5 * k) / N; return { x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) * Q - h } }
  const arc = (r: number, h: number): P[] => Array.from({ length: N + 1 }, (_, k) => at(r, k, h)); const out = arc(76, 26); const inn = arc(46, 26)
  return { top: `${poly([...out, ...inn.slice().reverse()])}Z`, edge: poly(out), side: `${poly([...out, ...arc(76, 0).reverse()])}Z${poly([...inn, ...arc(46, 0).reverse()])}Z`, tip: { x: c.x + 82 * Math.cos(dir), y: c.y + 82 * Math.sin(dir) * Q } }
}
function wire(t: P): string { const e = Math.atan2((CY - t.y) / Q, CX - t.x); const end = { x: CX - 178 * Math.cos(e), y: CY + 24 - 178 * Math.sin(e) * Q }; const m1 = { x: t.x + (end.x - t.x) * 0.35, y: t.y + (end.y - t.y) * 0.18 }; const m2 = { x: t.x + (end.x - t.x) * 0.65, y: t.y + (end.y - t.y) * 0.82 }; return poly([t, m1, m2, end]) }

const Bot = ({ back, color, on }: { back: boolean; color: string; on: boolean }): ReactNode => (
  <g>
    {back && <path d="M-19 -34 q19 -9 38 0 l-3 36 q-16 7 -32 0Z" fill="#1a2130" stroke="#39455c" />}
    <path d="M-20 -30 q-9 14 -4 28 l7 -2 q-3 -12 4 -22Z M20 -30 q9 14 4 28 l-7 -2 q3 -12 -4 -22Z" fill="url(#metal)" stroke="#2b3446" strokeWidth=".7" />
    <path d="M-15 -38 q15 -7 30 0 q4 18 -4 36 q-11 5 -22 0 q-8 -18 -4 -36Z" fill="url(#metal)" stroke="#2b3446" strokeWidth=".7" />
    {!back && <circle cy="-24" r="3.6" fill={color} className={on ? 'glow' : ''} />}{back && <rect x="-5" y="-31" width="10" height="9" rx="2" fill={color} opacity=".75" />}
    <rect x="-4" y="-45" width="8" height="7" fill="#4a566d" /><ellipse cy="-55" rx="11.5" ry="13.5" fill="url(#metal)" stroke="#2b3446" strokeWidth=".7" />
    {!back && <><path d="M-9 -58 q9 -5 18 0 l-1.5 7 q-7.5 3 -15 0Z" fill="#0a0e16" /><path d="M-6 -55.5 h12" stroke={color} strokeWidth="2" strokeLinecap="round" className={on ? 'glow' : ''} /></>}
    <circle cx="-11.5" cy="-55" r="2.6" fill={color} /><circle cx="11.5" cy="-55" r="2.6" fill={color} />
  </g>)

const LED: Record<RobotState['status'], string> = { IDLE: '#64748b', SCANNING: '#00e5ff', SIGNAL: '#00e5a0', BLOCKED: '#ff4d6d', CLAUDE_AI: '#b57bff', PAUSED: '#ffb020', ERROR: '#ff4d6d' }
const Station = memo(function Station({ d, i, status, telemetry, vote, pick }: { d: RobotDef; i: number; status: RobotState['status']; telemetry: string; vote: number | null; pick: (id: number) => void }): ReactNode {
  const p = place(i); const g = useMemo(() => desk(p), [p.x, p.y]); const back = p.y > CY + 30; const Icon = ICONS[d.icon]
  const off = status === 'PAUSED'; const live = status === 'SCANNING' || status === 'SIGNAL' || status === 'CLAUDE_AI'; const hot = status === 'SIGNAL' ? ((vote ?? 1) < 0 ? '#ff4d6d' : '#00e5a0') : status === 'BLOCKED' ? '#ff4d6d' : status === 'CLAUDE_AI' ? '#b57bff' : d.color
  const side = Math.sign(p.x - CX) || 1; const low = p.y > CY + 60; const hx = side * (low ? 60 : 72); const hy = low ? -60 : -34; const w = Math.max((d.name.length + 3) * 7.5, telemetry.length * 6.4) + 34; const ly = low ? p.y + 34 : p.y - 104
  const table = <g><path d={g.side} fill="#141a26" stroke="#263046" /><path d={g.top} fill="url(#deskTop)" stroke={d.color} strokeWidth="1.6" /><path d={g.edge} fill="none" stroke={d.color} strokeWidth="5" opacity={off ? 0.08 : 0.28} /></g>
  const bot = <g transform={`translate(${f(p.x)} ${f(p.y)})`}><Bot back={back} color={d.color} on={live} /></g>
  return (
    <g role="button" tabIndex={0} aria-label={`${d.name}: ${telemetry}`} opacity={off ? 0.45 : 1} style={{ cursor: 'pointer', outline: 'none' }} onClick={() => pick(d.id)} onKeyDown={(e) => e.key === 'Enter' && pick(d.id)}>
      <ellipse cx={p.x} cy={p.y + 6} rx="98" ry="54" fill={d.color} opacity=".055" />
      {[-5, 0, 5].map((o) => <path key={o} d={wire({ x: g.tip.x + o, y: g.tip.y + o * 0.4 })} fill="none" stroke={hot} strokeWidth="1.1" opacity={off ? 0.12 : 0.42} />)}
      {live && <path d={wire(g.tip)} fill="none" stroke={hot} strokeWidth={status === 'SIGNAL' ? 4 : 2.6} strokeLinecap="round" className="pulse" style={{ animationDelay: `${i * -0.22}s` }} />}
      {back ? <>{table}{bot}</> : <>{bot}{table}</>}
      <g className="floaty" style={{ animationDelay: `${i * -0.5}s` }}><g transform={`translate(${f(p.x + hx)} ${f(p.y + hy)})`}>
        <path d="M-23 -20 q23 -8 46 0 v36 q-23 -8 -46 0Z" fill={d.color} fillOpacity=".12" stroke={d.color} strokeOpacity=".75" />{status === 'SCANNING' && <circle cy="-4" r="17" fill="none" stroke={d.color} strokeDasharray="20 87" strokeWidth="1.6" className="spin" />}{status === 'CLAUDE_AI' && <circle cy="-4" r="24" fill="none" stroke="#b57bff" strokeWidth="2" className="glow" />}
        {Icon && <Icon x={-11} y={-15} width={22} height={22} color={d.color} strokeWidth={1.7} />}</g></g>
      <g transform={`translate(${f(p.x - w / 2)} ${f(ly)})`}><rect width={w} height="33" rx="7" fill="#0c1018" stroke={status === 'BLOCKED' ? '#ff4d6d' : '#28324a'} className={status === 'BLOCKED' ? 'glow' : ''} /><circle cx="13" cy="16.5" r="4" fill={LED[status]} className={live ? 'glow' : ''} />
        <text x="24" y="14" fontSize="10.5" fontWeight="700" fill={d.color}>{String(d.id).padStart(2, '0')} {d.name}</text><text x="24" y="27" fontSize="10.5" fill="#c4cee0" fontFamily="var(--font-mono)">{telemetry}</text></g>
    </g>)
})

function Core({ k, c }: { k: MarketCandle[]; c: Consensus }): ReactNode {
  const hi = Math.max(...k.map((b) => b.h)); const lo = Math.min(...k.map((b) => b.l)); const W = 240; const y = (v: number): number => CY - 28 - ((v - lo) / (hi - lo || 1)) * 92; const col = c.verdict === 'ALCISTA' ? '#00e5a0' : c.verdict === 'NEUTRAL' ? '#ffb020' : '#ff4d6d'; const L = 2 * Math.PI * 100
  return <g>
    {[[196, 44], [180, 32], [164, 20]].map(([r, h], i) => <g key={r}><path d={`M${CX - r} ${CY + h - 14} v14 a${r} ${r * Q} 0 0 0 ${2 * r} 0 v-14Z`} fill="#111724" stroke="#2a3448" /><ellipse cx={CX} cy={CY + h - 14} rx={r} ry={r * Q} fill={['#161d2b', '#1a2232', '#0e1726'][i]} stroke="#33405a" /></g>)}
    <ellipse cx={CX} cy={CY + 6} rx="146" ry={146 * Q} fill="url(#coreGlow)" stroke="#38bdf8" strokeWidth="2.5" /><ellipse cx={CX} cy={CY + 6} rx="122" ry={122 * Q} fill="none" stroke="#38bdf8" strokeOpacity=".4" strokeDasharray="3 7" />
    <g transform={`translate(${CX} ${CY + 6}) scale(1 ${Q}) rotate(-90)`}><circle r="100" fill="none" stroke="#1e2a40" strokeWidth="13" /><circle r="100" fill="none" stroke={col} strokeWidth="13" strokeDasharray={`${(L * c.score) / 100} ${L}`} style={{ transition: 'stroke-dasharray .6s' }} /></g>
    <path d={`M${CX - 140} ${CY - 6} V${CY - 122} a140 34 0 0 0 280 0 V${CY - 6} a140 60 0 0 1 -280 0Z`} fill="#38bdf8" opacity=".055" /><ellipse cx={CX} cy={CY - 122} rx="140" ry="34" fill="none" stroke="#38bdf8" strokeOpacity=".5" />
    {k.map((b, i) => { const x = CX - W / 2 + (i + 0.5) * (W / k.length); const u = b.c >= b.o; const z = u ? '#00e5a0' : '#ff4d6d'; return <g key={b.t}><path d={`M${f(x)} ${f(y(b.h))}V${f(y(b.l))}`} stroke={z} /><rect x={x - 2.2} width="4.4" y={Math.min(y(b.o), y(b.c))} height={Math.max(1.2, Math.abs(y(b.o) - y(b.c)))} fill={z} /></g> })}
    <text x={CX} y={CY + 16} textAnchor="middle" fontSize="40" fontWeight="700" fill={col} fontFamily="var(--font-mono)">{c.score}</text><text x={CX} y={CY + 34} textAnchor="middle" fontSize="11.5" fontWeight="700" fill="#e6ebf5">{c.verdict}</text>
  </g>
}
/** Sala completa. Las estaciones están memorizadas: solo se repinta la que cambia. */
export function Floor({ robots, consensus, interval, pick }: { robots: RobotState[]; consensus: Consensus; interval: Interval; pick: (id: number) => void }): ReactNode {
  const [k, setK] = useState<MarketCandle[]>([])
  useEffect(() => { const g = (): void => { void qd.call('candles:get', { interval }).then((x) => setK(x.slice(-34))).catch(() => undefined) }; g(); const t = setInterval(g, 2500); return () => clearInterval(t) }, [interval])
  const st = (i: number): ReactNode => { const r = robots[i]; return r && <Station key={i} d={ROBOTS[i]} i={i} status={r.status} telemetry={r.telemetry} vote={r.vote} pick={pick} /> }
  const order = ROBOTS.map((_, i) => i).sort((a, b) => place(a).y - place(b).y)
  return <svg viewBox="0 -30 1200 740" className="h-full w-full" role="group" aria-label="Oficina de los 11 robots">
    <defs><linearGradient id="metal" x1="0" x2="1" y2="1"><stop stopColor="#c3ccdb" /><stop offset=".5" stopColor="#7d8aa0" /><stop offset="1" stopColor="#3a465b" /></linearGradient><linearGradient id="deskTop" y2="1" x2="0"><stop stopColor="#232d40" /><stop offset="1" stopColor="#121824" /></linearGradient><radialGradient id="coreGlow"><stop stopColor="#0d2a3c" /><stop offset="1" stopColor="#0a1420" /></radialGradient><radialGradient id="room"><stop stopColor="#131b2a" /><stop offset="1" stopColor="#090b10" /></radialGradient>
      <pattern id="grid" width="80" height="45" patternUnits="userSpaceOnUse"><path d="M0 22.5L40 0L80 22.5L40 45Z" fill="none" stroke="#1a2335" /></pattern></defs>
    <rect y="-30" width="1200" height="740" fill="url(#room)" /><rect y="-30" width="1200" height="740" fill="url(#grid)" opacity=".7" />
    {[250, 355, RX].map((r) => <ellipse key={r} cx={CX} cy={CY + 8} rx={r} ry={r * Q} fill="none" stroke="#1d2840" />)}
    {[[14, 0], [66, -14], [1096, -14], [1148, 0]].map(([x, y]) => <g key={x} transform={`translate(${x} ${y})`}><path d="M0 10l20 -10l18 9v112l-18 10l-20 -9Z" fill="#0f1521" stroke="#273248" /><path d="M20 19v112M0 10l20 9l18 -10" stroke="#273248" fill="none" />{Array.from({ length: 9 }, (_, i) => <path key={i} d={`M3 ${22 + i * 11}l14 6`} stroke={i % 3 ? '#38bdf8' : '#00e5a0'} opacity={0.3 + (i % 4) * 0.15} />)}</g>)}
    {order.filter((i) => place(i).y < CY).map(st)}<Core k={k} c={consensus} />{order.filter((i) => place(i).y >= CY).map(st)}
  </svg>
}
