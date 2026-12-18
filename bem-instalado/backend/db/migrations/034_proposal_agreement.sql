-- Expand only. Rollback: restore the previous app; preserve signed agreements.
-- No guessed terms or retroactive acceptance for proposals already in flight.
SET LOCAL lock_timeout = '3s';
ALTER TABLE service_proposals
  ADD COLUMN IF NOT EXISTS conditions JSONB,
  ADD COLUMN IF NOT EXISTS revision INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS accepted_terms_version VARCHAR(50),
  ADD COLUMN IF NOT EXISTS accepted_snapshot JSONB;
