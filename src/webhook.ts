// Webhook の受け口。署名を確かめてから、すぐ 200 を返し、イベントはそのあとで処理する。
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { handleEvent, type BotDeps, type WebhookEvent } from './bot.js'
import { verifySignature } from './signature.js'

const MAX_BODY_BYTES = 1024 * 1024

export interface WebhookResult {
  status: number
  /** 200 のときだけ。返したあとで呼ぶ */
  process?: () => Promise<void>
}

function isEventList(value: unknown): value is { destination: string; events: WebhookEvent[] } {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Record<string, unknown>
  return typeof v.destination === 'string' && Array.isArray(v.events)
}

/** 署名と形を確かめる。ここで通らないものは、何も処理しない */
export function acceptWebhook(
  rawBody: Buffer,
  signature: string | undefined,
  channelSecret: string,
  deps: BotDeps,
  log: (msg: string) => void = () => {},
): WebhookResult {
  if (!verifySignature(rawBody, signature, channelSecret)) return { status: 401 }
  let parsed: unknown
  try {
    parsed = JSON.parse(rawBody.toString('utf8'))
  } catch {
    return { status: 400 }
  }
  if (!isEventList(parsed)) return { status: 400 }
  const events = parsed.events
  return {
    status: 200,
    process: async () => {
      for (const event of events) {
        try {
          await handleEvent(event, deps)
        } catch (e) {
          // お客様の文や ID は記録に残さない
          log(`イベント ${event.type} の処理に失敗: ${e instanceof Error ? e.name : 'error'}`)
        }
      }
    },
  }
}

type BodyResult = { kind: 'ok'; body: Buffer } | { kind: 'too-large' } | { kind: 'broken' }

/** 本文を読む。途中で切れても例外にせず、結果として返す（例外にすると、受け口ごと止まりうる） */
function readBody(req: IncomingMessage): Promise<BodyResult> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = []
    let size = 0
    const onData = (c: Buffer) => {
      size += c.length
      if (size > MAX_BODY_BYTES) {
        // これ以上は読まない・ためない。閉じるのは 413 を返したあと
        req.off('data', onData)
        req.pause()
        chunks.length = 0
        resolve({ kind: 'too-large' })
        return
      }
      chunks.push(c)
    }
    req.on('data', onData)
    req.on('end', () => resolve({ kind: 'ok', body: Buffer.concat(chunks) }))
    // 途中で切れた・読めなかった（すでに結果が決まっていれば、何も起きない）
    req.on('error', () => resolve({ kind: 'broken' }))
    req.on('close', () => resolve({ kind: 'broken' }))
  })
}

async function handleRequest(
  req: IncomingMessage,
  res: ServerResponse,
  channelSecret: string,
  deps: BotDeps,
  log: (msg: string) => void,
): Promise<void> {
  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'text/plain' }).end('ok')
    return
  }
  if (req.method !== 'POST' || req.url !== '/webhook') {
    res.writeHead(404).end()
    return
  }
  const read = await readBody(req)
  if (read.kind === 'broken') {
    log('本文を最後まで受け取れなかったので、その通信だけを閉じました')
    res.destroy()
    return
  }
  if (read.kind === 'too-large') {
    res.writeHead(413, { Connection: 'close' }).end(() => req.destroy())
    return
  }
  const sig = req.headers['x-line-signature']
  const result = acceptWebhook(read.body, Array.isArray(sig) ? sig[0] : sig, channelSecret, deps, log)
  res.writeHead(result.status).end()
  if (result.process) await result.process()
}

export function createWebhookServer(channelSecret: string, deps: BotDeps, log: (msg: string) => void = console.log): Server {
  return createServer((req, res) => {
    // 1つの通信での思わぬ失敗で、受け口ごと止まらないようにする
    handleRequest(req, res, channelSecret, deps, log).catch((e: unknown) => {
      log(`通信の処理に失敗: ${e instanceof Error ? e.name : 'error'}`)
      if (res.headersSent) res.destroy()
      else res.writeHead(500, { Connection: 'close' }).end()
    })
  })
}
