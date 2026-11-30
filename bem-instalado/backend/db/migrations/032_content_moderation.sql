-- Visibility is separate from marketplace lifecycle. No existing job is
-- cancelled or deleted when a report is resolved.
ALTER TABLE users ADD COLUMN IF NOT EXISTS moderation_hidden_at TIMESTAMPTZ;
ALTER TABLE service_requests ADD COLUMN IF NOT EXISTS moderation_hidden_at TIMESTAMPTZ;
ALTER TABLE installer_reviews ADD COLUMN IF NOT EXISTS moderation_hidden_at TIMESTAMPTZ;
CREATE INDEX service_requests_moderation_photos_idx ON service_requests USING GIN (photo_urls);

CREATE TABLE user_ugc_acceptances (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  version VARCHAR(50) NOT NULL,
  accepted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, version)
);

CREATE TABLE user_blocks (
  blocker_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (blocker_user_id, blocked_user_id),
  CHECK (blocker_user_id <> blocked_user_id)
);
CREATE INDEX user_blocks_reverse_idx ON user_blocks (blocked_user_id, blocker_user_id);

CREATE TABLE moderation_reports (
  id SERIAL PRIMARY KEY,
  reporter_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  target_type VARCHAR(24) NOT NULL CHECK (target_type IN ('profile', 'service_request', 'review')),
  target_resource_id INTEGER NOT NULL CHECK (target_resource_id > 0),
  reason VARCHAR(24) NOT NULL CHECK (reason IN ('abuse', 'spam', 'fraud', 'inappropriate', 'privacy', 'other')),
  details VARCHAR(1000),
  status VARCHAR(16) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX moderation_reports_one_open_idx
  ON moderation_reports (reporter_user_id, target_type, target_resource_id) WHERE status = 'open';
CREATE INDEX moderation_reports_queue_idx ON moderation_reports (status, created_at DESC, id DESC);
CREATE INDEX moderation_reports_target_idx ON moderation_reports (target_type, target_resource_id);

CREATE TABLE moderation_decisions (
  id SERIAL PRIMARY KEY,
  report_id INTEGER NOT NULL REFERENCES moderation_reports(id) ON DELETE RESTRICT,
  actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  action VARCHAR(16) NOT NULL CHECK (action IN ('hide', 'restore', 'dismiss')),
  note VARCHAR(500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX moderation_decisions_report_idx ON moderation_decisions (report_id, id DESC);
