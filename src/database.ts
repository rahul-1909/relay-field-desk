import pg from 'pg'
import type { Site } from './catalog.ts'

export const db = new pg.Pool({max:6, idleTimeoutMillis:1000, allowExitOnIdle:true})

// Batch 12 inspection count and newest event ID for each card, read in one statement
// so that both come from the same snapshot.
export async function boardInspections(site:Site, cards:string[]) {
  const {rows} = await db.query(`
    SELECT id,
      (SELECT count(*)::int FROM events WHERE period=12 AND site=$1 AND card_id=id) AS inspections,
      (SELECT event_id FROM events WHERE period=12 AND site=$1 AND card_id=id
        ORDER BY recorded_at DESC, event_id DESC LIMIT 1) AS latest
    FROM unnest($2::text[]) AS id`, [site,cards])
  return new Map(rows.map(({id,...summary})=>[id,summary]))
}

const pageSize = 20
export class InvalidCursor extends Error {}

// A cursor is the last row's time in microseconds and its event ID. JavaScript dates stop at
// milliseconds, which would skip rows that PostgreSQL considers slightly older.
function parseCursor(token:string) {
  const [at,id] = /^-?\d{1,16}_-?\d{1,10}$/.test(token) ? token.split('_').map(Number) : []
  if (!Number.isSafeInteger(at) || !(Math.abs(id) <= 2147483647)) throw new InvalidCursor()
  return [at,id]
}

export async function history(site:Site, before:string|null) {
  const cursor = before === null ? [] : parseCursor(before)
  // One extra row shows whether another page exists.
  const {rows} = await db.query(`
    SELECT event_id, recorded_at, card_id, detail,
      (extract(epoch FROM recorded_at)*1000000)::bigint AS micros
    FROM events WHERE site=$1 ${cursor.length
      ? "AND (recorded_at,event_id) < (timestamptz 'epoch' + $2::bigint*interval '1 microsecond', $3::int)" : ''}
    ORDER BY recorded_at DESC, event_id DESC LIMIT ${pageSize+1}`, [site,...cursor])
  const items = rows.slice(0,pageSize)
  const last = items.at(-1)
  const next = rows.length > pageSize ? last.micros+'_'+last.event_id : null
  return {items:items.map(({micros,...item})=>item), next}
}

export async function reserve(site:Site, card:string, key:string) {
  const client = await db.connect()
  let broken:Error|undefined
  try {
    await client.query('BEGIN')
    // Locking the stock row makes requests for one depot and card take turns, in any process.
    // The queries below then see whatever the previous holder committed.
    const {rows:[stock]} = await client.query(
      'SELECT available FROM stock WHERE site=$1 AND card_id=$2 FOR UPDATE',[site,card])
    if (!stock) throw Error('No stock row for '+site+' '+card)
    const args = [site,card,key]
    let {rows:[booking]} = await client.query(
      'SELECT id FROM bookings WHERE site=$1 AND card_id=$2 AND request_key=$3',args)
    if (!booking && stock.available > 0) {
      await client.query(
        'UPDATE stock SET available=available-1 WHERE site=$1 AND card_id=$2',[site,card])
      booking = (await client.query(
        'INSERT INTO bookings(site,card_id,request_key) VALUES ($1,$2,$3) RETURNING id',args)).rows[0]
    }
    await client.query('COMMIT')
    return booking ?? null
  } catch(error) {
    await client.query('ROLLBACK').catch(reason=>{broken=reason})
    throw error
  } finally {
    client.release(broken) // A connection that could not roll back is closed, not reused.
  }
}
