import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
vi.mock('electron', () => ({ app: { getPath: () => tmpdir(), isPackaged: false }, safeStorage: {}, protocol: {}, session: {}, shell: {} }))
import { BinanceSpot } from '../src/main/engine/execution'
import { limited } from '../src/main/market/rest'
import { safePath } from '../src/main/services/guard'
import { cleanEnv, onPath, sha256, verifyScript } from '../src/main/services/proc'
import { cleanSettings, redact } from '../src/main/store'
import { schemas } from '../src/shared/api'

const dir = mkdtempSync(join(tmpdir(), 'qd-sec-')); const exe = process.platform === 'win32' ? 'git.exe' : 'git'
describe('Ataques', () => {
  it('un git falso en una ruta relativa no se usa', () => { const d = join(dir, 'bin'); mkdirSync(d); writeFileSync(join(d, exe), 'x'); const sep = process.platform === 'win32' ? ';' : ':'; expect(onPath([exe], ['.', '', 'bin', d].join(sep))).toEqual([join(d, exe)]) })
  it('los procesos hijos no heredan claves', () => expect(cleanEnv({ A: '1' }, { PATH: 'p', ANTHROPIC_API_KEY: 'x', GITHUB_TOKEN: 'x', NODE_OPTIONS: 'x', PYTHONSTARTUP: 'x' })).toEqual({ PATH: 'p', A: '1' }))
  it('un script alterado o desconocido no se ejecuta', () => { const f = join(dir, 's.py'); writeFileSync(f, 'print(1)'); const h = { 'a/s.py': sha256('print(1)') }; expect(() => verifyScript(f, 'a/s.py', h)).not.toThrow(); writeFileSync(f, 'print(2)'); expect(() => verifyScript(f, 'a/s.py', h)).toThrow('modificado'); expect(() => verifyScript(f, 'toString', h)).toThrow('autorizado') })
  it.each(['qd://app/../../secrets.json', 'qd://app/%2e%2e%2f%2e%2e%2fsecrets.json', 'qd://app/..%5c..%5csecrets.json', 'qd://otro/index.html', 'qd://app/a%00.js'])('la interfaz no sale de su carpeta: %s', (u) => { const r = safePath(dir, u); expect(r === null || r.startsWith(dir)).toBe(true) })
  it('la clave no sigue redirecciones', async () => { const http = vi.fn<(u: string, o: RequestInit) => Promise<Response>>(async () => new Response('{}')); await new BinanceSpot('LIVE', { key: 'k', secret: 's' }, () => 0, http as unknown as typeof fetch).free('USDC').catch(() => 0); expect(http.mock.calls[0][1].redirect).toBe('error') })
  it('una respuesta gigante se corta', async () => { await expect(limited(new Response('x'.repeat(5000)), 1000)).rejects.toThrow('grande') })
  it('el registro tacha tokens, firmas y claves', () => { const k = 'aB3'.repeat(22); const r = redact(`bot123456789:${'A'.repeat(35)} signature=abc123&x ${k}`); expect(r).not.toContain('AAAA'); expect(r).not.toContain('abc123'); expect(r).not.toContain(k) })
  it('ajustes manipulados en disco: ni LIVE, ni riesgo fuera de límite, ni campos extra', () => { const s = cleanSettings({ venue: 'LIVE', liveUnlocked: true, symbol: '../../x', risk: { riskPct: 90 }, whaleUsd: 5000, __proto__: { a: 1 }, robots: { 1: { enabled: true, weight: 99 }, x: { enabled: true, weight: 1 } } }); expect(s).toEqual({ whaleUsd: 5000, robots: { 1: { enabled: true, weight: 5 } } }) })
  it('ajustes antiguos sin los límites nuevos se conservan', () => expect(cleanSettings({ risk: { capital: 1234 } }).risk).toMatchObject({ capital: 1234, maxPositions: 3 }))
  it('la interfaz no puede cambiar el destino ni desbloquear LIVE', () => { for (const x of [{ venue: 'LIVE' }, { liveUnlocked: true }, { liveStrategyId: 'x' }]) expect(schemas['settings:set'].safeParse(x).success).toBe(false) })
})
