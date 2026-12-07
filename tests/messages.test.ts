import { describe, expect, it } from 'vitest'
import { answerFaq } from '../src/faq.js'
import { parsePostbackData, postbackData, reminderMessage } from '../src/messages.js'
import { formatSlot } from '../src/time.js'

const booking = { id: 'bk-001', customerName: '山田 花子', menuName: '全身の調整', startsAt: '2026-12-08T02:00:00.000Z' }

describe('送る中身の形', () => {
  it('前日のお知らせは、確認テンプレート（文と postback のボタン2つ）', () => {
    const m = reminderMessage(booking)
    expect(m.type).toBe('template')
    expect(m.altText).toContain('12/8（火）11:00')
    expect(m.template.type).toBe('confirm')
    expect(m.template.actions.map((a) => a.type)).toEqual(['postback', 'postback'])
    for (const a of m.template.actions) expect(a.data.length).toBeLessThanOrEqual(300)
    // お知らせに、お客様の名前は入れない（スマートフォンの通知に出るため）
    expect(JSON.stringify(m)).not.toContain('山田')
  })

  it('ボタンの中身を読み戻せる。知らない中身は受けない', () => {
    expect(parsePostbackData(postbackData('change', 'bk-001'))).toEqual({ choice: 'change', bookingId: 'bk-001' })
    expect(parsePostbackData('a=delete&b=bk-001')).toBeNull()
    expect(parsePostbackData('a=keep')).toBeNull()
    expect(parsePostbackData('')).toBeNull()
  })

  it('日時は日本時間で書く', () => {
    expect(formatSlot('2026-12-08T02:00:00Z')).toBe('12/8（火）11:00')
    expect(formatSlot('2026-12-07T15:30:00Z')).toBe('12/8（火）0:30')
  })
})

describe('よくある質問', () => {
  it.each([
    ['営業時間は？', 'hours'],
    ['何時までやっていますか', 'hours'],
    ['水曜は定休日ですか', 'hours'],
    ['お店の場所を教えて', 'place'],
    ['ｱｸｾｽ', 'place'],
    ['車で行っても大丈夫？', 'parking'],
    ['キャンセル料はかかりますか', 'cancel'],
    ['予約を取り消したい', 'cancel'],
  ])('「%s」→ %s', (q, id) => {
    expect(answerFaq(q)?.id).toBe(id)
  })

  it('当てはまらないものは null（店から折り返す）', () => {
    expect(answerFaq('ペットを連れて行ってもいいですか')).toBeNull()
    expect(answerFaq('   ')).toBeNull()
  })
})
