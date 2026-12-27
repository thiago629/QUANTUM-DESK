import { app, BrowserWindow, clipboard, ClipboardItem, dialog, ipcMain, nativeImage } from 'electron'
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { schemas, type Channel, type Input, type Output } from '../shared/api'
import type { Snapshot } from '../shared/types'
import { Core } from './core'
import { spotSymbols } from './market/rest'
import { detect, listSkills, syncSkill } from './services/runtime'
import { hardenDefault, hardenProcess, openOutside, ORIGIN, serveUi } from './services/guard'
import { telegram } from './services/telegram'
import { Views } from './services/views'
import { record, store } from './store'
import { BinanceSpot } from './engine/execution'

if (process.env.QD_USER_DATA) app.setPath('userData', process.env.QD_USER_DATA)
hardenProcess(); if (process.platform === 'win32') app.setAppUserModelId(app.getName().endsWith('Community') ? 'io.github.quantumdesk.community' : 'io.github.quantumdesk.app')
let main: BrowserWindow | null = null; let views: Views | null = null; const pops = new Map<string, BrowserWindow>()
const all = (): BrowserWindow[] => [main, ...pops.values()].filter((w): w is BrowserWindow => !!w && !w.isDestroyed())
const core = new Core((s: Snapshot) => { for (const w of all()) w.webContents.send('qd:snap', s) })
const DEV = !app.isPackaged && process.env.ELECTRON_RENDERER_URL
const page = (w: BrowserWindow, view = ''): Promise<void> => (DEV ? w.loadURL(`${DEV}?view=${view}`) : w.loadURL(`${ORIGIN}/index.html?view=${view}`))
function win(view = ''): BrowserWindow {
  const w = new BrowserWindow({ width: view ? 1200 : 1560, height: view ? 760 : 940, minWidth: 1100, minHeight: 680, backgroundColor: '#090B10', title: 'Quantum Desk', ...(app.isPackaged ? {} : { icon: join(app.getAppPath(), 'build/icon.png') }), autoHideMenuBar: true, show: !process.env.QD_HIDDEN, webPreferences: { preload: join(__dirname, '../preload/index.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, devTools: !app.isPackaged } })
  w.removeMenu(); w.webContents.setWindowOpenHandler(({ url }) => { openOutside(url); return { action: 'deny' } }); w.webContents.on('will-navigate', (e) => e.preventDefault()); w.webContents.on('will-redirect', (e) => e.preventDefault()); w.webContents.on('did-finish-load', core.touch); void page(w, view); return w
}
const png = (d: string): Buffer => { const i = nativeImage.createFromDataURL(d); const z = i.getSize(); if (i.isEmpty() || z.width * z.height > 5e7) throw new Error('Imagen no válida o demasiado grande.'); return (i.getSize().width > 1600 ? i.resize({ width: 1600 }) : i).toPNG() }
const sure = async (message: string, detail: string): Promise<boolean> => (await dialog.showMessageBox(main as BrowserWindow, { type: 'warning', buttons: ['Cancelar', 'Continuar'], defaultId: 0, cancelId: 0, message, detail })).response === 1

const handlers: { [C in Channel]: (a: Input<C>) => Promise<Output<C>> | Output<C> } = {
  'settings:set': async (p) => {
    const o = store.settings; if (core.replay && (p.symbol || p.interval || p.mode)) throw new Error('Detén la repetición antes de cambiar de mercado.'); if (p.symbol && !(await spotSymbols()).includes(p.symbol)) throw new Error(`${p.symbol} no se negocia en Binance Spot.`)
    const moved = (p.symbol && p.symbol !== o.symbol) || (p.interval && p.interval !== o.interval); const mode = p.mode && p.mode !== o.mode; store.save(p); core.touch(); views?.sync(); if (moved) await core.restart(); if (mode) void core.switchMode()
  },
  'venue:set': async ({ venue, phrase }) => {
    if (venue === 'LIVE') {
      if (phrase !== 'OPERAR EN REAL') throw new Error('Escribe exactamente OPERAR EN REAL.'); const key = store.secret('liveKey'); const secret = store.secret('liveSecret'); if (!key || !secret) throw new Error('Guarda primero una clave real de solo Spot.')
      if (!(await sure('Vas a operar con dinero real', 'Las órdenes que confirmes se enviarán a tu cuenta de Binance. Puedes perder dinero. La app volverá a Testnet al reiniciarse.'))) return
      await new BinanceSpot('LIVE', { key, secret }, () => core.snapshot().health.clockOffset).validate(); store.save({ venue, liveUnlocked: true })
    } else store.save({ venue, liveUnlocked: false })
    record('venue', { venue }); core.touch()
  },
  'secrets:binance': async ({ venue, key, secret }) => { const p = venue === 'LIVE' ? 'live' : 'testnet'; if (!key) core.assertNoLive(venue); if (key || secret) await new BinanceSpot(venue, { key, secret }, () => core.snapshot().health.clockOffset).validate(); store.setSecrets({ [`${p}Key`]: key || null, [`${p}Secret`]: secret || null }); if (!key && venue === 'LIVE') store.save({ venue: 'TESTNET', liveUnlocked: false }); core.touch() },
  'secrets:telegram': ({ token, chat }) => { if (token && !/^\d+:[\w-]{30,}$/.test(token)) throw new Error('El token no tiene el formato de @BotFather.'); store.setSecrets({ telegramToken: token || null, telegramChat: chat || null }); core.touch() }, 'telegram:test': () => telegram('✅ Quantum Desk está conectado. Recibirás aquí tus alertas.'),
  'robot:get': (id) => core.robots[id - 1], 'robot:set': ({ id, ...p }) => core.setRobot(id, p), 'robot:run': (id) => core.runRobots(id), 'robot:audit': (id) => core.audit(id),
  'candles:get': ({ interval }) => core.feed.candles(interval).slice(-500), 'symbols:get': () => spotSymbols(), 'health:detect': async () => { await detect(); core.touch() }, 'views:layout': (r) => views?.layout(r), 'views:reload': () => views?.reload(), 'analysis:elite': () => core.elite(),
  'vision:run': async ({ source, deep, image }) => {
    if (deep && source !== 'live' && !(await sure('Vas a enviar una imagen a Claude (Anthropic)', 'La captura puede mostrar saldos o datos de tu cuenta. Revisa qué se ve en pantalla antes de continuar.'))) throw new Error('Envío cancelado.')
    return core.vision(source, deep, source === 'image' ? png(image ?? '') : source === 'live' ? undefined : await views?.capture(source))
  }, 'vision:validate': (id) => core.validate(id), 'journal:list': () => core.journal(), 'journal:outcome': ({ id, outcome }) => core.outcome(id, outcome),
  'card:share': async ({ png: d, to }) => { const b = png(d); if (to === 'clipboard') await clipboard.write([new ClipboardItem({ 'image/png': new Blob([new Uint8Array(b)], { type: 'image/png' }) })]); else if (to === 'telegram') await telegram('Análisis de Quantum Desk', b); else { const r = await dialog.showSaveDialog(main as BrowserWindow, { defaultPath: 'quantum-desk.png', filters: [{ name: 'PNG', extensions: ['png'] }] }); if (r.filePath) writeFileSync(r.filePath, b) } },
  'strategy:list': () => core.listStrategies(), 'strategy:save': (s) => core.saveStrategy(s), 'strategy:delete': (id) => core.deleteStrategy(id), 'strategy:assist': ({ idea, code }) => core.assist(idea, code), 'strategy:deploy': (id) => core.deploy(id),
  'strategy:export': async (id) => { const f = core.exportStrategy(id); const r = await dialog.showSaveDialog(main as BrowserWindow, { defaultPath: f.name }); if (r.filePath) writeFileSync(r.filePath, f.body) },
  'strategy:import': async () => { const r = await dialog.showOpenDialog(main as BrowserWindow, { filters: [{ name: 'Estrategia', extensions: ['qstrat', 'json'] }], properties: ['openFile'] }); if (r.filePaths[0] && statSync(r.filePaths[0]).size > 2e6) throw new Error('El archivo es demasiado grande.'); return r.filePaths[0] ? core.importStrategy(readFileSync(r.filePaths[0], 'utf8')) : null },
  'backtest:run': (q) => core.backtest(q), 'replay:start': ({ from, to }) => core.startReplay(from, to), 'replay:ctl': ({ op, speed }) => { const r = core.replay; if (!r) return; if (op === 'stop') core.endReplay(); else if (op === 'play') r.play(speed ?? r.state.speed); else r[op](); core.touch() },
  'ticket:manual': (p) => core.manual(p), 'ticket:confirm': async ({ id, phrase }) => {
    if (!/^s[ií]$/i.test(phrase.trim())) throw new Error('Escribe SÍ para confirmar.'); const t = core.exec.find(id)
    if (t.venue === 'LIVE' && t.market === 'binance' && !(await sure(`Comprar ${t.qty} ${t.plan.symbol} con dinero real`, `Entrada ${t.plan.entry}, stop ${t.plan.stop}, objetivo ${t.plan.target}. Riesgo aproximado: ${t.riskUsd.toFixed(2)}.`))) return t; return core.confirm(id)
  },
  'ticket:cancel': (id) => { core.exec.cancelDraft(id) }, 'ticket:close': ({ id, exit }) => core.close(id, exit), 'ticket:tag': ({ id, tag }) => core.exec.tag(id, tag), 'kill:set': (on) => core.kill(on), 'skills:list': () => listSkills(), 'skills:sync': (u) => syncSkill(u),
  'motor:get': (a) => core.motor.view(a), 'motor:scan': () => core.motor.scan(true), 'motor:pilot': (on) => core.motor.setPilot(on),
  'window:popout': (v) => { const o = pops.get(v); if (o && !o.isDestroyed()) return o.focus(); const w = win(v); pops.set(v, w); w.on('closed', () => pops.delete(v)) }, 'text:copy': (t) => clipboard.writeText(t)
}
if (!app.requestSingleInstanceLock()) app.quit()
app.on('second-instance', () => { main?.restore(); main?.focus() })
void app.whenReady().then(async () => {
  hardenDefault(); serveUi(join(__dirname, '../renderer'))
  ipcMain.handle('qd:call', async (e, channel: unknown, arg: unknown) => {
    // Solo responden las ventanas propias, nunca las webs de TradingView, Binance o XTB.
    if (!all().some((w) => w.webContents === e.sender) || e.senderFrame !== e.sender.mainFrame || !e.senderFrame?.url.startsWith(DEV ? DEV : `${ORIGIN}/`)) throw new Error('Origen no autorizado')
    if (typeof channel !== 'string' || !Object.hasOwn(schemas, channel)) throw new Error('Canal desconocido')
    const c = channel as Channel; const p = schemas[c].safeParse(arg); if (!p.success) return { err: `Datos no válidos: ${p.error.issues[0]?.path.join('.')} ${p.error.issues[0]?.message}` }
    try { return { ok: await (handlers[c] as (a: unknown) => unknown)(p.data) } } catch (x) { const msg = x instanceof Error ? x.message : String(x); record('ipc_error', { channel: c, msg }); return { err: msg } }
  })
  store.load(); main = win(); views = new Views(main); main.on('closed', () => { views?.destroy(); views = null; main = null; for (const w of pops.values()) w.close() })
  void detect().then(core.touch); await core.start().catch((e: unknown) => record('start_error', { msg: String(e) }))
})
app.on('window-all-closed', () => { core.stop(); app.quit() })
