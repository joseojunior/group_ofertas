export const credentialFields = {
  whatsapp: ['UAZ_URL', 'UAZ_TOKEN', 'ORK_INBOX_ID', 'ORK_WEBHOOK_SECRET', 'UAZ_INSTANCE'],
  telegram: ['TELEGRAM_TOKEN', 'TELEGRAM_SECRET'],
  ml: ['ML_TOKEN'],
  shopee: ['SHOPEE_ID', 'SHOPEE_SECRET'],
  tiktok: ['TIKTOK_KEY', 'TIKTOK_SECRET', 'TIKTOK_TOKEN'],
} as const
export type Integration = keyof typeof credentialFields
export type CredentialField = (typeof credentialFields)[Integration][number]
export type CredentialValues = Partial<Record<CredentialField, string>>
export type Connection = {
  provider: Integration
  configured: boolean
  orkesio?: boolean
  saved: boolean
  revision: string
  present: CredentialField[]
  display: CredentialValues
  note?: string
  updated?: number
}
export type GroupPage = {
  groups: { jid: string; name: string; allowed: boolean; readOnly?: boolean }[]
  nextOffset: number | null
  nextCursor?: string | null
}
export type Inbox = { id: string; name: string }
export function isOrkesio(url = '') {
  return /^(?:https:\/\/)?[a-z0-9-]+\.orkesio\.dev\/?$/i.test(url.trim())
}
export function normalizedOrigin(raw: string) {
  const s = raw.trim()
  if (/^[a-z0-9-]+$/i.test(s)) return 'https://' + s + '.orkesio.dev'
  if (isOrkesio(s) && !s.includes('://')) return 'https://' + s
  return s
}
