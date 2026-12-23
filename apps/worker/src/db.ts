import type { Offer, Fields, Settings } from '../../../packages/contracts'
import { issues, product } from '../../../packages/domain'
export type Env = {
  DB: D1Database
  MEDIA: R2Bucket
  ASSETS: Fetcher
  MODE: string
  CREDENTIALS_KEY?: string
  CREDENTIAL_ADMINS?: string
  R2_ENDPOINT?: string
  R2_KEY?: string
  R2_SECRET?: string
  ACCESS_TEAM?: string
  ACCESS_AUD?: string
  TEST_TARGETS?: string
  ENABLE_PILOT?: string
  TELEGRAM_TOKEN?: string
  TELEGRAM_SECRET?: string
  UAZ_URL?: string
  UAZ_TOKEN?: string
  UAZ_INSTANCE?: string
  ORK_INBOX_ID?: string
  ORK_WEBHOOK_SECRET?: string
  ML_TOKEN?: string
  SHOPEE_ID?: string
  SHOPEE_SECRET?: string
  TIKTOK_KEY?: string
  TIKTOK_SECRET?: string
  TIKTOK_TOKEN?: string
}
export const id = (): string => crypto.randomUUID()
export const sql = (e: Env, q: string, ...args: any[]) => e.DB.prepare(q).bind(...args)
export const all = async <T = any>(e: Env, q: string, ...args: any[]) =>
  (await sql(e, q, ...args).all<T>()).results
export const cfg = (e: Env) =>
  sql(e, 'SELECT * FROM settings')
    .first<Settings>()
    .then((s) => s!)
export class Problem extends Error {
  constructor(
    message: string,
    public status = 422,
  ) {
    super(message)
  }
}
export function assert(ok: unknown, message: string, code = 422): asserts ok {
  if (!ok) throw new Problem(message, code)
}
export const unpack = (o: any): Offer => {
  const { data, ...row } = o
  return { ...JSON.parse(data), ...row }
}
export const audit = (e: Env, actor: string, action: string, entity: string) =>
  sql(
    e,
    'INSERT INTO audit(created,actor,action,entity) VALUES (?,?,?,?)',
    Date.now(),
    actor,
    action,
    entity,
  )
export function insertOffer(
  e: Env,
  o: Fields,
  source: string,
  epoch: number,
  key = id(),
  now = Date.now(),
) {
  return sql(
    e,
    'INSERT INTO offers(id,source,epoch,status,data,created,updated) VALUES(?,?,?,?,?,?,?)',
    key,
    source,
    epoch,
    issues(o, now).length ? 'pending' : 'review',
    JSON.stringify(o),
    now,
    now,
  )
}
export async function approve(
  e: Env,
  key: string,
  version: number,
  revision: number,
  actor: string,
  publicOK = false,
) {
  const row = await sql(e, 'SELECT * FROM offers WHERE id=?', key).first()
  assert(row, 'Oferta não encontrada.', 404)
  const f: Fields = JSON.parse(row.data as string)
  const problems = issues(f)
  assert(problems.length === 0, problems[0])
  const now = Date.now(),
    pub = id()
  const [result] = await e.DB.batch([
    sql(
      e,
      `INSERT INTO publications(id,offer,version,epoch,snapshot,created,actor,product)
 SELECT ?,o.id,o.version,o.epoch,o.data,?,?,? FROM offers o,settings s
 WHERE o.id=? AND o.version=? AND o.data=? AND s.revision=? AND (s.phase='internal' OR ?=1)`,
      pub,
      now,
      actor,
      product(f),
      key,
      version,
      row.data,
      revision,
      +publicOK,
    ),
    sql(
      e,
      `INSERT INTO audit(created,actor,action,entity) SELECT ?,?,'approve',id FROM publications WHERE id=?`,
      now,
      actor,
      pub,
    ),
  ])
  assert(result.meta.changes, 'A oferta ou os destinos mudaram. Atualize a prévia.', 409)
  return pub
}
export const allowTarget = (e: Env, external: string) =>
  e.MODE === 'local' ||
  !!e.TEST_TARGETS?.split(',')
    .map((s) => s.trim())
    .includes(external)
export const enabled = (e: Env) =>
  e.MODE === 'local' || (e.MODE === 'pilot' && e.ENABLE_PILOT === 'yes')
