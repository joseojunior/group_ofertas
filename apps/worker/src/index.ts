import { Hono } from 'hono'
import { z } from 'zod'
import { createRemoteJWKSet, jwtVerify } from 'jose'
import {
  fields,
  providers,
  type Source,
  type Destination,
  type Provider,
  type State,
  type Delivery,
} from '../../../packages/contracts'
import { issues, clock } from '../../../packages/domain'
import { linkFor, checkProvider } from '../../../packages/adapters/providers'
import {
  sql,
  cfg,
  approve,
  id,
  all,
  assert,
  audit,
  Problem,
  allowTarget,
  enabled,
  insertOffer,
  unpack,
  type Env,
} from './db'
import { tick } from './queue'
import { saveMedia, validateMedia } from './media'
import { seed } from './demo'
import { imports, receive, sync } from './imports'
import { canManage, describe, integration, resolveCredentials, updateCredentials } from './credentials'
import { Webhook } from 'standardwebhooks'
import { isOrkesio } from '../../../packages/contracts/integrations'
import {
  listGroups,
  groupId,
  serverOrigin,
  inboxes,
  orkesioDirectory,
} from '../../../packages/adapters/groups'

const app = new Hono<{
  Bindings: Env
  Variables: { actor: string; original: Env; revisions: Partial<Record<string, string>> }
}>()
app.onError((err, c) => {
  const reason =
    err instanceof Problem
      ? err.message
      : err instanceof z.ZodError
        ? 'Confira os campos do formulário.'
        : err.message.includes('recent_product')
          ? 'Este produto já foi reservado ou enviado há pouco tempo.'
          : err.message.includes('no_targets')
            ? 'Ative ao menos um destino para esta rodada.'
            : /outdated|UNIQUE constraint/.test(err.message)
              ? 'O registro já existe ou a oferta foi alterada. Atualize a página.'
              : err.message === 'media_limit'
                ? 'Envie até 20 MB.'
                : 'Não foi possível concluir. Confira os dados e tente novamente.'
  const code =
    err instanceof Problem
      ? err.status
      : err instanceof z.ZodError
        ? 422
        : /outdated|recent_product|UNIQUE constraint|no_targets/.test(err.message)
          ? 409
          : 500
  return c.json({ error: reason }, code as 422)
})
const keys = new Map<string, ReturnType<typeof createRemoteJWKSet>>()
app.use('*', async (c, next) => {
  const e = c.env,
    u = new URL(c.req.url)
  c.header('X-Content-Type-Options', 'nosniff')
  c.header('Referrer-Policy', 'no-referrer')
  c.header('Cache-Control', 'no-store')
  c.header(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  )
  if (c.req.path.startsWith('/hooks/')) {
    assert(e.MODE === 'pilot', 'Desativado', 403)
    c.env = (await resolveCredentials(e)).env
    return next()
  }
  if (e.MODE === 'local') {
    assert(['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname), 'Somente acesso local.', 403)
    c.set('actor', 'Equipe local')
  } else {
    assert(e.MODE === 'pilot' && e.ACCESS_TEAM && e.ACCESS_AUD, 'Ambiente desativado', 403)
    const issuer = 'https://' + e.ACCESS_TEAM + '.cloudflareaccess.com'
    if (!keys.has(issuer))
      keys.set(issuer, createRemoteJWKSet(new URL(issuer + '/cdn-cgi/access/certs')))
    const auth = await jwtVerify(c.req.header('Cf-Access-Jwt-Assertion') || '', keys.get(issuer)!, {
      issuer,
      audience: e.ACCESS_AUD,
    }).catch(() => null)
    assert(auth?.payload?.email, 'Autentique-se pelo Cloudflare Access.', 401)
    c.set('actor', String(auth.payload.email))
  }
  if (c.req.method !== 'GET' && c.req.method !== 'HEAD') {
    const origin = c.req.header('Origin')
    assert(
      (!origin || origin === u.origin) && c.req.header('X-Panel') === '1',
      'Origem não autorizada.',
      403,
    )
  }
  if (/^\/api\/v1\/(state|integrations|link|sources)(\/|$)/.test(c.req.path)) {
    const resolved = await resolveCredentials(e)
    c.set('original', e)
    c.set('revisions', resolved.revisions)
    c.env = resolved.env
  }
  await next()
})
app.post('/hooks/:provider', async (c) => {
  const p = c.req.param('provider'),
    e = c.env
  assert(p === 'telegram' || p === 'uazapi' || p === 'orkesio', 'Provedor inválido.', 404)
  assert(Number(c.req.header('content-length') || 0) <= 1024 * 1024, 'Evento muito grande.', 413)
  if (p !== 'telegram' && (p === 'orkesio' || isOrkesio(e.UAZ_URL))) {
    assert(
      isOrkesio(e.UAZ_URL) && e.ORK_INBOX_ID && e.ORK_WEBHOOK_SECRET,
      'Webhook não configurado.',
      403,
    )
    const bytes = await c.req.arrayBuffer()
    assert(bytes.byteLength <= 1024 * 1024, 'Evento muito grande.', 413)
    let event: any
    try {
      event = new Webhook(e.ORK_WEBHOOK_SECRET).verify(
        new Uint8Array(bytes),
        Object.fromEntries(c.req.raw.headers),
      )
    } catch {
      throw new Problem('Assinatura do webhook inválida ou vencida.', 401)
    }
    assert(
      event?.inbox?.id === e.ORK_INBOX_ID && event.id === c.req.header('webhook-id'),
      'Origem do evento inválida.',
      403,
    )
    if (['message.received', 'newsletter.message'].includes(event.type) && event.data?.message)
      await receive(e, 'whatsapp', event)
    return c.json({ ok: true })
  }
  const body = z.record(z.string(), z.unknown()).parse(await c.req.json())
  if (p === 'telegram')
    assert(
      e.TELEGRAM_SECRET && c.req.header('X-Telegram-Bot-Api-Secret-Token') === e.TELEGRAM_SECRET,
      'Não autorizado',
      403,
    )
  else
    assert(
      e.UAZ_TOKEN &&
        e.UAZ_INSTANCE &&
        body.token === e.UAZ_TOKEN &&
        (body.instanceName === e.UAZ_INSTANCE || body.instance === e.UAZ_INSTANCE),
      'Não autorizado',
      403,
    )
  await receive(e, p === 'telegram' ? 'telegram' : 'whatsapp', body)
  return c.json({ ok: true })
})
const api = app.basePath('/api/v1')
api.get('/state', async (c) => {
  const e = c.env
  if (e.MODE === 'local') await seed(e)
  const settings = await cfg(e)
  const [offers, sources, destinations, pubs, deliveries, total, checks] = await Promise.all([
    all(e, 'SELECT * FROM offers WHERE epoch=? ORDER BY created DESC LIMIT 400', settings.epoch),
    all<Source>(e, 'SELECT * FROM sources ORDER BY rowid'),
    all<Destination>(e, 'SELECT * FROM destinations ORDER BY rowid'),
    all(e, 'SELECT * FROM publications ORDER BY created DESC LIMIT 400'),
    all<Delivery>(
      e,
      'SELECT * FROM deliveries WHERE pub IN (SELECT id FROM publications ORDER BY created DESC LIMIT 400)',
    ),
    sql(e, 'SELECT count(*) AS n FROM publications WHERE day=?', clock(Date.now()).day).first<number>(
      'n',
    ),
    all(e, 'SELECT * FROM checks'),
  ])
  const data: State = {
    settings,
    local: e.MODE === 'local',
    enabled: enabled(e),
    user: c.get('actor'),
    sources,
    destinations,
    offers: offers.map(unpack),
    publications: pubs.map((p) => ({
      ...p,
      snapshot: JSON.parse(p.snapshot),
      deliveries: deliveries.filter((d) => d.pub === p.id),
    })),
    today: total || 0,
    canManageCredentials: canManage(e, c.get('actor')),
    credentialsReady: !!e.CREDENTIALS_KEY,
    connections: (['whatsapp', 'telegram', 'ml', 'shopee', 'tiktok'] as const).map((provider) => ({
      ...describe(e, provider, c.get('revisions')[provider], canManage(e, c.get('actor'))),
      ...checks.find((k) => k.provider === provider),
    })),
  }
  return c.json(data)
})
api.post('/media', async (c) => c.json(await saveMedia(c.env, c.req.raw), 201))
api.get('/media/:key', async (c) => {
  const key = c.req.param('key'),
    range = c.req.header('range')
  assert(/^[0-9a-f-]+\.(jpg|png|mp4)$/.test(key), 'Arquivo inválido.')
  const obj = await c.env.MEDIA.get(key, range ? { range: c.req.raw.headers } : {})
  assert(obj, 'Arquivo ausente', 404)
  const h = new Headers({
    'content-type': obj.httpMetadata?.contentType || 'application/octet-stream',
    'accept-ranges': 'bytes',
    'cache-control': 'private, max-age=600',
    'X-Content-Type-Options': 'nosniff',
  })
  if (range && obj.range && 'offset' in obj.range) {
    const start = obj.range.offset || 0,
      len = obj.range.length || obj.size - start
    h.set('Content-Range', `bytes ${start}-${start + len - 1}/${obj.size}`)
    h.set('Content-Length', String(len))
    return new Response(obj.body, { headers: h, status: 206 })
  }
  h.set('Content-Length', String(obj.size))
  return new Response(obj.body, { headers: h })
})
api.post('/link', async (c) => c.json({ link: await linkFor(c.env, fields.parse(await c.req.json())) }))
const input = fields.extend({ epoch: z.number().int(), version: z.number().int().optional() })
api.post('/offers', async (c) => {
  const e = c.env,
    b = await c.req.json(),
    f = fields.parse(b),
    params = input.parse(b)
  const s = await cfg(e),
    actor = c.get('actor')
  assert(s.epoch === params.epoch, 'A rodada mudou. Reabra o formulário.', 409)
  await validateMedia(e, f.video, true)
  await validateMedia(e, f.image, false)
  const key = z.string().uuid().parse(c.req.header('Idempotency-Key'))
  const fingerprint = JSON.stringify({ f, actor, epoch: s.epoch })
  const previous = await sql(e, 'SELECT result FROM requests WHERE id=?', key).first<string>('result')
  if (previous) {
    const existing = JSON.parse(previous)
    assert(existing.fingerprint === fingerprint, 'O conteúdo mudou. Reabra o cadastro.', 409)
    return c.json({ id: existing.id })
  }
  const o = id()
  await e.DB.batch([
    insertOffer(e, f, 'manual', s.epoch, o),
    audit(e, actor, 'create', o),
    sql(
      e,
      'INSERT INTO requests VALUES(?,?,?)',
      key,
      JSON.stringify({ id: o, fingerprint }),
      Date.now(),
    ),
  ])
  return c.json({ id: o }, 201)
})
api.patch('/offers/:id', async (c) => {
  const e = c.env,
    b = input.parse(await c.req.json()),
    f = fields.parse(b),
    key = c.req.param('id')
  await validateMedia(e, f.video, true)
  await validateMedia(e, f.image, false)
  const r = await sql(
    e,
    `UPDATE offers SET data=?,status=?,version=version+1,updated=?
 WHERE id=? AND epoch=? AND epoch=(SELECT epoch FROM settings) AND version=? AND status IN ('review','pending','rejected')`,
    JSON.stringify(f),
    issues(f).length ? 'pending' : 'review',
    Date.now(),
    key,
    b.epoch,
    b.version ?? 0,
  ).run()
  assert(r.meta.changes, 'A oferta mudou. Abra a versão atual.', 409)
  await audit(e, c.get('actor'), 'edit', key).run()
  return c.json({ id: key })
})
api.post('/offers/:id/approve', async (c) => {
  const b = z
    .object({
      version: z.number().int(),
      revision: z.number().int(),
      publicOK: z.boolean().default(false),
    })
    .parse(await c.req.json())
  const prior = await sql(
    c.env,
    'SELECT id FROM publications WHERE offer=? AND version=?',
    c.req.param('id'),
    b.version,
  ).first<string>('id')
  const pub =
    prior ||
    (await approve(c.env, c.req.param('id'), b.version, b.revision, c.get('actor'), b.publicOK))
  return c.json({ id: pub }, 202)
})
api.post('/offers/:id/reject', async (c) => {
  const key = c.req.param('id'),
    b = z.object({ version: z.number() }).parse(await c.req.json())
  const res = await sql(
    c.env,
    `UPDATE offers SET status='rejected',version=version+1 WHERE id=? AND version=? AND status IN ('pending','review')`,
    key,
    b.version,
  ).run()
  assert(res.meta.changes, 'Oferta alterada.', 409)
  await audit(c.env, c.get('actor'), 'reject', key).run()
  return c.json({ ok: true })
})
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
api.patch('/scheduler', async (c) => {
  const e = c.env,
    b = z
      .object({
        start: time,
        end: time,
        daily_max: z.number().int().min(1).max(500),
        interval_min: z.number().int().min(1).max(1440),
        cooldown: z.number().int().min(1).max(720),
        paused: z.number().int().min(0).max(1),
        revision: z.number().int(),
      })
      .parse(await c.req.json())
  assert(b.start < b.end, 'O fim deve ser após o início, no mesmo dia.')
  assert(b.paused || enabled(e), 'Envios externos desabilitados neste ambiente.')
  const r = await sql(
    e,
    'UPDATE settings SET start=?,end=?,daily_max=?,interval_min=?,cooldown=?,paused=?,revision=revision+1 WHERE revision=?',
    b.start,
    b.end,
    b.daily_max,
    b.interval_min,
    b.cooldown,
    b.paused,
    b.revision,
  ).run()
  assert(r.meta.changes, 'Configuração alterada. Atualize.', 409)
  await audit(e, c.get('actor'), b.paused ? 'pause/config' : 'resume/config', 'scheduler').run()
  return c.json({ ok: true })
})
api.post('/rounds/activate', async (c) => {
  const e = c.env,
    { phase, revision } = z
      .object({ phase: z.enum(['internal', 'public']), revision: z.number() })
      .parse(await c.req.json())
  const r = await sql(
    e,
    `UPDATE settings SET phase=?,epoch=epoch+1,revision=revision+1 WHERE revision=? AND paused=1 AND phase<>?
 AND NOT EXISTS(SELECT 1 FROM deliveries WHERE state IN ('sending','unknown'))`,
    phase,
    revision,
    phase,
  ).run()
  assert(r.meta.changes, 'Pause a fila e resolva as entregas em andamento ou a conferir.', 409)
  await audit(e, c.get('actor'), 'activate', phase).run()
  return c.json({ ok: true })
})
api.post('/destinations', async (c) => {
  const b = z
    .object({
      platform: z.enum(['telegram', 'whatsapp']),
      external: z.string().trim().min(1).max(100),
      name: z.string().trim().min(1).max(100),
      kind: z.enum(['group', 'channel']),
    })
    .parse(await c.req.json())
  const phase = b.platform === 'whatsapp' && b.kind === 'channel' ? 'public' : 'internal',
    key = id()
  assert(allowTarget(c.env, b.external), 'ID ausente da lista de testes autorizados.')
  assert(
    b.platform === 'telegram'
      ? /^-\d+$/.test(b.external)
      : b.kind === 'group'
        ? groupId.test(b.external)
        : /^\d+@newsletter$/.test(b.external),
    'Confira o ID do grupo ou canal.',
  )
  await c.env.DB.batch([
    sql(
      c.env,
      'INSERT INTO destinations VALUES(?,?,?,?,?,?,0)',
      key,
      b.name,
      b.platform,
      b.kind,
      b.external,
      phase,
    ),
    audit(c.env, c.get('actor'), 'destination', key),
  ])
  return c.json({ id: key }, 201)
})
api.patch('/destinations/:id', async (c) => {
  const e = c.env,
    key = c.req.param('id'),
    b = z.object({ active: z.boolean(), revision: z.number() }).parse(await c.req.json())
  const d = await sql(e, 'SELECT * FROM destinations WHERE id=?', key).first<Destination>()
  assert(d && (!b.active || allowTarget(e, d.external)), 'Destino inválido.')
  const r = await e.DB.batch([
    sql(
      e,
      `UPDATE destinations SET active=? WHERE id=? AND phase=(SELECT phase FROM settings WHERE revision=? AND paused=1)
 AND (?=0 OR NOT EXISTS(SELECT 1 FROM destinations WHERE active=1 AND platform=? AND kind=? AND id<>?))`,
      +b.active,
      key,
      b.revision,
      +b.active,
      d.platform,
      d.kind,
      key,
    ),
    sql(e, 'UPDATE settings SET revision=revision+1 WHERE changes()>0'),
  ])
  assert(
    r[0].meta.changes,
    'Pause a fila e confira a rodada. O piloto permite um destino de cada tipo.',
    409,
  )
  await audit(e, c.get('actor'), b.active ? 'activate' : 'deactivate', key).run()
  return c.json({ ok: true })
})
api.post('/sources', async (c) => {
  const b = z
      .object({
        name: z.string().trim().min(1).max(100),
        provider: z.enum(['ml', 'shopee', 'tiktok', 'whatsapp', 'telegram']),
        external: z.string().trim().min(1).max(140),
      })
      .parse(await c.req.json()),
    key = id()
  await c.env.DB.batch([
    sql(
      c.env,
      'INSERT INTO sources(id,name,provider,external,active) VALUES(?,?,?,?,1)',
      key,
      b.name,
      b.provider,
      b.external,
    ),
    audit(c.env, c.get('actor'), 'source', key),
  ])
  return c.json({ id: key }, 201)
})
api.patch('/sources/:id', async (c) => {
  const key = c.req.param('id'),
    b = z.object({ active: z.boolean(), auto: z.boolean() }).parse(await c.req.json())
  const r = await sql(
    c.env,
    `UPDATE sources SET active=?,auto=? WHERE id=? AND provider!='manual' AND (?=0 OR (SELECT phase FROM settings)='internal')`,
    +b.active,
    +b.auto,
    key,
    +b.auto,
  ).run()
  assert(r.meta.changes, 'A rodada pública exige revisão manual.')
  await audit(c.env, c.get('actor'), 'source/update', key).run()
  return c.json({ ok: true })
})
api.post('/sources/:id/sync', async (c) => {
  const src = await sql(c.env, 'SELECT * FROM sources WHERE id=?', c.req.param('id')).first<Source>()
  assert(src && ['ml', 'shopee', 'tiktok'].includes(src.provider), 'Selecione uma fonte de loja.')
  return c.json({ count: await sync(c.env, src) })
})
api.on(['PUT', 'DELETE'], '/integrations/:p/credentials', async (c) => {
  const p = integration(c.req.param('p')!)
  await updateCredentials(
    c.get('original'),
    c.env,
    c.get('actor'),
    p,
    await c.req.json(),
    c.req.method === 'DELETE',
  )
  return c.json({ ok: true })
})
api.post('/integrations/whatsapp/inboxes', async (c) => {
  assert(canManage(c.env, c.get('actor')), 'Acesso restrito à administração de integrações.', 403)
  const { url, token } = z
    .object({ url: z.string().trim().min(1).max(300), token: z.string().trim().max(4096).optional() })
    .strict()
    .parse(await c.req.json())
  const origin = serverOrigin(url)
  const credential =
    token || (origin === c.env.UAZ_URL?.replace(/\/$/, '') ? c.env.UAZ_TOKEN : undefined)
  assert(credential, 'Informe o token da inbox para este servidor.')
  return c.json({ inboxes: await inboxes(origin, credential) })
})
api.post('/integrations/whatsapp/groups', async (c) => {
  const { search, offset, force, cursor, kind } = z
    .object({
      search: z.string().trim().max(120).default(''),
      offset: z.number().int().min(0).max(1000000).default(0),
      cursor: z.string().max(2048).optional(),
      kind: z.enum(['group', 'channel']).default('group'),
      force: z.boolean().default(false),
    })
    .parse(await c.req.json())
  if (kind === 'channel') return c.json(await orkesioDirectory(c.env, 'newsletters', search))
  return c.json(await listGroups(c.env, search, offset, force, 40, cursor))
})
api.post('/integrations/:p/check', async (c) => {
  const p = c.req.param('p') as Provider
  assert(Object.hasOwn(providers, p), 'Provedor desconhecido.')
  const note = await checkProvider(c.env, p)
  await sql(c.env, 'INSERT OR REPLACE INTO checks VALUES(?,?,?)', p, note, Date.now()).run()
  return c.json({ note })
})
api.post('/publications/:id/cancel', async (c) => {
  const key = c.req.param('id')
  const r = await sql(
    c.env,
    `UPDATE deliveries SET state='cancelled',note='Cancelada pela equipe' WHERE pub=? AND state IN ('waiting','retry','failed')`,
    key,
  ).run()
  assert(r.meta.changes, 'Nenhuma entrega cancelável.', 409)
  await audit(c.env, c.get('actor'), 'cancel', key).run()
  await sql(
    c.env,
    `UPDATE offers SET status='closed' WHERE id=(SELECT offer FROM publications WHERE id=?) AND NOT EXISTS (SELECT 1 FROM deliveries WHERE pub=? AND state IN ('unknown','sending'))`,
    key,
    key,
  ).run()
  return c.json({ ok: true })
})
api.post('/deliveries/:id/action', async (c) => {
  const key = c.req.param('id'),
    { action } = z.object({ action: z.enum(['retry', 'absent', 'seen']) }).parse(await c.req.json())
  const next = action === 'retry' ? 'retry' : action === 'seen' ? 'accepted' : 'failed'
  const r = await sql(
    c.env,
    `UPDATE deliveries SET state=?,checked=?,note=?,available=? WHERE id=?
 AND ( (?='retry' AND state='failed' AND EXISTS(SELECT 1 FROM publications p,settings s,destinations d WHERE p.id=deliveries.pub AND p.epoch=s.epoch AND d.id=deliveries.dest AND d.active=1)) OR
 (?='seen' AND state IN ('unknown','accepted')) OR (?='absent' AND state='unknown'))`,
    next,
    +(action === 'seen'),
    action === 'seen'
      ? 'Conferida pela equipe'
      : action === 'absent'
        ? 'Ausência confirmada'
        : 'Nova tentativa solicitada',
    Date.now(),
    key,
    action,
    action,
    action,
  ).run()
  assert(r.meta.changes, 'Esta entrega não permite essa ação.', 409)
  await audit(c.env, c.get('actor'), action, key).run()
  return c.json({ ok: true })
})
api.post('/simulate', async (c) => {
  assert(c.env.MODE === 'local', 'Somente local', 403)
  await tick(c.env)
  return c.json({ ok: true })
})
app.all('/api/*', (c) => c.json({ error: 'Rota não encontrada' }, 404))
app.get('*', (c) => c.env.ASSETS.fetch(c.req.raw))
export default {
  fetch: app.fetch,
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    const resolved = env.MODE === 'local' ? env : (await resolveCredentials(env)).env
    ctx.waitUntil(tick(resolved))
    ctx.waitUntil(imports(resolved))
  },
}
