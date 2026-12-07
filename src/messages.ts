// お客様に送る文と、店への通知の文を作る（ここでは送らない）。
import { SHOP } from './shop.js'
import { formatSlot } from './time.js'
import type { ConfirmTemplateMessage, TextMessage } from './types.js'

export interface ReminderTarget {
  id: string
  customerName: string
  menuName: string
  startsAt: string
}

export type PostbackChoice = 'keep' | 'change'

export function postbackData(choice: PostbackChoice, bookingId: string): string {
  return `a=${choice}&b=${encodeURIComponent(bookingId)}`
}

export function parsePostbackData(data: string): { choice: PostbackChoice; bookingId: string } | null {
  const params = new URLSearchParams(data)
  const choice = params.get('a')
  const bookingId = params.get('b')
  if ((choice !== 'keep' && choice !== 'change') || !bookingId) return null
  return { choice, bookingId }
}

export function text(t: string): TextMessage {
  return { type: 'text', text: t }
}

/** 前日のお知らせ。ボタンは「予約どおり」と「変更したい」の2つ（確認テンプレート） */
export function reminderMessage(b: ReminderTarget): ConfirmTemplateMessage {
  const slot = formatSlot(b.startsAt)
  return {
    type: 'template',
    altText: `${SHOP.name}：明日 ${slot} のご予約のお知らせ`,
    template: {
      type: 'confirm',
      text: `${SHOP.name}です。明日 ${slot}〜「${b.menuName}」のご予約をお待ちしています。ご都合が悪いときは「変更したい」を押してください。`,
      actions: [
        { type: 'postback', label: '予約どおり', data: postbackData('keep', b.id), displayText: '予約どおり伺います' },
        { type: 'postback', label: '変更したい', data: postbackData('change', b.id), displayText: '予約を変更したいです' },
      ],
    },
  }
}

export const REPLIES = {
  keep: text('ありがとうございます。明日お待ちしています。'),
  change: text('変更のご希望を受け付けました。お店から折り返しご連絡します。日時の変更は、まだ決まっていません。'),
  changeAgain: text('変更のご希望は受け付けています。お店からのご連絡をお待ちください。'),
  unknownBooking: text('このご予約を確かめられませんでした。お手数ですが、お店にお電話ください。'),
  unknownQuestion: text('ご質問ありがとうございます。担当が確かめて、お店から折り返します。'),
  greeting: text(
    `${SHOP.name}の LINE です。ご予約のときにお渡しした「LINE 用の番号」（英数字6文字）を送ると、前日にご予約のお知らせが届きます。よくある質問にもお答えします。`,
  ),
  linkNoConsent: text('このご予約は、LINE でのお知らせを希望されていません。お知らせを受けたいときは、お店にお伝えください。'),
  linkNotFound: text('番号が見つかりませんでした。ご予約のときにお渡しした番号をお確かめください。'),
  stopped: text('前日のお知らせを止めました。また受けたいときは、お店にお伝えください。'),
} as const

export function linkedReply(b: ReminderTarget): TextMessage {
  return text(
    `ご予約（${formatSlot(b.startsAt)}〜「${b.menuName}」）と LINE をつなぎました。前日にお知らせを送ります。止めたいときは「お知らせ停止」と送ってください。`,
  )
}

/** 店への通知。お客様の LINE のユーザー ID は入れない */
export function changeRequestNotice(b: ReminderTarget): string {
  return `【変更の希望】${b.customerName} 様、${formatSlot(b.startsAt)}〜「${b.menuName}」。LINE で「変更したい」が押されました。お客様に折り返してください。`
}

export function questionNotice(question: string, customerName: string | null): string {
  const who = customerName ? `${customerName} 様` : '予約とつながっていないお客様'
  const q = question.length > 200 ? `${question.slice(0, 200)}…` : question
  return `【折り返しの要る質問】${who}：「${q}」`
}
