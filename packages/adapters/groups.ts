import { allowTarget, assert, Problem, type Env } from '../../apps/worker/src/db'
import { isOrkesio, normalizedOrigin, type GroupPage, type Inbox } from '../contracts/integrations'

export function serverOrigin(raw: string, configuredOrigin?: string) {
  let u: URL
  try {
    u = new URL(normalizedOrigin(raw))
  } catch {
    throw new Problem('Informe a URL HTTPS da Orkesio ou da UAZAPI.')
  }
  const host = /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.uazapi\.com$/.test(u.hostname)
  const custom = configuredOrigin && configuredOrigin.replace(/\/$/, '') === u.origin
  assert(
    u.protocol === 'https:' &&
      !u.port &&
      !u.search &&
      !u.hash &&
      u.pathname === '/' &&
      !u.username &&
      !u.password &&
      (host || custom || isOrkesio(u.origin)),
    'Use o servidor HTTPS da Orkesio ou da UAZAPI, como https://empresa.orkesio.dev. Domínios próprios precisam ser definidos no servidor.',
  )
  return u.origin
}
export const groupId = /^\d+(?:-\d+)?@g\.us$/
export async function listGroups(
  e: Env,
  search = '',
  offset = 0,
  force = false,
  limit = 40,
  cursor?: string,
): Promise<GroupPage> {
  assert(e.UAZ_TOKEN && e.UAZ_URL, 'Configure a URL e o token da instância em Integrações.')
  const base = serverOrigin(e.UAZ_URL, e.UAZ_URL)
  if (isOrkesio(base)) return orkesioDirectory(e, 'groups', search, limit, cursor, force)
  const controller = AbortSignal.timeout(15000)
  const headers = { 'content-type': 'application/json', token: e.UAZ_TOKEN }
  try {
    const args = { search, offset, limit, force, noParticipants: true }
    const common = { headers, redirect: 'error' as const, signal: controller }
    let response = await fetch(base + '/group/list', {
      ...common,
      method: 'POST',
      body: JSON.stringify(args),
    })
    // Servidores antigos ainda oferecem GET, que pode ignorar a paginação.
    const legacy = [404, 405].includes(response.status)
    if (legacy)
      response = await fetch(
        base + '/group/list?noParticipants=true' + (force ? '&force=true' : ''),
        common,
      )
    if ([401, 403].includes(response.status))
      throw new Problem('A UAZAPI recusou o token. Confira o token da instância.', 422)
    if (response.status === 429)
      throw new Problem('Limite de consultas da UAZAPI. Aguarde um pouco e tente novamente.', 429)
    assert(
      response.ok,
      'A UAZAPI não conseguiu listar os grupos. Confira se o WhatsApp está conectado.',
      502,
    )
    const data: any = await response.json()
    const rows = Array.isArray(data) ? data : (data?.groups ?? data?.data?.groups ?? data?.data)
    assert(
      !data?.error && Array.isArray(rows),
      'Resposta inesperada da UAZAPI. Confira a conexão da instância.',
      502,
    )
    const seen = new Set<string>()
    const groups: GroupPage['groups'] = []
    for (const item of rows) {
      const jid = String(item?.JID ?? item?.jid ?? item?.id ?? item?.chatid ?? '')
        .trim()
        .toLowerCase()
      if (!groupId.test(jid) || seen.has(jid)) continue
      seen.add(jid)
      const name =
        String(item?.Name ?? item?.name ?? item?.subject ?? '')
          .trim()
          .slice(0, 100) || jid
      groups.push({ name, jid, allowed: allowTarget(e, jid) })
    }
    const p = data?.pagination ?? data?.data?.pagination
    if (legacy || !p) {
      const norm = (s: string) =>
        s
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
      const filtered = groups.filter((g) => norm(g.name + ' ' + g.jid).includes(norm(search)))
      return {
        groups: filtered.slice(offset, offset + limit),
        nextOffset: filtered.length > offset + limit ? offset + limit : null,
      }
    }
    const next = Number(p.nextOffset ?? offset + rows.length)
    const more = p.hasMore ?? next < Number(p.totalRecords)
    return { groups, nextOffset: more && Number.isSafeInteger(next) && next > offset ? next : null }
  } catch (err) {
    if (err instanceof Problem) throw err
    throw new Problem(
      controller.aborted
        ? 'A UAZAPI demorou a responder. Tente novamente.'
        : 'Não foi possível consultar a UAZAPI. Confira a URL e a conexão da instância.',
      502,
    )
  }
}

