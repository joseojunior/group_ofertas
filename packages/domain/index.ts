import type { Fields, Shop, Settings } from '../contracts'
export const money = (cents: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(cents / 100)
export const titleLine = (f: Fields) => '🔥 ' + f.title
export const body = (f: Fields) =>
  [f.text, f.price ? 'Por ' + money(f.price) : ''].filter(Boolean).join('\n\n')
export const caption = (f: Fields) =>
  [titleLine(f), body(f), '👇 Pega aqui\n' + f.link].filter(Boolean).join('\n\n')
const hosts = {
  ml: ['mercadolivre.com.br', 'mercadolivre.com', 'meli.la'],
  shopee: ['shopee.com.br', 'shope.ee', 'shp.ee', 's.shopee.com.br'],
  tiktok: ['tiktok.com', 'tiktokshop.com'],
}
export function shopOf(s: string) {
  try {
    const u = new URL(s)
    if (
      u.protocol !== 'https:' ||
      !u.pathname.slice(1) ||
      u.port ||
      u.username ||
      u.password ||
      /\s/.test(s)
    )
      return
    return (Object.keys(hosts) as Shop[]).find((k) =>
      hosts[k].some((h) => u.hostname === h || u.hostname.endsWith('.' + h)),
    )
  } catch {
    return
  }
}
export function skuOf(s: string) {
  const shop = shopOf(s)
  if (shop === 'ml')
    return s
      .match(/MLB-?(\d{5,})/i)?.[0]
      .replace('-', '')
      .toUpperCase()
  if (shop === 'shopee')
    return s
      .match(/(?:-i\.|product\/)(\d+)[./](\d+)/)
      ?.slice(1)
      .join('-')
  if (shop === 'tiktok') return s.match(/(?:\/product\/|product_id=|\/pdp\/)(\d{8,})/)?.[1]
}
export function product(f: Fields) {
  return f.shop + ':' + (skuOf(f.url) || skuOf(f.link) || f.sku).toLowerCase().replace(/[^a-z0-9]/g, '')
}
export function issues(f: Fields, now = Date.now()) {
  const out: string[] = []
  if (!f.title || !f.text) out.push('Complete o título e a descrição.')
  if (!f.video && !f.image) out.push('Anexe um vídeo ou uma foto.')
  if (!f.link || shopOf(f.link) !== f.shop || !f.confirmed)
    out.push('Confirme o link de afiliado da sua conta.')
  if (f.url && shopOf(f.url) !== f.shop) out.push('Confira a loja do produto.')
  if (!product(f).split(':')[1]) out.push('Informe o código do produto para evitar repetições.')
  const codes = [skuOf(f.url), skuOf(f.link)].filter(Boolean)
  if (new Set(codes).size > 1) out.push('O link aponta para outro produto.')
  if (
    /https?:\/\/|www\.|\b(?:meli\.la|shope\.ee|shp\.ee|tiktok\.com|shopee\.com\.br|mercadolivre\.com\.br)\//i.test(
      f.title + ' ' + f.text,
    )
  )
    out.push('Remova links extras da legenda.')
  if (caption(f).length > 1024) out.push('Reduza a legenda para 1.024 caracteres.')
  if (f.expires && f.expires <= now) out.push('Esta promoção expirou.')
  return out
}
export function clock(ms: number) {
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(ms)
  const p = Object.fromEntries(parts.map((v) => [v.type, v.value]))
  return { day: p.year + '-' + p.month + '-' + p.day, time: p.hour + ':' + p.minute }
}
export function within(s: Settings, ms: number) {
  const { time } = clock(ms)
  return !s.paused && time >= s.start && time < s.end
}
export function nextSlot(s: Settings, now: number, today: number, previous: number | null) {
  if (s.paused) return null
  const rounded = Math.ceil(now / 60000) * 60000
  const earliest = Math.max(rounded, (previous ?? 0) + s.interval_min * 60000)
  const day = clock(now).day
  const current = clock(earliest)
  // O piloto usa o fuso de Brasília, sem janela que cruze a meia-noite.
  const open = Date.parse(current.day + 'T' + s.start + ':00-03:00')
  if (current.time >= s.end || (day === current.day && today >= s.daily_max)) return open + 86400000
  return Math.max(open, earliest)
}
export function fileType(bytes: Uint8Array) {
  const prefix = Array.from(bytes.slice(0, 12))
    .map((i) => i.toString(16).padStart(2, '0'))
    .join('')
  if (prefix.startsWith('ffd8ff')) return 'image/jpeg'
  if (prefix.startsWith('89504e470d0a1a0a')) return 'image/png'
  if (
    prefix.slice(8, 16) === '66747970' &&
    ['isom', 'avc1', 'mp41', 'mp42', 'iso2', 'iso5', 'iso6', 'M4V '].includes(
      new TextDecoder().decode(bytes.slice(8, 12)),
    )
  )
    return 'video/mp4'
}
