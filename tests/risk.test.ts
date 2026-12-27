import { describe, expect, it } from 'vitest'
import { DEFAULT_RISK, plan, ticket } from './fixtures'
import { evaluate, floorStep, riskStatus, type RiskContext } from '../src/main/engine/risk'

const NOW = new Date(2026, 5, 10, 12).getTime()
const ctx = (p: Partial<RiskContext> = {}): RiskContext => ({ cfg: DEFAULT_RISK, tickets: [], killed: false, now: NOW, stale: false, macro: null, step: '0.00001', minNotional: 5, ...p })
describe('RiskGuard', () => {
  it('dimensiona sin superar el riesgo, comisiones incluidas', () => { const v = evaluate(plan(), ctx()); expect(v.pass).toBe(true); expect(v.riskUsd).toBeLessThanOrEqual(50); expect(v.riskUsd).toBeGreaterThan(45) })
  it('nunca gasta más que el capital aunque el stop esté muy cerca', () => { const v = evaluate(plan({ stop: 49990, target: 50100 }), ctx()); expect(v.notional).toBeLessThanOrEqual(5000) })
  it.each([[{ stop: NaN }, 'obligatorio'], [{ stop: 51000 }, 'por debajo'], [{ target: 50100 }, 'Ratio']])('bloquea planes malos %#', (p, m) => { const v = evaluate(plan(p), ctx()); expect(v.pass).toBe(false); expect(v.reasons.join()).toContain(m) })
  it.each([[{ killed: true }, 'Kill'], [{ stale: true }, 'congelados'], [{ now: new Date(2026, 5, 10, 3).getTime() }, 'horario'], [{ macro: { title: 'CPI', country: 'USD', impact: 'High', ts: NOW + 600e3 } }, 'macro']])('bloquea por estado %#', (p, m) => expect(evaluate(plan(), ctx(p)).reasons.join()).toContain(m))
  it('Kill Switch automático por pérdida diaria', () => expect(evaluate(plan(), ctx({ tickets: [ticket({ pnl: -151, updatedAt: NOW - 1000 })] })).reasons.join()).toContain('diaria'))
  it('Tilt Guard pausa tras dos pérdidas y libera al terminar', () => { const t = [ticket({ pnl: -10, updatedAt: NOW - 120e3 }), ticket({ pnl: -10, updatedAt: NOW - 60e3 })]; expect(riskStatus(ctx({ tickets: t })).blocks.join()).toContain('Pausa'); expect(riskStatus(ctx({ tickets: t, now: NOW + 46 * 60e3 })).blocks).toEqual([]) })
  it('una ganancia corta la racha', () => expect(riskStatus(ctx({ tickets: [ticket({ pnl: -10, updatedAt: NOW - 3e3 }), ticket({ pnl: -10, updatedAt: NOW - 2e3 }), ticket({ pnl: 5, updatedAt: NOW - 1e3 })] })).consecLosses).toBe(0))
  it('anti-martingala', () => expect(evaluate(plan(), ctx({ tickets: [ticket({ pnl: -10, riskUsd: 20, updatedAt: NOW - 1000 })] })).reasons.join()).toContain('martingala'))
  it('redondea hacia abajo sin error binario ni exponentes', () => { expect(floorStep(0.3, '0.10000000')).toBe('0.3'); expect(floorStep(0.00001239, '0.00001000')).toBe('0.00001'); expect(floorStep(1234.9, '1.00000000')).toBe('1234'); expect(floorStep(0.000001, '0.00000100')).toBe('0.000001') })
})
