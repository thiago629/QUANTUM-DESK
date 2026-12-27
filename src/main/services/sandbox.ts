import { BrowserWindow, session } from 'electron'
import { createIndicators } from '../../shared/indicators'
import type { MarketCandle } from '../../shared/types'
import type { Signals } from '../engine/backtest'
import { runStrategy } from '../engine/strategy'

/** El código de estrategias corre en un proceso aparte, con el sandbox del sistema, sin Node, sin red y con límite de tiempo. */
export async function sandboxSignals(code: string, k: MarketCandle[], timeout = 30000): Promise<Signals> {
  const ses = session.fromPartition('qd-sandbox'); ses.webRequest.onBeforeRequest((_, cb) => cb({ cancel: true })); ses.setPermissionRequestHandler((_, __, cb) => cb(false)); ses.setPermissionCheckHandler(() => false)
  const w = new BrowserWindow({ show: false, webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, webgl: false } })
  w.webContents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp'); w.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); w.webContents.on('will-navigate', (e) => e.preventDefault())
  let timer: NodeJS.Timeout | undefined
  try {
    await w.loadURL('about:blank')
    const js = `(()=>{const __name=(f)=>f;try{return{ok:(${runStrategy.toString()})(${JSON.stringify(code)},${JSON.stringify(k)},${createIndicators.toString()})}}catch(e){return{err:String(e&&e.message||e)}}})()`
    const r = await Promise.race([w.webContents.executeJavaScript(js) as Promise<{ ok?: Signals; err?: string }>, new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new Error('La estrategia superó el tiempo máximo y se detuvo.')), timeout) })])
    if (r.err) throw new Error(`Error en la estrategia: ${r.err}`)
    if (!Array.isArray(r.ok) || r.ok.length !== k.length) throw new Error('La estrategia devolvió datos no válidos.')
    return r.ok.map((s) => (s === 'exit' ? 'exit' : s && Number.isFinite(s.stop) && Number.isFinite(s.target) ? { stop: s.stop, target: s.target } : null))
  } finally { clearTimeout(timer); if (!w.isDestroyed()) { w.webContents.forcefullyCrashRenderer(); w.destroy() } }
}
