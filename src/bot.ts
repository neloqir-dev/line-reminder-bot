// Webhook のイベント1つずつへの応え方。送るのは LineClient、店への通知は StoreNotifier だけ。
import { answerFaq, FAQ_MENU_TEXT, isBookingChangeRequest, isStopRequest } from './faq.js'
import type { LineClient } from './lineClient.js'
import { changeRequestNotice, linkedReply, parsePostbackData, questionNotice, REPLIES, text } from './messages.js'
import type { StoreNotifier } from './notifier.js'
import { reminderStillComing } from './reminder.js'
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

export async function handleEvent(event: WebhookEvent, deps: BotDeps): Promise<void> {
  const { store, line, notifier, now } = deps
  // 1対1のトークだけを扱う（グループ・複数人のトークでは応えない）
  if (event.source?.type !== 'user' || !event.source.userId) return
  // 店の公式アカウントが「待機」のときは応えない。ただしブロックは、つながりを消すために必ず受ける
  if (event.mode === 'standby' && event.type !== 'unfollow') return
  // 同じイベントが2回届いても、1回だけ処理する
  if (!store.claimEvent(event.webhookEventId, now())) return

  const userId = event.source.userId
  const reply = async (...messages: Parameters<LineClient['reply']>[1]) => {
    if (event.replyToken) await line.reply(event.replyToken, messages)
  }
  /** 店に通知する。失敗したら、お客様にうまくいかなかったと伝えてから、失敗として記録に残す */
  const notifyStore = async (message: string, undo?: () => void) => {
    try {
      await notifier.notify(message)
    } catch (e) {
      undo?.()
      await reply(REPLIES.notifyFailed)
      throw e
    }
  }
  /** 店の折り返しが要るもの：文を残し、店に通知する */
  const askStore = async (body: string) => {
    store.addInquiry(userId, body, now())
    await notifyStore(questionNotice(body, store.latestBookingFor(userId)?.customerName ?? null))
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
        await notifyStore(changeRequestNotice(booking), () => store.clearChangeRequested(booking.id))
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

      if (isStopRequest(body)) {
        store.withdrawConsent(userId)
        await reply(REPLIES.stopped)
        return
      }

      // 番号は英字と数字が混ざる。英字だけ・数字だけ（「thanks」など）は、当たる予約があるときだけ番号として扱う
      const locked = LINK_CODE.test(normalized) && store.isLinkLocked(userId, now())
      const booking = LINK_CODE.test(normalized) && !locked ? store.findByLinkCode(normalized) : null
      const looksLikeCode = LINK_CODE.test(normalized) && /[A-Z]/.test(normalized) && /[0-9]/.test(normalized)
      if (LINK_CODE.test(normalized) && !locked && !booking) store.addLinkFailure(userId, now())
      if (locked && looksLikeCode) {
        await reply(REPLIES.linkLocked)
        return
      }
      if (booking || looksLikeCode) {
        if (!booking || booking.status !== 'confirmed') {
          await reply(REPLIES.linkNotFound)
          return
        }
        if (booking.lineUserId && booking.lineUserId !== userId) {
          store.addLinkFailure(userId, now())
          await reply(REPLIES.linkTaken)
          return
        }
        if (new Date(booking.startsAt) <= now()) {
          await reply(REPLIES.linkPast)
          return
        }
        if (!booking.reminderConsent) {
          await reply(REPLIES.linkNoConsent)
          return
        }
        // 友だちになってから番号を送る流れなので、ここで友だちの記録も確かめる
        store.follow(userId, now())
        if (!store.linkBooking(booking.id, userId, now())) {
          await reply(REPLIES.linkTaken)
          return
        }
        await reply(linkedReply(booking, reminderStillComing(booking.startsAt, now())))
        return
      }

      // 取り消し・変更の希望は、決まりの説明だけで終わらせず、店に届ける
      if (isBookingChangeRequest(body)) {
        await askStore(body)
        await reply(REPLIES.bookingChange)
        return
      }

      const faq = answerFaq(body)
      if (faq) {
        await reply(text(faq.answer))
        return
      }

      // 分からない質問：お客様には「折り返します」、店には質問の文を通知
      await askStore(body)
      await reply(REPLIES.unknownQuestion)
      return
    }

    default:
      return
  }
}
