import { AnimatePresence, motion } from 'framer-motion'
import { X } from 'lucide-react'
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import type { QdApi } from '../../preload'
import type { Snapshot } from '../../shared/types'
declare global { interface Window { qd: QdApi } }
export const qd = window.qd

interface Ctx { s: Snapshot; toast: (t: string, bad?: boolean) => void; overlay: (on: boolean) => void }
export const AppCtx = createContext<Ctx>(null as unknown as Ctx)
export const useApp = (): Ctx => useContext(AppCtx)
/** Ejecuta una acción, muestra el error si falla y expone si está en curso. */
export function useTask(): [boolean, (f: () => Promise<unknown>, ok?: string) => Promise<void>] {
  const { toast } = useApp(); const [busy, set] = useState(false)
  return [busy, useCallback(async (f, ok) => { set(true); try { await f(); if (ok) toast(ok) } catch (e) { toast(e instanceof Error ? e.message : String(e), true) } finally { set(false) } }, [toast])]
}
/** Precisión dinámica: BTC con 2 decimales, altcoins baratas con hasta 8. */
export const fmt = (x: number | null | undefined, d?: number): string => { if (x === null || x === undefined || !Number.isFinite(x)) return 'n/d'; const a = Math.abs(x); return x.toLocaleString('es-ES', { minimumFractionDigits: d ?? (a >= 100 ? 2 : a >= 1 ? 3 : 6), maximumFractionDigits: d ?? (a >= 100 ? 2 : a >= 1 ? 4 : 8) }) }
export const pct = (x: number, d = 2): string => `${x > 0 ? '+' : ''}${fmt(x, d)}%`
export const big = (x: number): string => x.toLocaleString('es-ES', { notation: 'compact', maximumFractionDigits: 2 })
export const tone = (x: number): string => (x > 0 ? 'text-up' : x < 0 ? 'text-down' : 'text-dim')
export const biasTone = (b: string): string => (b.startsWith('ALCISTA') ? 'text-up' : b.startsWith('BAJISTA') || b.startsWith('BLOQ') ? 'text-down' : 'text-warn')
export const time = (t: number): string => new Date(t).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

export const Card = ({ title, right, children, className = '' }: { title?: ReactNode; right?: ReactNode; children: ReactNode; className?: string }): ReactNode => (
  <section className={`rounded-lg border border-line bg-panel ${className}`}>{title && <header className="flex items-center justify-between gap-2 border-b border-line px-3 py-2"><h2 className="font-semibold">{title}</h2>{right}</header>}<div className="p-3">{children}</div></section>)
const K = { base: 'border-line bg-raise hover:border-dim', pri: 'border-ai/60 bg-ai/15 text-ai hover:bg-ai/25', bad: 'border-down/60 bg-down/15 text-down hover:bg-down/25', good: 'border-up/60 bg-up/15 text-up hover:bg-up/25', ai: 'border-vio/60 bg-vio/15 text-[#c98bff] hover:bg-vio/25' }
export const Btn = ({ kind = 'base', className = '', ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { kind?: keyof typeof K }): ReactNode => <button {...p} className={`inline-flex items-center justify-center gap-1.5 rounded-md border px-2.5 py-1.5 font-medium whitespace-nowrap transition-colors ${K[kind]} ${className}`} />
export const Switch = ({ on, set, label }: { on: boolean; set: (v: boolean) => void; label: string }): ReactNode => <button role="switch" aria-checked={on} aria-label={label} onClick={() => set(!on)} className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${on ? 'bg-up' : 'bg-line'}`}><span className={`absolute top-0.5 h-4 w-4 rounded-full bg-txt transition-all ${on ? 'left-4.5' : 'left-0.5'}`} /></button>
export const Row = ({ k, children, cls = '' }: { k: ReactNode; children: ReactNode; cls?: string }): ReactNode => <div className="flex items-baseline justify-between gap-3 py-0.5"><span className="text-dim">{k}</span><span className={`num text-right ${cls}`}>{children}</span></div>
export const Field = ({ label, children }: { label: string; children: ReactNode }): ReactNode => <label className="flex flex-col gap-1 text-dim"><span className="text-xs">{label}</span>{children}</label>
export function NumField({ label, value, set, step = 'any' }: { label: string; value: number; set: (v: number) => void; step?: string }): ReactNode {
  const [t, st] = useState(String(value)); useEffect(() => st(String(value)), [value])
  return <Field label={label}><input className="num" inputMode="decimal" type="number" step={step} value={t} onChange={(e) => st(e.target.value)} onBlur={() => { const n = Number(t); if (t && Number.isFinite(n) && n !== value) set(n) }} /></Field>
}
/** Todo lo que se dibuja encima avisa a App para esconder las vistas nativas. */
export function useOverlay(open: boolean): void { const { overlay } = useApp(); useEffect(() => { if (!open) return; overlay(true); return () => overlay(false) }, [open, overlay]) }
export function Modal({ open, close, title, children }: { open: boolean; close: () => void; title: string; children: ReactNode }): ReactNode {
  useOverlay(open)
  useEffect(() => { if (!open) return; const h = (e: KeyboardEvent): void => { if (e.key === 'Escape') close() }; addEventListener('keydown', h); return () => removeEventListener('keydown', h) }, [open, close])
  return <AnimatePresence>{open && <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }} className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-6" onMouseDown={(e) => e.target === e.currentTarget && close()}><div role="dialog" aria-label={title} className="max-h-full w-full max-w-xl overflow-auto rounded-xl border border-line bg-panel"><header className="flex items-center justify-between border-b border-line px-4 py-3"><h2 className="text-base font-semibold">{title}</h2><button aria-label="Cerrar" onClick={close}><X size={18} /></button></header><div className="p-4">{children}</div></div></motion.div>}</AnimatePresence>
}
