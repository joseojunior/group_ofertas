import { z } from 'zod'
export const shops = { ml: 'Mercado Livre', tiktok: 'TikTok Shop', shopee: 'Shopee' }
export const providers = { ...shops, whatsapp: 'WhatsApp', telegram: 'Telegram', manual: 'Manual' }
export type Shop = keyof typeof shops
export type Provider = keyof typeof providers
export type Platform = 'whatsapp' | 'telegram'
export const fields = z.object({
  title: z.string().trim().max(130),
  text: z.string().trim().max(1600),
  shop: z.enum(['ml', 'shopee', 'tiktok']),
  sku: z.string().trim().max(100),
  url: z.string().trim().max(1200),
  link: z.string().trim().max(1200),
  confirmed: z.boolean(),
  price: z.number().int().min(0).max(1000000000),
  video: z.string().max(90),
  image: z.string().max(90),
  expires: z.number().int().min(0),
})
export type Fields = z.infer<typeof fields>
export const blank: Fields = {
  title: '',
  text: '',
  shop: 'ml',
  sku: '',
  url: '',
  link: '',
  confirmed: false,
  price: 0,
  video: '',
  image: '',
  expires: 0,
}
export type Offer = Fields & {
  id: string
  source: string
  status: 'review' | 'pending' | 'queued' | 'rejected' | 'closed'
  version: number
  created: number
  updated: number
  epoch: number
}
export type Settings = {
  paused: number
  start: string
  end: string
  interval_min: number
  daily_max: number
  cooldown: number
  revision: number
  phase: 'internal' | 'public'
  epoch: number
  last_tick: number | null
}
export type Destination = {
  id: string
  name: string
  platform: Platform
  external: string
  kind: 'group' | 'channel'
  phase: Settings['phase']
  active: number
}
export type Source = {
  id: string
  name: string
  external: string
  provider: Provider
  active: number
  auto: number
  last_sync: number | null
  note: string | null
}
export type Publication = {
  id: string
  offer: string
  epoch: number
  created: number
  started: number | null
  snapshot: Fields
  actor: string
  deliveries: Delivery[]
}
export type Delivery = {
  id: string
  pub: string
  dest: string
  state: 'waiting' | 'retry' | 'sending' | 'unknown' | 'accepted' | 'failed' | 'cancelled' | 'simulated'
  tries: number
  note: string | null
  touched: number
  checked: number
  message: string | null
  available: number
}
export type State = {
  local: boolean
  enabled: boolean
  user: string
  settings: Settings
  sources: Source[]
  destinations: Destination[]
  offers: Offer[]
  publications: Publication[]
  today: number
  canManageCredentials: boolean
  credentialsReady: boolean
  connections: import('./integrations').Connection[]
}
export const labels = {
  waiting: 'Na fila',
  retry: 'Reagendada',
  sending: 'Enviando',
  unknown: 'A conferir',
  accepted: 'Aceita pela API',
  failed: 'Falha',
  cancelled: 'Cancelada',
  simulated: 'Simulada',
}
