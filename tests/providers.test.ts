import { it, expect, vi, afterEach } from 'vitest'
import { publish, discover, linkFor } from '../packages/adapters/providers'
import type { Env } from '../apps/worker/src/db'
import { blank, type Destination, type Source } from '../packages/contracts'

const env = {
  MODE: 'pilot',
  UAZ_URL: 'https://wa.example.org',
  UAZ_TOKEN: 'fake',
  UAZ_INSTANCE: 'test',
  R2_ENDPOINT: 'https://test.r2.cloudflarestorage.com/private',
  R2_KEY: 'test',
  R2_SECRET: 'fake',
  TELEGRAM_TOKEN: 'fake',
  TELEGRAM_SECRET: 'fake',
  TIKTOK_KEY: 'key',
  TIKTOK_TOKEN: 'token',
  TIKTOK_SECRET: 'fake',
  SHOPEE_ID: 'demo',
  SHOPEE_SECRET: 'fake',
  MEDIA: {
    head: async () => ({}),
    get: async () => ({
      arrayBuffer: async () => new ArrayBuffer(22),
      httpMetadata: { contentType: 'video/mp4' },
    }),
  },
} as unknown as Env
const v = {
  ...blank,
  title: 'Teste',
  text: 'Oferta',
  video: 'test.mp4',
  image: 'photo.jpg',
  link: 'https://meli.la/demo',
}
afterEach(() => vi.unstubAllGlobals())
it('UAZAPI recebe vídeo e legenda juntos em um único pedido', async () => {
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    expect(url).toBe('https://wa.example.org/send/media')
    const body = JSON.parse(init.body as string)
    expect(body).toMatchObject({ type: 'video', number: '123@newsletter', track_id: 'abc' })
    expect(body.file).toContain('test.mp4?')
    expect(body.text).toMatch(/https:\/\/meli.la\/demo$/)
    return Response.json({ messageid: 'id' })
  })
  vi.stubGlobal('fetch', fetch)
  const result = await publish(
    env,
    { platform: 'whatsapp', external: '123@newsletter' } as Destination,
    v,
    'abc',
  )
  expect(result.state).toBe('accepted')
  expect(fetch).toHaveBeenCalledTimes(1)
})
it('Telegram recebe um único upload com legenda e o arquivo correto', async () => {
  const fn = vi.fn(async (url: string, init: RequestInit) => {
    expect(url).toMatch(/sendPhoto$/)
    const form = init.body as FormData
    expect(form.get('caption')).toContain('https://meli.la/demo')
    expect(form.get('video')).toBeNull()
    expect(form.get('photo')).toBeTruthy()
    return Response.json({ result: { message_id: 2 } })
  })
  vi.stubGlobal('fetch', fn)
  const result = await publish(
    env,
    { platform: 'telegram', external: '-1' } as Destination,
    { ...v, video: '' },
    'id',
  )
  expect(result.message).toBe('2')
  expect(fn).toHaveBeenCalledTimes(1)
})
it('converte o produto do TikTok e separa a permissão de busca', async () => {
  const fn = vi.fn(async (url: string) =>
    url.includes('generate_batch')
      ? Response.json({
          code: 0,
          data: {
            sharing_links: [
              { material_id: '123456789012', short_link: 'https://www.tiktok.com/t/test' },
            ],
          },
        })
      : Response.json({ code: 0, data: { products: [{ id: '123456789012', title: 'Produto' }] } }),
  )
  vi.stubGlobal('fetch', fn)
  const items = await discover(env, { provider: 'tiktok', external: 'casa' } as Source)
  expect(await linkFor(env, items[0].f)).toBe('https://www.tiktok.com/t/test')
  expect(fn).toHaveBeenCalledTimes(2)
})
it('Shopee aceita URL completa e o Mercado Livre conserva a alternativa manual', async () => {
  const fn = vi.fn(async () =>
    Response.json({ data: { generateShortLink: { shortLink: 'https://shope.ee/xyz' } } }),
  )
  vi.stubGlobal('fetch', fn)
  expect(await linkFor(env, { ...v, shop: 'shopee', url: 'https://shopee.com.br/product/12/34' })).toBe(
    'https://shope.ee/xyz',
  )
  await expect(linkFor(env, v)).rejects.toThrow(/gerador/)
  expect(fn).toHaveBeenCalledTimes(1)
})

it.each(['video', 'image'])(
  'Orkesio envia %s em /messages com inbox, mídia e legenda',
  async (kind) => {
    const fn = vi.fn().mockResolvedValue(Response.json({ id: 'M1', status: 'queued' }))
    vi.stubGlobal('fetch', fn)
    const result = await publish(
      { ...env, UAZ_URL: 'https://unit.orkesio.dev', ORK_INBOX_ID: 'box1' },
      { platform: 'whatsapp', external: '123@newsletter' } as Destination,
      {
        ...blank,
        title: 'Título',
        text: 'Texto',
        link: 'https://meli.la/demo',
        video: kind === 'video' ? 'v.mp4' : '',
        image: 'p.jpg',
      },
      'track1',
    )
    expect(result).toMatchObject({ state: 'accepted', message: 'M1' })
    expect(fn).toHaveBeenCalledTimes(1)
    const [url, post] = fn.mock.calls[0]
    expect(url).toBe('https://unit.orkesio.dev/messages')
    expect(post.headers).toMatchObject({ token: env.UAZ_TOKEN, inboxid: 'box1' })
    const data = JSON.parse(post.body)
    expect(data).toMatchObject({
      to: '123@newsletter',
      type: kind,
      track_id: 'track1',
      text: expect.stringContaining('https://meli.la/demo'),
      url: expect.stringContaining('https://'),
    })
    expect(data.file).toBeUndefined()
  },
)
