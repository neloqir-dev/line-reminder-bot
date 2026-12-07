import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { signBody, verifySignature } from '../src/signature.js'
import { acceptWebhook } from '../src/webhook.js'
import { setup } from './helpers.js'

const SECRET = 'test-channel-secret' // テスト用の作りものの値
const body = Buffer.from('{"destination":"U0123","events":[]}', 'utf8')

describe('Webhook の署名', () => {
  it('HMAC-SHA256 を Base64 にしたもの（LINE の説明どおり）', () => {
    const expected = createHmac('sha256', SECRET).update(body).digest('base64')
    expect(signBody(body, SECRET)).toBe(expected)
    expect(verifySignature(body, expected, SECRET)).toBe(true)
  })

  it('署名が無い・違う・鍵が違う・本文が1文字でも違うと通さない', () => {
    const sig = signBody(body, SECRET)
    expect(verifySignature(body, undefined, SECRET)).toBe(false)
    expect(verifySignature(body, '', SECRET)).toBe(false)
    expect(verifySignature(body, 'x' + sig.slice(1), SECRET)).toBe(false)
    expect(verifySignature(body, signBody(body, 'other-secret'), SECRET)).toBe(false)
    expect(verifySignature(Buffer.from('{"destination":"U0123","events":[] }'), sig, SECRET)).toBe(false)
    expect(verifySignature(body, sig, '')).toBe(false)
  })

  it('日本語の本文は、届いたバイト列のまま確かめる（JSON にして戻すと変わる）', () => {
    const raw = Buffer.from('{"destination":"U0123","events":[],"note":"\\u3042 あ"}', 'utf8')
    const sig = signBody(raw, SECRET)
    expect(verifySignature(raw, sig, SECRET)).toBe(true)
    const reserialized = Buffer.from(JSON.stringify(JSON.parse(raw.toString('utf8'))), 'utf8')
    expect(verifySignature(reserialized, sig, SECRET)).toBe(false)
  })
})

describe('Webhook の受け口', () => {
  it('署名が合わなければ 401 で、何も処理しない', async () => {
    const { deps, line, store } = setup()
    const raw = Buffer.from(JSON.stringify({ destination: 'U0', events: [{ type: 'follow', webhookEventId: 'e1', timestamp: 0, replyToken: 't', source: { type: 'user', userId: 'U1' } }] }))
    const r = acceptWebhook(raw, signBody(raw, 'wrong'), SECRET, deps)
    expect(r.status).toBe(401)
    expect(r.process).toBeUndefined()
    expect(line.calls).toHaveLength(0)
    expect(store.counts().friends).toBe(0)
  })

  it('署名が合えば 200 を返し、そのあとで処理する', async () => {
    const { deps, line, store } = setup()
    const raw = Buffer.from(JSON.stringify({ destination: 'U0', events: [{ type: 'follow', webhookEventId: 'e1', timestamp: 0, mode: 'active', replyToken: 't', source: { type: 'user', userId: 'U1' } }] }))
    const r = acceptWebhook(raw, signBody(raw, SECRET), SECRET, deps)
    expect(r.status).toBe(200)
    expect(line.calls).toHaveLength(0)
    await r.process?.()
    expect(line.calls).toHaveLength(1)
    expect(store.isFriend('U1')).toBe(true)
  })

  it('疎通確認の空のイベントには 200 を返す。JSON でないもの・形の違うものは 400', () => {
    const { deps } = setup()
    expect(acceptWebhook(body, signBody(body, SECRET), SECRET, deps).status).toBe(200)
    const broken = Buffer.from('not json')
    expect(acceptWebhook(broken, signBody(broken, SECRET), SECRET, deps).status).toBe(400)
    const wrong = Buffer.from('{"events":"x"}')
    expect(acceptWebhook(wrong, signBody(wrong, SECRET), SECRET, deps).status).toBe(400)
  })

  it('1つのイベントで失敗しても、残りは処理し、記録にお客様の文を残さない', async () => {
    const { deps, store } = setup()
    const logs: string[] = []
    const failing = { ...deps, line: { reply: async () => { throw new Error('ペットの質問 U1') }, push: async () => {} } }
    const raw = Buffer.from(JSON.stringify({ destination: 'U0', events: [
      { type: 'message', webhookEventId: 'e1', timestamp: 0, replyToken: 't', source: { type: 'user', userId: 'U1' }, message: { type: 'text', text: '営業時間' } },
      { type: 'follow', webhookEventId: 'e2', timestamp: 0, replyToken: 't2', source: { type: 'user', userId: 'U2' } },
    ] }))
    const r = acceptWebhook(raw, signBody(raw, SECRET), SECRET, failing, (m) => logs.push(m))
    await r.process?.()
    expect(store.isFriend('U2')).toBe(true)
    expect(logs.join('\n')).not.toContain('ペット')
    expect(logs.join('\n')).not.toContain('U1')
  })
})
