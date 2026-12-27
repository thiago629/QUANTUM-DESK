import { contextBridge, ipcRenderer } from 'electron'
import type { Channel, Input, Output } from '../shared/api'
import type { Snapshot } from '../shared/types'
const api = {
  call: async <C extends Channel>(c: C, ...a: undefined extends Input<C> ? [] : [Input<C>]): Promise<Output<C>> => { const r = (await ipcRenderer.invoke('qd:call', c, a[0])) as { ok?: unknown; err?: string }; if (r.err) throw new Error(r.err); return r.ok as Output<C> },
  onSnap: (f: (s: Snapshot) => void): (() => void) => { const h = (_: unknown, s: Snapshot): void => f(s); ipcRenderer.on('qd:snap', h); return () => { ipcRenderer.off('qd:snap', h) } }
}
export type QdApi = typeof api
contextBridge.exposeInMainWorld('qd', api)
