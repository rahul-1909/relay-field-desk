import pg from 'pg'
import type { Site } from './catalog.ts'

export const db = new pg.Pool({max:6, idleTimeoutMillis:1000, allowExitOnIdle:true})

export async function inspectionCount(site:Site, card:string) {
  const result = await db.query(
    'SELECT count(*)::int AS total FROM events WHERE period=12 AND site=$1 AND card_id=$2',
    [site,card])
  return result.rows[0].total
}

export async function history(site:Site, before:string|null) {
  const {rows} = await db.query(`
    SELECT event_id, recorded_at, card_id, detail FROM events
    WHERE site=$1 AND ($2::timestamptz IS NULL OR recorded_at < $2)
    ORDER BY recorded_at DESC LIMIT 20`, [site,before])
  return {items:rows, next:rows.at(-1)?.recorded_at ?? null}
}

export async function reserve(site:Site, card:string, key:string) {
  const args = [site,card,key]
  const previous = await db.query(
    'SELECT id FROM bookings WHERE site=$1 AND card_id=$2 AND request_key=$3',args)
  if (previous.rowCount) return previous.rows[0]
  const current = await db.query(
    'SELECT available FROM stock WHERE site=$1 AND card_id=$2',[site,card])
  if (current.rows[0].available <= 0) return null
  await db.query('UPDATE stock SET available=$3 WHERE site=$1 AND card_id=$2',
    [site,card,current.rows[0].available-1])
  const saved = await db.query(
    'INSERT INTO bookings(site,card_id,request_key) VALUES ($1,$2,$3) RETURNING id',args)
  return saved.rows[0]
}

export async function latestInspection(site:Site, card:string) {
  const result = await db.query(
    'SELECT event_id FROM events WHERE period=12 AND site=$1 AND card_id=$2 ORDER BY recorded_at DESC, event_id DESC LIMIT 1',
    [site,card])
  return result.rows[0]?.event_id ?? null
}
