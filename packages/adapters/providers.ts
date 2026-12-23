import { AwsClient } from 'aws4fetch'
import { listGroups, inboxHeaders } from './groups'
import { isOrkesio } from '../contracts/integrations'
import type { Destination, Fields, Source, Provider } from '../contracts'
import { blank } from '../contracts'
import { caption, skuOf, shopOf } from '../domain'
import { assert, Problem, type Env } from '../../apps/worker/src/db'
export function configured(e: Env, p: Provider) {
  switch (p) {
    case 'whatsapp':
      return !!(
        e.UAZ_TOKEN &&
        e.UAZ_URL &&
        (isOrkesio(e.UAZ_URL) ? e.ORK_INBOX_ID : e.UAZ_INSTANCE) &&
        e.R2_ENDPOINT &&
        e.R2_KEY &&
        e.R2_SECRET
      )
    case 'telegram':
      return !!(e.TELEGRAM_TOKEN && e.TELEGRAM_SECRET)
    case 'ml':
      return !!e.ML_TOKEN
    case 'shopee':
      return !!(e.SHOPEE_ID && e.SHOPEE_SECRET)
    case 'tiktok':
      return !!(e.TIKTOK_TOKEN && e.TIKTOK_KEY && e.TIKTOK_SECRET)
    default:
      return true
  }
}
export const tg = (e: Env, m: string) => 'https://api.telegram.org/bot' + e.TELEGRAM_TOKEN + '/' + m
export const uaz = (e: Env, m: string) => new URL('/' + m, e.UAZ_URL).href
export async function json(url: string, init: RequestInit = {}) {
  const res = await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(15000) })
  assert(res.ok, 'O provedor recusou a consulta (HTTP ' + res.status + ').', 502)
  const data: any = await res.json()
  assert(
    !data.error && !data.errors && (!data.code || data.code === 0) && data.ok !== false,
    'Confira as permissões e os dados da integração.',
    502,
  )
  return data
}
export type Outcome = {
  state: 'accepted' | 'unknown' | 'failed' | 'retry' | 'simulated'
  message?: string
  note?: string
  delay?: number
}
export function classify(status: number, data: any, platform: string, retryAfter: number): Outcome {
  if (status === 429)
    return {
      state: 'retry',
      note: 'Limite do provedor',
      delay: Number(data?.parameters?.retry_after) || retryAfter || undefined,
    }
  if (status >= 400 && status < 500 && status !== 408)
    return { state: 'failed', note: 'Recusa HTTP ' + status }
  if (platform === 'whatsapp' && data?.status === 'failed')
    return { state: 'failed', note: 'O provedor informou falha de envio.' }
  const key =
    platform === 'telegram' ? data?.result?.message_id : data?.messageid || data?.id || data?.key?.id
  if (status >= 200 && status < 300 && key && !data?.error && data?.ok !== false)
    return { state: 'accepted', message: String(key) }
  return { state: 'unknown', note: 'Resposta inconclusiva. Confira o destino antes de repetir.' }
}
export async function publish(e: Env, d: Destination, f: Fields, delivery: string): Promise<Outcome> {
  if (e.MODE === 'local') return { state: 'simulated', note: 'Teste local, sem envio externo.' }
  const file = f.video || f.image
  if (!configured(e, d.platform) || !(await e.MEDIA.head(file)))
    return { state: 'failed', note: 'Confira a mídia e as credenciais.' }
  let url: string, init: RequestInit
  if (d.platform === 'whatsapp') {
    const aws = new AwsClient({
      accessKeyId: e.R2_KEY!,
      secretAccessKey: e.R2_SECRET!,
      region: 'auto',
      service: 's3',
    })
    const signed = await aws.sign(
      e.R2_ENDPOINT!.replace(/\/$/, '') + '/' + file + '?X-Amz-Expires=300',
      { aws: { signQuery: true } },
    )
    if (isOrkesio(e.UAZ_URL)) {
      url = uaz(e, 'messages')
      init = {
        headers: inboxHeaders(e),
        body: JSON.stringify({
          to: d.external,
          type: f.video ? 'video' : 'image',
          text: caption(f),
          url: signed.url,
          track_id: delivery,
          track_source: 'disparo-oferta',
        }),
      }
    } else {
      url = uaz(e, 'send/media')
      init = {
        headers: { token: e.UAZ_TOKEN!, 'content-type': 'application/json' },
        body: JSON.stringify({
          number: d.external,
          type: f.video ? 'video' : 'image',
          text: caption(f),
          file: signed.url,
          track_id: delivery,
        }),
      }
    }
  } else {
    const obj = await e.MEDIA.get(file)
    if (!obj) return { state: 'failed', note: 'Arquivo indisponível' }
    const form = new FormData()
    form.set('chat_id', d.external)
    form.set('caption', caption(f))
    form.set(
      f.video ? 'video' : 'photo',
      new Blob([await obj.arrayBuffer()], { type: obj.httpMetadata?.contentType }),
      file,
    )
    url = tg(e, f.video ? 'sendVideo' : 'sendPhoto')
    init = { body: form }
  }
  try {
    const res = await fetch(url, {
      method: 'POST',
      ...init,
      redirect: 'error',
      signal: AbortSignal.timeout(45000),
    })
    return classify(
      res.status,
      await res.json().catch(() => null),
      d.platform,
      Number(res.headers.get('retry-after')),
    )
  } catch {
    return { state: 'unknown', note: 'Resposta perdida. Verifique se a mensagem apareceu.' }
  }
}
const encode = (s: string) => new TextEncoder().encode(s)
const hex = (d: ArrayBuffer) =>
  Array.from(new Uint8Array(d), (x) => x.toString(16).padStart(2, '0')).join('')
