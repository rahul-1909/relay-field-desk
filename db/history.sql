-- Lets each archive page start at its cursor instead of sorting a whole depot.
-- Scanned backwards for newest-first order, so new inspections append at the right-hand edge.
CREATE INDEX IF NOT EXISTS events_history_idx ON events (site, recorded_at, event_id);
