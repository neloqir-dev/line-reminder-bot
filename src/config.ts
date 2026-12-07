// 設定は環境変数から読む。鍵はコードやファイルに書かない。
import { HttpLineClient, RecordingLineClient, type LineClient } from './lineClient.js'
import { LineStoreNotifier, RecordingNotifier, type StoreNotifier } from './notifier.js'

export interface Config {
  sendMode: 'record' | 'line'
  channelSecret: string
  channelAccessToken: string
  storeNotifyUserId: string
  dbPath: string
  port: number
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    // 既定は「記録だけ」。本物に送るのは SEND_MODE=line をはっきり付けたときだけ
    sendMode: env.SEND_MODE === 'line' ? 'line' : 'record',
    channelSecret: env.LINE_CHANNEL_SECRET ?? '',
    channelAccessToken: env.LINE_CHANNEL_ACCESS_TOKEN ?? '',
    storeNotifyUserId: env.STORE_NOTIFY_USER_ID ?? '',
    dbPath: env.DB_PATH ?? 'data/bot.sqlite',
    port: Number(env.PORT ?? 8787),
  }
}

export function makeClients(config: Config): { line: LineClient; notifier: StoreNotifier } {
  if (config.sendMode === 'record') {
    return { line: new RecordingLineClient(), notifier: new RecordingNotifier() }
  }
  const line = new HttpLineClient(config.channelAccessToken)
  return { line, notifier: new LineStoreNotifier(line, config.storeNotifyUserId) }
}
