# Contribuir

1. `npm install` y `npm run dev`.
2. Antes de un PR: `npm run check` (tipos, lint y tests).
3. Si cambias colores: `python skills/replica-skill/replica-design/contrast.py replica/tokens.json`.

4. En Windows, `npm run build:win` falla si la ruta del proyecto es muy larga (límite de 260 caracteres de NSIS). Usa algo como `C:\Proyectos\quantum-desk`.

## Reglas
- TypeScript estricto, sin `any`. Archivos de menos de 300 líneas.
- Sin módulos nativos de C++, servidores MCP ni APIs de pago.
- Todo canal IPC nuevo se declara en `src/shared/api.ts` con su esquema Zod.
- Ningún indicador ni robot puede leer una vela futura: añade su prueba en `tests/engine.test.ts`.
- Toda vía de ejecución pasa por `evaluate()` en `src/main/engine/risk.ts`.
- Sin claves, datos personales ni marcas de terceros.
