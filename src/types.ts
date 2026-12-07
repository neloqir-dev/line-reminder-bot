// LINE Messaging API のメッセージの形（使う分だけ）。
// 出典：LINE Developers の Messaging API リファレンスと、LINE の公式 OpenAPI（github.com/line/line-openapi）。README に読んだ日付を書いている。

export interface PostbackAction {
  type: 'postback'
  label: string
  /** 300文字まで */
  data: string
  displayText?: string
}

export interface TextMessage {
  type: 'text'
  text: string
}

export interface ConfirmTemplateMessage {
  type: 'template'
  altText: string
  template: {
    type: 'confirm'
    text: string
    actions: [PostbackAction, PostbackAction]
  }
}

export type LineMessage = TextMessage | ConfirmTemplateMessage
