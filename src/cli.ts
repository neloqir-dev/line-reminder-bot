// 使い方
//   node dist/cli.js serve      … Webhook の受け口を立てる
//   node dist/cli.js remind     … 前日のお知らせを送る（定期の処理から呼ぶ）
//   node dist/cli.js purge      … 保存の期限を過ぎたものを消す（1日1回）
//   node dist/cli.js simulate   … 架空のお客様の流れを、記録だけで通して見せる（LINE には送らない）
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { handleEvent, type WebhookEvent } from './bot.js'
import { loadConfig, makeClients } from './config.js'
import { RecordingLineClient } from './lineClient.js'
import { RecordingNotifier } from './notifier.js'
import { reminderOptionsFor, runReminders } from './reminder.js'
import { seed } from './seed.js'
import { Store } from './store.js'
import { createWebhookServer } from './webhook.js'

function openStore(path: string): Store {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  return new Store(path)
}

async function simulate(): Promise<void> {
  const store = new Store(':memory:')
  const line = new RecordingLineClient()
  const notifier = new RecordingNotifier()
  // 前日の 10 時（日本時間）として動かす
  const now = new Date()
  const today = new Date(now.getTime() + 9 * 3600_000).toISOString().slice(0, 10)
  const at10 = new Date(`${today}T10:00:00+09:00`)
  seed(store, at10)
  const deps = { store, line, notifier, now: () => at10 }
  const user = 'U' + '0'.repeat(31) + '1'
  let n = 0
  const ev = (e: Partial<WebhookEvent>): WebhookEvent => ({
    webhookEventId: `sim-${++n}`,
    timestamp: at10.getTime(),
    mode: 'active',
    deliveryContext: { isRedelivery: false },
    replyToken: `reply-${n}`,
    source: { type: 'user', userId: user },
    type: 'message',
    ...e,
  })
  const step = async (label: string, e: WebhookEvent) => {
    console.log(`\n▶ ${label}`)
    await handleEvent(e, deps)
  }
  await step('お客様が友だちに入れる', ev({ type: 'follow' }))
  await step('予約のときに受け取った番号を送る', ev({ message: { type: 'text', text: 'SB7K2Q' } }))
  console.log('\n▶ 定期の処理（前日のお知らせ）')
  console.log(await runReminders(store, line, at10))
  await step('「変更したい」を押す', ev({ type: 'postback', postback: { data: 'a=change&b=bk-001' } }))
  await step('よくある質問', ev({ message: { type: 'text', text: '駐車場はありますか' } }))
  await step('分からない質問', ev({ message: { type: 'text', text: 'ペットを連れて行ってもいいですか' } }))

  console.log('\n=== LINE に送るはずだったもの（記録だけ。送っていません） ===')
  for (const c of line.calls) console.log(JSON.stringify(c))
  console.log('\n=== 店への通知（記録だけ） ===')
  for (const t of notifier.notices) console.log(t)
}

async function main(): Promise<void> {
  const command = process.argv[2]
  if (command === 'simulate') return simulate()

  const config = loadConfig()
  const store = openStore(config.dbPath)
  const { line, notifier } = makeClients(config)
  if (config.sendMode === 'record') console.log('SEND_MODE=record：LINE には送らず、記録だけします')

  switch (command) {
    case 'serve': {
      if (!config.channelSecret) throw new Error('LINE_CHANNEL_SECRET がありません（署名を確かめられないので立ち上げません）')
      const server = createWebhookServer(config.channelSecret, { store, line, notifier, now: () => new Date() })
      server.listen(config.port, () => console.log(`Webhook を http://localhost:${config.port}/webhook で受けます`))
      return
    }
    case 'remind': {
      const r = await runReminders(store, line, new Date(), reminderOptionsFor(config.sendMode))
      console.log(`送った ${r.sent.length} 件・失敗 ${r.failed.length} 件${r.skipped ? '（送る時間帯の外）' : ''}`)
      if (line instanceof RecordingLineClient) {
        for (const c of line.calls) console.log(JSON.stringify(c))
        console.log('記録だけなので、送った印は付けていません（本物に切りかえると、送られます）')
      }
      if (r.failed.length > 0) process.exitCode = 1
      return
    }
    case 'purge':
      console.log(store.purge(new Date()))
      return
    default:
      console.log('使い方: serve | remind | purge | simulate')
      process.exitCode = 2
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e)
  process.exitCode = 1
})
