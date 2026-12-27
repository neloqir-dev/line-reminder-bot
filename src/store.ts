// 保存するもの（SQLite。Node の node:sqlite を使う）。
// 何を持ち、いつ消すかは README の「個人の情報」に書いている。
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import type { ReminderTarget } from './messages.js'

export interface Booking extends ReminderTarget {
  status: 'confirmed' | 'cancelled'
  /** 予約のときに「LINE で前日のお知らせを受ける」に同意したか */
  reminderConsent: boolean
  /** お客様が LINE で送る、予約とつなぐための番号（英数字6文字） */
  linkCode: string
  lineUserId: string | null
  remindedAt: string | null
  changeRequestedAt: string | null
}

export interface NewBooking {
  id: string
  customerName: string
  menuName: string
  startsAt: string
  reminderConsent: boolean
  linkCode: string
}

export interface Inquiry {
  id: number
  text: string
  customerName: string | null
  createdAt: string
  handledAt: string | null
}

const SCHEMA = `
create table if not exists bookings (
  id text primary key,
  customer_name text not null,
  menu_name text not null,
  starts_at text not null,
  status text not null default 'confirmed' check (status in ('confirmed', 'cancelled')),
  reminder_consent integer not null check (reminder_consent in (0, 1)),
  link_code text not null unique,
  line_user_id text,
  linked_at text,
  reminded_at text,
  change_requested_at text
);
create index if not exists bookings_starts_at on bookings (starts_at);
create index if not exists bookings_line_user on bookings (line_user_id);
-- 友だちかどうか（follow で入れ、unfollow で消す）
create table if not exists friends (
  line_user_id text primary key,
  followed_at text not null
);
-- 折り返しの要る質問
create table if not exists inquiries (
  id integer primary key autoincrement,
  line_user_id text,
  text text not null,
  created_at text not null,
  handled_at text
);
-- 同じ Webhook イベントを2回処理しないための記録
create table if not exists processed_events (
  webhook_event_id text primary key,
  received_at text not null
);
-- 番号のまちがい（当てずっぽうを止めるため。LINE のユーザー ID はそのまま持たず、元に戻せない形にする）
create table if not exists link_failures (
  user_hash text not null,
  failed_at text not null
);
create index if not exists link_failures_user on link_failures (user_hash);
`

/** 番号をまちがえてよい回数と、数える時間 */
const LINK_FAILURE_LIMIT = 5
const LINK_FAILURE_WINDOW_MS = 60 * 60 * 1000

/** 別の処理（お知らせ・削除）が書きこんでいる間、待つ長さ */
const BUSY_TIMEOUT_MS = 5000

const hashUser = (lineUserId: string) => createHash('sha256').update(lineUserId).digest('hex')

type Row = Record<string, unknown>

function s(row: Row, key: string): string {
  const v = row[key]
  if (typeof v !== 'string') throw new Error(`列 ${key} が文字列ではありません`)
  return v
}
function sn(row: Row, key: string): string | null {
  const v = row[key]
  return typeof v === 'string' ? v : null
}

function toBooking(row: Row): Booking {
  return {
    id: s(row, 'id'),
    customerName: s(row, 'customer_name'),
    menuName: s(row, 'menu_name'),
    startsAt: s(row, 'starts_at'),
    status: s(row, 'status') === 'cancelled' ? 'cancelled' : 'confirmed',
    reminderConsent: row.reminder_consent === 1,
    linkCode: s(row, 'link_code'),
    lineUserId: sn(row, 'line_user_id'),
    remindedAt: sn(row, 'reminded_at'),
    changeRequestedAt: sn(row, 'change_requested_at'),
  }
}

export class Store {
  private readonly db: DatabaseSync

  constructor(path = ':memory:') {
    this.db = new DatabaseSync(path, { timeout: BUSY_TIMEOUT_MS })
    this.db.exec(SCHEMA)
  }

  close(): void {
    this.db.close()
  }

