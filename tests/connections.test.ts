import { getPlatformProxy, unstable_splitSqlQuery } from 'wrangler'
import { readFileSync } from 'node:fs'
import { afterEach, beforeAll, afterAll, expect, it, vi } from 'vitest'
import { base64url } from 'jose'
import app from '../apps/worker/src/index'
import { Webhook } from 'standardwebhooks'
import { imports } from '../apps/worker/src/imports'
import { all, sql, type Env } from '../apps/worker/src/db'
import { canManage, resolveCredentials } from '../apps/worker/src/credentials'
import { inboxes, orkesioDirectory, listGroups } from '../packages/adapters/groups'
import { type State } from '../packages/contracts'

let mf: Awaited<ReturnType<typeof getPlatformProxy<Env>>>
let env: Env
const secret = 'token-somente-para-o-teste'
const origin = 'https://teste.uazapi.com'
beforeAll(async () => {
  mf = await getPlatformProxy<Env>({ persist: false })
  env = {
    DB: mf.env.DB,
    MEDIA: mf.env.MEDIA,
    ASSETS: mf.env.ASSETS,
    MODE: 'local',
    CREDENTIALS_KEY: base64url.encode(crypto.getRandomValues(new Uint8Array(32))),
  }
  for (const path of ['0001_pilot', '0002_connections']) {
    for (const statement of unstable_splitSqlQuery(readFileSync('migrations/' + path + '.sql', 'utf8')))
      await env.DB.prepare(statement).run()
  }
}, 30000)
afterEach(() => vi.unstubAllGlobals())
afterAll(async () => mf?.dispose())
const request = (path: string, body?: unknown, method = 'POST', headers = { 'X-Panel': '1' }) =>
  app.fetch(
    new Request('http://127.0.0.1/api/v1/' + path, {
      method: body ? method : 'GET',
      headers: { ...headers, 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    }),
    env,
  )
const route = 'integrations/whatsapp/credentials'
const values = { UAZ_URL: origin, UAZ_TOKEN: secret }
it('protege credenciais, mantém o token na edição e remove a configuração local', async () => {
  const saved = await request(route, { revision: '', values }, 'PUT')
  expect(saved.status).toBe(200)
  expect(await saved.text()).not.toContain(secret)
  const state = (await (await request('state')).json()) as State
  const c = state.connections[0]
  expect(c.configured).toBe(true)
  expect(c.display.UAZ_URL).toBe(origin)
  expect(JSON.stringify(state)).not.toContain(secret)
  expect(JSON.stringify(await all(env, 'SELECT * FROM credentials'))).not.toContain(secret)
  expect(JSON.stringify(await all(env, 'SELECT * FROM audit'))).not.toContain(secret)
  expect(
    (
      await request(
        route,
        { revision: c.revision, values: { UAZ_URL: 'https://outro.uazapi.com' } },
        'PUT',
      )
    ).status,
  ).toBe(422)
  expect(
    (await request(route, { revision: c.revision, values: { UAZ_INSTANCE: 'principal' } }, 'PUT'))
      .status,
  ).toBe(200)
  expect((await resolveCredentials(env)).env.UAZ_TOKEN).toBe(secret)
  expect((await request(route, { revision: c.revision }, 'DELETE')).status).toBe(409)
  const revision = (await resolveCredentials(env)).revisions.whatsapp
  expect((await request(route, { revision }, 'DELETE')).status).toBe(200)
  expect((await resolveCredentials(env)).env.UAZ_TOKEN).toBeUndefined()
}, 12000)
it('bloqueia o acesso indevido e a troca para servidor inválido', async () => {
  for (const url of [
    'http://127.0.0.1',
    'https://usuario@outro.uazapi.com',
    'https://exemplo.net',
    'https://teste.uazapi.com/path',
    'http://teste.uazapi.com',
  ]) {
    expect(
      (await request(route, { revision: '', values: { ...values, UAZ_URL: url } }, 'PUT')).status,
    ).toBe(422)
  }
  expect(canManage({ ...env, MODE: 'pilot' }, 'outra@empresa.com')).toBe(false)
  expect((await request(route, { revision: '', values }, 'PUT', { 'X-Panel': '0' })).status).toBe(403)
})
it('consulta a lista sem participantes, filtra JIDs e envia somente nome, ID e permissão', async () => {
  const fn = vi.fn(async () =>
    Response.json({
      groups: [
        { JID: '123-456@g.us', Name: 'Achados', Participants: [{ Phone: 'privado' }] },
        { JID: '123-456@g.us', Name: 'Repetido' },
        { JID: '44@s.whatsapp.net', Name: 'Contato' },
        { JID: '55@newsletter', Name: 'Canal' },
        { JID: '777@g.us', Name: 'Outro grupo' },
      ],
      pagination: { hasMore: true, nextOffset: 80 },
    }),
  )
  vi.stubGlobal('fetch', fn)
  const result = await listGroups(
    { ...env, ...values, MODE: 'pilot', TEST_TARGETS: '123-456@g.us' },
    'ofertas',
    40,
  )
  expect(result).toEqual({
    groups: [
      { jid: '123-456@g.us', name: 'Achados', allowed: true },
      { jid: '777@g.us', name: 'Outro grupo', allowed: false },
    ],
    nextOffset: 80,
  })
  expect(fn).toHaveBeenCalledWith(
    origin + '/group/list',
    expect.objectContaining({
      method: 'POST',
      headers: expect.objectContaining({ token: secret }),
      body: JSON.stringify({
        search: 'ofertas',
        offset: 40,
        limit: 40,
        force: false,
        noParticipants: true,
      }),
    }),
  )
  expect(fn).toHaveBeenCalledTimes(1)
})
it('suporta GET legado apenas quando POST não existe e não expõe erros do provedor', async () => {
  const fn = vi
    .fn()
    .mockResolvedValueOnce(new Response('', { status: 405 }))
    .mockResolvedValueOnce(
      Response.json([
        { JID: '123@g.us', Name: 'Promoção' },
        { JID: '456@g.us', Name: 'Família' },
      ]),
    )
    .mockResolvedValueOnce(new Response(secret, { status: 403 }))
  vi.stubGlobal('fetch', fn)
  const page = await listGroups({ ...env, ...values }, 'promocao')
  expect(page.groups.map((g) => g.jid)).toEqual(['123@g.us'])
  await expect(listGroups({ ...env, ...values })).rejects.toThrow('recusou o token')
  expect(fn).toHaveBeenCalledTimes(3)
})

const ork = 'https://painel.orkesio.dev'
it('consulta /access/me com o token e usa apenas inboxes do WhatsApp Web', async () => {
  const fn = vi.fn().mockResolvedValue(
    Response.json({
      inboxes: [
        { inbox_id: 'a1', name: 'Vendas', channel: 'whatsapp_web', account: 'dado-privado' },
        { inbox_id: 'a2', name: 'Outra', channel: 'whatsapp_business' },
        { inbox_id: 'a1', name: 'Repetida', channel: 'whatsapp_web' },
      ],
    }),
  )
  vi.stubGlobal('fetch', fn)
  expect(await inboxes('painel', secret)).toEqual([{ id: 'a1', name: 'Vendas' }])
  expect(fn).toHaveBeenCalledWith(
    ork + '/access/me',
    expect.objectContaining({ headers: { token: secret }, method: 'GET' }),
  )
  await expect(inboxes('https://painel.orkesio.dev.outro.net', secret)).rejects.toThrow()
  expect(fn).toHaveBeenCalledTimes(1)
})
it('consulta /groups com cursor opaco e nunca retrocede para a API anterior em erros', async () => {
  const fn = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        groups: [{ id: '123@g.us', name: 'Vendas', announce: true, is_admin: false }],
        next_cursor: 'op+/2',
      }),
    )
    .mockResolvedValueOnce(Response.json({ groups: [] }))
    .mockResolvedValueOnce(new Response(secret, { status: 403 }))
  vi.stubGlobal('fetch', fn)
  const e = { ...env, UAZ_URL: ork, UAZ_TOKEN: secret, ORK_INBOX_ID: 'a1' }
  const page = await listGroups(e, 'loja', 0, true)
  expect(page.groups[0]).toMatchObject({ jid: '123@g.us', name: 'Vendas', readOnly: true })
  expect(page.nextCursor).toBe('op+/2')
  await listGroups(e, 'loja', 0, false, 40, page.nextCursor!)
  const [url, init] = fn.mock.calls[1]
  expect(new URL(url).pathname).toBe('/groups')
  expect(init.headers).toMatchObject({ token: secret, inboxid: 'a1' })
  expect(Object.fromEntries(new URL(url).searchParams)).toMatchObject({
    cursor: 'op+/2',
    participants: 'false',
    search: 'loja',
  })
  expect(new URL(fn.mock.calls[0][0]).searchParams.get('refresh')).toBe('true')
  await expect(listGroups(e)).rejects.toThrow('não permite')
  expect(fn).toHaveBeenCalledTimes(3)
})
it('lista canais sem expor dados dos participantes e distingue administradores', async () => {
  const fn = vi.fn().mockResolvedValue(
    Response.json({
      newsletters: [
        { id: '123@newsletter', name: 'Canal A', role: 'owner' },
        { id: '456@newsletter', name: 'Canal B', role: 'subscriber' },
      ],
    }),
  )
  vi.stubGlobal('fetch', fn)
  const result = await orkesioDirectory(
    { ...env, UAZ_URL: ork, UAZ_TOKEN: secret, ORK_INBOX_ID: 'a1' },
    'newsletters',
    'canal',
  )
  expect(result.groups.map((g) => g.readOnly)).toEqual([false, true])
  expect(fn.mock.calls[0][0]).toBe(ork + '/newsletters')
})
it('verifica assinatura e inbox, ignora eventos repetidos e importa mídia pela rota nova', async () => {
  const signKey = 'whsec_' + btoa('a'.repeat(24))
  const e = {
    ...env,
    MODE: 'pilot',
    UAZ_URL: ork,
    UAZ_TOKEN: secret,
    ORK_INBOX_ID: 'a1',
    ORK_WEBHOOK_SECRET: signKey,
  }
  await sql(
    env,
    "INSERT INTO sources(id,name,provider,external,active) VALUES('src','Fonte','whatsapp','123@g.us',1)",
  ).run()
  const deliver = async (inbox = 'a1', alter = false, time = new Date(), type = 'message.received') => {
    const body = JSON.stringify({
      type,
      id: 'evt-test',
      inbox: { id: inbox },
      data: {
        message: {
          id: 'mid',
          chat_id: '123@g.us',
          direction: 'in',
          type: 'image',
          text: 'Produto\nTexto\nhttps://meli.la/item',
        },
      },
    })
    const signed = new Webhook(signKey).sign('evt-test', time, body)
    return app.fetch(
      new Request('https://example.org/hooks/orkesio', {
        method: 'POST',
        headers: {
          'webhook-id': 'evt-test',
          'webhook-timestamp': String(Math.floor(time.getTime() / 1000)),
          'webhook-signature': signed,
        },
        body: body + (alter ? ' ' : ''),
      }),
      e,
    )
  }
  expect((await deliver('a1', true)).status).toBe(401)
  expect((await deliver('a1', false, new Date(0))).status).toBe(401)
  expect((await deliver('a2')).status).toBe(403)
  expect((await deliver('a1', false, new Date(), 'message.sent')).status).toBe(200)
  expect(await all(e, 'SELECT * FROM events')).toHaveLength(0)
  expect((await deliver()).status).toBe(200)
  expect((await deliver()).status).toBe(200)
  expect(await all(e, 'SELECT * FROM events')).toHaveLength(1)
  await sql(env, 'UPDATE events SET updated=0').run()
  const fn = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ url: ork + '/files/1.jpg' }))
    .mockResolvedValueOnce(new Response(readFileSync('apps/web/public/demo/fone.jpg')))
  vi.stubGlobal('fetch', fn)
  await imports(e)
  expect(fn.mock.calls[0][0]).toBe(ork + '/messages/media')
  expect(fn.mock.calls[0][1].headers.inboxid).toBe('a1')
  expect(JSON.parse(fn.mock.calls[0][1].body)).toEqual({ message_id: 'mid' })
  expect(await all(e, "SELECT id FROM media WHERE mime='image/jpeg'")).toHaveLength(1)
}, 15000)

