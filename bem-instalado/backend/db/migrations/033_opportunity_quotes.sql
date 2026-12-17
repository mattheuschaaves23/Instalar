-- Forward only. On rollback keep the nullable column so saved quotes survive.
SET LOCAL lock_timeout = '3s';
ALTER TABLE service_request_interests ADD COLUMN IF NOT EXISTS quote_preview JSONB;
