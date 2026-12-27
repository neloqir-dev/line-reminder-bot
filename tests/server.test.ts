import { connect, type AddressInfo } from 'node:net'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { signBody } from '../src/signature.js'
import { createWebhookServer } from '../src/webhook.js'
import { setup } from './helpers.js'

const SECRET = 'test-channel-secret'
let close: (() => void) | null = null
afterEach(() => close?.())

async function start() {
  const ctx = setup()
  const logs: string[] = []
  const server = createWebhookServer(SECRET, ctx.deps, (m) => logs.push(m))
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  close = () => server.close()
  const { port } = server.address() as AddressInfo
  return { ...ctx, logs, port, url: `http://127.0.0.1:${port}` }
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

  it('本文の途中で通信が切れても、その通信だけを閉じ、受け口は動き続ける', async () => {
    const { url, port, logs, line } = await start()
    await new Promise<void>((resolve, reject) => {
      const s = connect(port, '127.0.0.1', () => {
        s.write('POST /webhook HTTP/1.1\r\nHost: localhost\r\nContent-Length: 100\r\n\r\nabc', () => setTimeout(() => s.destroy(), 30))
      })
      s.on('error', reject)
      s.on('close', () => resolve())
    })
    await vi.waitFor(() => expect(logs).toEqual(['本文を最後まで受け取れなかったので、その通信だけを閉じました']))
    expect(line.calls).toHaveLength(0)
    expect((await fetch(`${url}/health`)).status).toBe(200)
  })

  it('大きすぎる本文には 413 を返して閉じ、受け口は動き続ける', async () => {
    const { url, port, line } = await start()
    // 送り終わる前に上限をこえる形。返事を受け取り、通信が閉じられるまで待つ
    const answer = await new Promise<string>((resolve) => {
      let got = ''
      const s = connect(port, '127.0.0.1', () => {
        s.write(`POST /webhook HTTP/1.1\r\nHost: localhost\r\nContent-Length: ${1024 * 1024 * 2}\r\n\r\n`)
        s.write('x'.repeat(1024 * 1024 + 1))
      })
      s.on('data', (c) => (got += c.toString()))
      s.on('error', () => {})
      s.on('close', () => resolve(got))
    })
    expect(answer).toContain('413')
    expect(line.calls).toHaveLength(0)
    expect((await fetch(`${url}/health`)).status).toBe(200)
  })

  it('処理の中で思わぬ失敗があっても、受け口は動き続ける', async () => {
    const { url, logs } = await start()
    const body = JSON.stringify({ destination: 'U0', events: [null] })
    const res = await fetch(`${url}/webhook`, { method: 'POST', body, headers: { 'x-line-signature': signBody(body, SECRET) } })
    expect(res.status).toBe(200)
    await vi.waitFor(() => expect(logs).toEqual(['通信の処理に失敗: TypeError']))
    expect((await fetch(`${url}/health`)).status).toBe(200)
  })
})
