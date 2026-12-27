# Quantum Desk
Electron 45 + electron-vite + React 19 + TS estricto + Tailwind 4. Terminal local de trading, 0 € en datos. Responde en español, breve.

## Mapa
- `src/shared`: `types.ts` contratos · `api.ts` canales IPC + Zod · `robots.ts` ficha de los 11 · `draw.ts` (robot dibujante, puro) · `indicators.ts` (autocontenido: se serializa al sandbox)
- `src/main/core.ts` orquesta · `index.ts` ventana + handlers · `store.ts` JSON + safeStorage + flight recorder
- `src/main/market`: `rest.ts` (Binance, macro, RSS) · `universe.ts` (80 pares) · `feed.ts` (bus, IMarketFeed, Live, Replay, OrderFlow)
- `src/main/engine`: `analysis` · `timemachine` · `backtest` · `risk` · `execution` · `motor` (escáner, router, arbitraje, cuentas; puro) · `robots` · `strategy` (autocontenido)
- `src/main/services`: `tokenguard` · `runtime` (Python/Git/Claude/skills) · `sandbox` · `vision` · `telegram` · `views` · `motor` (escaneo y piloto) · `guard` (Electron, qd://) · `proc` (PATH, entorno, huellas)
- `src/renderer/src`: `App.tsx` · `ui.tsx` · `components/{Floor,Vision,Editor,MotorViz,LiveChart,RobotChart}` · `departments/{Office,Terminal,Lab,Risk,Hub,Motor}`

- `app para gente/`: edición pública "Quantum Desk Community" (appId y perfil propios) y su web estática sin JS. `herramientas/publicar.mjs` sube versión, prueba, hace push con etiqueta (GitHub Actions compila el instalador en Releases) y rehace `web/` (Vercel la despliega sola); `index.html` se genera desde `plantilla.html`, no editarlo a mano.

## 9 motores
MarketFeed+OrderFlow, QuantAnalysis, TimeMachine, Backtest, RiskGuard+TiltGuard, Execution, Robots+Consenso, TokenGuard, Vision.

## Skills
- `skills/day-trader-skill`: robots en modo Acciones. Los flags comunes van DESPUÉS del subcomando; exit 1 suele ser informativo.
- `skills/replica-skill`: contrast.py, parity.py, sweep.py. No editar `skills/`: son copias (ver SOURCES.md).

## 3 cuentas
TradingView (gráficos), Binance (PAPER/TESTNET/LIVE), XTB (ticket manual, sin API). Sesiones `persist:*` aisladas; se ocultan con cualquier modal (`useOverlay`).

## Reglas
- Arranque siempre en TESTNET. LIVE = frase + diálogo nativo. Nada se envía sin "SÍ".
- Excepción: el piloto del Motor opera solo, pero únicamente en PAPER (`ExecutionEngine.auto`, destino fijo) y con contabilidad aparte (`ticket.auto`).
- Solo se ejecuta Python con huella (`__SKILL_HASHES__`, calculada al compilar). Lo sincronizado de GitHub nunca se ejecuta.
- El .exe rechaza `--remote-debugging-port`: para manejar la app por CDP usa la versión sin empaquetar.
- Riesgo, Kill Switch y Tilt Guard viven en main; `recheck` se repite justo antes de enviar.
- clientOrderId = `QD_` + 32 hex (Binance admite 36). Sin respuesta se concilia, no se reenvía.
- Decisión al cierre, ejecución en la apertura siguiente; si toca stop y objetivo, cuenta el stop.
- Windows: `path.join`, `PYTHONUTF8=1`, nunca `shell:true`, sin módulos C++.
- Sin MCP ni APIs de pago. Claude CLI solo bajo demanda vía TokenGuard.
- Archivos < 300 líneas, sin `any`.

## Comandos
`npm run dev` · `npm run check` · `npm run build:win` → `release/`. Perfil de pruebas: `QD_USER_DATA`.

## Estado
Fases 0 a 7 construidas, más el Motor (v0.2.0). Sin probar con cuentas reales: órdenes en Testnet/LIVE, Telegram, firma del .exe, builds de macOS/Linux y workflow de GitHub.

## Equipo de sub-agentes (`.claude/agents/`)
| Agente | Cuándo |
|---|---|
| electron-architect | Fases 1 y 7: Electron, vistas, empaquetado |
| microstructure-eng | Fases 2 y 3: datos, order flow, replay |
| terminal-ui-engineer | Fases 1, 3 y 5: interfaz y oficina |
| quant-researcher | Fase 5: diseñar o auditar estrategias |
| qa-backtest-validator | Al cerrar cada fase: tests y sesgos |
| risk-security-auditor | Obligatorio en fases 4, 6 y 7, y antes de operar en LIVE |
