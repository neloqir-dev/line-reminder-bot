# 予約のリマインドと問い合わせ BOT（LINE）

小さなお店（この見本では架空の整体院「せぼね堂」）が、**予約の前日に手で送っている連絡を自動にし、よくある質問に LINE で答える** BOT の見本です。TypeScript（Node.js）で書いたサーバー側の見本です。

- **いまの手作業**：前日の夕方に、明日の予約の人へ1人ずつ電話やメッセージで連絡する。営業時間や駐車場の質問にも、その都度手で答える。
- **使うとこうなる**：前日に、お知らせが自動で届く。お客様は「予約どおり」か「変更したい」を押すだけ。店には**変更の希望と、決まった答えの無い質問だけ**が通知される。

> **見本（架空のデータ）**：店・住所・電話番号・お客様・予約は、すべて架空です。
> **LINE には接続していません。** LINE の公式アカウントやチャネルは作っておらず、本物の LINE には何も送っていません。送る部分は1か所にまとめ、テストと手元の実行では「送る中身を記録するだけ」の代役を使っています。

AI で答える形にもできますが、この見本では AI は使っていません（よくある質問は決まった答えです）。

## デモ画面

`docs/index.html` を、静的なファイルを配るサーバーで開くと動きます（`docs/lib/` のモジュールを読むため、ファイルを直接開くと動かないブラウザがあります）。公開後は GitHub Pages の `https://neloqir-dev.github.io/line-reminder-bot/` に置く予定です。

前日のお知らせが届く → 「変更したい」を押す → 店に通知が届く、の流れを、**ブラウザの中だけで**再現します。文とメッセージの形は、サーバーと同じ部品（`src/messages.ts`・`src/faq.ts` を書き出したもの）を使っています。「LINE に送るはずだった中身（JSON）」を開くと、本物で送る形が見られます。トーク画面は説明用の自前の見た目で、LINE のアプリの画面やロゴは使っていません。

| パソコン | スマートフォン（トーク） | スマートフォン（店への通知） |
| --- | --- | --- |
| ![パソコンの画面](docs/images/screenshot-desktop.png) | ![スマートフォンのトーク](docs/images/screenshot-mobile-talk.png) | ![スマートフォンの通知](docs/images/screenshot-mobile-notice.png) |

## できること

- **Webhook を受ける**：`POST /webhook`。**署名（`x-line-signature`）を必ず確かめ**、合わないものは 401 で、何も処理しない。確かめたら、すぐ 200 を返し、処理はそのあとで行う
- **予約と LINE をつなぐ**：お客様は、予約のときに「LINE でお知らせを受ける」を選び、店の公式アカウントを友だちに入れて、予約のときに受け取った番号（英数字6文字）を送る。**同意のある予約だけ**がつながる
- **前日のお知らせ**：定期の処理（1時間に1回など）が、明日の予約のうち「同意あり・LINE とつながっている・いま友だち・取り消していない・まだ送っていない」ものにだけ送る。日本時間の 10 時〜19 時のあいだだけ送る。同じ予約へは何度動かしても1回（送り直しの鍵 `X-Line-Retry-Key` を予約ごとに決めて付ける）
- **ボタン**：「予約どおり」なら返事だけ。「変更したい」なら返事をして、**店に通知**（2回押しても通知は1回）。ボタンの中身が書き換えられても、ほかの人の予約は動かせない（その予約がこの人のものかを毎回確かめる）
- **よくある質問**：営業時間・場所・駐車場・キャンセルの決まりに、決まった答えを返す（全角・半角の違いは気にしない）
- **分からない質問**：「お店から折り返します」と答え、**店に質問の文を通知**する
- **お知らせを止める**：お客様が「お知らせ停止」と送ると、同意を取り下げる
- **ブロックされたら**：友だちの記録と、予約・質問とのつながり（LINE のユーザー ID）を消す
- 同じ Webhook のイベントが2回届いても、1回だけ処理する（`webhookEventId`）
- グループのトークでは応えない。店の公式アカウントが待機中（`mode: standby`）のときも応えない

