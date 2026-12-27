import { describe, expect, it } from 'vitest'
import { handleEvent } from '../src/bot.js'
import { REPLIES } from '../src/messages.js'
import { ev, NOW, OTHER, say, setup, USER } from './helpers.js'

async function linked() {
  const ctx = setup()
  await handleEvent(ev({ type: 'follow' }), ctx.deps)
  await handleEvent(say('sb7k2q'), ctx.deps) // 小文字・全角でも受ける
  ctx.line.calls.length = 0
  return ctx
}

const lastText = (calls: { messages: unknown[] }[]) => JSON.stringify(calls.at(-1)?.messages)

describe('友だちと、予約とのつなぎ', () => {
  it('友だちに入れると、あいさつを返し、友だちとして記録する', async () => {
    const { deps, line, store } = setup()
    await handleEvent(ev({ type: 'follow' }), deps)
    expect(store.isFriend(USER)).toBe(true)
    expect(line.calls[0]).toMatchObject({ kind: 'reply', messages: [REPLIES.greeting] })
  })

  it('同意のある予約の番号を送ると、つながる', async () => {
    const { store } = await linked()
    expect(store.getBooking('bk-001')?.lineUserId).toBe(USER)
  })

  it('全角の番号でも受ける', async () => {
    const { deps, store } = setup()
    await handleEvent(ev({ type: 'follow' }), deps)
    await handleEvent(say('ＳＢ７Ｋ２Ｑ'), deps)
    expect(store.getBooking('bk-001')?.lineUserId).toBe(USER)
  })

  it('同意のない予約は、番号を送ってもつながない', async () => {
    const { deps, line, store } = setup()
    await handleEvent(say('SB4M9X'), deps)
    expect(store.getBooking('bk-002')?.lineUserId).toBeNull()
    expect(line.calls[0]?.messages).toEqual([REPLIES.linkNoConsent])
  })

  it('知らない番号には「見つかりません」', async () => {
    const { deps, line } = setup()
    await handleEvent(say('ZZ9ZZZ'), deps)
    expect(line.calls[0]?.messages).toEqual([REPLIES.linkNotFound])
  })

  it('ブロックされたら、友だちの記録と予約とのつながりを消す', async () => {
    const { deps, store } = await linked()
    await handleEvent(ev({ type: 'unfollow', replyToken: undefined } as never), deps)
    expect(store.isFriend(USER)).toBe(false)
    expect(store.getBooking('bk-001')?.lineUserId).toBeNull()
  })

  it('「お知らせ停止」で同意を取り下げる', async () => {
    const { deps, store, line } = await linked()
    await handleEvent(say('お知らせ停止'), deps)
    expect(store.getBooking('bk-001')?.reminderConsent).toBe(false)
    expect(line.calls[0]?.messages).toEqual([REPLIES.stopped])
  })
})

describe('お知らせのボタン', () => {
  it('「変更したい」：お客様に返事をし、店に変更の希望だけを通知する', async () => {
    const { deps, line, notifier, store } = await linked()
    await handleEvent(ev({ type: 'postback', postback: { data: 'a=change&b=bk-001' } }), deps)
    expect(line.calls[0]?.messages).toEqual([REPLIES.change])
    expect(notifier.notices).toHaveLength(1)
    expect(notifier.notices[0]).toContain('【変更の希望】山田 花子 様')
    expect(notifier.notices[0]).not.toContain(USER)
    expect(store.getBooking('bk-001')?.changeRequestedAt).not.toBeNull()
  })

  it('2回押しても、店への通知は1回', async () => {
    const { deps, notifier, line } = await linked()
    await handleEvent(ev({ type: 'postback', postback: { data: 'a=change&b=bk-001' } }), deps)
    await handleEvent(ev({ type: 'postback', postback: { data: 'a=change&b=bk-001' } }), deps)
    expect(notifier.notices).toHaveLength(1)
    expect(lastText(line.calls)).toContain('受け付けています')
  })

  it('「予約どおり」：店には通知しない', async () => {
    const { deps, notifier, line } = await linked()
    await handleEvent(ev({ type: 'postback', postback: { data: 'a=keep&b=bk-001' } }), deps)
    expect(notifier.notices).toHaveLength(0)
    expect(line.calls[0]?.messages).toEqual([REPLIES.keep])
  })

  it('ほかの人の予約の番号を書き換えたボタンは、受け付けない', async () => {
    const { deps, notifier, line } = await linked()
    await handleEvent(ev({ type: 'postback', postback: { data: 'a=change&b=bk-001' }, userId: OTHER }), deps)
    await handleEvent(ev({ type: 'postback', postback: { data: 'a=change&b=bk-003' } }), deps)
    await handleEvent(ev({ type: 'postback', postback: { data: 'a=delete&b=bk-001' } }), deps)
    expect(notifier.notices).toHaveLength(0)
    expect(line.calls.every((c) => JSON.stringify(c.messages) === JSON.stringify([REPLIES.unknownBooking]))).toBe(true)
  })

  it('取り消した予約のボタンは、受け付けない', async () => {
    const { deps, notifier, store } = await linked()
    store.cancelBooking('bk-001')
    await handleEvent(ev({ type: 'postback', postback: { data: 'a=change&b=bk-001' } }), deps)
    expect(notifier.notices).toHaveLength(0)
  })
})

