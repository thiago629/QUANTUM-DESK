<img src="build/icon.png" alt="Logo de Quantum Desk" width="128">

# Quantum Desk

Terminal de trading de escritorio, local y de código abierto. Once robots deterministas leen el mercado, un gestor de riesgo decide si la operación cabe en tus límites y tú das la última palabra. Datos públicos y gratuitos: no necesita claves para analizar.

> Herramienta informativa, no consejo financiero. La mayoría de quienes hacen trading a corto plazo pierden dinero.

## Instalación
1. Descarga `QuantumDesk-Community-Setup-x.y.z.exe` desde *Releases*.
2. Ábrelo. El ejecutable no está firmado, así que Windows SmartScreen puede avisar: pulsa *Más información → Ejecutar de todas formas* solo si lo descargaste de este repositorio.
3. Sigue la comprobación inicial. Python 3.8+ hace falta solo para el modo Acciones; Git, para sincronizar skills; Claude Code es opcional.

## Qué incluye
| Departamento | Contenido |
|---|---|
| Oficina de Robots | 11 robots, consenso ponderado y ventana aparte para otro monitor |
| Terminal | TradingView, Binance y XTB en sesiones aisladas, análisis técnico, order flow, derivados y Quantum Vision |
| Laboratorio Quant | Editor, backtest con costes, prueba fuera de muestra, Monte Carlo, regímenes y Bar Replay |
| Riesgo y ejecución | Tickets con confirmación, límites, Tilt Guard, Kill Switch, Telegram y Diario visual |
| Hub de Skills | Skills de GitHub, TokenGuard y estado del sistema |
| Motor | Escáner de 80 pares, seis módulos de señales, router, arbitraje (solo aviso) y piloto automático simulado |

Atajos: `Ctrl+K` comandos · `Alt+1..5` departamentos · `Ctrl+Shift+S` captura y lectura · `Ctrl+Shift+K` Kill Switch.

## Conviene saber
- **XTB es manual.** Su API pública cerró: la app prepara el ticket y tú lo introduces en xStation.
- **Modo Simulado:** sigue el stop y el objetivo solo del par que tengas abierto y con la app en marcha.
- **Solo compras al contado.** Sin cortos ni apalancamiento.
- En cripto los robots usan motores en TypeScript con datos de Binance. En acciones ejecutan los scripts de `day-trader-skill`. El robot de Congress solo existe para acciones.
- La probabilidad de Time Machine sale de una simulación. Los porcentajes de Quantum Vision son una puntuación técnica, no una estadística medida.
- "Fuera de muestra" divide el histórico en dos tramos; no optimiza parámetros.
- Las plantillas de estrategia son ejemplos para aprender, no sistemas rentables.
- Google puede bloquear su inicio de sesión en ventanas integradas: usa correo y contraseña.

## Desarrollo
```
npm install
npm run dev
npm run check
npm run build:win
```

Arquitectura: el proceso principal contiene datos, motores, riesgo y ejecución; la interfaz en React solo muestra el estado y pide acciones por un único canal IPC validado con Zod.

```
src/shared    contratos, esquemas IPC, indicadores, ficha de los robots
src/main      market (Binance, replay) · engine (análisis, backtest, riesgo, ejecución, robots) · services
src/renderer  los 5 departamentos
skills        scripts de terceros incluidos (ver SOURCES.md)
tests         Vitest, sin red
```

Más: [SECURITY.md](SECURITY.md) · [CONTRIBUTING.md](CONTRIBUTING.md) · [Crear una skill](docs/crear-una-skill.md). Licencia [MIT](LICENSE). Quantum Desk no está afiliado a Binance, TradingView, XTB ni Anthropic.
