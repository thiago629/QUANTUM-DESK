import tailwind from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; worker-src blob:; base-uri 'none'; form-action 'none'"
/** La CSP estricta va solo en producción: en desarrollo Vite inyecta scripts en línea. */
const csp = { name: 'csp', apply: 'build' as const, transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' as const }] }
/** Huella de cada script Python que la app puede ejecutar. Si cambia después de compilar, no se lanza. */
const TRADER = 'skills/day-trader-skill'
const hashes = Object.fromEntries(readdirSync(TRADER).filter((d) => d.startsWith('trader-')).flatMap((d) => readdirSync(`${TRADER}/${d}`).filter((f) => f.endsWith('.py')).map((f) => [`${d}/${f}`, createHash('sha256').update(readFileSync(`${TRADER}/${d}/${f}`)).digest('hex')])))
export default defineConfig({
  main: { define: { __SKILL_HASHES__: JSON.stringify(hashes) }, build: { externalizeDeps: { exclude: ['zod'] }, rollupOptions: { input: resolve('src/main/index.ts'), output: { format: 'cjs' } } } },
  preload: { build: { rollupOptions: { input: resolve('src/preload/index.ts'), output: { format: 'cjs', entryFileNames: 'index.cjs' } } } },
  renderer: { root: 'src/renderer', plugins: [react(), tailwind(), csp], build: { chunkSizeWarningLimit: 9000, reportCompressedSize: false, rollupOptions: { input: resolve('src/renderer/index.html') } } }
})
