// ブラウザの中だけで流れを再現する。文とメッセージの形は、本体と同じ部品（lib/ は src/ から書き出したもの）を使う。
import { answerFaq, FAQ_MENU_TEXT, isBookingChangeRequest, isStopRequest } from './lib/faq.js'
import { changeRequestNotice, linkedReply, parsePostbackData, questionNotice, reminderMessage, REPLIES } from './lib/messages.js'
import { addDays, inShop } from './lib/time.js'

const chat = document.getElementById('chat')
const notices = document.getElementById('notices')
const noticeCount = document.getElementById('notice-count')
const payload = document.getElementById('payload')
const chips = document.getElementById('chips')

const tomorrow = addDays(inShop(new Date()).day, 1)
const booking = {
  id: 'bk-001',
  customerName: '山田 花子',
  menuName: '全身の調整',
  startsAt: new Date(`${tomorrow}T11:00:00+09:00`).toISOString(),
}

let state
function reset() {
  state = { reminded: false, stopped: false, changeRequested: false, notices: [] }
  chat.replaceChildren()
  notices.replaceChildren(el('li', 'empty', 'まだありません'))
  noticeCount.textContent = '0'
  payload.textContent = 'まだありません'
  document.getElementById('send-reminder').disabled = false
  botText(REPLIES.greeting.text, '（友だちに入れたとき）')
  userText('SB7K2Q')
  botText(linkedReply(booking).text)
}

function el(tag, className, text) {
  const e = document.createElement(tag)
  if (className) e.className = className
  if (text !== undefined) e.textContent = text
  return e
}

function scroll() {
  chat.scrollTop = chat.scrollHeight
}

function botText(text, meta) {
  const li = el('li', 'msg bot')
  if (meta) li.append(el('span', 'meta', meta))
  li.append(el('p', 'bubble', text))
  chat.append(li)
  scroll()
}

function userText(text) {
  const li = el('li', 'msg user')
  li.append(el('p', 'bubble', text))
  chat.append(li)
  scroll()
}

function showPayload(kind, body) {
  payload.textContent = `${kind}\n${JSON.stringify(body, null, 2)}`
}

function notify(text) {
  state.notices.push(text)
  if (state.notices.length === 1) notices.replaceChildren()
  const li = el('li', 'notice fresh', text)
  notices.prepend(li)
  noticeCount.textContent = String(state.notices.length)
  setTimeout(() => li.classList.remove('fresh'), 1600)
}

function reply(message) {
  botText(message.text)
  showPayload('POST /v2/bot/message/reply', { replyToken: '（Webhook で届いたもの）', messages: [message] })
}

function sendReminder() {
  if (state.reminded) return
  state.reminded = true
  document.getElementById('send-reminder').disabled = true
  if (state.stopped) {
    // 本体と同じ：お知らせを止めた人には送らない
    const skipped = el('li', 'msg bot')
    skipped.append(el('span', 'meta', '前日 10:00（定期の処理）：お知らせを止めているので、送りません'))
    chat.append(skipped)
    scroll()
    return
  }
  const message = reminderMessage(booking)
  showPayload('POST /v2/bot/message/push', { to: 'U…（お客様の LINE のユーザー ID）', messages: [message] })

  const li = el('li', 'msg bot')
  li.append(el('span', 'meta', '前日 10:00（定期の処理）'))
  const card = el('div', 'bubble template')
  card.append(el('p', '', message.template.text))
  const actions = el('div', 'actions')
  for (const action of message.template.actions) {
    const b = el('button', '', action.label)
    b.type = 'button'
    b.addEventListener('click', () => pressPostback(action))
    actions.append(b)
  }
  card.append(actions)
  li.append(card)
  chat.append(li)
  scroll()
}

function pressPostback(action) {
  userText(action.displayText)
  const parsed = parsePostbackData(action.data)
  if (!parsed) return reply(REPLIES.unknownBooking)
  if (parsed.choice === 'keep') return reply(REPLIES.keep)
  if (state.changeRequested) return reply(REPLIES.changeAgain)
  state.changeRequested = true
  notify(changeRequestNotice(booking))
  reply(REPLIES.change)
}

function ask(text) {
  const t = text.trim()
  if (!t) return
  userText(t)
  if (isStopRequest(t)) {
    state.stopped = true
    return reply(REPLIES.stopped)
  }
  if (isBookingChangeRequest(t)) {
    notify(questionNotice(t, booking.customerName))
    return reply(REPLIES.bookingChange)
  }
  const faq = answerFaq(t)
  if (faq) return reply({ type: 'text', text: faq.answer })
  notify(questionNotice(t, booking.customerName))
  reply(REPLIES.unknownQuestion)
}

for (const q of ['営業時間は？', '駐車場はありますか', 'キャンセル料はかかりますか', 'ペットを連れて行ってもいいですか']) {
  const b = el('button', 'chip', q)
  b.type = 'button'
  b.addEventListener('click', () => ask(q))
  chips.append(b)
}

document.getElementById('composer').addEventListener('submit', (e) => {
  e.preventDefault()
  const input = document.getElementById('question')
  ask(input.value)
  input.value = ''
})
document.getElementById('send-reminder').addEventListener('click', sendReminder)
document.getElementById('reset').addEventListener('click', reset)
document.getElementById('question').title = FAQ_MENU_TEXT

reset()

// 画像を撮るための入り口（?step=reminder / ?step=change）
const step = new URLSearchParams(window.location.search).get('step')
if (step === 'reminder' || step === 'change' || step === 'question') sendReminder()
if (step === 'change') pressPostback(reminderMessage(booking).template.actions[1])
if (step === 'question') {
  pressPostback(reminderMessage(booking).template.actions[1])
  ask('ペットを連れて行ってもいいですか')
}
