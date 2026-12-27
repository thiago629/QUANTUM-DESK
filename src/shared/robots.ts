export interface RobotDef { id: number; key: string; name: string; skill: string; script: string; color: string; role: string; weight: number; icon: string }
const r = (id: number, key: string, name: string, script: string, color: string, icon: string, weight: number, role: string): RobotDef =>
  ({ id, key, name, skill: `trader-${key}`, script, color, icon, weight, role })
/** Mapa exacto de day-trader-skill. El peso 0 significa que informa o filtra, pero no vota dirección. */
export const ROBOTS: RobotDef[] = [
  r(1, 'scanner', 'SCANNER', 'scan.py', '#00E5FF', 'Radar', 1.5, 'Busca rupturas de rango, banderas y rebotes por sobreventa.'),
  r(2, 'news', 'NEWS-BOT', 'news.py', '#FFB020', 'Newspaper', 0, 'Sigue titulares y etiqueta el riesgo de volatilidad. No vota dirección.'),
  r(3, 'entry', 'SNIPER-ENTRY', 'entry.py', '#00FF94', 'Timer', 2, 'Vigila el setup vela a vela: WAITING, TRIGGERED o EXPIRED, siempre a cierre.'),
  r(4, 'exit', 'EXIT-ARCHITECT', 'exit.py', '#2DD4BF', 'Target', 1, 'Fija Stop Loss y Take Profit antes de entrar. Vota según la estructura de tendencia.'),
  r(5, 'timemachine', 'TIME-MACHINE', 'timemachine.py', '#A855F7', 'Orbit', 1.5, 'Simula 10.000 desenlaces con velas recientes y repasa las veces que saltó el setup.'),
  r(6, 'budget', 'BUDGET-QUANT', 'size.py', '#FACC15', 'Calculator', 0, 'Calcula el tamaño exacto según capital y pérdida máxima.'),
  r(7, 'risk', 'RISK-GUARD', 'check.py', '#FF3B5C', 'ShieldAlert', 0, 'Portero: PASS o BLOCK. Un BLOCK corta el circuito al Núcleo.'),
  r(8, 'broker', 'EXECUTOR', 'ticket.py', '#EC4899', 'Send', 0, 'Prepara el ticket. Nunca envía sin tu confirmación.'),
  r(9, 'alerts', 'ALERT-SONAR', 'alerts.py', '#8B5CF6', 'BellRing', 0.5, 'Vigila niveles y order flow, y avisa por Telegram.'),
  r(10, 'analyst', 'FUNDAMENTAL', 'facts.py', '#38BDF8', 'LineChart', 1, 'Acciones: resultados de la SEC. Cripto: funding, interés abierto y ratio long/short.'),
  r(11, 'pelosi', 'CONGRESS-INTEL', 'ptr.py', '#F97316', 'Landmark', 0, 'Declaraciones públicas de operaciones del Congreso de EE. UU. Solo acciones.')
]
