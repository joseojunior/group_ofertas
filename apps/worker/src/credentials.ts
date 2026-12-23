import { CompactEncrypt, compactDecrypt, base64url } from 'jose'
import { z } from 'zod'
import {
  credentialFields,
  isOrkesio,
  type Integration,
  type CredentialValues,
  type CredentialField,
  type Connection,
} from '../../../packages/contracts/integrations'
import { serverOrigin } from '../../../packages/adapters/groups'
import { all, assert, audit, sql, Problem, id, type Env } from './db'

type Row = { provider: Integration; revision: string; envelope: string }
const encoder = new TextEncoder()
export function integration(p: string): Integration {
  assert(Object.hasOwn(credentialFields, p), 'Integração desconhecida.', 404)
  return p as Integration
}
function masterKey(e: Env) {
  assert(
    e.CREDENTIALS_KEY && /^[a-zA-Z0-9_-]{43}$/.test(e.CREDENTIALS_KEY),
    'Configure CREDENTIALS_KEY no servidor para salvar credenciais.',
    503,
  )
  return base64url.decode(e.CREDENTIALS_KEY)
}
export function canManage(e: Env, actor: string) {
  return (
    e.MODE === 'local' ||
    !!e.CREDENTIAL_ADMINS?.split(',').some((mail) => mail.trim().toLowerCase() === actor.toLowerCase())
  )
}
function names(p: Integration): readonly CredentialField[] {
  return credentialFields[p]
}
function select(e: CredentialValues, p: Integration) {
  const values: CredentialValues = {}
  for (const k of names(p)) if (e[k]) values[k] = e[k]
  return values
}
export async function resolveCredentials(e: Env) {
  const rows = await all<Row>(e, 'SELECT provider,revision,envelope FROM credentials')
  const values: CredentialValues = {}
  const revisions: Partial<Record<Integration, string>> = {}
  for (const row of rows) {
    try {
      const { plaintext, protectedHeader } = await compactDecrypt(row.envelope, masterKey(e), {
        keyManagementAlgorithms: ['dir'],
        contentEncryptionAlgorithms: ['A256GCM'],
      })
      assert(
        protectedHeader.kid === row.provider + ':' + row.revision,
        'Registro de integração inválido.',
      )
      const parsed = JSON.parse(new TextDecoder().decode(plaintext))
      const subset = select(parsed, row.provider)
      if (subset.UAZ_URL) serverOrigin(subset.UAZ_URL, e.UAZ_URL)
      if (row.provider === 'whatsapp') {
        const host = subset.UAZ_URL ?? e.UAZ_URL
        const differentServer = host?.replace(/\/$/, '') !== e.UAZ_URL?.replace(/\/$/, '')
        // Nunca combinar o servidor de uma conta com credenciais de outra.
        if (differentServer) {
          values.UAZ_TOKEN = undefined
          values.UAZ_INSTANCE = undefined
          values.ORK_INBOX_ID = undefined
        }
        if (isOrkesio(host)) {
          values.UAZ_INSTANCE = undefined
          if (differentServer || (subset.ORK_INBOX_ID && subset.ORK_INBOX_ID !== e.ORK_INBOX_ID))
            values.ORK_WEBHOOK_SECRET = undefined
        } else {
          values.ORK_INBOX_ID = undefined
          values.ORK_WEBHOOK_SECRET = undefined
        }
      }
      Object.assign(values, subset)
      revisions[row.provider] = row.revision
    } catch {
      throw new Problem('Não foi possível abrir as integrações. Confira a chave do servidor.', 503)
    }
  }
  return { env: { ...e, ...values } as Env, revisions }
}
export function describe(
  e: Env,
  p: Integration,
  revision: string | undefined,
  admin: boolean,
): Connection {
  const present = names(p).filter((k) => !!e[k])
  const orkesio = p === 'whatsapp' && isOrkesio(e.UAZ_URL)
  const required = names(p).filter(
    (k) =>
      !['UAZ_INSTANCE', 'TELEGRAM_SECRET', 'ORK_WEBHOOK_SECRET'].includes(k) &&
      (k !== 'ORK_INBOX_ID' || orkesio),
  )
  return {
    provider: p,
    orkesio,
    revision: revision || '',
    configured: required.every((k) => present.includes(k)),
    present: admin ? present : [],
    saved: !!revision,
    display:
      admin && p === 'whatsapp'
        ? { UAZ_URL: e.UAZ_URL, UAZ_INSTANCE: e.UAZ_INSTANCE, ORK_INBOX_ID: e.ORK_INBOX_ID }
        : {},
  }
}
export async function updateCredentials(
  base: Env,
  e: Env,
  actor: string,
  p: Integration,
  input: unknown,
  remove = false,
) {
  assert(canManage(base, actor), 'Acesso restrito à administração de integrações.', 403)
  const b = z
    .object({
      revision: z.string().max(50),
      values: z.record(z.string(), z.string().trim().max(4096)).optional(),
    })
    .strict()
    .parse(input)
  const stored = await sql(base, 'SELECT revision FROM credentials WHERE provider=?', p).first<string>(
    'revision',
  )
  assert((stored || '') === b.revision, 'As credenciais mudaram. Reabra o formulário.', 409)
  const clearCheck = sql(base, 'DELETE FROM checks WHERE provider=?', p)
  if (remove) {
    assert(stored, 'Não há credenciais do painel para remover.')
    const [deleted] = await base.DB.batch([
      sql(base, 'DELETE FROM credentials WHERE provider=? AND revision=?', p, stored),
      clearCheck,
      audit(base, actor, 'credentials/remove', p),
    ])
    assert(deleted.meta.changes, 'As credenciais mudaram. Reabra o formulário.', 409)
    return
  }
  const edits = b.values ?? {}
  const entries = Object.entries(edits)
  assert(
    entries.length &&
      entries.every(([k, v]) => names(p).includes(k as CredentialField) && v && !/[\r\n\0]/.test(v)),
    'Confira os campos das credenciais.',
  )
  const values: CredentialValues = { ...select(e, p), ...edits }
  if (p === 'whatsapp') {
    const url = serverOrigin(values.UAZ_URL || '', base.UAZ_URL)
    const changedServer = url !== e.UAZ_URL?.replace(/\/$/, '')
    if (changedServer)
      assert(edits.UAZ_TOKEN, 'Ao trocar o servidor, informe novamente o token de acesso.')
    if (isOrkesio(url)) {
      if (changedServer) assert(edits.ORK_INBOX_ID, 'Selecione a inbox do novo servidor.')
      assert(
        values.ORK_INBOX_ID && /^[\w-]{1,128}$/.test(values.ORK_INBOX_ID),
        'Escolha uma inbox ou informe seu ID.',
      )
      if (edits.ORK_WEBHOOK_SECRET)
        assert(
          /^whsec_[A-Za-z0-9+/]{32}$/.test(edits.ORK_WEBHOOK_SECRET),
          'Confira o segredo fornecido na criação do webhook.',
        )
      if ((changedServer || values.ORK_INBOX_ID !== e.ORK_INBOX_ID) && !edits.ORK_WEBHOOK_SECRET)
        delete values.ORK_WEBHOOK_SECRET
      delete values.UAZ_INSTANCE
    } else {
      if (changedServer && !edits.UAZ_INSTANCE) delete values.UAZ_INSTANCE
      delete values.ORK_INBOX_ID
      delete values.ORK_WEBHOOK_SECRET
    }
    values.UAZ_URL = url
  }
  assert(
    describe({ ...e, ...values }, p, undefined, true).configured,
    'Preencha as credenciais obrigatórias.',
  )
  // Somente valores inseridos pelo painel ficam no D1. Os segredos de ambiente permanecem no servidor.
  const overrides: CredentialValues = {}
  for (const key of names(p)) if (values[key] && values[key] !== base[key]) overrides[key] = values[key]
  if (p === 'whatsapp') {
    // Vincule as credenciais do painel ao servidor e à inbox mesmo se os padrões mudarem.
    overrides.UAZ_URL = values.UAZ_URL
    overrides.ORK_INBOX_ID = values.ORK_INBOX_ID
    const otherServer = values.UAZ_URL !== base.UAZ_URL?.replace(/\/$/, '')
    if (otherServer) {
      overrides.UAZ_TOKEN = values.UAZ_TOKEN
      overrides.UAZ_INSTANCE = values.UAZ_INSTANCE
    }
    if (otherServer || values.ORK_INBOX_ID !== base.ORK_INBOX_ID)
      overrides.ORK_WEBHOOK_SECRET = values.ORK_WEBHOOK_SECRET
  }
  const revision = id()
  const envelope = await new CompactEncrypt(encoder.encode(JSON.stringify(overrides)))
    .setProtectedHeader({ alg: 'dir', enc: 'A256GCM', kid: p + ':' + revision })
    .encrypt(masterKey(base))
  const write = stored
    ? sql(
        base,
        'UPDATE credentials SET envelope=?,revision=?,updated=? WHERE provider=? AND revision=?',
        envelope,
        revision,
        Date.now(),
        p,
        stored,
      )
    : sql(
        base,
        'INSERT INTO credentials(provider,envelope,revision,updated) VALUES(?,?,?,?)',
        p,
        envelope,
        revision,
        Date.now(),
      )
  const [result] = await base.DB.batch([write, clearCheck, audit(base, actor, 'credentials/update', p)])
  assert(result.meta.changes, 'As credenciais mudaram. Reabra o formulário.', 409)
}