## できないこと（作っていないこと）

- **一斉の宣伝を送ること。** 送るのは、前日のお知らせ（同意した人だけ）と、お客様から話しかけられたときの返事だけです。一斉配信（broadcast・multicast・narrowcast）の部分はありません
- 予約を受けること・予約の日時を LINE の中で変えること（変更の希望を店に伝えるまで。日時は店がお客様と決める）
- 予約の仕組みとのつなぎこみ（この見本では、架空の予約を自分で入れています。予約の管理画面（`booking-admin`、公開前）などから予約と同意を受け取る部分は、導入する店に合わせて作ります）
- 店の人が通知に返事をする画面（通知は、店の人の LINE に届く形と、記録だけの形の2つ。メールや Slack に送る形は作っていません）
- チャネルアクセストークンの自動の更新（環境変数で渡したトークンをそのまま使います。公式のドキュメントは、期限のあるトークンを期限の前に自動で発行し直すしくみを勧めています）
- 画像・スタンプ・位置情報への応答（文字以外には、よくある質問の案内を返すだけ）
- AI での答え

## 確かめていないこと

- **本物の LINE で動かすこと。** 公式アカウント・チャネルを作っておらず、LINE の API には一度も送っていません。送る部分（`HttpLineClient`）は、公式のドキュメントと OpenAPI の形に合わせて書き、通信の代わりの関数でエンドポイント・ヘッダー・本文の形をテストしただけです
- LINE のアプリで、確認テンプレートのお知らせがどう見えるか（文字数の上限で切れないか）。テンプレートの文やボタンの文字数の上限は、読んだページと OpenAPI の中では確かめられませんでした。文は短めにしていますが、本物で確かめる必要があります
- 本物の Webhook の検証（LINE Developers コンソールの「検証」）と、送り直し（redelivery）の動き
- お客様が何百人もいるときの速さ、Webhook のサーバーを公開の場所に置いたときの動き（HTTPS の用意など）
- 料金ページのうち、スタンダードプランの追加メッセージの段階ごとの単価（画像で示されていて読めませんでした。下の「料金」）

## 個人の情報（何を持ち、いつ消すか）

保存先は SQLite のファイル1つ（`DB_PATH`、既定は `data/bot.sqlite`。Git には入れない）です。

| 持つもの | なぜ | いつ消すか |
| --- | --- | --- |
| 予約：お名前・メニュー・日時・同意の有無・つなぐ番号 | お知らせの文と、店への通知に使う | **予約の日から30日**（`purge` で消す） |
| 予約とつながった LINE のユーザー ID | お知らせを送る先 | 予約と一緒に30日。**ブロックされたらすぐ**外す |
| 友だちの記録（LINE のユーザー ID と、友だちになった日時） | 友だちでない人に送らないため | **ブロックされたらすぐ**。予約とのつながりが無くなって30日 |
| 折り返しの要る質問の文 | 店が折り返すため | **受けてから30日**。ブロックされたら、ユーザー ID は外す（文は店の対応のため期限まで残す） |
| Webhook のイベント ID | 同じイベントを2回処理しないため | **7日** |

- 持たないもの：LINE の表示名・プロフィール画像、よくある質問への問い合わせの文（答えたら残さない）、トークの全文
- **店への通知に、お客様の LINE のユーザー ID は入れません。** 前日のお知らせの文には、お客様の名前を入れません（スマートフォンの通知に出るため）
- 失敗の記録には、お客様の文やユーザー ID を残しません（テストで確かめています）
- `purge` は1日1回、定期の処理で動かします（[運用の手順.md](運用の手順.md)）

## 友だちでない人・同意のない人に送らないために

