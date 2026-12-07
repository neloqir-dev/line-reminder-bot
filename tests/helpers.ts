import { RecordingLineClient } from '../src/lineClient.js'
import { RecordingNotifier } from '../src/notifier.js'
import { seed } from '../src/seed.js'
import { Store } from '../src/store.js'
import type { WebhookEvent } from '../src/bot.js'

export const USER = 'U' + 'a'.repeat(32)
export const OTHER = 'U' + 'b'.repeat(32)
/** 予約の前日 10:00（日本時間）。2026-12-07 は月曜 */
export const NOW = new Date('2026-12-07T10:00:00+09:00')

export function setup(now = NOW) {
  const store = new Store(':memory:')
  seed(store, now)
  const line = new RecordingLineClient()
  const notifier = new RecordingNotifier()
  return { store, line, notifier, deps: { store, line, notifier, now: () => now } }
}

let n = 0
export function ev(over: Partial<WebhookEvent> & { userId?: string } = {}): WebhookEvent {
  const { userId = USER, ...rest } = over
  n += 1
  return {
    type: 'message',
    webhookEventId: `01TEST${n}`,
    timestamp: NOW.getTime(),
    mode: 'active',
    deliveryContext: { isRedelivery: false },
    replyToken: `token-${n}`,
    source: { type: 'user', userId },
    ...rest,
  }
}

export const say = (t: string, userId = USER) => ev({ message: { type: 'text', text: t }, userId })
