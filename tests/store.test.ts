import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Worker } from 'node:worker_threads'
import { describe, expect, it } from 'vitest'
import { handleEvent } from '../src/bot.js'
import { Store } from '../src/store.js'
import { ev, NOW, say, setup, USER } from './helpers.js'

const days = (n: number) => new Date(NOW.getTime() + n * 86400_000)

describe('保存の期限と消し方', () => {
  it('予約は、予約の日から30日たつと、LINE のユーザー ID ごと消える', async () => {
    const { deps, store } = setup()
    await handleEvent(ev({ type: 'follow' }), deps)
    await handleEvent(say('SB7K2Q'), deps)
    expect(store.purge(days(30)).bookings).toBe(0)
    const r = store.purge(days(32))
    expect(r.bookings).toBe(3) // 明日の3件（3日後の1件は残る）
    expect(store.getBooking('bk-001')).toBeNull()
    expect(store.getBooking('bk-004')).not.toBeNull()
  })

  it('質問は受けてから30日で消える', async () => {
    const { deps, store } = setup()
    await handleEvent(say('ペットは大丈夫？'), deps)
    expect(store.purge(days(29)).inquiries).toBe(0)
    expect(store.purge(days(31)).inquiries).toBe(1)
    expect(store.inquiries()).toHaveLength(0)
  })

  it('友だちの記録は、30日たち、つながった予約が無ければ消える', async () => {
    const { deps, store } = setup()
    await handleEvent(ev({ type: 'follow' }), deps)
    await handleEvent(say('SB7K2Q'), deps)
    expect(store.purge(days(10)).friends).toBe(0)
    store.purge(days(32)) // 予約が消える
    expect(store.isFriend(USER)).toBe(false)
  })

  it('Webhook の重複の記録は7日で消える', async () => {
    const { deps, store } = setup()
    await handleEvent(say('営業時間'), deps)
    expect(store.counts().processed_events).toBe(1)
    expect(store.purge(days(8)).events).toBe(1)
  })

  it('ブロックされると、質問の記録から LINE のユーザー ID を外す（質問の文は店の対応のため期限まで残す）', async () => {
    const { deps, store } = setup()
    await handleEvent(ev({ type: 'follow' }), deps)
    await handleEvent(say('ペットは大丈夫？'), deps)
    await handleEvent(ev({ type: 'unfollow' }), deps)
    expect(store.inquiries()).toHaveLength(1)
    expect(store.inquiries()[0]?.customerName).toBeNull()
  })
})

describe('保存先が使用中のとき', () => {
  it('別の処理が書きこみ終わるまで待ち、取りこぼさない', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'line-bot-'))
    const path = join(dir, 'bot.sqlite')
    const store = new Store(path)
    // 別のスレッドで、書きこみの鍵を 0.3 秒つかむ
    const worker = new Worker(
      `const { workerData, parentPort } = require('node:worker_threads')
       const db = new (require('node:sqlite').DatabaseSync)(workerData)
       db.exec('begin immediate')
       parentPort.postMessage('locked')
       Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 300)
       db.exec('commit')
       db.close()`,
      { eval: true, workerData: path },
    )
    const exited = new Promise((r) => worker.once('exit', r))
    try {
      await new Promise((resolve, reject) => { worker.once('message', resolve); worker.once('error', reject) })
      expect(store.claimEvent('e1', NOW)).toBe(true)
    } finally {
      await exited
      store.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
