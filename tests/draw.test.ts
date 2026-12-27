import { describe, expect, it } from 'vitest'
import { draw } from '../src/shared/draw'
import type { MarketCandle } from '../src/shared/types'
const mk = (n: number, seed = 3): MarketCandle[] => { let z = seed; const q = (): number => (z = (z * 16807) % 2147483647) / 2147483647; let p = 100; return Array.from({ length: n }, (_, t) => { const o = p; p *= 1 + (q() - 0.485) * 0.03; const h = Math.max(o, p) * (1 + q() * 0.006); return { t: t * 144e5, o, h, l: Math.min(o, p) * (1 - q() * 0.006), c: p, v: 1, closed: true } }) }
describe('robot dibujante', () => {
  it('los niveles siguen sin tocar y las zonas sin rellenar', () => { for (const s of [3, 5, 8]) { const k = mk(450, s); const d = draw(k); for (const l of d.levels) expect(k.slice(l.i + 6).every((b) => (l.up ? b.h <= l.p : b.l >= l.p))).toBe(true); for (const z of d.zones) expect(k.slice(z.i + 2).every((b) => (z.up ? b.l > z.bot : b.h < z.top))).toBe(true) } })
  it('no mira la vela abierta ni el futuro', () => { const k = mk(450); const d = draw(k); expect(draw([...k, { ...k[449], t: 450 * 144e5, h: 1e6, l: 0, closed: false }])).toEqual(d); const old = draw(k.slice(0, 400)); expect(d.don.slice(0, 400)).toEqual(old.don); expect(d.ema.slice(0, 400)).toEqual(old.ema) })
  it('el stop del plan nunca baja mientras dura la operación', () => { let seen = 0; for (const seed of [3, 11, 21, 42]) { const k = mk(450, seed); let prev: { i: number; stop: number } | null = null; for (let n = 210; n <= 450; n++) { const p = draw(k.slice(0, n)).plan; if (p?.state === 'dentro') { if (prev?.i === p.i) { seen++; expect(p.stop).toBeGreaterThanOrEqual(prev.stop) } prev = p } else prev = null } } expect(seen).toBeGreaterThan(10) })
  it('aguanta pocas velas', () => { expect(draw(mk(10)).plan).toBeNull(); expect(draw([]).levels).toEqual([]) })
})