export function inboxHeaders(e: Env) {
  assert(e.UAZ_TOKEN && e.ORK_INBOX_ID, 'Informe o token e escolha a inbox da Orkesio.')
  return { token: e.UAZ_TOKEN, inboxid: e.ORK_INBOX_ID, 'content-type': 'application/json' }
}
async function orkesioGet(url: URL, headers: Record<string, string>) {
  try {
    const response = await fetch(url.toString(), {
      method: 'GET',
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    })
    if (response.status === 401) throw new Problem('Token inválido. Verifique o acesso à Orkesio.', 422)
    if (response.status === 403)
      throw new Problem('O token não permite esta consulta na inbox selecionada.', 403)
    if (response.status === 429)
      throw new Problem('Limite de consultas atingido. Aguarde antes de tentar de novo.', 429)
    if (response.status === 404 && url.pathname === '/access/me')
      throw new Problem(
        'Busca de inboxes indisponível. Confira o servidor ou informe o ID da inbox manualmente.',
        422,
      )
    if (response.status === 400)
      throw new Problem('A Orkesio recusou a consulta. Confira o ID da inbox e os filtros.', 422)
    assert(response.ok, 'A Orkesio não respondeu como esperado. Confira o servidor e a conexão.', 502)
    const data: any = await response.json()
    assert(data && !data.error, 'Resposta inválida da Orkesio.', 502)
    return data
  } catch (err) {
    if (err instanceof Problem) throw err
    throw new Problem('Falha ao consultar a Orkesio. Confira o servidor e tente novamente.', 502)
  }
}
export async function inboxes(origin: string, token: string) {
  const base = serverOrigin(origin)
  assert(isOrkesio(base), 'Informe o subdomínio da Orkesio.')
  assert(token && !/[\r\n\0]/.test(token), 'Informe o token da inbox.')
  const data = await orkesioGet(new URL('/access/me', base), { token })
  assert(Array.isArray(data.inboxes), 'Resposta sem inboxes. Confira o acesso na Orkesio.', 502)
  const seen = new Set<string>()
  const entries: Inbox[] = []
  for (const item of data.inboxes) {
    const id = item?.inbox_id
    if (
      typeof id !== 'string' ||
      !/^[\w-]{1,128}$/.test(id) ||
      seen.has(id) ||
      (item.channel && item.channel !== 'whatsapp_web')
    )
      continue
    seen.add(id)
    entries.push({ id, name: String(item.name || id).slice(0, 100) })
  }
  return entries
}
export async function orkesioDirectory(
  e: Env,
  kind: 'groups' | 'newsletters',
  search: string,
  limit = 40,
  cursor?: string,
  refresh = false,
): Promise<GroupPage> {
  assert(e.UAZ_URL && isOrkesio(e.UAZ_URL), 'Configure o servidor da Orkesio.')
  const url = new URL('/' + kind, serverOrigin(e.UAZ_URL))
  const channel = kind === 'newsletters'
  if (!channel) {
    url.searchParams.set('limit', String(limit))
    url.searchParams.set('participants', 'false')
    if (search) url.searchParams.set('search', search)
    if (cursor) url.searchParams.set('cursor', cursor)
    if (refresh && !cursor) url.searchParams.set('refresh', 'true')
  }
  const data = await orkesioGet(url, inboxHeaders(e))
  assert(Array.isArray(data[kind]), 'A Orkesio não retornou uma lista válida.', 502)
  const groups: GroupPage['groups'] = []
  const seen = new Set<string>()
  const norm = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
  for (const item of data[kind]) {
    const jid = String(item?.id || '').toLowerCase()
    if (!(channel ? /^\d+@newsletter$/ : groupId).test(jid) || seen.has(jid)) continue
    const name =
      String(item.name || jid)
        .trim()
        .slice(0, 100) || jid
    if (channel && !norm(name + ' ' + jid).includes(norm(search))) continue
    const readOnly = channel
      ? !['owner', 'admin'].includes(item.role)
      : item.is_member === false || (item.announce === true && item.is_admin !== true)
    groups.push({ jid, name, allowed: allowTarget(e, jid), readOnly })
    seen.add(jid)
  }
  const next = data.next_cursor
  return {
    groups,
    nextOffset: null,
    nextCursor: !channel && typeof next === 'string' && next && next !== cursor ? next : null,
  }
}
