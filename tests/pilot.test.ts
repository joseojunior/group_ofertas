import { readFileSync } from 'node:fs'
import { getPlatformProxy, unstable_splitSqlQuery } from 'wrangler'
import { afterAll, beforeAll, test, expect } from 'vitest'
import { sql, all, approve, insertOffer, cfg, type Env } from '../apps/worker/src/db'
import { tick } from '../apps/worker/src/queue'
import { seed } from '../apps/worker/src/demo'
import { blank, type Shop, type Fields } from '../packages/contracts'
import app from '../apps/worker/src/index'

let mf: Awaited<ReturnType<typeof getPlatformProxy<Env>>>
let env: Env
let now = Date.parse('2026-05-01T12:00Z')
beforeAll(async () => {
  mf = await getPlatformProxy<Env>({ persist: false })
  env = mf.env
  const raw = (
    readFileSync('migrations/0001_pilot.sql', 'utf8') +
    '\n' +
    readFileSync('migrations/0002_connections.sql', 'utf8')
  )
    .replaceAll('\r', '')
    .replace(/^--.*$/gm, '')
  const sqls = unstable_splitSqlQuery(raw)
  for (const stmt of sqls) await env.DB.prepare(stmt).run()
  await seed(env)
}, 30000)
afterAll(async () => {
  await mf?.dispose()
})
const get = (key: string) => sql(env, 'SELECT * FROM offers WHERE id=?', key).first<any>()
const put = async (key: string, shop: Shop = 'ml', more: Partial<Fields> = {}) => {
  const link = {
    ml: 'https://meli.la/d',
    tiktok: 'https://www.tiktok.com/t/demo',
    shopee: 'https://shope.ee/demo',
  }[shop]
  await insertOffer(
    env,
    {
      ...blank,
      title: 'Produto',
      text: 'Descrição',
      confirmed: true,
      image: 'demo/fone.jpg',
      sku: key,
      shop,
      link,
      ...more,
    },
    'manual',
    (await cfg(env)).epoch,
    key,
    now,
  ).run()
}
const simulated = () => all(env, "SELECT * FROM deliveries WHERE state='simulated'")
const step = async (min = 15) => {
  now += min * 60000
  await tick(env, now)
}
test('piloto com 9 + 3 entregas, sem vazamento ou duplicidade', async () => {
  for (const [k, v] of [
    ['i1', 'ml'],
    ['i2', 'shopee'],
    ['i3', 'tiktok'],
  ] as const) {
    await put(k, v)
    await approve(env, k, 1, 1, 'test')
  }
  await expect(approve(env, 'i1', 1, 1, 'test')).rejects.toThrow()
  await put('dup', 'ml', { sku: 'i1', link: 'https://meli.la/outro' })
  await expect(approve(env, 'dup', 1, 1, 'test')).rejects.toThrow(/recent_product/)
  expect((await get('dup')).status).toBe('review')
  await tick(env, now)
  expect(await simulated()).toHaveLength(0)
  await sql(env, 'UPDATE settings SET paused=0,daily_max=2').run()
  await Promise.all([tick(env, now), tick(env, now)])
  expect(await simulated()).toHaveLength(3)
  await step(14)
  expect(await simulated()).toHaveLength(3)
  await step(1)
  await step()
  expect(await simulated()).toHaveLength(6)
  await sql(env, 'UPDATE settings SET daily_max=30').run()
  await step()
  expect(await simulated()).toHaveLength(9)
  await put('nao-vazar')
  await approve(env, 'nao-vazar', 1, 1, 'test')
  await sql(env, "UPDATE settings SET paused=1,phase='public',epoch=2,revision=2").run()
  await sql(env, "UPDATE destinations SET active=1 WHERE phase='public'").run()
  await sql(env, 'UPDATE settings SET paused=0').run()
  await step()
  expect(await simulated()).toHaveLength(9)
  for (const [k, v] of [
    ['p1', 'ml'],
    ['p2', 'shopee'],
    ['p3', 'tiktok'],
  ] as const) {
    await put(k, v)
    await expect(approve(env, k, 1, 2, 'test')).rejects.toThrow()
    await approve(env, k, 1, 2, 'test', true)
    await step()
  }
  const deliveries = await simulated()
  expect(deliveries).toHaveLength(12)
  expect(deliveries.filter((t) => t.dest === 'local-3')).toHaveLength(3)
  expect(new Set(deliveries.map((t) => t.pub + t.dest)).size).toBe(12)
}, 30000)
test('não reenfileira uma resposta incerta após reinício', async () => {
  await put('duvida')
  await approve(env, 'duvida', 1, 2, 'test', true)
  now += 16 * 60000
  await tick(env, now, async () => ({ state: 'unknown' }))
  await step()
  expect(await all(env, "SELECT * FROM deliveries WHERE state='unknown' AND tries=1")).toHaveLength(1)
  expect(await simulated()).toHaveLength(12)
}, 15000)
test('bloqueia escrita sem painel, acesso remoto local e webhook sem segredo', async () => {
  const fetchAPI = (url: string, init?: RequestInit, e = env) => app.fetch(new Request(url, init), e)
  expect((await fetchAPI('http://127.0.0.1/api/v1/offers', { method: 'POST' })).status).toBe(403)
  expect((await fetchAPI('https://example.org/api/v1/state')).status).toBe(403)
  expect(
    (
      await fetchAPI(
        'https://example.org/hooks/telegram',
        { method: 'POST', body: '{}' },
        { ...env, MODE: 'pilot', TELEGRAM_SECRET: 'local-test' },
      )
    ).status,
  ).toBe(403)
})