  // ---- 予約（予約の仕組みから入る。ここでは見本の架空データを入れる） ----
  addBooking(b: NewBooking): void {
    this.db
      .prepare(
        'insert into bookings (id, customer_name, menu_name, starts_at, reminder_consent, link_code) values (?, ?, ?, ?, ?, ?)',
      )
      .run(b.id, b.customerName, b.menuName, new Date(b.startsAt).toISOString(), b.reminderConsent ? 1 : 0, b.linkCode.toUpperCase())
  }

  cancelBooking(id: string): void {
    this.db.prepare("update bookings set status = 'cancelled' where id = ?").run(id)
  }

  getBooking(id: string): Booking | null {
    const row = this.db.prepare('select * from bookings where id = ?').get(id) as Row | undefined
    return row ? toBooking(row) : null
  }

  findByLinkCode(code: string): Booking | null {
    const row = this.db.prepare('select * from bookings where link_code = ?').get(code.toUpperCase()) as Row | undefined
    return row ? toBooking(row) : null
  }

  latestBookingFor(lineUserId: string): Booking | null {
    const row = this.db
      .prepare('select * from bookings where line_user_id = ? order by starts_at desc limit 1')
      .get(lineUserId) as Row | undefined
    return row ? toBooking(row) : null
  }

  /** 予約と LINE をつなぐ。すでにほかの人とつながっていれば、変えずに false */
  linkBooking(id: string, lineUserId: string, now: Date): boolean {
    const r = this.db
      .prepare('update bookings set line_user_id = ?, linked_at = ? where id = ? and (line_user_id is null or line_user_id = ?)')
      .run(lineUserId, now.toISOString(), id, lineUserId)
    return Number(r.changes) === 1
  }

  /** 番号のまちがいを1回数える。時間を過ぎた分は、ここで消す */
  addLinkFailure(lineUserId: string, now: Date): void {
    this.purgeLinkFailures(now)
    this.db.prepare('insert into link_failures (user_hash, failed_at) values (?, ?)').run(hashUser(lineUserId), now.toISOString())
  }

  /** 番号のまちがいが続いていて、いまは受け付けないか */
  isLinkLocked(lineUserId: string, now: Date): boolean {
    const since = new Date(now.getTime() - LINK_FAILURE_WINDOW_MS).toISOString()
    const row = this.db
      .prepare('select count(*) as n from link_failures where user_hash = ? and failed_at >= ?')
      .get(hashUser(lineUserId), since) as Row
    return Number(row.n) >= LINK_FAILURE_LIMIT
  }

  private purgeLinkFailures(now: Date): void {
    this.db.prepare('delete from link_failures where failed_at < ?').run(new Date(now.getTime() - LINK_FAILURE_WINDOW_MS).toISOString())
  }

  /** 「お知らせ停止」：この人の予約すべての同意を取り下げる */
  withdrawConsent(lineUserId: string): number {
    return Number(this.db.prepare('update bookings set reminder_consent = 0 where line_user_id = ?').run(lineUserId).changes)
  }

  /** 前日のお知らせの対象：同意あり・LINE とつながっている・いま友だち・取り消していない・まだ送っていない */
  remindersDue(fromIso: string, toIso: string): Booking[] {
    const rows = this.db
      .prepare(
        `select b.* from bookings b
         join friends f on f.line_user_id = b.line_user_id
         where b.status = 'confirmed' and b.reminder_consent = 1 and b.reminded_at is null
           and b.starts_at >= ? and b.starts_at < ?
         order by b.starts_at`,
      )
      .all(fromIso, toIso) as Row[]
    return rows.map(toBooking)
  }

  markReminded(id: string, now: Date): void {
    this.db.prepare('update bookings set reminded_at = ? where id = ?').run(now.toISOString(), id)
  }

  /** 変更の希望を記録する。初めてなら true */
  markChangeRequested(id: string, now: Date): boolean {
    const r = this.db
      .prepare('update bookings set change_requested_at = ? where id = ? and change_requested_at is null')
      .run(now.toISOString(), id)
    return Number(r.changes) === 1
  }

