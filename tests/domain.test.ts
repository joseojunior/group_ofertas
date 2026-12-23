import { test, expect } from 'vitest'
import { issues, caption, nextSlot, clock, shopOf, skuOf, fileType } from '../packages/domain'
import { blank } from '../packages/contracts'
import { classify } from '../packages/adapters/providers'
import { parseEvent, extract, mergeAlbum } from '../apps/worker/src/imports'

const valid = {
  ...blank,
  title: 'Perfume',
  text: 'Floral',
  image: 'x',
  link: 'https://meli.la/meu',
  confirmed: true,
  sku: '123',
}
test('uma legenda com um link e sem URL de terceiros', () => {
  expect(issues(valid)).toEqual([])
  expect(caption(valid)).toBe('🔥 Perfume\n\nFloral\n\n👇 Pega aqui\nhttps://meli.la/meu')
  for (const change of [
    { text: 'www.outro.com' },
    { image: '' },
    { confirmed: false },
    { link: 'https://meli.la.example.org/1' },
    { text: 'x'.repeat(1024) },
    { expires: 1 },
    { sku: '' },
    {
      url: 'https://www.mercadolivre.com.br/p/MLB12345',
      link: 'https://www.mercadolivre.com.br/p/MLB12346',
    },
  ])
    expect(issues({ ...valid, ...change }).length).toBeGreaterThan(0)
})
test('identifica SKU e exige o domínio da loja', () => {
  expect(skuOf('https://produto.mercadolivre.com.br/MLB-123456-a')).toBe('MLB123456')
  expect(skuOf('https://shopee.com.br/product/123/456')).toBe('123-456')
  expect(skuOf('https://www.tiktok.com/view/product/1234567890123')).toBe('1234567890123')
  expect(shopOf('https://meli.la@meu.site/produto')).toBeUndefined()
})
test('horário de Brasília muda o dia à meia-noite local', () => {
  expect(clock(Date.parse('2026-10-02T02:59Z'))).toEqual({ day: '2026-10-01', time: '23:59' })
})
test('o álbum conserva a legenda e dá prioridade ao vídeo', () => {
  const merged = mergeAlbum({
    album: true,
    one: { key: '1', chat: 'a', file: 'foto', text: 'Produto https://meli.la/teste' },
    two: { key: '2', chat: 'a', file: 'video', hasVideo: true, text: '' },
  })
  expect(merged.file).toBe('video')
  expect(merged.text).toContain('https://meli.la/teste')
})
test('calcula a próxima janela com pausa e cota diária', () => {
  const s = {
    start: '08:00',
    end: '22:00',
    interval_min: 15,
    paused: 0,
    daily_max: 2,
    epoch: 1,
    revision: 1,
    phase: 'internal' as const,
    cooldown: 24,
    last_tick: null,
  }
  const now = Date.parse('2026-11-10T11:00Z')
  expect(nextSlot(s, now, 1, now)).toBe(now + 900000)
  expect(nextSlot(s, now, 2, now)).toBe(now + 86400000)
  expect(nextSlot({ ...s, paused: 1 }, now, 1, null)).toBeNull()
})
test('o conteúdo do upload determina seu tipo', () => {
  expect(fileType(new TextEncoder().encode('xxxxftypisom'))).toBe('video/mp4')
  expect(fileType(new Uint8Array([255, 216, 255]))).toBe('image/jpeg')
  expect(fileType(new TextEncoder().encode('<svg>'))).toBeUndefined()
})
test('descarta mensagens próprias e separa links de entrada da publicação', () => {
  expect(parseEvent('whatsapp', { message: { fromMe: true, chatid: 'x', id: '1' } })).toBeUndefined()
  expect(parseEvent('telegram', { message: { from: { is_bot: true } } })).toBeUndefined()
  const data = parseEvent('telegram', {
    channel_post: {
      chat: { id: -10 },
      message_id: 1,
      caption: 'Perfume\nTexto\nhttps://meli.la/inicial',
      video: { file_id: 'v' },
    },
  })!
  expect(data.file).toBe('v')
  expect(extract(data.text)).toMatchObject({
    title: 'Perfume',
    text: 'Texto',
    link: '',
    confirmed: false,
  })
  expect(extract(data.text + '\nhttps://shope.ee/outro')?.url).toBe('')
})
test('não repete automaticamente um resultado ambíguo', () => {
  expect(classify(200, { result: { message_id: 12 } }, 'telegram', 0).state).toBe('accepted')
  expect(classify(200, { messageid: 'abc' }, 'whatsapp', 0).state).toBe('accepted')
  expect(classify(429, { parameters: { retry_after: 90 } }, 'telegram', 0)).toMatchObject({
    state: 'retry',
    delay: 90,
  })
  expect(classify(403, null, 'telegram', 0).state).toBe('failed')
  expect(classify(502, null, 'telegram', 0).state).toBe('unknown')
  expect(classify(200, null, 'telegram', 0).state).toBe('unknown')
})
