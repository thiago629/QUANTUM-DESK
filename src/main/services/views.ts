import { WebContentsView, type BrowserWindow } from 'electron'
import { store } from '../store'
import { confine, hardenSession } from './guard'
export type Panel = 'tradingview' | 'binance' | 'xtb'
export interface Rect { x: number; y: number; width: number; height: number }
const HOSTS: Record<Panel, RegExp> = { tradingview: /(^|\.)tradingview\.com$/, binance: /(^|\.)binance\.com$/, xtb: /(^|\.)xtb\.com$/ }
/** Páginas de inicio de sesión de terceros que usan estas webs. Dominios exactos: *.google.com incluiría páginas de cualquiera. */
const LOGIN = new Set(['accounts.google.com', 'accounts.google.es', 'accounts.youtube.com', 'appleid.apple.com', 'www.facebook.com', 'x.com', 'twitter.com', 'api.twitter.com', 'api.x.com', 'www.linkedin.com', 'login.yahoo.com', 'login.microsoftonline.com', 'login.live.com'])
const quote = /(USDC|USDT|FDUSD|EUR|BTC|ETH|BNB|TRY)$/
const TF: Record<string, string> = { '1m': '1', '5m': '5', '15m': '15', '1h': '60', '4h': '240', '1d': 'D' }
/** Las tres cuentas viven en sesiones separadas y persistentes. La app no lee ni automatiza nada dentro de ellas. */
export class Views {
  private v = new Map<Panel, { view: WebContentsView; url: string }>()
  constructor(private win: BrowserWindow) {}
  url(p: Panel): string {
    const s = store.settings; const sym = s.mode === 'stocks' ? s.stockSymbol : `BINANCE:${s.symbol}`; const q = encodeURIComponent(sym)
    if (p === 'xtb') return 'https://xstation5.xtb.com/'
    if (p === 'binance') return `https://www.binance.com/es/trade/${s.symbol.replace(quote, '_$1')}?type=spot`
    return s.tvMode === 'cuenta' ? `https://www.tradingview.com/chart/?symbol=${q}&interval=${TF[s.interval]}` : `https://s.tradingview.com/widgetembed/?symbol=${q}&interval=${TF[s.interval]}&theme=dark&style=1&locale=es&hidesidetoolbar=0&allow_symbol_change=0`
  }
  private make(p: Panel): { view: WebContentsView; url: string } {
    const view = new WebContentsView({ webPreferences: { partition: `persist:${p}`, sandbox: true, contextIsolation: true, nodeIntegration: false } }); const w = view.webContents; view.setBackgroundColor('#090B10')
    hardenSession(w.session, ['fullscreen', 'clipboard-sanitized-write']); confine(w, (h) => HOSTS[p].test(h) || LOGIN.has(h), `persist:${p}`)
    const e = { view, url: '' }; this.v.set(p, e); this.win.contentView.addChildView(view); return e
  }
  /** El renderer manda los rectángulos visibles; lo que no aparece se oculta. */
  layout(rects: Partial<Record<Panel, Rect>>): void {
    for (const p of ['tradingview', 'binance', 'xtb'] as Panel[]) {
      const r = rects[p]; let e = this.v.get(p); if (!r || r.width < 40 || r.height < 40) { e?.view.setVisible(false); continue }
      e ??= this.make(p); e.view.setBounds({ x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) }); e.view.setVisible(true); this.sync(p)
    }
  }
  sync(p?: Panel): void { for (const [k, e] of this.v) { if (p && p !== k) continue; const u = this.url(k); if (u !== e.url) { e.url = u; void e.view.webContents.loadURL(u).catch(() => { /* la propia vista muestra el error */ }) } } }
  reload(): void { for (const e of this.v.values()) e.view.webContents.reload() }
  async capture(p: Panel): Promise<Buffer> { const e = this.v.get(p); if (!e) throw new Error('Abre primero ese panel en el Terminal.'); if (e.view.webContents.isLoadingMainFrame()) throw new Error('El panel aún está cargando.'); const i = await e.view.webContents.capturePage(); if (i.isEmpty()) throw new Error('El panel no está visible.'); const s = i.getSize(); return (s.width > 1400 ? i.resize({ width: 1400 }) : i).toPNG() }
  destroy(): void { for (const e of this.v.values()) e.view.webContents.close(); this.v.clear() }
}
