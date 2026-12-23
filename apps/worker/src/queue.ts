import { clock, within } from '../../../packages/domain'
import type { Destination, Delivery, Fields } from '../../../packages/contracts'
import { publish, type Outcome } from '../../../packages/adapters/providers'
import { cfg, sql, enabled, allowTarget, id, type Env } from './db'

// O banco e o mensageiro não compartilham uma transação. Uma tentativa sem
// resposta permanece bloqueada até a conferência da equipe.
export async function tick(e: Env, now = Date.now(), send = publish) {
  const { day } = clock(now)
  await e.DB.batch([
    sql(e, 'UPDATE settings SET last_tick=?', now),
    sql(
      e,
      `UPDATE deliveries SET state='unknown',note='Verifique a entrega interrompida' WHERE state='sending' AND touched<?`,
      now - 120000,
    ),
    sql(
      e,
      `UPDATE deliveries SET state='cancelled',note='Promoção vencida' WHERE state IN ('waiting','retry') AND pub IN
 (SELECT id FROM publications WHERE json_extract(snapshot,'$.expires') BETWEEN 1 AND ?)`,
      now,
    ),
    sql(
      e,
      `UPDATE offers SET status='closed' WHERE status='queued' AND NOT EXISTS
 (SELECT 1 FROM publications p JOIN deliveries t ON p.id=t.pub WHERE p.offer=offers.id AND t.state IN ('waiting','sending','retry','unknown','failed'))`,
    ),
  ])
  const s = await cfg(e)
  if (!within(s, now) || !enabled(e)) return
  // A reserva é feita por uma só instrução, inclusive com cron concorrente.
  await sql(
    e,
    `UPDATE publications SET started=?,day=? WHERE id=(
 SELECT p.id FROM publications p JOIN settings s ON p.epoch=s.epoch
 WHERE s.paused=0 AND s.revision=? AND p.started IS NULL
 AND EXISTS (SELECT 1 FROM deliveries t WHERE t.pub=p.id AND t.state='waiting')
 AND NOT EXISTS (SELECT 1 FROM publications WHERE started>? - s.interval_min*60000)
 AND (SELECT count(*) FROM publications WHERE day=?)<s.daily_max
 ORDER BY p.created,p.id LIMIT 1) AND started IS NULL`,
    now,
    day,
    s.revision,
    now,
    day,
  ).run()
  for (let i = 0; i < 6; i++) {
    const t = await sql(
      e,
      `UPDATE deliveries SET state='sending',touched=?,tries=tries+1 WHERE id=(
 SELECT t.id FROM deliveries t JOIN publications p ON t.pub=p.id JOIN destinations d ON d.id=t.dest
 JOIN settings s ON s.epoch=p.epoch WHERE s.revision=? AND s.paused=0 AND d.active=1 AND d.phase=s.phase
 AND p.started IS NOT NULL AND t.state IN ('waiting','retry') AND t.available<=?
 ORDER BY t.available,p.started LIMIT 1) RETURNING *`,
      now,
      s.revision,
      now,
    ).first<Delivery>()
    if (!t) break
    const attempt = id()
    await sql(
      e,
      'INSERT INTO attempts(id,delivery,n,created) VALUES(?,?,?,?)',
      attempt,
      t.id,
      t.tries,
      now,
    ).run()
    const row = await sql(
      e,
      `SELECT d.*,p.snapshot FROM destinations d,publications p,settings s
 WHERE d.id=? AND p.id=? AND d.active=1 AND d.phase=s.phase AND s.epoch=p.epoch AND s.paused=0 AND s.revision=?`,
      t.dest,
      t.pub,
      s.revision,
    ).first<Destination & { snapshot: string }>()
    let result: Outcome
    if (!row || !allowTarget(e, row.external))
      result = { state: 'failed', note: 'Destino ou fila alterados antes da chamada.' }
    else {
      const f: Fields = JSON.parse(row.snapshot)
      try {
        result = await send(e, row, f, t.id)
      } catch {
        result = { state: 'unknown', note: 'Não foi possível confirmar o envio.' }
      }
    }
    if (result.state === 'retry' && t.tries >= 3) result.state = 'failed'
    const next = now + 1000 * Math.max(1, result.delay || (t.tries === 1 ? 60 : 300))
    await e.DB.batch([
      sql(
        e,
        `UPDATE deliveries SET state=?,message=?,note=?,available=?,touched=? WHERE id=? AND state='sending' AND tries=?`,
        result.state,
        result.message ?? null,
        result.note ?? null,
        next,
        now,
        t.id,
        t.tries,
      ),
      sql(
        e,
        'UPDATE attempts SET result=?,note=? WHERE id=?',
        result.state,
        result.note ?? null,
        attempt,
      ),
    ])
  }
  await sql(
    e,
    `UPDATE offers SET status='closed' WHERE status='queued' AND NOT EXISTS (SELECT 1 FROM publications p JOIN deliveries t ON p.id=t.pub WHERE p.offer=offers.id AND t.state IN ('waiting','retry','sending','unknown','failed'))`,
  ).run()
}
