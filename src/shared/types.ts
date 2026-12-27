export type Interval = '1m' | '5m' | '15m' | '1h' | '4h' | '1d'
export const INTERVALS: Interval[] = ['1m', '5m', '15m', '1h', '4h', '1d']
export const INTERVAL_MS: Record<Interval, number> = {
  '1m': 60e3, '5m': 300e3, '15m': 900e3, '1h': 3600e3, '4h': 14400e3, '1d': 86400e3
}
export type Bias = 'ALCISTA' | 'BAJISTA' | 'NEUTRAL'
export type Regime = 'TENDENCIA_ALCISTA' | 'TENDENCIA_BAJISTA' | 'RANGO' | 'ALTA_VOLATILIDAD'
export type MarketMode = 'crypto' | 'stocks'
export type Venue = 'PAPER' | 'TESTNET' | 'LIVE'

export interface MarketCandle { t: number; o: number; h: number; l: number; c: number; v: number; closed: boolean }
export interface Ticker { symbol: string; price: number; changePct: number; high: number; low: number; quoteVolume: number; ts: number }

export interface OrderFlow {
  cvdBar: number; cvdSession: number; imbalance: number
  walls: { side: 'bid' | 'ask'; price: number; usd: number }[]
  whales: { t: number; side: 'buy' | 'sell'; price: number; usd: number }[]
}
export interface Derivatives { funding: number; nextFunding: number; oi: number; oiChg1h: number; oiChg4h: number; longShort: number; ts: number }

export interface Analysis {
  symbol: string; interval: Interval; ts: number; price: number
  ema20: number; ema50: number; ema200: number; rsi: number; macdHist: number; atr: number; adx: number
  vwap: number; bbUpper: number; bbLower: number; relVol: number
  supports: number[]; resistances: number[]; pattern: string
  regime: Regime; bias: Bias; score: number
  mtf: { interval: Interval; bias: Bias }[]
  reasons: string[]
}

export type RobotStatus = 'IDLE' | 'SCANNING' | 'SIGNAL' | 'BLOCKED' | 'CLAUDE_AI' | 'PAUSED' | 'ERROR'
export interface RobotDecision { ts: number; vote: number; text: string }
export interface RobotState {
  id: number; status: RobotStatus; enabled: boolean; telemetry: string
  vote: number | null // -1..1; null = no participa en el consenso
  confidence: number; weight: number; output: unknown; log: RobotDecision[]
}
export interface Consensus { score: number; verdict: Bias | 'BLOQUEADO POR RIESGO'; voters: number }

export interface TradePlan {
  symbol: string; interval: Interval | '5m'; side: 'buy'; setup: string
  entry: number; stop: number; target: number; target2?: number; createdAt: number; source: string
}
export interface TimeMachineResult {
  target: number; stop: number; open: number; sims: number; horizonBars: number
  history: { fired: number; target: number; stop: number; open: number }; expectancyR: number
}

export interface StrategyDefinition { id: string; name: string; description: string; code: string; updatedAt: number; version: number; imported?: boolean }
export interface Trade { entryT: number; exitT: number; entry: number; exit: number; qty: number; pnl: number; pnlPct: number; r: number; fees: number; reason: 'stop' | 'target' | 'signal' | 'end'; regime: Regime }
export interface Metrics {
  trades: number; netPct: number; net: number; winRate: number; profitFactor: number; expectancy: number
  maxDrawdownPct: number; sharpe: number; sortino: number; maxLossStreak: number; fees: number
}
export interface BacktestRequest { strategyId: string; symbol: string; interval: Interval; days: number; capital: number; riskPct: number; feePct: number; slippagePct: number; splitPct: number }
export interface BacktestResult {
  request: BacktestRequest; strategyName: string; metrics: Metrics; buyHoldPct: number
  equity: { t: number; v: number }[]; drawdown: { t: number; v: number }[]; trades: Trade[]
  walkForward: { inSample: Metrics; outSample: Metrics; overfit: boolean; note: string }
  monteCarlo: { runs: number; ddP50: number; ddP95: number; ruinPct: number; ruinAtPct: number; p5: number[]; p50: number[]; p95: number[] }
  regimes: { regime: Regime; trades: number; net: number; winRate: number }[]
  candles: number; ms: number
}

