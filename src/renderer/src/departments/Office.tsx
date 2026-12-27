import { AnimatePresence, motion } from 'framer-motion'
import { ExternalLink, Play, Sparkles, X } from 'lucide-react'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { ROBOTS } from '../../../shared/robots'
import type { RobotState } from '../../../shared/types'
import { Floor } from '../components/Floor'
import { biasTone, Btn, fmt, NumField, pct, qd, Switch, time, tone, useApp, useTask } from '../ui'

function Inspector({ id, close }: { id: number; close: () => void }): ReactNode {
  const { s } = useApp(); const d = ROBOTS[id - 1]; const st = s.robots[id - 1]; const [r, setR] = useState<RobotState | null>(null); const [busy, run] = useTask(); const [ai, setAi] = useState('')
  useEffect(() => { setAi(''); const g = (): void => { void qd.call('robot:get', id).then(setR).catch(() => undefined) }; g(); const t = setInterval(g, 1500); return () => clearInterval(t) }, [id])
  return <motion.aside initial={{ x: 420 }} animate={{ x: 0 }} exit={{ x: 420 }} transition={{ duration: 0.18 }} className="absolute inset-y-0 right-0 z-20 flex w-[400px] flex-col gap-3 overflow-auto border-l border-line bg-panel p-4">
    <div className="flex items-center justify-between"><h2 className="text-base font-bold" style={{ color: d.color }}>{String(id).padStart(2, '0')} {d.name}</h2><button aria-label="Cerrar inspector" onClick={close}><X size={18} /></button></div>
    <p className="leading-relaxed">{d.role}</p><p className="num text-xs text-dim">{s.settings.mode === 'stocks' ? `${d.skill}/${d.script}` : 'Motor cripto local (TypeScript)'}</p>
    <div className="flex items-center justify-between rounded-lg border border-line p-2"><span>{st.telemetry}</span><Switch on={st.enabled} set={(v) => void run(() => qd.call('robot:set', { id, enabled: v }))} label="Activar robot" /></div>
    <NumField label="Peso en el consenso (0 a 5)" value={st.weight} set={(weight) => void run(() => qd.call('robot:set', { id, weight }))} />
    <div className="flex gap-2"><Btn kind="pri" disabled={busy || !st.enabled} onClick={() => void run(() => qd.call('robot:run', id), 'Ejecutado')}><Play size={14} />Ejecutar (0 tokens)</Btn><Btn kind="ai" disabled={busy || s.guard.zeroTokens} onClick={() => void run(async () => setAi(await qd.call('robot:audit', id)))}><Sparkles size={14} />Auditar con Claude</Btn></div>
    {ai && <p className="sel rounded-lg border border-vio/40 p-3 leading-relaxed whitespace-pre-wrap">{ai}</p>}
    <h3 className="font-semibold">Última salida</h3><pre className="num sel max-h-72 overflow-auto rounded-lg bg-bg p-2 text-xs whitespace-pre-wrap">{r?.output ? (typeof r.output === 'string' ? r.output : JSON.stringify(r.output, null, 2)) : 'Sin datos todavía.'}</pre>
    <h3 className="font-semibold">Últimas decisiones</h3><div>{r?.log.map((l, i) => <div key={i} className="flex justify-between gap-2 border-b border-line py-1 text-xs"><span className="num text-dim">{time(l.ts)}</span><span>{l.text}</span><span className={`num ${tone(l.vote)}`}>{fmt(l.vote, 2)}</span></div>)}</div>
  </motion.aside>
}
export function Office({ pop = false }: { pop?: boolean }): ReactNode {
  const { s } = useApp(); const [sel, setSel] = useState(0); const [, run] = useTask(); const on = s.robots.some((r) => r.enabled); const pick = useCallback((id: number) => setSel(id), []); const p = s.plan
  return <div className="relative flex h-full flex-col overflow-hidden">
    <div className="min-h-0 flex-1"><Floor robots={s.robots} consensus={s.consensus} interval={s.settings.interval} pick={pick} /></div>
    <footer className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-line bg-panel px-4 py-2.5">
      <div><span className="text-dim">Consenso </span><b className={`num text-lg ${biasTone(s.consensus.verdict)}`}>{s.consensus.score}</b> <b className={biasTone(s.consensus.verdict)}>{s.consensus.verdict}</b><span className="text-dim"> · {s.consensus.voters} votos</span></div>
      {p && <div className="num text-dim">{p.symbol} <span className="text-txt">{fmt(p.entry)}</span> SL <span className="text-down">{fmt(p.stop)}</span> TP <span className="text-up">{fmt(p.target)}</span></div>}
      {s.tm && s.settings.mode === 'crypto' && <div className="num text-dim">Objetivo {fmt(s.tm.target * 100, 0)}% · stop {fmt(s.tm.stop * 100, 0)}% · neutro {fmt(s.tm.open * 100, 0)}%</div>}
      {s.settings.mode === 'crypto' && <div className="num text-dim">Libro <span className={tone(s.flow.imbalance)}>{pct(s.flow.imbalance * 100, 0)}</span> CVD <span className={tone(s.flow.cvdSession)}>{fmt(s.flow.cvdSession, 2)}</span></div>}
      <div className="ml-auto flex gap-2"><Btn onClick={() => void run(() => qd.call('robot:run', 0), 'Cadena ejecutada')}><Play size={14} />Ejecutar cadena</Btn><Btn kind={on ? 'base' : 'good'} onClick={() => void run(() => qd.call('robot:set', { id: 0, enabled: !on }))}>{on ? 'Pausar escuadrón' : 'Activar escuadrón'}</Btn>{!pop && <Btn title="Abrir en otro monitor" aria-label="Abrir en otro monitor" onClick={() => void run(() => qd.call('window:popout', 'floor'))}><ExternalLink size={14} /></Btn>}</div>
    </footer>
    <AnimatePresence>{sel > 0 && <Inspector id={sel} close={() => setSel(0)} />}</AnimatePresence>
  </div>
}
