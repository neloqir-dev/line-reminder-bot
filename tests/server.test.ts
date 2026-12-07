import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { signBody } from '../src/signature.js'
import { createWebhookServer } from '../src/webhook.js'
import { setup } from './helpers.js'

const SECRET = 'test-channel-secret'
let close: (() => void) | null = null
afterEach(() => close?.())

async function start() {
  const ctx = setup()
  const server = createWebhookServer(SECRET, ctx.deps, () => {})
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  close = () => server.close()
  const { port } = server.address() as AddressInfo
  return { ...ctx, url: `http://127.0.0.1:${port}` }
}

describe('Webhook の受け口（手元の HTTP サーバー）', () => {
  it('署名つきの POST /webhook を受けて処理する。署名が違えば 401', async () => {
    const { url, line, store } = await start()
    const body = JSON.stringify({ destination: 'U0', events: [{ type: 'follow', webhookEventId: 'e1', timestamp: 0, mode: 'active', replyToken: 't', source: { type: 'user', userId: 'U1' } }] })
    const bad = await fetch(`${url}/webhook`, { method: 'POST', body, headers: { 'x-line-signature': signBody(body, 'wrong') } })
    expect(bad.status).toBe(401)
    expect(store.isFriend('U1')).toBe(false)
    const ok = await fetch(`${url}/webhook`, { method: 'POST', body, headers: { 'x-line-signature': signBody(body, SECRET) } })
    expect(ok.status).toBe(200)
    await new Promise((r) => setTimeout(r, 20))
    expect(store.isFriend('U1')).toBe(true)
    expect(line.calls).toHaveLength(1)
  })

  it('ほかの道は 404、大きすぎる本文は 413', async () => {
    const { url } = await start()
    expect((await fetch(`${url}/other`, { method: 'POST' })).status).toBe(404)
    expect((await fetch(`${url}/health`)).status).toBe(200)
    const big = 'x'.repeat(1024 * 1024 + 10)
    const res = await fetch(`${url}/webhook`, { method: 'POST', body: big }).catch(() => null)
    expect(res === null || res.status === 413).toBe(true)
  })
})
