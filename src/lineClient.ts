// LINE に送るのは、この1か所だけ。
//   RecordingLineClient … 送る中身を記録するだけ（テスト・手元の実行・デモ。既定）
//   HttpLineClient      … 本物の LINE Messaging API に送る（SEND_MODE=line のときだけ作る）
import type { LineMessage } from './types.js'

export interface LineClient {
  reply(replyToken: string, messages: LineMessage[]): Promise<void>
  /** retryKey は X-Line-Retry-Key（同じ鍵での送り直しは、LINE 側で1回分として扱われる） */
  push(to: string, messages: LineMessage[], retryKey: string): Promise<void>
}

export interface RecordedCall {
  kind: 'reply' | 'push'
  to: string
  messages: LineMessage[]
  retryKey?: string
}

export class RecordingLineClient implements LineClient {
  readonly calls: RecordedCall[] = []

  async reply(replyToken: string, messages: LineMessage[]): Promise<void> {
    this.calls.push({ kind: 'reply', to: replyToken, messages })
  }

  async push(to: string, messages: LineMessage[], retryKey: string): Promise<void> {
    this.calls.push({ kind: 'push', to, messages, retryKey })
  }
}

export class LineApiError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
    this.name = 'LineApiError'
  }
}

const API_BASE = 'https://api.line.me'

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{
  ok: boolean
  status: number
  text(): Promise<string>
}>

export class HttpLineClient implements LineClient {
  private readonly token: string
  private readonly fetchImpl: FetchLike

  constructor(channelAccessToken: string, fetchImpl: FetchLike = fetch) {
    if (!channelAccessToken) throw new Error('LINE_CHANNEL_ACCESS_TOKEN がありません')
    this.token = channelAccessToken
    this.fetchImpl = fetchImpl
  }

  private async post(path: string, body: unknown, extra: Record<string, string> = {}): Promise<number> {
    const res = await this.fetchImpl(`${API_BASE}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.token}`, ...extra },
      body: JSON.stringify(body),
    })
    if (res.ok) return res.status
    // 本文には送り先などが入りうるので、記録には状態コードと短い説明だけを残す
    const detail = (await res.text()).slice(0, 200)
    throw new LineApiError(res.status, `LINE API ${path} が ${res.status} を返しました: ${detail}`)
  }

  async reply(replyToken: string, messages: LineMessage[]): Promise<void> {
    await this.post('/v2/bot/message/reply', { replyToken, messages })
  }

  async push(to: string, messages: LineMessage[], retryKey: string): Promise<void> {
    try {
      await this.post('/v2/bot/message/push', { to, messages }, { 'X-Line-Retry-Key': retryKey })
    } catch (e) {
      // 409：同じ鍵の依頼はすでに受け付けられている（前の送り直しが届いていた）。送れたものとして扱う
      if (e instanceof LineApiError && e.status === 409) return
      throw e
    }
  }
}
