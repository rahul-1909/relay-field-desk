BEGIN;
SELECT pg_advisory_xact_lock(701204);
CREATE TABLE IF NOT EXISTS seed_version (version integer PRIMARY KEY);
SELECT EXISTS (SELECT FROM seed_version WHERE version=1) AS ready \gset
\if :ready
  \echo 'Archive already loaded'
\else
  CREATE TABLE events (
    period integer NOT NULL,
    event_id integer NOT NULL,
    site text NOT NULL,
    card_id text NOT NULL,
    recorded_at timestamptz NOT NULL,
    detail text NOT NULL
  ) PARTITION BY LIST (period);

  DO $$
  DECLARE m integer;
  BEGIN
    FOR m IN 1..12 LOOP
      RAISE NOTICE 'Loading batch % of 12', m;
      EXECUTE format('CREATE TABLE events_%s PARTITION OF events FOR VALUES IN (%s)',m,m);
      INSERT INTO events
      SELECT m, (m-1)*1008000+n+1,
        CASE WHEN n%72 < 48 THEN 'pier' ELSE 'ridge' END,
        'A'||lpad((n%24+1)::text,2,'0'),
        timestamptz '2025-01-01 00:00:00+00' + ((m-1)*21000+n/48)*interval '1 minute',
        'Inspection '||n||' / '||repeat(md5((n+m)::text),4)
      FROM generate_series(0,1007999) AS n;
    END LOOP;
  END $$;
  CREATE TABLE stock (site text, card_id text, available integer NOT NULL, PRIMARY KEY(site,card_id));
  INSERT INTO stock SELECT site,'A'||lpad(i::text,2,'0'),5
    FROM (VALUES ('pier'),('ridge')) AS s(site) CROSS JOIN generate_series(1,24) AS i;
  CREATE TABLE bookings (id serial PRIMARY KEY, site text, card_id text, request_key text);
  ANALYZE events;
  INSERT INTO seed_version VALUES (1);
\endif
\ir history.sql
\ir bookings.sql
\ir board.sql
COMMIT;
-- Index-only scans need the visibility map, which only VACUUM writes. Quick once it is up to date.
VACUUM (ANALYZE) events_12;
SELECT pg_size_pretty(pg_database_size(current_database())) AS database_size;
