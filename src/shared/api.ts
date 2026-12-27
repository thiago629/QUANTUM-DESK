import { z } from 'zod'
import type { BacktestResult, ChartVisionAnalysis, JournalEntry, MarketCandle, MotorView, RobotState, SkillManifest, StrategyDefinition, Ticket } from './types'

const symbol = z.string().regex(/^[A-Z0-9]{5,20}$/); const interval = z.enum(['1m', '5m', '15m', '1h', '4h', '1d']); const id = z.string().min(1).max(80); const price = z.number().positive().finite()
const pos = (max: number, min = 0): z.ZodNumber => z.number().min(min).max(max)
const panel = z.enum(['tradingview', 'binance', 'xtb']); const rect = z.object({ x: z.number().finite(), y: z.number().finite(), width: z.number().finite(), height: z.number().finite() })
const risk = z.object({ capital: pos(1e9, 10), riskPct: pos(2, 0.05), maxDailyLossPct: pos(20, 0.1), maxConsecLosses: z.number().int().min(1).max(20), cooldownMin: pos(1440), maxTradesPerDay: z.number().int().min(1).max(100), minRR: pos(10), hourFrom: z.number().int().min(0).max(23), hourTo: z.number().int().min(0).max(24), antiMartingale: z.boolean(), macroGuardMin: pos(240), maxPositions: z.number().int().min(1).max(20), maxExposurePct: pos(100, 5), maxDrawdownPct: pos(50, 1), ddSince: z.number().int().min(0) })
const png = z.string().max(20_000_000).regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/); const code = z.string().max(50000)
const none = z.undefined().or(z.null())

/** Contrato IPC único. Main valida cada entrada en tiempo de ejecución; .strict() rechaza campos de más. venue y liveUnlocked no se pueden tocar desde settings. */
export const schemas = {
  'settings:set': z.object({
    symbol, interval, mode: z.enum(['crypto', 'stocks']), stockSymbol: z.string().regex(/^[A-Z.-]{1,8}$/), layout: z.enum(['tv+binance', 'tv+xtb', 'triple', 'tv', 'binance']), split: pos(80, 20), tvMode: z.enum(['cuenta', 'widget']), risk,
    vision: z.object({ horizon: z.enum(['Day Trading', 'Swing Trading']), risk: z.enum(['Conservador', 'Equilibrado', 'Agresivo']), language: z.string().regex(/^[\p{L} ]{2,20}$/u) }),
    tokenGuard: z.object({ zeroTokens: z.boolean(), dailyLimit: z.number().int().min(0).max(500), hourlyLimit: z.number().int().min(0).max(100), ttlMin: pos(1440), model: z.enum(['haiku', 'sonnet', 'opus']) }),
    telegram: z.object({ signals: z.boolean(), orders: z.boolean(), risk: z.boolean(), consensus: z.boolean(), consensusLevel: pos(100, 50) }), whaleUsd: pos(1e8, 1000), secUserAgent: z.string().max(120).regex(/^[^\r\n]*$/), onboarded: z.boolean()
  }).partial().strict(),
  'venue:set': z.object({ venue: z.enum(['PAPER', 'TESTNET', 'LIVE']), phrase: z.string().max(40).optional() }),
  'secrets:binance': z.object({ venue: z.enum(['TESTNET', 'LIVE']), key: z.string().max(200), secret: z.string().max(200) }), 'secrets:telegram': z.object({ token: z.string().max(100), chat: z.string().max(40).regex(/^(-?\d+|@\w+)?$/, 'Chat ID no válido') }), 'telegram:test': none,
  'robot:get': z.number().int().min(1).max(11), 'robot:set': z.object({ id: z.number().int().min(0).max(11), enabled: z.boolean().optional(), weight: pos(5).optional() }), 'robot:run': z.number().int().min(0).max(11), 'robot:audit': z.number().int().min(1).max(11),
  'candles:get': z.object({ interval }), 'symbols:get': none, 'health:detect': none, 'views:layout': z.partialRecord(panel, rect), 'views:reload': none,
  'analysis:elite': none, 'vision:run': z.object({ source: z.enum(['live', 'tradingview', 'binance', 'xtb', 'image']), deep: z.boolean(), image: png.optional() }), 'vision:validate': id,
  'journal:list': none, 'journal:outcome': z.object({ id, outcome: z.enum(['PENDIENTE', 'GANADA', 'PERDIDA', 'DESCARTADA']) }), 'card:share': z.object({ png, to: z.enum(['clipboard', 'file', 'telegram']) }),
  'strategy:list': none, 'strategy:save': z.object({ id: z.string().max(80).optional(), name: z.string().min(1).max(80), description: z.string().max(500), code }), 'strategy:delete': id, 'strategy:assist': z.object({ idea: z.string().min(5).max(1500), code: code.optional() }), 'strategy:deploy': z.string().max(80), 'strategy:export': id, 'strategy:import': none,
  'backtest:run': z.object({ strategyId: id, symbol, interval, days: pos(1500, 5), capital: pos(1e9, 10), riskPct: pos(100, 0.05), feePct: pos(2), slippagePct: pos(2), splitPct: pos(90, 50) }),
  'replay:start': z.object({ from: z.number().int(), to: z.number().int() }), 'replay:ctl': z.object({ op: z.enum(['play', 'pause', 'step', 'reset', 'stop']), speed: z.number().min(1).max(20).optional() }),
  'ticket:manual': z.object({ entry: price, stop: price, target: price }), 'ticket:confirm': z.object({ id, phrase: z.string().max(10) }), 'ticket:cancel': id, 'ticket:close': z.object({ id, exit: price.optional() }), 'ticket:tag': z.object({ id, tag: z.enum(['Disciplinada', 'FOMO', 'Impaciente', 'Moví Stop']) }),
  'motor:get': z.enum(['PILOTO', 'PAPER', 'TESTNET', 'LIVE']), 'motor:scan': none, 'motor:pilot': z.boolean(),
  'kill:set': z.boolean(), 'skills:list': none, 'skills:sync': z.string().max(200), 'window:popout': z.enum(['floor', 'vision']), 'text:copy': z.string().max(2000)
} as const
export type Channel = keyof typeof schemas
export type Input<C extends Channel> = z.infer<(typeof schemas)[C]>
export interface Outputs {
  'motor:get': MotorView; 'robot:get': RobotState; 'candles:get': MarketCandle[]; 'symbols:get': string[]; 'vision:run': JournalEntry; 'journal:list': JournalEntry[]; 'strategy:list': StrategyDefinition[]; 'strategy:save': StrategyDefinition; 'strategy:assist': string; 'strategy:import': StrategyDefinition | null
  'backtest:run': BacktestResult; 'skills:list': SkillManifest[]; 'skills:sync': string; 'robot:audit': string; 'analysis:elite': string; 'ticket:confirm': Ticket; 'ticket:manual': string; 'vision:validate': string; 'kill:set': string[]
}
export type Output<C extends Channel> = C extends keyof Outputs ? Outputs[C] : void
export type { ChartVisionAnalysis }
