// Webhook のイベント1つずつへの応え方。送るのは LineClient、店への通知は StoreNotifier だけ。
import { answerFaq, FAQ_MENU_TEXT } from './faq.js'
import type { LineClient } from './lineClient.js'
import { changeRequestNotice, linkedReply, parsePostbackData, questionNotice, REPLIES, text } from './messages.js'
import type { StoreNotifier } from './notifier.js'
import type { Store } from './store.js'

export interface BotDeps {
  store: Store
  line: LineClient
  notifier: StoreNotifier
  now: () => Date
}

/** Webhook のイベント（使う項目だけ。形は LINE の公式 OpenAPI の webhook.yml に合わせた） */
export interface WebhookEvent {
  type: string
  webhookEventId: string
  timestamp: number
  mode?: string
  deliveryContext?: { isRedelivery: boolean }
  replyToken?: string
  source?: { type: string; userId?: string }
  message?: { type: string; text?: string }
  postback?: { data: string }
}

const LINK_CODE = /^[A-Z0-9]{6}$/
const STOP_WORDS = ['お知らせ停止', 'おしらせ停止', '配信停止', 'リマインド停止']

export async function handleEvent(event: WebhookEvent, deps: BotDeps): Promise<void> {
  const { store, line, notifier, now } = deps
  // 1対1のトークだけを扱う（グループ・複数人のトークでは応えない）
  if (event.source?.type !== 'user' || !event.source.userId) return
  // 店の公式アカウントが「待機」のときは応えない
  if (event.mode === 'standby') return
  // 同じイベントが2回届いても、1回だけ処理する
  if (!store.claimEvent(event.webhookEventId, now())) return

  const userId = event.source.userId
  const reply = async (...messages: Parameters<LineClient['reply']>[1]) => {
    if (event.replyToken) await line.reply(event.replyToken, messages)
  }

  switch (event.type) {
    case 'follow':
      store.follow(userId, now())
      await reply(REPLIES.greeting)
      return

    case 'unfollow':
      store.unfollow(userId)
      return

    case 'postback': {
      const parsed = event.postback ? parsePostbackData(event.postback.data) : null
      const booking = parsed ? store.getBooking(parsed.bookingId) : null
      // ボタンの中身は書き換えられうるので、その予約がこの人のものかを必ず確かめる
      if (!parsed || !booking || booking.lineUserId !== userId || booking.status !== 'confirmed') {
        await reply(REPLIES.unknownBooking)
        return
      }
      if (parsed.choice === 'keep') {
        await reply(REPLIES.keep)
        return
      }
      if (store.markChangeRequested(booking.id, now())) {
        await notifier.notify(changeRequestNotice(booking))
        await reply(REPLIES.change)
      } else {
        await reply(REPLIES.changeAgain)
      }
      return
    }

    case 'message': {
      if (event.message?.type !== 'text' || !event.message.text) {
        await reply(text(FAQ_MENU_TEXT))
        return
      }
      const body = event.message.text.trim()
      const normalized = body.normalize('NFKC').toUpperCase().replace(/\s+/g, '')

      if (STOP_WORDS.some((w) => normalized.includes(w.normalize('NFKC').toUpperCase()))) {
        store.withdrawConsent(userId)
        await reply(REPLIES.stopped)
        return
      }

      if (LINK_CODE.test(normalized)) {
        const booking = store.findByLinkCode(normalized)
        if (!booking || booking.status !== 'confirmed') {
          await reply(REPLIES.linkNotFound)
          return
        }
        if (!booking.reminderConsent) {
          await reply(REPLIES.linkNoConsent)
          return
        }
        // 友だちになってから番号を送る流れなので、ここで友だちの記録も確かめる
        store.follow(userId, now())
        store.linkBooking(booking.id, userId, now())
        await reply(linkedReply(booking))
        return
      }

      const faq = answerFaq(body)
      if (faq) {
        await reply(text(faq.answer))
        return
      }

      // 分からない質問：お客様には「折り返します」、店には質問の文を通知
      store.addInquiry(userId, body, now())
      const customer = store.latestBookingFor(userId)
      await notifier.notify(questionNotice(body, customer?.customerName ?? null))
      await reply(REPLIES.unknownQuestion)
      return
    }

    default:
      return
  }
}