describe('質問', () => {
  it('よくある質問には決まった答えを返し、店には通知しない', async () => {
    const { deps, line, notifier } = setup()
    await handleEvent(say('営業時間を教えてください'), deps)
    await handleEvent(say('駐車場はありますか？'), deps)
    expect(lastText(line.calls.slice(0, 1))).toContain('10:00〜20:00')
    expect(lastText(line.calls)).toContain('駐車場')
    expect(notifier.notices).toHaveLength(0)
  })

  it('分からない質問は「折り返します」と答え、店に質問の文を通知して残す', async () => {
    const { deps, line, notifier, store } = await linked()
    await handleEvent(say('ペットを連れて行ってもいいですか'), deps)
    expect(line.calls[0]?.messages).toEqual([REPLIES.unknownQuestion])
    expect(notifier.notices[0]).toBe('【折り返しの要る質問】山田 花子 様：「ペットを連れて行ってもいいですか」')
    expect(store.inquiries()).toHaveLength(1)
  })

  it('予約とつながっていない人の質問は、名前なしで通知する', async () => {
    const { deps, notifier } = setup()
    await handleEvent(say('ペットは大丈夫？', OTHER), deps)
    expect(notifier.notices[0]).toContain('予約とつながっていないお客様')
  })

  it('文字以外（スタンプなど）には、案内を返すだけ', async () => {
    const { deps, line, notifier } = setup()
    await handleEvent(ev({ message: { type: 'sticker' } }), deps)
    expect(lastText(line.calls)).toContain('よくある質問')
    expect(notifier.notices).toHaveLength(0)
  })
})

describe('受け付けないイベント', () => {
  it('同じイベントが2回届いても、1回だけ処理する', async () => {
    const { deps, notifier } = await linked()
    const e = ev({ type: 'postback', postback: { data: 'a=change&b=bk-001' } })
    await handleEvent(e, deps)
    await handleEvent({ ...e, deliveryContext: { isRedelivery: true } }, deps)
    expect(notifier.notices).toHaveLength(1)
  })

  it('グループのトークと、待機中（standby）には応えない', async () => {
    const { deps, line } = setup()
    await handleEvent(ev({ source: { type: 'group', userId: USER } }), deps)
    await handleEvent(ev({ type: 'follow', mode: 'standby' }), deps)
    expect(line.calls).toHaveLength(0)
  })
})

describe('店への通知に失敗したとき', () => {
  it('変更の希望：お客様に失敗を伝え、もう一度押せば店に届く', async () => {
    const { deps, line, notifier } = await linked()
    const press = () => ev({ type: 'postback', postback: { data: 'a=change&b=bk-001' } })
    const broken = { ...deps, notifier: { notify: async () => { throw new Error('通信の失敗') } } }
    await expect(handleEvent(press(), broken)).rejects.toThrow()
    expect(line.calls.map((c) => c.messages)).toEqual([[REPLIES.notifyFailed]])
    await handleEvent(press(), deps)
    expect(notifier.notices).toHaveLength(1)
    expect(line.calls.at(-1)?.messages).toEqual([REPLIES.change])
  })

  it('質問：「折り返します」とは言わず、失敗を伝える。質問の文は残る', async () => {
    const { deps, line, store } = await linked()
    const broken = { ...deps, notifier: { notify: async () => { throw new Error('通信の失敗') } } }
    await expect(handleEvent(say('ペットは大丈夫？'), broken)).rejects.toThrow()
    expect(line.calls.map((c) => c.messages)).toEqual([[REPLIES.notifyFailed]])
    expect(store.inquiries()).toHaveLength(1)
  })
})

