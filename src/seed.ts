// 架空の予約（見本）。名前・番号はすべて作りもの。
import type { NewBooking, Store } from './store.js'
import { addDays, inShop } from './time.js'

export function sampleBookings(now: Date): NewBooking[] {
  const tomorrow = addDays(inShop(now).day, 1)
  const at = (day: string, hm: string) => new Date(`${day}T${hm}:00+09:00`).toISOString()
  return [
    { id: 'bk-001', customerName: '山田 花子', menuName: '全身の調整', startsAt: at(tomorrow, '11:00'), reminderConsent: true, linkCode: 'SB7K2Q' },
    { id: 'bk-002', customerName: '佐藤 一郎', menuName: '首と肩の調整', startsAt: at(tomorrow, '14:00'), reminderConsent: false, linkCode: 'SB4M9X' },
    { id: 'bk-003', customerName: '鈴木 次郎', menuName: '背中と腰の調整', startsAt: at(tomorrow, '17:30'), reminderConsent: true, linkCode: 'SB8P3D' },
    { id: 'bk-004', customerName: '田中 さくら', menuName: '骨盤と姿勢の調整', startsAt: at(addDays(tomorrow, 2), '15:30'), reminderConsent: true, linkCode: 'SB2T6H' },
  ]
}

export function seed(store: Store, now: Date): void {
  for (const b of sampleBookings(now)) store.addBooking(b)
}
