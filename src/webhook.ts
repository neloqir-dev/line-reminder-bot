// Webhook の受け口。署名を確かめてから、すぐ 200 を返し、イベントはそのあとで処理する。
import { createServer, type IncomingMessage, type Server } from 'node:http'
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

function readBody(req: IncomingMessage): Promise<Buffer | null> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (c: Buffer) => {
      size += c.length
      if (size > MAX_BODY_BYTES) {
        resolve(null)
        req.destroy()
        return
      }
      chunks.push(c)
    })
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

export function createWebhookServer(channelSecret: string, deps: BotDeps, log: (msg: string) => void = console.log): Server {
  return createServer(async (req, res) => {
    if (req.method === 'GET' && req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'text/plain' }).end('ok')
      return
    }
    if (req.method !== 'POST' || req.url !== '/webhook') {
      res.writeHead(404).end()
      return
    }
    const body = await readBody(req)
    if (!body) {
      res.writeHead(413).end()
      return
    }
    const sig = req.headers['x-line-signature']
    const result = acceptWebhook(body, Array.isArray(sig) ? sig[0] : sig, channelSecret, deps, log)
    res.writeHead(result.status).end()
    if (result.process) await result.process()
  })
}
