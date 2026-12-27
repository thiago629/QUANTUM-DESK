import { app } from 'electron'
import { execFile, spawn } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { basename, dirname, isAbsolute, join } from 'node:path'
import type { SkillManifest } from '../../shared/types'
import { dataDir } from '../store'
import { cleanEnv, onPath, verifyScript } from './proc'
import type { ClaudeRequest } from './tokenguard'

/** Huellas de los scripts revisados. Las escribe electron.vite.config.ts al compilar. */
declare const __SKILL_HASHES__: Record<string, string>
interface Out { code: number; out: string; err: string }
/** Siempre execFile sin shell: ningún dato del usuario se interpreta como comando. */
const exec = (file: string, args: string[], o: { cwd?: string; timeout?: number; env?: NodeJS.ProcessEnv } = {}): Promise<Out> =>
  new Promise((res) => execFile(file, args, { windowsHide: true, timeout: o.timeout ?? 60000, maxBuffer: 32e6, cwd: o.cwd, env: cleanEnv(o.env), encoding: 'utf8', shell: false }, (e, out, err) => res({ code: e ? (typeof e.code === 'number' ? e.code : -1) : 0, out, err: err || (e && typeof e.code !== 'number' ? e.message : '') })))

export const runtime = { python: null as string[] | null, pythonVersion: null as string | null, git: null as string | null, gitPath: null as string | null, claude: null as string | null, claudeVersion: null as string | null }
export async function detect(): Promise<void> {
  const win = process.platform === 'win32'; const x = win ? '.exe' : ''; const py = [...onPath([`py${x}`]).map((f) => [f, '-3']), ...onPath([`python${x}`]).map((f) => [f]), ...onPath([`python3${x}`]).map((f) => [f])]
  for (const c of py) { // "python3" en Windows suele ser el alias de Microsoft Store, por eso va el último
    const r = await exec(c[0], [...c.slice(1), '-c', 'import sys;print(sys.executable);print("%d.%d.%d"%sys.version_info[:3])'], { timeout: 8000 }); const [exe, ver] = r.out.trim().split(/\r?\n/)
    const [a, b] = (ver ?? '0.0').split('.').map(Number); if (r.code === 0 && isAbsolute(exe) && (a > 3 || (a === 3 && b >= 8))) { runtime.python = [exe]; runtime.pythonVersion = ver; break }
  }
  runtime.gitPath = onPath([`git${x}`])[0] ?? null; const g = runtime.gitPath ? await exec(runtime.gitPath, ['--version'], { timeout: 8000 }) : null; runtime.git = g?.code === 0 ? g.out.trim().replace('git version ', '') : null
  // Un .cmd no se puede lanzar sin shell: se resuelve el ejecutable real al que apunta.
  const cand = [...onPath(win ? ['claude.exe'] : ['claude']), ...(win ? onPath(['claude.cmd']).map((f) => join(dirname(f), 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe')) : []), join(app.getPath('home'), '.local', 'bin', win ? 'claude.exe' : 'claude')]
  for (const f of cand.filter((x) => existsSync(x))) { const r = await exec(f, ['--version'], { timeout: 15000 }); if (r.code === 0) { runtime.claude = f; runtime.claudeVersion = r.out.trim(); break } }
}

export function runClaude(q: ClaudeRequest): Promise<string> {
  const exe = runtime.claude; if (!exe) return Promise.reject(new Error('Claude Code CLI no está instalado.'))
  // Sin herramientas (o solo Read en la carpeta de la captura), sin MCP, sin ajustes ni historial: contexto mínimo.
  const args = ['-p', '--output-format', 'json', '--model', q.model, '--tools', q.imagePath ? 'Read' : '', '--strict-mcp-config', '--setting-sources', '', '--disable-slash-commands', '--no-session-persistence', '--system-prompt', q.system]
  const prompt = q.imagePath ? `Lee la imagen ${basename(q.imagePath)} y responde.\n${q.prompt}` : q.prompt
  return new Promise((res, rej) => {
    const p = spawn(exe, args, { windowsHide: true, shell: false, cwd: q.imagePath ? dirname(q.imagePath) : dataDir('claude') }); let out = ''; let err = ''; const kill = setTimeout(() => p.kill(), 120000)
    p.stdout.on('data', (d: Buffer) => (out += d.toString())); p.stderr.on('data', (d: Buffer) => (err += d.toString())); p.on('error', rej)
    p.on('close', () => { clearTimeout(kill); try { const j = JSON.parse(out) as { result?: string; is_error?: boolean }; if (j.is_error || !j.result) rej(new Error(j.result ?? 'Claude no devolvió respuesta')); else res(j.result) } catch { rej(new Error((err || out || 'Claude no respondió').slice(0, 300))) } })
    p.stdin.end(prompt)
  })
}

const bundled = (): string => (app.isPackaged ? join(process.resourcesPath, 'skills') : join(app.getAppPath(), 'skills'))
const userSkills = (): string => dataDir('skills')
/** Solo la copia revisada que viene con la app. Lo que se sincroniza de GitHub se muestra, nunca se ejecuta. */
const traderDir = (): string => join(bundled(), 'day-trader-skill')

/** Los scripts usan el código de salida como dato (por ejemplo, "aún no hay señal"), así que un código distinto de 0 no es un fallo por sí solo. */
export async function runSkill(folder: string, script: string, args: string[], timeout = 60000): Promise<{ json: unknown; text: string; code: number }> {
  if (!runtime.python) throw new Error('No se encontró Python 3.8 o superior.')
  const file = join(traderDir(), folder, script); verifyScript(file, `${folder}/${script}`, __SKILL_HASHES__)
  const r = await exec(runtime.python[0], ['-I', '-B', '-X', 'utf8', file, ...args], { cwd: dataDir('workspace'), timeout, env: { PYTHONUTF8: '1' } })
  let json: unknown = null; try { json = JSON.parse(r.out) } catch { /* salida de texto */ }
  return { json, text: (r.out || r.err).trim().slice(0, 4000), code: r.code }
}

export function listSkills(): SkillManifest[] {
  const out: SkillManifest[] = []
  for (const [root, origin] of [[bundled(), 'incluida'], [userSkills(), 'GitHub']] as const) {
    if (!existsSync(root)) continue
    for (const pack of readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory())) {
      const dir = join(root, pack.name)
      for (const s of ['.', ...readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)]) {
        const f = join(dir, s, 'SKILL.md'); if (!existsSync(f) || statSync(f).size > 1e6) continue
        const head = readFileSync(f, 'utf8').slice(0, 4000).match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? ''; const get = (k: string): string => (head.match(new RegExp(`^${k}:[ \\t]*(?:[>|][+-]?)?[ \\t]*(.*(?:\\r?\\n[ \\t]+.*)*)`, 'm'))?.[1] ?? '').replace(/\s+/g, ' ').trim().replace(/^["']|["']$/g, '')
        const name = get('name') || s; out.push({ name, description: get('description').slice(0, 260), path: join(dir, s), origin: `${pack.name} (${origin})`, files: readdirSync(join(dir, s)).length, linkedTo: name.startsWith('trader-') ? 'Oficina de Robots' : name.startsWith('replica-') ? 'Quantum Vision y calidad' : 'Sin conectar' })
      }
    }
  }
  return out
}
/** Clona o actualiza. Solo repos públicos de GitHub; el contenido se muestra, no se ejecuta. */
export async function syncSkill(url: string): Promise<string> {
  const m = url.trim().match(/^https:\/\/github\.com\/([A-Za-z0-9][\w-]{0,38})\/([\w.-]{1,100}?)(?:\.git)?\/?$/); if (!m || m[2].startsWith('.')) throw new Error('URL no válida: usa https://github.com/usuario/repositorio')
  const git = runtime.gitPath; if (!runtime.git || !git) throw new Error('Git no está instalado.')
  const dir = join(userSkills(), `${m[1]}__${m[2]}`); const safe = ['-c', 'core.longpaths=true', '-c', 'core.hooksPath=/dev/null', '-c', 'protocol.allow=never', '-c', 'protocol.https.allow=always', '-c', 'core.symlinks=false', '-c', 'core.fsmonitor=false', '-c', 'submodule.recurse=false']; const env = { GIT_TERMINAL_PROMPT: '0' }
  const r = existsSync(join(dir, '.git')) ? await exec(git, [...safe, '-C', dir, 'pull', '--ff-only'], { env, timeout: 90000 }) : await exec(git, [...safe, 'clone', '--depth', '1', '--', `https://github.com/${m[1]}/${m[2]}.git`, dir], { env, timeout: 90000 })
  if (r.code !== 0) throw new Error(r.err.slice(-300) || 'Git falló'); return `${m[2]}: sincronizada. ${r.out.trim().slice(0, 120)}`
}