  /** 店への通知に失敗したとき、希望の記録を戻す（もう一度押せば、また通知する） */
  clearChangeRequested(id: string): void {
    this.db.prepare('update bookings set change_requested_at = null where id = ?').run(id)
  }

  // ---- 友だち ----
  follow(lineUserId: string, now: Date): void {
    this.db
      .prepare('insert into friends (line_user_id, followed_at) values (?, ?) on conflict (line_user_id) do update set followed_at = excluded.followed_at')
      .run(lineUserId, now.toISOString())
  }

  /** ブロックされたら、友だちの記録と、予約・質問とのつながりを消す */
  unfollow(lineUserId: string): void {
    this.db.prepare('delete from friends where line_user_id = ?').run(lineUserId)
    this.db.prepare('update bookings set line_user_id = null, linked_at = null where line_user_id = ?').run(lineUserId)
    this.db.prepare('update inquiries set line_user_id = null where line_user_id = ?').run(lineUserId)
  }

  isFriend(lineUserId: string): boolean {
    return this.db.prepare('select 1 from friends where line_user_id = ?').get(lineUserId) !== undefined
  }

  // ---- 質問 ----
  addInquiry(lineUserId: string, question: string, now: Date): void {
    this.db
      .prepare('insert into inquiries (line_user_id, text, created_at) values (?, ?, ?)')
      .run(lineUserId, question.slice(0, 1000), now.toISOString())
  }

  inquiries(): Inquiry[] {
    const rows = this.db
      .prepare(
        `select i.id, i.text, i.created_at, i.handled_at,
           (select b.customer_name from bookings b where b.line_user_id = i.line_user_id order by b.starts_at desc limit 1) as customer_name
         from inquiries i order by i.id`,
      )
      .all() as Row[]
    return rows.map((r) => ({
      id: Number(r.id),
      text: s(r, 'text'),
      customerName: sn(r, 'customer_name'),
      createdAt: s(r, 'created_at'),
      handledAt: sn(r, 'handled_at'),
    }))
  }

  // ---- Webhook の重複 ----
  /** 初めて見るイベントなら true（記録する） */
  claimEvent(webhookEventId: string, now: Date): boolean {
    const r = this.db
      .prepare('insert into processed_events (webhook_event_id, received_at) values (?, ?) on conflict do nothing')
      .run(webhookEventId, now.toISOString())
    return Number(r.changes) === 1
  }

  // ---- 消す ----
  /**
   * 保存の期限を過ぎたものを消す。
   *  ・予約（名前・メニュー・日時・LINE のユーザー ID）… 予約の日から30日
   *  ・質問 … 受けてから30日
   *  ・Webhook の重複の記録 … 7日
   *  ・友だちの記録 … 友だちになった日（番号をつないだら、その日）から30日たち、つながった予約が無いもの
   *  ・番号のまちがいの記録 … 1時間
   */
  purge(now: Date, keepDays = 30): { bookings: number; inquiries: number; events: number; friends: number } {
    const day = 24 * 60 * 60 * 1000
    const cutoff = new Date(now.getTime() - keepDays * day).toISOString()
    const eventCutoff = new Date(now.getTime() - 7 * day).toISOString()
    this.purgeLinkFailures(now)
    const bookings = this.db.prepare('delete from bookings where starts_at < ?').run(cutoff).changes
    const inquiries = this.db.prepare('delete from inquiries where created_at < ?').run(cutoff).changes
    const events = this.db.prepare('delete from processed_events where received_at < ?').run(eventCutoff).changes
    const friends = this.db
      .prepare(
        'delete from friends where followed_at < ? and line_user_id not in (select line_user_id from bookings where line_user_id is not null)',
      )
      .run(cutoff).changes
    return { bookings: Number(bookings), inquiries: Number(inquiries), events: Number(events), friends: Number(friends) }
  }

  counts(): Record<string, number> {
    const c = (t: string) => Number((this.db.prepare(`select count(*) as n from ${t}`).get() as Row).n)
    return { bookings: c('bookings'), friends: c('friends'), inquiries: c('inquiries'), processed_events: c('processed_events') }
  }
}
