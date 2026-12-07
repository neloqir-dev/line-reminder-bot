import { describe, expect, it } from 'vitest'
import { HttpLineClient, LineApiError } from '../src/lineClient.js'
import { loadConfig, makeClients } from '../src/config.js'
import { RecordingLineClient } from '../src/lineClient.js'
import { text } from '../src/messages.js'

// 本物の LINE には送らない。fetch の代わりに、渡された内容を受け取るだけの関数を使う
function fakeFetch(status = 200, body = '{}') {
  const calls: { url: string; init: { method: string; headers: Record<string, string>; body: string } }[] = []
  const fn = async (url: string, init: { method: string; headers: Record<string, string>; body: string }) => {
    calls.push({ url, init })
    return { ok: status >= 200 && status < 300, status, text: async () => body }
  }
  return { fn, calls }
}

describe('本物の LINE に送る部分（通信はしない）', () => {
  it('push は /v2/bot/message/push に、Bearer と X-Line-Retry-Key を付けて送る', async () => {
    const f = fakeFetch()
    await new HttpLineClient('test-token', f.fn).push('U1', [text('こんにちは')], 'key-1')
    const c = f.calls[0]!
    expect(c.url).toBe('https://api.line.me/v2/bot/message/push')
    expect(c.init.method).toBe('POST')
    expect(c.init.headers).toMatchObject({ Authorization: 'Bearer test-token', 'Content-Type': 'application/json', 'X-Line-Retry-Key': 'key-1' })
    expect(JSON.parse(c.init.body)).toEqual({ to: 'U1', messages: [{ type: 'text', text: 'こんにちは' }] })
  })

  it('reply は /v2/bot/message/reply に replyToken を付けて送る（送り直しの鍵は付けない）', async () => {
    const f = fakeFetch()
    await new HttpLineClient('test-token', f.fn).reply('rt', [text('はい')])
    expect(f.calls[0]!.url).toBe('https://api.line.me/v2/bot/message/reply')
    expect(f.calls[0]!.init.headers['X-Line-Retry-Key']).toBeUndefined()
    expect(JSON.parse(f.calls[0]!.init.body)).toEqual({ replyToken: 'rt', messages: [{ type: 'text', text: 'はい' }] })
  })

  it('409（同じ鍵の依頼は受け付け済み）は送れたものとして扱い、ほかの失敗は投げる', async () => {
    await expect(new HttpLineClient('t', fakeFetch(409).fn).push('U1', [text('x')], 'k')).resolves.toBeUndefined()
    await expect(new HttpLineClient('t', fakeFetch(400, 'bad').fn).push('U1', [text('x')], 'k')).rejects.toBeInstanceOf(LineApiError)
    await expect(new HttpLineClient('t', fakeFetch(500).fn).reply('rt', [text('x')])).rejects.toMatchObject({ status: 500 })
  })

  it('トークンが無ければ作らない', () => {
    expect(() => new HttpLineClient('')).toThrow()
  })
})

describe('送る先の切りかえ', () => {
  it('SEND_MODE を付けなければ、記録だけの代役になる', () => {
    expect(makeClients(loadConfig({})).line).toBeInstanceOf(RecordingLineClient)
    expect(makeClients(loadConfig({ SEND_MODE: 'yes' })).line).toBeInstanceOf(RecordingLineClient)
  })

  it('SEND_MODE=line でも、店への通知先が無ければ立ち上げない', () => {
    expect(() => makeClients(loadConfig({ SEND_MODE: 'line', LINE_CHANNEL_ACCESS_TOKEN: 't' }))).toThrow('STORE_NOTIFY_USER_ID')
  })
})
