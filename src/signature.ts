// Webhook の署名の確かめ。
// LINE の決まり：チャネルシークレットを鍵に、届いたままの本文（バイト列）の HMAC-SHA256 を取り、
// Base64 にしたものが x-line-signature ヘッダーと一致すること。本文を JSON にしてから戻すと一致しなくなる。
import { createHmac, timingSafeEqual } from 'node:crypto'

export function signBody(rawBody: Buffer | string, channelSecret: string): string {
  return createHmac('sha256', channelSecret).update(rawBody).digest('base64')
}

export function verifySignature(rawBody: Buffer | string, signature: string | undefined, channelSecret: string): boolean {
  if (!signature || !channelSecret) return false
  const expected = Buffer.from(signBody(rawBody, channelSecret))
  const given = Buffer.from(signature)
  // 長さが違うと timingSafeEqual は例外になるので、先に比べる
  return expected.length === given.length && timingSafeEqual(expected, given)
}