async function shopee(e: Env, query: string) {
  const time = Math.floor(Date.now() / 1000)
  const body = JSON.stringify({ query })
  const signature = hex(
    await crypto.subtle.digest('SHA-256', encode(e.SHOPEE_ID! + time + body + e.SHOPEE_SECRET)),
  )
  const r = await json('https://open-api.affiliate.shopee.com.br/graphql', {
    method: 'POST',
    body,
    headers: {
      'content-type': 'application/json',
      authorization: `SHA256 Credential=${e.SHOPEE_ID}, Timestamp=${time}, Signature=${signature}`,
    },
  })
  return r.data
}
async function tiktok(e: Env, op: 'search' | 'link', data: object) {
  const path =
    op === 'search'
      ? '/affiliate_creator/202405/open_collaborations/products/search'
      : '/affiliate_creator/202505/affiliate_sharing_links/general_publishers/generate_batch'
  const params = new URLSearchParams({
    app_key: e.TIKTOK_KEY!,
    timestamp: String(Math.floor(Date.now() / 1000)),
  })
  if (op === 'search') params.set('page_size', '10')
  params.sort()
  const body = JSON.stringify(data),
    secret = e.TIKTOK_SECRET!
  const payload = secret + path + Array.from(params.entries()).flat().join('') + body + secret
  const key = await crypto.subtle.importKey(
    'raw',
    encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  params.set('sign', hex(await crypto.subtle.sign('HMAC', key, encode(payload))))
  return (
    await json('https://open-api.tiktokglobalshop.com' + path + '?' + params, {
      method: 'POST',
      headers: { 'x-tts-access-token': e.TIKTOK_TOKEN!, 'content-type': 'application/json' },
      body,
    })
  ).data
}
export async function linkFor(e: Env, f: Fields) {
  assert(f.shop !== 'ml', 'Use o gerador da sua conta do Mercado Livre e cole o link próprio.')
  assert(
    configured(e, f.shop) && e.MODE === 'pilot',
    'Conversão indisponível. Insira o link da sua conta manualmente.',
  )
  assert(shopOf(f.url) === f.shop, 'Informe a URL original do produto.')
  let link: string
  if (f.shop === 'shopee') {
    assert(skuOf(f.url), 'Use uma URL completa da Shopee com os códigos da loja e do item.')
    const data = await shopee(
      e,
      'mutation { generateShortLink(input:{originUrl:' + JSON.stringify(f.url) + '}) {shortLink} }',
    )
    link = data.generateShortLink.shortLink
  } else {
    const sku = skuOf(f.url)
    assert(sku, 'Informe a URL completa do produto no TikTok Shop.')
    const data = await tiktok(e, 'link', { material: { ids: [sku], type: 'PRODUCT' } })
    const found = data.sharing_links?.find((p: any) => String(p.material_id) === sku)
    link = found?.short_link || found?.sharing_link
  }
  assert(link && shopOf(link) === f.shop, 'Sem link próprio válido. Corrija no painel.')
  return link
}
export type Candidate = { f: Fields; photo?: string }
export async function discover(e: Env, src: Source): Promise<Candidate[]> {
  assert(e.MODE === 'pilot' && configured(e, src.provider), 'Configure as credenciais desta loja.')
  const q = src.external
  if (src.provider === 'shopee') {
    const data = await shopee(
      e,
      '{productOfferV2(keyword:' +
        JSON.stringify(q) +
        ',limit:5){nodes{itemId shopId productName productLink imageUrl priceMin}}}',
    )
    return data.productOfferV2.nodes.map((p: any) => ({
      f: {
        ...blank,
        shop: 'shopee',
        url: p.productLink,
        title: p.productName,
        sku: p.shopId + '-' + p.itemId,
        price: Math.round(Number(p.priceMin) * 100) || 0,
      },
      photo: p.imageUrl,
    }))
  }
  if (src.provider === 'tiktok') {
    const data = await tiktok(e, 'search', { title_keywords: [q] })
    return data.products.slice(0, 5).map((p: any) => ({
      f: {
        ...blank,
        shop: 'tiktok',
        sku: String(p.id),
        title: p.title,
        url: 'https://www.tiktok.com/view/product/' + p.id,
      },
      photo: p.main_image_url,
    }))
  }
  assert(/^MLB\d+$/i.test(q), 'Use o código da categoria do Mercado Livre.')
  const headers = { authorization: 'Bearer ' + e.ML_TOKEN }
  const data = await json('https://api.mercadolibre.com/highlights/MLB/category/' + q.toUpperCase(), {
    headers,
  })
  const result: Candidate[] = []
  for (const p of data.content.slice(0, 5)) {
    if (!/^MLB\d+$/.test(p.id)) continue
    const item = await json(
      'https://api.mercadolibre.com/' + (p.type === 'PRODUCT' ? 'products' : 'items') + '/' + p.id,
      { headers },
    ).catch(() => null)
    if (item)
      result.push({
        f: {
          ...blank,
          sku: p.id,
          title: item.name || item.title,
          url: item.permalink || 'https://www.mercadolivre.com.br/p/' + p.id,
          price: Math.round(item.price * 100) || 0,
        },
        photo: item.pictures?.[0]?.secure_url || item.pictures?.[0]?.url,
      })
  }
  return result
}
export async function checkProvider(e: Env, p: Provider) {
  if (p === 'whatsapp') {
    await listGroups(e, '', 0, false, 1)
    return 'Consulta de grupos concluída. Nenhuma mensagem enviada.'
  }
  assert(
    p === 'telegram' ? e.TELEGRAM_TOKEN : configured(e, p),
    'Configure as credenciais antes de testar.',
  )
  if (p === 'telegram') await json(tg(e, 'getMe'))
  else if (p === 'ml')
    await json('https://api.mercadolibre.com/users/me', {
      headers: { authorization: 'Bearer ' + e.ML_TOKEN },
    })
  else if (p === 'shopee') await shopee(e, '{productOfferV2(keyword:"casa",limit:1){nodes{itemId}}}')
  else if (p === 'tiktok') await tiktok(e, 'search', { title_keywords: ['casa'] })
  else throw new Problem('Provedor inválido')
  return 'Consulta concluída. Envio e atribuição ainda não verificados.'
}
