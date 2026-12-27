import { describe, expect, it } from 'vitest'
import { handleEvent } from '../src/bot.js'
import type { LineClient } from '../src/lineClient.js'
import { reminderOptionsFor, retryKeyFor, runReminders } from '../src/reminder.js'
import { ev, NOW, OTHER, say, setup, USER } from './helpers.js'

async function friendsLinked() {
  const ctx = setup()
  await handleEvent(ev({ type: 'follow' }), ctx.deps)
  await handleEvent(say('SB7K2Q'), ctx.deps) // 明日 11:00、同意あり
  await handleEvent(ev({ type: 'follow', userId: OTHER }), ctx.deps)
  await handleEvent(say('SB2T6H', OTHER), ctx.deps) // 3日後、同意あり
  ctx.line.calls.length = 0
  return ctx
}

describe('前日のお知らせ', () => {
  it('明日の予約で、同意があり、つながっていて、友だちの人にだけ送る', async () => {
    const { store, line } = await friendsLinked()
    const r = await runReminders(store, line, NOW)
    expect(r.sent).toEqual(['bk-001'])
    expect(line.calls).toHaveLength(1)
    const call = line.calls[0]!
    expect(call).toMatchObject({ kind: 'push', to: USER })
    expect(call.messages[0]).toMatchObject({ type: 'template', template: { type: 'confirm' } })
    // 同意のない bk-002、つながっていない bk-003、明日でない bk-004 には送らない
  })

  it('同じ日に何度動かしても、1人に1回', async () => {
    const { store, line } = await friendsLinked()
    await runReminders(store, line, NOW)
    await runReminders(store, line, new Date(NOW.getTime() + 3600_000))
    expect(line.calls).toHaveLength(1)
  })

  it('ブロックした人・同意を取り下げた人・取り消した予約には送らない', async () => {
    for (const change of ['unfollow', 'stop', 'cancel'] as const) {
      const { store, line, deps } = await friendsLinked()
      if (change === 'unfollow') await handleEvent(ev({ type: 'unfollow' }), deps)
      if (change === 'stop') await handleEvent(say('お知らせ停止'), deps)
      if (change === 'cancel') store.cancelBooking('bk-001')
      line.calls.length = 0
      const r = await runReminders(store, line, NOW)
      expect(r.sent, change).toEqual([])
    }
  })

  it('夜と早朝（日本時間 19時〜翌10時）は送らない', async () => {
    const { store, line } = await friendsLinked()
    expect((await runReminders(store, line, new Date('2026-12-07T19:00:00+09:00'))).skipped).toBe('outside-hours')
    expect((await runReminders(store, line, new Date('2026-12-07T09:59:00+09:00'))).skipped).toBe('outside-hours')
    expect(line.calls).toHaveLength(0)
  })

  it('送れなかったら印を付けず、次の回に同じ鍵で送り直す', async () => {
    const { store, line } = await friendsLinked()
    const keys: string[] = []
    let fail = true
    const flaky: LineClient = {
      reply: async () => {},
      push: async (_to, _m, key) => {
        keys.push(key)
        if (fail) throw new Error('通信の失敗')
      },
    }
    expect((await runReminders(store, flaky, NOW)).failed).toEqual(['bk-001'])
    fail = false
    expect((await runReminders(store, flaky, NOW)).sent).toEqual(['bk-001'])
    expect(keys[0]).toBe(keys[1])
    expect(line.calls).toHaveLength(0)
  })

  it('記録だけの試しでは印を付けず、本物に切りかえたら送る', async () => {
    const { store, line } = await friendsLinked()
    expect((await runReminders(store, line, NOW, reminderOptionsFor('record'))).sent).toEqual(['bk-001'])
    expect((await runReminders(store, line, NOW, reminderOptionsFor('line'))).sent).toEqual(['bk-001'])
    expect((await runReminders(store, line, NOW, reminderOptionsFor('line'))).sent).toEqual([])
  })

  it('送り直しの鍵は UUID の形で、予約ごとに決まる', () => {
    const k = retryKeyFor('bk-001', '2026-12-08T02:00:00.000Z')
    expect(k).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(retryKeyFor('bk-001', '2026-12-08T02:00:00.000Z')).toBe(k)
    expect(retryKeyFor('bk-002', '2026-12-08T02:00:00.000Z')).not.toBe(k)
  })
})
