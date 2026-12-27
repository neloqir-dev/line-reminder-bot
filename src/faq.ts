// よくある質問に、決まった答えを返す（AI は使わない）。
// 当てはまらないものは null を返し、呼んだ側が「お店から折り返します」にする。
import { SHOP } from './shop.js'

export interface FaqEntry {
  id: string
  /** normalize したあとの文に当てはまるか。広く取りすぎると、店に届くはずの質問に見当ちがいの答えを返す */
  matches: (t: string) => boolean
  answer: string
}

const DAY = '(?:今日|本日|明日|あした|明後日|あさって|今|いま|[月火水木金土日]曜日?|土日|祝日|お?店|そちら)'
const OPEN = '(?:やって|開いて|あいて|営業して)'
const HOURS = [
  /営業(時間|日)|定休|休業日|お?休みの日/,
  /(何時|なんじ)(くらい|ぐらい|ごろ|頃)?(まで|から)|(何時|なんじ)に(開|閉|あ[きく]|しま)/,
  new RegExp(`(?:^|${DAY}[はもって]*)${OPEN}`),
]

// 上から順に見る（「駐車場の場所」は、場所ではなく駐車場の答えにする）
export const FAQ: FaqEntry[] = [
  {
    id: 'hours',
    // 「明日の予約は何時からですか」は、その人の予約の話なので店に回す
    matches: (t) => HOURS.some((r) => r.test(t)) && !(t.includes('予約') && !/営業|定休|休業/.test(t)),
    answer: `営業時間は ${SHOP.hours}`,
  },
  {
    id: 'parking',
    matches: (t) => /駐車|パーキング|車[でを](行|い[くけっ]|来|き[たてま]|停|止|と[めま])/.test(t.replace(/電車|自転車/g, '')),
    answer: SHOP.parking,
  },
  {
    id: 'place',
    matches: (t) =>
      /住所|行き方|いきかた|アクセス|駅|^場所|(店|院|せぼね堂)の場所|場所[はをが]?(どこ|教え|おしえ)/.test(t) ||
      /(店|院|せぼね堂|そちら)(は|って)?どこ|^どこ(に|です|$)/.test(t),
    answer: `${SHOP.address}\n${SHOP.access}`,
  },
  {
    id: 'cancel',
    matches: (t) => CANCEL.test(t) || t.includes('料金がかか'),
    answer: `${SHOP.cancelPolicy}\nご予約の変更は、前日にお送りするお知らせの「変更したい」からもできます。`,
  },
]

const CANCEL = /キャンセル|取り?消|とりけし/

/** 全角の英数字を半角に、空白を詰める */
function normalize(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/\s+/g, '')
    .toLowerCase()
}

export function answerFaq(text: string): FaqEntry | null {
  const t = normalize(text)
  if (t === '') return null
  return FAQ.find((f) => f.matches(t)) ?? null
}

/**
 * 予約の取り消し・変更そのものの希望か（決まりをたずねているだけなら false）。
 * 迷うときは true に倒す：店に届かないより、余分に届くほうがよい。
 */
export function isBookingChangeRequest(text: string): boolean {
  const t = normalize(text)
  // 「知りたい」「教えてください」は、希望ではなく質問の言い方
  const rest = t.replace(/(知り|聞き|きき|確かめ|確認し)たい|(教え|おしえ)て(ください|下さい|ほしい|欲しい)?/g, '')
  const wish = /たい|ください|下さい|ほしい|欲しい|願い|ねがい|[行い]け(な|ま)|行かれ|無理/.test(rest)
  if (CANCEL.test(t)) {
    if (/^(キャンセル|取り?消し?|とりけし)(について|は|って)?[?。!]*$/.test(t)) return false
    const asksRule = /料|いくら|お金|費用|かか[りる]|いつまで|何日前|決まり|きまり|規定|ポリシー|ルール|方法|やり方|仕方/.test(t)
    return wish || !asksRule
  }
  return /変更|(日時|日にち|時間|予約)を(変え|ずら)/.test(t) && wish
}

const STOP_WORDS = ['お知らせ停止', 'おしらせ停止', '配信停止', 'リマインド停止']

/** 「お知らせ停止」と送られたか。「停止しないで」は止めない */
export function isStopRequest(text: string): boolean {
  const t = normalize(text)
  return STOP_WORDS.some((w) => t.includes(w)) && !/停止(は|を)?(し(ない|なく|たくな)|せず|不要|やめ)/.test(t)
}

export const FAQ_MENU_TEXT =
  'よくある質問にお答えします。「営業時間」「場所」「駐車場」「キャンセル」などと送ってください。そのほかのご質問は、お店から折り返します。'