describe('文で送られた取り消し・変更の希望', () => {
  it('決まりの説明だけで終わらせず、店に通知する', async () => {
    const { deps, line, notifier } = await linked()
    await handleEvent(say('明日の予約をキャンセルしたいです'), deps)
    expect(notifier.notices).toEqual(['【折り返しの要る質問】山田 花子 様：「明日の予約をキャンセルしたいです」'])
    expect(line.calls[0]?.messages).toEqual([REPLIES.bookingChange])
  })

  it('キャンセル料をたずねただけなら、店には通知しない', async () => {
    const { deps, notifier } = await linked()
    await handleEvent(say('キャンセル料はかかりますか'), deps)
    expect(notifier.notices).toHaveLength(0)
  })
})

describe('番号の守り', () => {
  it('つなぎ終わった番号を別の人が送っても、つなぎ変わらない。本人がもう一度送るのはよい', async () => {
    const { deps, line, store } = await linked()
    await handleEvent(say('SB7K2Q', OTHER), deps)
    expect(store.getBooking('bk-001')?.lineUserId).toBe(USER)
    expect(line.calls.at(-1)?.messages).toEqual([REPLIES.linkTaken])
    await handleEvent(say('SB7K2Q'), deps)
    expect(lastText(line.calls)).toContain('つなぎました')
  })

  it('まちがいが5回続くと、正しい番号でもしばらく受け付けない。ブロックして入れ直しても同じ。1時間で戻る', async () => {
    const { deps, line, store } = setup()
    for (let i = 0; i < 5; i++) await handleEvent(say(`QQ000${i}`), deps)
    await handleEvent(ev({ type: 'unfollow' }), deps)
    await handleEvent(ev({ type: 'follow' }), deps)
    await handleEvent(say('SB7K2Q'), deps)
    expect(line.calls.at(-1)?.messages).toEqual([REPLIES.linkLocked])
    expect(store.getBooking('bk-001')?.lineUserId).toBeNull()
    // ほかの人は、止まらない
    await handleEvent(say('SB8P3D', OTHER), deps)
    expect(store.getBooking('bk-003')?.lineUserId).toBe(OTHER)
    const later = { ...deps, now: () => new Date(NOW.getTime() + 61 * 60_000) }
    await handleEvent(say('SB7K2Q'), later)
    expect(store.getBooking('bk-001')?.lineUserId).toBe(USER)
  })

  it.each(['thanks', '123456'])('「%s」は番号とまちがえず、質問として店に回す', async (word) => {
    const { deps, line, notifier } = setup()
    await handleEvent(say(word), deps)
    expect(line.calls[0]?.messages).toEqual([REPLIES.unknownQuestion])
    expect(notifier.notices).toHaveLength(1)
  })
})

describe('お知らせが届かないときは、「送ります」と言わない', () => {
  const at = async (iso: string) => {
    const { deps, line, store } = setup()
    await handleEvent(say('SB7K2Q'), { ...deps, now: () => new Date(iso) })
    return { reply: lastText(line.calls), linkedTo: store.getBooking('bk-001')?.lineUserId }
  }

  it('前日の朝なら送ると答え、前日の夜と当日は、届かないことがあると答える', async () => {
    expect((await at('2026-12-07T10:00:00+09:00')).reply).toContain('前日にお知らせを送ります')
    for (const iso of ['2026-12-07T20:00:00+09:00', '2026-12-08T09:00:00+09:00']) {
      const r = await at(iso)
      expect(r.reply, iso).toContain('届かないことがあります')
      expect(r.linkedTo, iso).toBe(USER)
    }
  })

  it('終わった予約は、つながない', async () => {
    const r = await at('2026-12-08T21:00:00+09:00')
    expect(r.reply).toContain('過ぎています')
    expect(r.linkedTo).toBeNull()
  })
})

describe('止める・ブロックする', () => {
  it('「お知らせ停止しないでください」では止めない', async () => {
    const { deps, store } = await linked()
    await handleEvent(say('お知らせ停止しないでください'), deps)
    expect(store.getBooking('bk-001')?.reminderConsent).toBe(true)
  })

  it('待機中（standby）にブロックされても、つながりを消す', async () => {
    const { deps, store } = await linked()
    await handleEvent(ev({ type: 'unfollow', mode: 'standby' }), deps)
    expect(store.isFriend(USER)).toBe(false)
    expect(store.getBooking('bk-001')?.lineUserId).toBeNull()
  })
})
