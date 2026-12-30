-- Migration for Agent support
ALTER TABLE devices ADD COLUMN is_agent INTEGER DEFAULT 0;
ALTER TABLE cards ADD COLUMN status TEXT DEFAULT 'pending'; -- pending | acked