it('limita a busca ao servidor salvo e desvincula o webhook ao trocar a inbox', async () => {
  const signature = 'whsec_' + btoa('s'.repeat(24))
  const newValues = {
    UAZ_URL: 'painel',
    UAZ_TOKEN: secret,
    ORK_INBOX_ID: 'a1',
    ORK_WEBHOOK_SECRET: signature,
  }
  const saved = await request(route, { revision: '', values: newValues }, 'PUT')
  expect(saved.status).toBe(200)
  const snapshot = (await (await request('state')).json()) as State
  const c = snapshot.connections.find((c) => c.provider === 'whatsapp')!
  expect(c.display).toEqual({ UAZ_URL: ork, ORK_INBOX_ID: 'a1' })
  expect(c.orkesio).toBe(true)
  expect(JSON.stringify(snapshot)).not.toContain(secret)
  expect(JSON.stringify(snapshot)).not.toContain(signature)
  const fn = vi
    .fn()
    .mockResolvedValue(
      Response.json({ inboxes: [{ inbox_id: 'a1', channel: 'whatsapp_web', name: 'Grupo' }] }),
    )
  vi.stubGlobal('fetch', fn)
  const endpoint = 'integrations/whatsapp/inboxes'
  expect((await request(endpoint, { url: 'outro' })).status).toBe(422)
  expect(
    (
      await request(
        route,
        { revision: c.revision, values: { UAZ_URL: 'outro', ORK_INBOX_ID: 'a1' } },
        'PUT',
      )
    ).status,
  ).toBe(422)
  expect(fn).not.toHaveBeenCalled()
  expect((await request(endpoint, { url: 'painel.orkesio.dev/' })).status).toBe(200)
  expect(fn).toHaveBeenCalledWith(
    ork + '/access/me',
    expect.objectContaining({ headers: { token: secret } }),
  )
  expect(
    (await request(route, { revision: c.revision, values: { ORK_INBOX_ID: 'a2' } }, 'PUT')).status,
  ).toBe(200)
  const changed = await resolveCredentials({
    ...env,
    UAZ_URL: ork,
    ORK_INBOX_ID: 'a1',
    ORK_WEBHOOK_SECRET: signature,
  })
  expect(changed.env.ORK_INBOX_ID).toBe('a2')
  expect(changed.env.ORK_WEBHOOK_SECRET).toBeUndefined()
  expect((await request(route, { revision: changed.revisions.whatsapp }, 'DELETE')).status).toBe(200)
}, 15000)
