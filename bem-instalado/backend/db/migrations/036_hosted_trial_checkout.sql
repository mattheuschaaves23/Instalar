-- Forward only. Pause new checkouts to roll back; retain identity reservations,
-- callbacks and cancellation support. Existing trials retain their unique CPF.
SET LOCAL lock_timeout = '3s';
ALTER TABLE asaas_managed_trials
  ADD COLUMN hosted BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN trial_id BIGINT GENERATED ALWAYS AS IDENTITY,
  ADD CONSTRAINT asaas_trial_unique_identity UNIQUE (account_id, identity_digest);
ALTER TABLE asaas_managed_trials DROP CONSTRAINT asaas_managed_trials_pkey;
ALTER TABLE asaas_managed_trials
  ADD PRIMARY KEY (trial_id),
  ALTER COLUMN identity_digest DROP NOT NULL,
  ALTER COLUMN customer_id DROP NOT NULL,
  ALTER COLUMN verified_at DROP NOT NULL,
  ADD CONSTRAINT asaas_trial_binding CHECK (
    (identity_digest IS NOT NULL AND customer_id IS NOT NULL AND verified_at IS NOT NULL)
    OR (hosted AND customer_id IS NULL AND entitlement_id IS NULL AND NOT trial_confirmed
        AND pro_until IS NULL AND state IN ('eligible','pending','review','abandoned','cancelled')
        AND ((identity_digest IS NULL AND verified_at IS NULL AND state <> 'eligible')
          OR (identity_digest IS NOT NULL AND verified_at IS NOT NULL)))
  );

-- Keep only the identifiers needed to reconcile a late subscription created
-- on an expired/cancelled session after the installer chose to start again.
CREATE TABLE asaas_abandoned_trial_checkouts (
  account_id UUID NOT NULL,
  checkout_id VARCHAR(120) NOT NULL,
  reference VARCHAR(80) NOT NULL UNIQUE,
  archived_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (account_id, checkout_id)
);
