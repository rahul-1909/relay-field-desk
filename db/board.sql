-- The board counts batch 12 inspections and finds the newest one per depot and card.
-- Including period, which the query filters on, lets both be answered from the index alone.
CREATE INDEX IF NOT EXISTS events_12_board_idx ON events_12 (site, card_id, recorded_at, event_id) INCLUDE (period);
