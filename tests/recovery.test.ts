import { test, expect, beforeAll, afterAll } from 'vitest'
import { getPlatformProxy, unstable_splitSqlQuery } from 'wrangler'
import { readFileSync } from 'node:fs'
import { all, sql, approve, cfg, type Env } from '../apps/worker/src/db'
import { seed } from '../apps/worker/src/demo'
import { tick } from '../apps/worker/src/queue'
import { receive } from '../apps/worker/src/imports'
import app from '../apps/worker/src/index'
let proxy: Awaited<ReturnType<typeof getPlatformProxy<Env>>>
let e: Env
beforeAll(async () => {
  proxy = await getPlatformProxy<Env>({ persist: false })
  e = proxy.env
  for (const q of unstable_splitSqlQuery(
    readFileSync('migrations/0001_pilot.sql', 'utf8') +
      '\n' +
      readFileSync('migrations/0002_connections.sql', 'utf8'),
  ))
    await e.DB.prepare(q).run()
  await seed(e)
}, 30000)
afterAll(async () => {
  await proxy?.dispose()
})
test('429 é repetido só para o destino recusado e aguarda o prazo', async () => {
  await approve(e, 'demo-perfume', 1, 1, 'tester')
  await sql(e, 'UPDATE settings SET paused=0').run()
  const now = Date.parse('2027-02-03T17:00Z')
  const calls: string[] = []
  await tick(e, now, async (_e, d) => {
    calls.push(d.id)
    return d.id === 'local-1' ? { state: 'retry', delay: 120 } : { state: 'accepted', message: '42' }
  })
  await tick(e, now + 60000)
  expect((await all(e, "SELECT * FROM deliveries WHERE state='retry'")).length).toBe(1)
  await tick(e, now + 120000, async (_e, d) => {
    calls.push(d.id)
    return { state: 'accepted', message: '43' }
  })
  expect(calls).toHaveLength(4)
  expect(calls[3]).toBe('local-1')
  expect(await all(e, "SELECT * FROM deliveries WHERE state='accepted'")).toHaveLength(3)
  expect(await all(e, 'SELECT * FROM attempts')).toHaveLength(4)
  await sql(e, 'UPDATE settings SET paused=1').run()
}, 15000)
test('evento próprio e evento repetido não duplicam a captura', async () => {
  await sql(
    e,
    "INSERT INTO sources(id,name,provider,external,active) VALUES('t','Grupo','telegram','-101',1)",
  ).run()
  const ev = {
    message: { chat: { id: -101 }, message_id: 16, caption: 'Produto https://meli.la/demo' },
  }
  await Promise.all([receive(e, 'telegram', ev), receive(e, 'telegram', ev)])
  await receive(e, 'telegram', { message: { ...ev.message, message_id: 17, from: { is_bot: true } } })
  await receive(e, 'telegram', { message: { ...ev.message, message_id: 18, chat: { id: -102 } } })
  expect(await all(e, 'SELECT * FROM events')).toHaveLength(1)
})
test('mudança de destino invalida uma prévia aberta e preserva a versão aprovada', async () => {
  const before = await cfg(e)
  const r = await app.fetch(
    new Request('http://127.0.0.1/api/v1/destinations/local-1', {
      method: 'PATCH',
      headers: { 'X-Panel': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ active: false, revision: before.revision }),
    }),
    e,
  )
  expect(r.status).toBe(200)
  expect((await cfg(e)).revision).toBe(before.revision + 1)
  await expect(approve(e, 'demo-fone', 1, before.revision, 'tester')).rejects.toThrow()
  const pub = await approve(e, 'demo-fone', 1, before.revision + 1, 'tester')
  expect(await all(e, 'SELECT * FROM deliveries WHERE pub=?', pub)).toHaveLength(2)
  expect(await all(e, "SELECT * FROM deliveries WHERE state='accepted'")).toHaveLength(3)
}, 10000)
