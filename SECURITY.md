# Seguridad

## Aviso legal
Quantum Desk es una herramienta informativa y educativa. No es asesoramiento financiero. La mayoría de quienes hacen trading a corto plazo pierden dinero. Un backtest o una simulación no garantizan resultados futuros. Tú decides y respondes de cada orden.

## Cómo crear una clave de Binance segura
1. Empieza en **Testnet**: https://testnet.binance.vision → *Generate HMAC_SHA256 Key*.
2. Para la cuenta real, crea en Binance → Gestión de API una clave **System generated (HMAC)**.
3. Activa solo **Enable Reading** y **Enable Spot & Margin Trading**.
4. **Nunca** actives *Enable Withdrawals* ni *Universal Transfer*: la app rechaza esas claves.
5. Restringe la clave a tu IP.
6. Pégala en Riesgo y ejecución → Claves de Binance.

## Qué protege la app
- Las claves se cifran con `safeStorage` (DPAPI en Windows). La interfaz solo sabe si existen y el registro omite campos sensibles.
- Arranca siempre en Testnet. Dinero real exige escribir `OPERAR EN REAL` y aceptar un segundo aviso del sistema.
- Kill Switch, Tilt Guard y límites se comprueban en el proceso principal al crear el ticket y otra vez justo antes de enviarlo.
- Cada orden lleva un identificador único. Si Binance no responde, la app consulta el estado y no reenvía.
- El piloto automático solo puede crear operaciones simuladas (PAPER). No hay camino en el código desde él hasta Binance.
- La interfaz se sirve por un protocolo propio (`qd://`), se ejecuta aislada, sin Node y con CSP. Todas las entradas IPC se validan con Zod.
- Las estrategias, incluidas las `.qstrat` importadas, corren en una ventana aislada sin red ni archivos y con límite de tiempo.
- Python, Git y Claude se lanzan con argumentos separados, nunca con `shell: true`, y solo desde rutas absolutas del PATH. Python y Git no heredan claves ni tokens del entorno.
- Los scripts de los robots llevan huella SHA-256: si alguien los modifica, no se ejecutan. Las skills sincronizadas de GitHub se muestran, nunca se ejecutan.
- TradingView, Binance y XTB solo pueden navegar por sus dominios y por las páginas de inicio de sesión conocidas. Sin cámara, micrófono, USB ni descarga de programas.
- El ejecutable desactiva el modo Node y el depurador de Electron, verifica su propio código y cifra las cookies de las sesiones.
- Las peticiones con clave no siguen redirecciones, y el registro tacha tokens y firmas aunque aparezcan dentro de un error.
- Los ajustes guardados se validan al arrancar: un archivo manipulado no puede subir el riesgo ni activar dinero real.

## Límites conocidos
- La app debe estar abierta para vigilar señales. En Binance, el stop y el objetivo se colocan junto con la entrada y siguen activos aunque la cierres; en modo Simulado, no.
- El Kill Switch conserva las posiciones abiertas con su stop y su objetivo. No vende por ti.
- Quien controle tu sesión de Windows puede usar la app con tus claves.
- Los instaladores no están firmados.

## Informar de un fallo
Usa *Security → Report a vulnerability* en el repositorio de GitHub. No publiques claves ni registros.
