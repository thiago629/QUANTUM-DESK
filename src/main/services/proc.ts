import { createHash } from 'node:crypto'
import { lstatSync, readFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'

const WIN = process.platform === 'win32'
/** Busca un programa solo en rutas absolutas del PATH. Windows miraría antes en la carpeta actual, donde cualquiera puede dejar un git.exe falso. */
export function onPath(names: string[], path = process.env.PATH ?? ''): string[] {
  return path.split(WIN ? ';' : ':').map((d) => d.replace(/^"|"$/g, '')).filter((d) => isAbsolute(d)).flatMap((d) => names.map((x) => join(d, x))).filter((f) => { try { return !lstatSync(f).isDirectory() } catch { return false } })
}
const KEEP = /^(PATH|PATHEXT|SYSTEMROOT|SYSTEMDRIVE|WINDIR|COMSPEC|TEMP|TMP|TMPDIR|HOME|HOMEDRIVE|HOMEPATH|USERPROFILE|APPDATA|LOCALAPPDATA|PROGRAMDATA|PROGRAMFILES.*|LANG|LC_.*|TZ|HTTPS?_PROXY|NO_PROXY|SSL_CERT_(FILE|DIR))$/i
/** Entorno mínimo para los procesos hijos: no heredan claves ni tokens de otras herramientas. */
export const cleanEnv = (extra: NodeJS.ProcessEnv = {}, from: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv => ({ ...Object.fromEntries(Object.entries(from).filter(([k]) => KEEP.test(k))), ...extra })
export const sha256 = (b: Buffer | string): string => createHash('sha256').update(b).digest('hex')
/** Un script solo se ejecuta si es byte a byte el que se revisó al compilar la app. */
export function verifyScript(file: string, id: string, hashes: Record<string, string>): void {
  if (!Object.hasOwn(hashes, id)) throw new Error(`Script no autorizado: ${id}`)
  if (sha256(readFileSync(file)) !== hashes[id]) throw new Error(`${id} fue modificado y no se ejecuta. Reinstala Quantum Desk.`)
}
