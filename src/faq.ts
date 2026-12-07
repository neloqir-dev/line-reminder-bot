// よくある質問に、決まった答えを返す（AI は使わない）。
// 当てはまらないものは null を返し、呼んだ側が「お店から折り返します」にする。
import { SHOP } from './shop.js'

export interface FaqEntry {
  id: string
  /** どれか1つでも含めば当てはまる */
  keywords: string[]
  answer: string
}

export const FAQ: FaqEntry[] = [
  {
    id: 'hours',
    keywords: ['営業時間', '何時', 'なんじ', '定休', 'やって', '開いて'],
    answer: `営業時間は ${SHOP.hours}`,
  },
  {
    id: 'place',
    keywords: ['場所', '住所', 'どこ', '行き方', 'アクセス', '駅'],
    answer: `${SHOP.address}\n${SHOP.access}`,
  },
  {
    id: 'parking',
    keywords: ['駐車', '車で', 'パーキング'],
    answer: SHOP.parking,
  },
  {
    id: 'cancel',
    keywords: ['キャンセル', '取り消', 'とりけし', '料金がかか', 'キャンセル料'],
    answer: `${SHOP.cancelPolicy}\nご予約の変更は、前日にお送りするお知らせの「変更したい」からもできます。`,
  },
]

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
  return FAQ.find((f) => f.keywords.some((k) => t.includes(normalize(k)))) ?? null
}

export const FAQ_MENU_TEXT =
  'よくある質問にお答えします。「営業時間」「場所」「駐車場」「キャンセル」などと送ってください。そのほかのご質問は、お店から折り返します。'
