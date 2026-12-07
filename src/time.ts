// 日本時間（UTC+9、夏時間なし）。サーバーのタイムゾーンに左右されない。
const OFFSET_MS = 9 * 60 * 60 * 1000
const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'] as const

/** 日本時間の { 日付 YYYY-MM-DD, 時, 分 } */
export function inShop(date: Date): { day: string; hour: number; minute: number; weekday: number } {
  const s = new Date(date.getTime() + OFFSET_MS)
  return { day: s.toISOString().slice(0, 10), hour: s.getUTCHours(), minute: s.getUTCMinutes(), weekday: s.getUTCDay() }
}

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** "12/8（火）11:00" */
export function formatSlot(startsAt: string): string {
  const { day, hour, minute, weekday } = inShop(new Date(startsAt))
  const [, m, d] = day.split('-')
  return `${Number(m)}/${Number(d)}（${WEEKDAYS[weekday] ?? ''}）${hour}:${String(minute).padStart(2, '0')}`
}
