import { useEffect, useRef, type ReactNode } from 'react'
import { qd } from '../ui'

/** El mismo panel del Terminal (TradingView o Binance). Es una vista nativa que flota sobre la página: se recoloca al desplazar y se oculta si no cabe entera, para no tapar la cabecera. */
export function LiveChart({ panel, covered }: { panel: 'tradingview' | 'binance'; covered: boolean }): ReactNode {
  const el = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const box = el.current; if (!box) return; const view = box.closest('.overflow-auto'); let frame = 0
    const send = (): void => { const r = box.getBoundingClientRect(); const v = view?.getBoundingClientRect(); const fits = !v || (r.top >= v.top && r.bottom <= v.bottom + 1); void qd.call('views:layout', covered || !fits ? {} : { [panel]: { x: r.x, y: r.y, width: r.width, height: r.height } }) }
    const later = (): void => { cancelAnimationFrame(frame); frame = requestAnimationFrame(send) }
    send(); const o = new ResizeObserver(later); o.observe(box); if (view) { o.observe(view); if (view.firstElementChild) o.observe(view.firstElementChild) } view?.addEventListener('scroll', later)
    return () => { cancelAnimationFrame(frame); o.disconnect(); view?.removeEventListener('scroll', later); void qd.call('views:layout', {}) }
  }, [covered, panel])
  return <div ref={el} style={{ height: 'max(320px, calc(100vh - 275px))' }} className="live grid place-items-center text-center text-dim">Sube hasta ver la tarjeta completa para mostrar el gráfico.</div>
}
