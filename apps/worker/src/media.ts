import { fileType } from '../../../packages/domain'
import { sql, assert, id, type Env } from './db'
export async function saveMedia(e: Env, res: Response | Request) {
  const limit = 20 * 1024 * 1024
  assert(
    res.body && Number(res.headers.get('content-length') || 0) <= limit,
    'Envie um arquivo de até 20 MB.',
  )
  const reader = res.body.getReader(),
    chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > limit) {
      await reader.cancel()
      throw new Error('media_limit')
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const c of chunks) {
    bytes.set(c, offset)
    offset += c.byteLength
  }
  const mime = fileType(bytes)
  assert(mime, 'Use MP4, JPEG ou PNG.')
  const video = mime === 'video/mp4'
  assert(video || size <= 5 * 1024 * 1024, 'A foto deve ter até 5 MB.')
  const key = id() + (video ? '.mp4' : mime === 'image/jpeg' ? '.jpg' : '.png')
  await e.MEDIA.put(key, bytes, {
    httpMetadata: { contentType: mime },
    onlyIf: { etagDoesNotMatch: '*' },
  })
  await sql(e, 'INSERT INTO media VALUES(?,?,?,?)', key, mime, size, Date.now()).run()
  return { key, video }
}
export async function remoteFile(e: Env, url: string, hosts: string[]) {
  const u = new URL(url)
  assert(
    u.protocol === 'https:' &&
      !u.username &&
      !u.password &&
      !u.port &&
      hosts.some((host) => u.hostname === host || u.hostname.endsWith('.' + host)),
    'Origem de mídia inválida.',
  )
  const res = await fetch(u, { redirect: 'error', signal: AbortSignal.timeout(20000) })
  assert(res.ok, 'Arquivo indisponível.')
  return saveMedia(e, res)
}
export async function validateMedia(e: Env, key: string, video: boolean) {
  if (!key) return
  if (
    e.MODE === 'local' &&
    !video &&
    /^demo\/(perfume|fone|tenis|relogio|camera|bolsa|cafe|creme)\.jpg$/.test(key)
  )
    return
  const row = await sql(e, 'SELECT mime FROM media WHERE id=?', key).first<{ mime: string }>()
  assert(row && row.mime.startsWith(video ? 'video/' : 'image/'), 'Mídia indisponível ou incompatível.')
}
