-- One booking per depot, card and request key.
-- Earlier versions could store repeats, which would block the unique index. Keep the first booking,
-- which is the one a replay should return, and move the rest aside for someone to review.
-- Stock is left alone, because the old code did not record how many units the repeats consumed.
SELECT to_regclass('bookings_request_idx') IS NULL AS needs_index \gset
\if :needs_index
  LOCK TABLE bookings IN SHARE ROW EXCLUSIVE MODE;
  CREATE TABLE IF NOT EXISTS bookings_repeats (LIKE bookings);
  WITH repeats AS (
    DELETE FROM bookings b USING bookings first
    WHERE (b.site,b.card_id,b.request_key)=(first.site,first.card_id,first.request_key) AND b.id>first.id
    RETURNING b.*
  )
  INSERT INTO bookings_repeats SELECT DISTINCT * FROM repeats;
  CREATE UNIQUE INDEX bookings_request_idx ON bookings (site, card_id, request_key);
\endif
