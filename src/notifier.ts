// 店への通知。お客様には何も送らない。
//   RecordingNotifier … 記録するだけ（既定）
//   LineStoreNotifier … 店の人の LINE（店の公式アカウントを友だちに入れた店の人）へ、同じ送り口から送る
import { randomUUID } from 'node:crypto'
import type { LineClient } from './lineClient.js'
import { text } from './messages.js'

export interface StoreNotifier {
  notify(message: string): Promise<void>
}

export class RecordingNotifier implements StoreNotifier {
  readonly notices: string[] = []
  async notify(message: string): Promise<void> {
    this.notices.push(message)
  }
}

export class LineStoreNotifier implements StoreNotifier {
  private readonly client: LineClient
  private readonly staffUserId: string

  constructor(client: LineClient, staffUserId: string) {
    if (!staffUserId) throw new Error('STORE_NOTIFY_USER_ID がありません')
    this.client = client
    this.staffUserId = staffUserId
  }

  async notify(message: string): Promise<void> {
    await this.client.push(this.staffUserId, [text(message)], randomUUID())
  }
}
