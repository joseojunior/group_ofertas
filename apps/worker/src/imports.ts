import { blank, fields, type Fields, type Source } from '../../../packages/contracts'
import { shopOf, skuOf, issues } from '../../../packages/domain'
import { json, linkFor, tg, uaz, discover } from '../../../packages/adapters/providers'
import { sql, cfg, approve, assert, insertOffer, id, all, type Env, Problem } from './db'
import { remoteFile } from './media'
import { isOrkesio } from '../../../packages/contracts/integrations'
import { inboxHeaders } from '../../../packages/adapters/groups'

type Event = {
  chat: string
  key: string
  text: string
  file?: string
  album?: string
  hasVideo?: boolean
  inbox?: string
}
export function parseEvent(provider: 'whatsapp' | 'telegram', body: any): Event | undefined {
  if (provider === 'telegram') {
    const m = body.channel_post || body.message
    if (!m?.chat?.id || m.from?.is_bot || !m.message_id) return
    return {
      chat: String(m.chat.id),
      key: String(m.message_id),
      text: m.caption || m.text || '',
      file: m.video?.file_id || m.photo?.at(-1)?.file_id,
      album: m.media_group_id,
      hasVideo: !!m.video,
    }
  }
  if (body.inbox && body.data) {
    const m = body.data.message
    if (
      !['message.received', 'newsletter.message'].includes(body.type) ||
      !m?.id ||
      !m.chat_id ||
      m.direction !== 'in' ||
      m.sent_by === 'api' ||
      m.track_source === 'disparo-oferta'
    )
      return
    if (
      !(body.type === 'newsletter.message' ? /^\d+@newsletter$/ : /^\d+(?:-\d+)?@g\.us$/).test(
        m.chat_id,
      )
    )
      return
    return {
      chat: m.chat_id,
      key: String(m.id),
      text: m.text || '',
      file: ['image', 'video'].includes(m.type) ? String(m.id) : undefined,
    }
  }
  const m = body.message
  if (!m || m.fromMe || m.fromme || !m.chatid || !(m.messageid || m.id)) return
  return {
    chat: m.chatid,
    key: String(m.messageid || m.id),
    text: m.text || m.content?.caption || '',
    file: /image|video/i.test(m.mediaType || m.messageType || '') ? m.id || m.messageid : undefined,
  }
}
export function extract(text: string): Fields | undefined {
  const links = Array.from(new Set(text.match(/https:\/\/[^\s<>"*]+/gi) || [])).filter((u) => shopOf(u))
  if (!links.length) return
  const [title, ...rest] = text
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\*/g, '')
    .trim()
    .split('\n')
  const many = links.length > 1
  return {
    ...blank,
    url: many ? '' : links[0],
    sku: many ? '' : skuOf(links[0]) || '',
    shop: shopOf(links[0])!,
    title: title.replace(/^🔥\s*/, '').slice(0, 130),
    text: many
      ? 'Escolha um produto e substitua este texto.\n' + links.join('\n')
      : rest
          .join('\n')
          .replace(/👇\s*Pega aqui:?\s*$/i, '')
          .trim()
          .slice(0, 1300),
  }
}
export async function receive(e: Env, provider: 'whatsapp' | 'telegram', b: any) {
  const ev = parseEvent(provider, b)
  if (!ev || typeof ev.text !== 'string' || (!ev.album && !extract(ev.text))) return
  const src = await sql(
    e,
    'SELECT * FROM sources WHERE active=1 AND provider=? AND external=?',
    provider,
    ev.chat,
  ).first<Source>()
  if (!src) return
  const inbox = provider === 'whatsapp' && isOrkesio(e.UAZ_URL) ? e.ORK_INBOX_ID : undefined
  const key = src.id + ':' + (inbox ? inbox + ':' : '') + (ev.album ? 'album:' + ev.album : ev.key)
  if (inbox) ev.inbox = inbox
  if (
    await sql(
      e,
      'SELECT 1 FROM deliveries t JOIN destinations d ON t.dest=d.id WHERE t.message=? AND d.platform=? AND d.external=?',
      ev.key,
      provider,
      ev.chat,
    ).first()
  )
    return
  const now = Date.now()
  if (ev.album) {
    // Mesclar partes do álbum por ID de mensagem antes de selecionar a mídia.
    await sql(
      e,
      `INSERT INTO events(id,source,epoch,payload,created,updated)
 SELECT ?,?,epoch,?,?,? FROM settings WHERE 1
 ON CONFLICT(id) DO UPDATE SET payload=json_patch(events.payload,excluded.payload),updated=excluded.updated
 WHERE events.state='pending' AND events.epoch=excluded.epoch`,
      key,
      src.id,
      JSON.stringify({ album: true, [ev.key]: ev }),
      now,
      now,
    ).run()
    return
  }
  await sql(
    e,
    `INSERT OR IGNORE INTO events(id,source,epoch,payload,created,updated) SELECT ?,?,epoch,?,?,? FROM settings`,
    key,
    src.id,
    JSON.stringify(ev),
    now,
    now,
  ).run()
}
export function mergeAlbum(payload: Record<string, Event | boolean>): Event {
  const parts = Object.values(payload).filter((v): v is Event => typeof v === 'object')
  const choice = parts.find((p) => p.hasVideo) || parts.find((p) => p.file) || parts[0]
  return {
    ...choice,
    text: parts
      .map((p) => p.text)
      .filter(Boolean)
      .join('\n'),
  }
}
async function capture(e: Env, src: Source, ev: Event) {
  if (!ev.file) return
  if (src.provider === 'telegram') {
    const result = (await json(tg(e, 'getFile') + '?file_id=' + encodeURIComponent(ev.file))).result
    assert(result?.file_path, 'Arquivo ausente')
    return remoteFile(
      e,
      'https://api.telegram.org/file/bot' + e.TELEGRAM_TOKEN + '/' + result.file_path,
      ['api.telegram.org'],
    )
  }
  if (isOrkesio(e.UAZ_URL)) {
    assert(ev.inbox === e.ORK_INBOX_ID, 'A inbox da mensagem foi alterada.')
    const data = await json(uaz(e, 'messages/media'), {
      method: 'POST',
      headers: inboxHeaders(e),
      body: JSON.stringify({ message_id: ev.file }),
    })
    return remoteFile(e, data.url, [new URL(e.UAZ_URL!).hostname, 'orkesio.dev', 'orkesio.com'])
  }
  assert(!ev.inbox, 'A origem desta mensagem foi alterada.')
  const media = await json(uaz(e, 'message/download'), {
    method: 'POST',
    headers: { 'content-type': 'application/json', token: e.UAZ_TOKEN! },
    body: JSON.stringify({ id: ev.file, return_link: true }),
  })
  return remoteFile(e, media.fileURL || media.fileUrl || media.url, [
    new URL(e.UAZ_URL!).hostname,
    'uazapi.com',
  ])
}
async function storeCandidate(e: Env, src: Source, event: string, epoch: number, f: Fields) {
  if (f.url && skuOf(f.url)) {
    const own = await linkFor(e, f).catch(() => null)
    if (own) {
      f.link = own
      f.confirmed = true
    }
  }
  const o = id()
  const s = await cfg(e)
  const ready = fields.parse(f)
  await e.DB.batch([
    insertOffer(e, ready, src.id, epoch, o),
    sql(e, "UPDATE events SET state='done',payload='{}',updated=? WHERE id=?", Date.now(), event),
  ])
  if (src.auto && s.epoch === epoch && s.phase === 'internal' && !issues(ready).length) {
    const active = await sql(
      e,
      'SELECT 1 FROM sources WHERE id=? AND auto=1 AND active=1',
      src.id,
    ).first()
    if (active)
      await approve(e, o, 1, s.revision, 'auto:' + src.id).catch(async () => {
        await sql(
          e,
          `UPDATE sources SET note='Revise a oferta. A liberação automática foi bloqueada.' WHERE id=?`,
          src.id,
        ).run()
      })
  }
}
export async function sync(e: Env, src: Source) {
  const s = await cfg(e),
    now = Date.now()
  assert(src.active, 'Ative a fonte para coletar ofertas.')
  const claim = await sql(
    e,
    'UPDATE sources SET last_sync=? WHERE id=? AND (last_sync IS NULL OR last_sync<?)',
    now,
    src.id,
    now - 60000,
  ).run()
  assert(claim.meta.changes, 'Aguarde um minuto antes da próxima consulta.')
  try {
    const items = await discover(e, src)
    let n = 0
    for (const { f, photo } of items) {
      const key = [src.id, f.sku, f.price, s.epoch].join(':')
      const fresh = await sql(
        e,
        `INSERT OR IGNORE INTO events(id,source,epoch,payload,state,created,updated) VALUES (?,?,?,'{}','processing',?,?)`,
        key,
        src.id,
        s.epoch,
        now,
        now,
      ).run()
      if (!fresh.meta.changes) continue
      if (photo)
        f.image =
          (
            await remoteFile(e, photo, [
              'mlstatic.com',
              'susercontent.com',
              'shopeemobile.com',
              'ibyteimg.com',
              'tiktokcdn.com',
            ]).catch(() => null)
          )?.key || ''
      f.text = 'Confira a disponibilidade e as condições na loja.'
      await storeCandidate(e, src, key, s.epoch, f)
      n++
    }
    await sql(
      e,
      'UPDATE sources SET note=? WHERE id=?',
      n + ' nova(s) oferta(s) na última consulta.',
      src.id,
    ).run()
    return n
  } catch (err) {
    const msg = err instanceof Problem ? err.message : 'Falha na coleta. Confira as permissões.'
    await sql(e, 'UPDATE sources SET note=? WHERE id=?', msg, src.id).run()
    throw new Problem(msg)
  }
}
export async function imports(e: Env) {
  if (e.MODE !== 'pilot') return
  const now = Date.now()
  const jobs = await all(
    e,
    `SELECT ev.id AS job,ev.epoch,ev.payload,s.* FROM events ev JOIN sources s ON ev.source=s.id, settings c WHERE ev.epoch=c.epoch AND ev.state='pending' AND ev.updated<=? AND s.active=1 ORDER BY ev.created LIMIT 4`,
    now - 6000,
  )
  for (const job of jobs) {
    const claim = await sql(
      e,
      `UPDATE events SET state='processing', updated=? WHERE id=? AND state='pending'`,
      now,
      job.job,
    ).run()
    if (!claim.meta.changes) continue
    try {
      const payload = JSON.parse(job.payload)
      const ev: Event = payload.album ? mergeAlbum(payload) : payload
      const differentInbox =
        job.provider === 'whatsapp' && ev.inbox !== (isOrkesio(e.UAZ_URL) ? e.ORK_INBOX_ID : undefined)
      const f = differentInbox ? undefined : extract(ev.text)
      if (!f) {
        await sql(e, "UPDATE events SET state='ignored',payload='{}' WHERE id=?", job.job).run()
        continue
      }
      const m = await capture(e, job, ev).catch(() => null)
      if (m) f[m.video ? 'video' : 'image'] = m.key
      await storeCandidate(e, job, job.job, job.epoch, f)
    } catch {
      await sql(
        e,
        `UPDATE events SET state='failed',note='Falha ao preparar a oferta' WHERE id=?`,
        job.job,
      ).run()
    }
  }
  const src = await sql(
    e,
    `SELECT * FROM sources WHERE active=1 AND provider IN ('tiktok','shopee','ml') AND (last_sync IS NULL OR last_sync<?) ORDER BY last_sync LIMIT 1`,
    now - 900000,
  ).first<Source>()
  if (src) await sync(e, src).catch(() => {})
}
