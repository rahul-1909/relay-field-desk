import pg from 'pg'
import {once} from 'node:events'

const check=process.argv[2]
if(check && !['F','G','both'].includes(check)) throw Error('Choose F, G or both')
function report(task:string,pass:boolean) {
  console.log(task, pass?'PASS':'FAIL')
  if(!pass && (check===task||check==='both')) process.exitCode=1
}
const admin = new pg.Client()
await admin.connect()
const schema = 'probe_' + process.pid + '_' + Date.now()
await admin.query('CREATE SCHEMA '+schema)
try {
  await admin.query(`
    SET search_path TO ${schema},public;
    CREATE TABLE stock (LIKE public.stock INCLUDING ALL);
    CREATE TABLE bookings (LIKE public.bookings INCLUDING ALL);
    CREATE SEQUENCE local_id;
    ALTER TABLE bookings ALTER COLUMN id SET DEFAULT nextval('local_id');
    INSERT INTO stock VALUES ('pier','A01',5),('pier','A02',5)`)
  process.env.PGOPTIONS = '-c search_path='+schema+',public'
  const {createDesk} = await import('../src/server.ts')
  const {db} = await import('../src/database.ts')
  const {server} = createDesk()
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  try {
    const address = server.address()
    if (!address || typeof address==='string') throw Error()
    const root = 'http://127.0.0.1:'+address.port+'/api/'
    if(check!=='F') for (const card of ['A01','A02']) {
      const replies = await Promise.all(Array.from({length:16},async (_,i)=>{
        const key = card==='A01' ? 'same' : String(i)
        const res = await fetch(root+'reserve?site=pier&card='+card,
          {method:'POST',headers:{'Idempotency-Key':key}})
        return {status:res.status,id:(await res.json()).id}
      }))
      const result = await admin.query(`
        SELECT available, (SELECT count(*)::int FROM bookings WHERE card_id=$1) AS booked
        FROM stock WHERE card_id=$1`,[card])
      const summary={card,...result.rows[0],success:replies.filter(r=>r.status===200).length,
        conflicts:replies.filter(r=>r.status===409).length,distinctIds:new Set(replies.map(r=>r.id).filter(Boolean)).size}
      console.log(summary)
      const same=card==='A01'
      report('G',summary.available===(same?4:0) && summary.booked===(same?1:5) &&
        summary.success===(same?16:5) && summary.conflicts===(same?0:11) &&
        summary.distinctIds===(same?1:5) && replies.every(r=>r.status!==200 || Number.isInteger(r.id)))
    }
    if(check!=='G') {
      let next=''
      const actual:number[]=[]
      for (let i=0;i<2;i++) {
        const start=performance.now()
        const response=await fetch(root+'history?site=pier'+next)
        if (!response.ok) throw Error('History failed with '+response.status)
        const data=await response.json()
        actual.push(...data.items.map((row:{event_id:number})=>row.event_id))
        next='&before='+encodeURIComponent(data.next)
        console.log({page:i+1,ms:Math.round(performance.now()-start)})
      }
      const expected = (await admin.query("SELECT event_id FROM events WHERE period=12 AND site='pier' ORDER BY recorded_at DESC,event_id DESC LIMIT 40")).rows
      const pages={first40InOrder:actual.length===40 && expected.every((r,i)=>actual[i]===r.event_id),
        missing:expected.filter(r=>!actual.includes(r.event_id)).length}
      console.log(pages)
      report('F',pages.first40InOrder)
    }
  } finally {
    server.close()
    await db.end()
  }
} finally {
  await admin.query('DROP SCHEMA '+schema+' CASCADE')
  await admin.end()
}
