// 前日のお知らせを送る定期の処理。1時間に1回ほど動かす想定（cron など）。
import { createHash } from 'node:crypto'
import type { LineClient } from './lineClient.js'
import { reminderMessage } from './messages.js'
import type { Store } from './store.js'
import { addDays, inShop } from './time.js'

export interface ReminderOptions {
  /** 送ってよい時間帯（日本時間、時） */
  sendFromHour: number
  sendUntilHour: number
}

export const DEFAULT_REMINDER_OPTIONS: ReminderOptions = { sendFromHour: 10, sendUntilHour: 19 }

/** 予約ごとに決まる送り直しの鍵（UUID の形）。同じ予約へのお知らせは、何度動かしても1回分になる */
export function retryKeyFor(bookingId: string, startsAt: string): string {
  const h = createHash('sha256').update(`reminder:${bookingId}:${startsAt}`).digest('hex')
  const variant = ((parseInt(h.slice(16, 17), 16) & 0x3) | 0x8).toString(16)
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`
}

export interface ReminderRun {
  skipped: 'outside-hours' | null
  sent: string[]
  failed: string[]
}

export async function runReminders(
  store: Store,
  line: LineClient,
  now: Date,
  options: ReminderOptions = DEFAULT_REMINDER_OPTIONS,
): Promise<ReminderRun> {
  const local = inShop(now)
  if (local.hour < options.sendFromHour || local.hour >= options.sendUntilHour) {
    return { skipped: 'outside-hours', sent: [], failed: [] }
  }
  // 明日（日本時間）の 0:00〜24:00
  const tomorrow = addDays(local.day, 1)
  const from = new Date(`${tomorrow}T00:00:00+09:00`).toISOString()
  const to = new Date(`${addDays(tomorrow, 1)}T00:00:00+09:00`).toISOString()

  const result: ReminderRun = { skipped: null, sent: [], failed: [] }
  for (const booking of store.remindersDue(from, to)) {
    if (!booking.lineUserId) continue
    try {
      await line.push(booking.lineUserId, [reminderMessage(booking)], retryKeyFor(booking.id, booking.startsAt))
      store.markReminded(booking.id, now)
      result.sent.push(booking.id)
    } catch {
      // 送れなかったものは印を付けず、次の回に同じ鍵で送り直す
      result.failed.push(booking.id)
    }
  }
  return result
}
