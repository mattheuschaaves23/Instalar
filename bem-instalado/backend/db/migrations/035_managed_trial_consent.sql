-- Additive; old checkouts must not be attributed a version they did not accept.
SET LOCAL lock_timeout = '3s';
ALTER TABLE asaas_managed_trials ADD COLUMN IF NOT EXISTS consent_version VARCHAR(50);