export type TicketState = 'DRAFT' | 'RISK_VALIDATED' | 'AWAITING_HUMAN_CONFIRMATION' | 'SUBMITTING' | 'OPEN' | 'CLOSED' | 'CANCELED' | 'REJECTED'
export type TradeTag = 'Disciplinada' | 'FOMO' | 'Impaciente' | 'Moví Stop'
export interface Ticket {
  id: string; clientOrderId: string; venue: Venue; market: 'binance' | 'xtb'; state: TicketState; plan: TradePlan
  qty: string; notional: number; riskUsd: number; rr: number; createdAt: number; updatedAt: number
  /** Creado por el piloto. Solo existe en PAPER y lleva su propia contabilidad. */
  auto?: boolean; fillPrice?: number; exitPrice?: number; pnl?: number; planPnl?: number; note?: string; tag?: TradeTag
  history: { ts: number; state: TicketState; note?: string }[]
}
export interface RiskConfig {
  capital: number; riskPct: number; maxDailyLossPct: number; maxConsecLosses: number; cooldownMin: number
  maxTradesPerDay: number; minRR: number; hourFrom: number; hourTo: number; antiMartingale: boolean; macroGuardMin: number
  maxPositions: number; maxExposurePct: number; maxDrawdownPct: number; /** La caída de cartera se mide desde esta fecha. */ ddSince: number
}
export interface RiskStatus {
  killed: boolean; cooldownUntil: number; dailyPnl: number; tradesToday: number; consecLosses: number
  blocks: string[]; indisciplineCost: number; drawdownPct: number; positions: number; exposure: number
}
export interface RiskVerdict { pass: boolean; reasons: string[]; qty: string; notional: number; riskUsd: number; rr: number }

export interface TokenGuardStats { zeroTokens: boolean; usedToday: number; dailyLimit: number; usedHour: number; hourlyLimit: number; cacheHits: number; tokensSaved: number; ttlMin: number }
export interface VisionProfile { horizon: 'Day Trading' | 'Swing Trading'; risk: 'Conservador' | 'Equilibrado' | 'Agresivo'; language: string }
export interface Scenario { trigger: string; probability: number; rr: number | null }
export interface ChartVisionAnalysis {
  isChart: boolean
  verdict: { bias: 'ALCISTA' | 'BAJISTA' | 'NO OPERAR'; confidence: number; risk: 'BAJO' | 'MEDIO' | 'ALTO'; why: string }
  reading: { asset: string; timeframe: string; structure: string; pattern: string; supports: number[]; resistances: number[]; invalidation: number | null }
  bull: Scenario; bear: Scenario
  plan: { trigger: string; entry: number; stop: number; tp1: number; tp2: number; rr: number } | null
}
export interface JournalEntry { id: string; ts: number; symbol: string; interval: string; source: string; image?: string; analysis: ChartVisionAnalysis; outcome: 'PENDIENTE' | 'GANADA' | 'PERDIDA' | 'DESCARTADA'; deep: boolean }

export interface SkillManifest { name: string; description: string; path: string; origin: string; files: number; linkedTo: string }
export interface Health { ws: 'conectado' | 'reconectando' | 'desconectado'; stale: boolean; lastMsgAgo: number; clockOffset: number; memoryMb: number; python: string | null; git: string | null; claude: string | null }
export interface MacroEvent { title: string; country: string; ts: number; impact: string }
export type LayoutId = 'tv+binance' | 'tv+xtb' | 'triple' | 'tv' | 'binance'

export interface Settings {
  symbol: string; interval: Interval; mode: MarketMode; stockSymbol: string; venue: Venue; liveUnlocked: boolean
  layout: LayoutId; split: number; tvMode: 'cuenta' | 'widget'; risk: RiskConfig; vision: VisionProfile
  tokenGuard: { zeroTokens: boolean; dailyLimit: number; hourlyLimit: number; ttlMin: number; model: 'haiku' | 'sonnet' | 'opus' }
  telegram: { signals: boolean; orders: boolean; risk: boolean; consensus: boolean; consensusLevel: number }
  robots: Record<string, { enabled: boolean; weight: number }>
  whaleUsd: number; secUserAgent: string; onboarded: boolean; liveStrategyId: string
}
export interface ReplayState { active: boolean; playing: boolean; speed: number; index: number; total: number; ts: number }
export interface Snapshot {
  settings: Settings; ticker: Ticker | null; flow: OrderFlow; deriv: Derivatives | null; analysis: Analysis | null
  robots: RobotState[]; consensus: Consensus; plan: TradePlan | null; tm: TimeMachineResult | null
  tickets: Ticket[]; risk: RiskStatus; guard: TokenGuardStats; health: Health; replay: ReplayState
  macro: MacroEvent | null; secrets: { binanceTestnet: boolean; binanceLive: boolean; telegram: boolean }; paperBalance: number
}

export interface ScanRow { symbol: string; price: number; changePct: number; volUsd: number; t: number; atr: number; atrPct: number; volX: number; momentum: number; flow: number; whale: number; regime: Regime; hit: string; score: number }
export interface ArbRow { route: string; grossPct: number; netPct: number; maxUsd: number }
export interface MotorModule { key: string; name: string; pct: number; text: string; signals: number }
export type MotorAccount = 'PILOTO' | Venue
export interface AccountStats { capital: number; equity: { t: number; v: number }[]; value: number; unreal: number; trades: number; wins: number; open: number; winRate: number | null; profitFactor: number | null; maxDrawdownPct: number | null; fees: number; latencyMs: number | null }
export interface MotorView {
  ts: number; ms: number; scanned: number; total: number; scanning: boolean; rows: ScanRow[]; arb: ArbRow[]; modules: MotorModule[]; history: { t: number; n: number[] }[]; best: string | null
  account: AccountStats; tickets: Ticket[]; pilot: { on: boolean; since: number; note: string; btcPct: number | null }
}
