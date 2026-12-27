import { app, protocol, session, shell, type Session, type WebContents, dialog } from 'electron'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize, sep } from 'node:path'
import { record } from '../store'

export const ORIGIN = 'qd://app'
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json' }
/** Interruptores con los que otro programa podría controlar la app o anular el cifrado de la red. */
const FORBIDDEN = ['remote-debugging-port', 'remote-debugging-pipe', 'inspect', 'inspect-brk', 'js-flags', 'no-sandbox', 'disable-web-security', 'ignore-certificate-errors', 'ignore-certificate-errors-spki-list', 'host-rules', 'host-resolver-rules', 'load-extension', 'disable-site-isolation-trials', 'ssl-key-log-file', 'log-net-log']
/** Se llama antes de que la app esté lista. */
export function hardenProcess(): void {
  const bad = app.isPackaged ? FORBIDDEN.filter((s) => app.commandLine.hasSwitch(s)) : []
  if (bad.length) { record('blocked_start', { switches: bad }); app.exit(1); process.exit(1) }
  delete process.env.SSLKEYLOGFILE; if (app.isPackaged) delete process.env.NODE_TLS_REJECT_UNAUTHORIZED
  app.enableSandbox(); protocol.registerSchemesAsPrivileged([{ scheme: 'qd', privileges: { standard: true, secure: true, supportFetchAPI: true } }])
  app.on('web-contents-created', (_, w) => { w.on('will-attach-webview', (e) => e.preventDefault()) })
}
/** Resuelve una URL de la interfaz sin salir nunca de su carpeta. */
export function safePath(root: string, url: string): string | null {
  try { const u = new URL(url); if (u.host !== 'app') return null; const f = normalize(join(root, decodeURIComponent(u.pathname))); return f.startsWith(normalize(root) + sep) && !f.includes('\0') ? f : null } catch { return null }
}
/** La interfaz se sirve por qd:// en lugar de file://, que tendría acceso a otros archivos del disco. */
export function serveUi(root: string): void {
  protocol.handle('qd', async (r) => { const f = r.method === 'GET' ? safePath(root, r.url) : null; if (!f) return new Response('', { status: 404 }); try { return new Response(new Uint8Array(await readFile(f)), { headers: { 'content-type': MIME[extname(f)] ?? 'application/octet-stream', 'x-content-type-options': 'nosniff' } }) } catch { return new Response('', { status: 404 }) } })
}
/** Sin cámara, micrófono, USB, ubicación ni descargas de programas. */
export function hardenSession(s: Session, allow: string[] = []): void {
  s.setPermissionRequestHandler((_, p, cb) => cb(allow.includes(p))); s.setPermissionCheckHandler((_, p) => allow.includes(p)); s.setDevicePermissionHandler(() => false)
  s.on('will-download', (e, item) => { if (!/\.(csv|xlsx?|pdf|png|jpe?g|txt)$/i.test(item.getFilename())) { e.preventDefault(); record('blocked_download', { file: item.getFilename() }) } })
}
let lastOpen = 0
/** Abre el navegador del sistema solo con https, sin credenciales en la URL y como mucho una vez por segundo. */
export function openOutside(url: string): void { try { const u = new URL(url); if (u.protocol !== 'https:' || u.username || u.password || Date.now() - lastOpen < 1000) return; lastOpen = Date.now(); void shell.openExternal(u.href) } catch { /* URL no válida */ } }
let asking = false
/** Una web ajena (o un anuncio dentro de ella) no abre tu navegador sin que veas antes el dominio. */
async function askOutside(url: string): Promise<void> {
  let host = ''; try { const u = new URL(url); if (u.protocol !== 'https:') return; host = u.hostname } catch { return }
  if (asking) return; asking = true
  try { const r = await dialog.showMessageBox({ type: 'question', buttons: ['Cancelar', 'Abrir'], defaultId: 0, cancelId: 0, message: '¿Abrir este enlace en tu navegador?', detail: host }); if (r.response === 1) openOutside(url) } finally { asking = false }
}
/** Encierra una vista web en los dominios permitidos, incluidas las redirecciones y las ventanas que abra. */
export function confine(w: WebContents, ok: (host: string) => boolean, partition: string): void {
  const fits = (url: string): boolean => { try { const u = new URL(url); return u.protocol === 'https:' && ok(u.hostname) } catch { return false } }
  const stop = (e: Electron.Event<{ url: string; isMainFrame: boolean }>): void => { if (e.isMainFrame && !fits(e.url)) { e.preventDefault(); let host = ''; try { host = new URL(e.url).hostname } catch { /* sin host */ } record('blocked_navigation', { host }) } }
  w.on('will-navigate', stop); w.on('will-redirect', stop)
  w.setWindowOpenHandler(({ url }) => { if (fits(url)) return { action: 'allow', overrideBrowserWindowOptions: { webPreferences: { partition, sandbox: true, contextIsolation: true, nodeIntegration: false } } }; void askOutside(url); return { action: 'deny' } })
  w.on('did-create-window', (c) => confine(c.webContents, ok, partition))
}
export const hardenDefault = (): void => hardenSession(session.defaultSession)
