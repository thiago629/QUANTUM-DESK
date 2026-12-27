import { record, store } from '../store'
export async function telegram(text: string, photo?: Buffer): Promise<void> {
  const token = store.secret('telegramToken'); const chat = store.secret('telegramChat'); if (!token || !chat) throw new Error('Telegram no está configurado.')
  const body = new FormData(); body.set('chat_id', chat); if (photo) { body.set('caption', text.slice(0, 1000)); body.set('photo', new Blob([new Uint8Array(photo)], { type: 'image/png' }), 'quantum-desk.png') } else body.set('text', text.slice(0, 4000))
  let r: Response; try { r = await fetch(`https://api.telegram.org/bot${token}/${photo ? 'sendPhoto' : 'sendMessage'}`, { method: 'POST', body, redirect: 'error', signal: AbortSignal.timeout(15000) }) } catch { throw new Error('No hay conexión con Telegram.') }
  if (!r.ok) throw new Error(`Telegram: ${((await r.json()) as { description?: string }).description ?? r.status}`)
}
const last = new Map<string, number>()
/** Aviso no bloqueante. Repetir la misma clave en 5 minutos se ignora. */
export function notify(kind: 'signals' | 'orders' | 'risk' | 'consensus', text: string, key = text): void {
  if (!store.settings.telegram[kind] || !store.secret('telegramToken') || Date.now() - (last.get(key) ?? 0) < 300e3) return
  last.set(key, Date.now()); telegram(text).catch((e: unknown) => record('telegram_error', { msg: String(e) }))
}