- 送るのは「予約のときに同意した」かつ「その人が自分で番号を送って予約とつないだ」かつ「いま友だち」の予約だけです。3つのどれかが欠けると送りません（テストで確かめています）
- ブロック（unfollow）されると、つながりを消すので、次の日からは送りません
- 「お知らせ停止」と送れば、同意を取り下げられます
- 一斉の宣伝を送る部分はありません

## 料金（LINE 公式アカウント）

[LINE 公式アカウントの料金プラン](https://www.lycbiz.com/jp/service/line-official-account/plan/) を 2026-12-07 に読んだ内容です。導入の前に、その時点のページで確かめてください。

| プラン | 月額 | 月の無料メッセージ数 | 追加のメッセージ |
| --- | --- | --- | --- |
| コミュニケーションプラン | 0円 | 200通 | できない |
| ライトプラン | 5,000円（税別） | 5,000通 | できない |
| スタンダードプラン | 15,000円（税別） | 30,000通 | 1通 約3円（税別）まで、配信数により異なる。**段階ごとの単価は未確認**（ページの画像で示されていて読めなかった） |

- 数えるのは、Messaging API の **push**（この見本では前日のお知らせと、店の人への通知）です。**reply（話しかけられたときの返事）は数えない**、とページに書かれています
- 通数は「送った回数 × 送った相手の数」です
- 追加のメッセージの料金は 2026-10-01 に改定された、とページに書かれています
- 目安：前日のお知らせを1日10人に送ると、月に約300通（30日の場合）。これに、店の人への通知（変更の希望と、分からない質問の数）が足されます。コミュニケーションプラン（200通）では足りず、ライトプラン以上になります。実際の数は、お店の予約の数で数え直してください

## 読んだ公式のページ（2026-12-07）

| ページ | 確かめたこと |
| --- | --- |
| [Verify webhook signature](https://developers.line.biz/en/docs/messaging-api/verify-webhook-signature/) | 署名は `x-line-signature`、チャネルシークレットを鍵にした HMAC-SHA256 を Base64 にしたもの。本文は届いたまま（直さない）で確かめる |
| [Receive messages (webhook)](https://developers.line.biz/en/docs/messaging-api/receiving-messages/) | 本文は `destination` と `events`。2xx を返す。処理は非同期を勧める。`webhookEventId` で重複を除く。`deliveryContext.isRedelivery` |
| [Send messages](https://developers.line.biz/en/docs/messaging-api/sending-messages/) | push：`POST https://api.line.me/v2/bot/message/push`、reply：`POST https://api.line.me/v2/bot/message/reply`、`Authorization: Bearer`、1回に5件まで。ブロックした人への送信は数に入らない |
| [Retry failed API requests](https://developers.line.biz/en/docs/messaging-api/retrying-api-request/) | `X-Line-Retry-Key`（UUID）。push などで使える。24時間有効。409 は受け付け済み |
| [Actions](https://developers.line.biz/en/docs/messaging-api/actions/)、[Message types](https://developers.line.biz/en/docs/messaging-api/message-types/)、[Quick reply](https://developers.line.biz/en/docs/messaging-api/using-quick-reply/) | postback のボタンは postback イベントになる。確認テンプレートは文とボタン2つ（細かい形はリファレンスへの案内のみ） |
| [LINE の公式 OpenAPI（line/line-openapi、main）](https://github.com/line/line-openapi) の `messaging-api.yml`・`webhook.yml` | push・reply の本文、確認テンプレート、postback アクション（`data` は300文字まで、`displayText`）、follow・unfollow・postback イベントの形、`source.userId`、`mode` |
| [Messaging API を始める](https://developers.line.biz/ja/docs/messaging-api/getting-started/)、[ボットを作成する](https://developers.line.biz/ja/docs/messaging-api/building-bot/)、[チャネルアクセストークン](https://developers.line.biz/ja/docs/basics/channel-access-token/) | 公式アカウントを作ってから Messaging API を有効にする流れ、Webhook URL の設定、応答メッセージをオフにすること、トークンの種類と有効期間 |
| [LINE 公式アカウントの料金プラン](https://www.lycbiz.com/jp/service/line-official-account/plan/) | 上の「料金」 |

Messaging API のリファレンスのページ（`/en/reference/messaging-api/`）は、ページを読む道具では中身を取り出せなかったため、同じ内容を LINE が公開している OpenAPI のファイルで確かめました。

## テストの結果（2026-12-28）

| 確かめたこと | 道具 | 結果 |
| --- | --- | --- |
| 型 | `tsc --noEmit`（strict） | 通過 |
| lint | ESLint ＋ typescript-eslint | 通過 |
| 署名・受け口・イベントの扱い・お知らせ・保存の期限・送る形・手元の HTTP サーバー | Vitest（`npm test`） | 59件 通過 |

テストは本物の LINE に送りません。送る部分は「記録するだけ」の代役か、通信の代わりの関数で確かめています。

## 動かし方

Node.js 24 以上が必要です（`node:sqlite` を使うため）。依存はこのフォルダの中だけに入ります。

```bash
npm ci
npm run check      # 型・lint・テスト
npm run simulate   # 架空のお客様の流れを、記録だけで通して表示する（LINE には送らない）
npm run build:demo # docs/lib/ にデモ用の部品を書き出す
```

本物の LINE につなぐときの準備は [運用の手順.md](運用の手順.md) にあります。何も設定しなければ、送る部分は記録だけの代役になります（`SEND_MODE=line` を付けたときだけ本物に送ります）。

## 仕組み

```mermaid
flowchart LR
    L["LINE"] -->|"Webhook（署名つき）"| W["webhook.ts<br>署名を確かめる → 200"]
    W --> B["bot.ts<br>友だち・番号・ボタン・質問"]
    C["定期の処理"] --> R["reminder.ts<br>前日のお知らせ"]
    B --> S[("store.ts<br>SQLite")]
    R --> S
    B --> X["lineClient.ts<br>送るのはここだけ"]
    R --> X
    B --> N["notifier.ts<br>店への通知"]
    X -->|"SEND_MODE=line のときだけ"| L
```

| 部品 | ファイル | 役目 |
| --- | --- | --- |
| 署名 | `src/signature.ts` | HMAC-SHA256 と Base64、長さを先に比べてから一定時間で比べる |
| 受け口 | `src/webhook.ts` | `POST /webhook`、1MB まで、署名 → 形 → 200 → 処理。途中で切れた通信は、その通信だけを閉じる |
| イベント | `src/bot.ts` | follow・unfollow・文字・postback への応え方 |
| 前日のお知らせ | `src/reminder.ts` | 送る相手の選び方、送る時間帯、送り直しの鍵 |
| 送る | `src/lineClient.ts` | `RecordingLineClient`（記録だけ・既定）と `HttpLineClient`（本物） |
| 店への通知 | `src/notifier.ts` | 記録だけ、または店の人の LINE へ |
| 文とメッセージの形 | `src/messages.ts`、`src/faq.ts`、`src/shop.ts` | 確認テンプレート、返事の文、よくある質問 |
| 保存 | `src/store.ts` | 予約・友だち・質問・イベント ID と、期限での削除 |
| 設定 | `src/config.ts` | 環境変数。鍵はコードに書かない |

## 手順書

お客様の名義で LINE 公式アカウントを作る手順、鍵の置き方、毎日の使い方は [運用の手順.md](運用の手順.md) にまとめています。

## 同様の仕組みの構築をお受けします

「予約の前日の連絡を自動にしたい」「よくある質問に LINE で答えたい」「今の予約の仕組みとつなぎたい」といったご相談を承ります。

- 連絡先: [info@neloqir.com](mailto:info@neloqir.com)
- ほかの作品: [https://neloqir-dev.github.io/](https://neloqir-dev.github.io/)

## ライセンス

[MIT License](LICENSE)
