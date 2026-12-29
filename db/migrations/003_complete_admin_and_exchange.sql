-- Cellio Shared Backend — Migration 003: Complete Admin & Linked Exchange Transactions
-- Adds device exchange records, returns/refunds, inspection partners,
-- payments/commissions ledger, subscriptions, notifications, and staff roles.

CREATE TABLE IF NOT EXISTS exchange_records (
  id                       TEXT PRIMARY KEY,
  code                     TEXT NOT NULL UNIQUE,
  consumer_user_id         TEXT NOT NULL REFERENCES users(id),
  new_listing_id           TEXT NOT NULL REFERENCES b2c_listings(id),
  new_device_price_paise   BIGINT NOT NULL CHECK (new_device_price_paise >= 0),
  old_device_brand         TEXT NOT NULL,
  old_device_model         TEXT NOT NULL,
  old_device_condition     TEXT NOT NULL,
  dealer_business_id       TEXT REFERENCES businesses(id),
  buyback_offer_paise      BIGINT CHECK (buyback_offer_paise IS NULL OR buyback_offer_paise >= 0),
  effective_upgrade_paise  BIGINT CHECK (effective_upgrade_paise IS NULL OR effective_upgrade_paise >= 0),
  linked_reservation_id    TEXT REFERENCES reservations(id),
  linked_c2b_request_id    TEXT REFERENCES c2b_requests(id),
  status                   TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'offered', 'approved', 'completed', 'cancelled')),
  created_at               TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS inspection_partners (
  id                 TEXT PRIMARY KEY,
  name               TEXT NOT NULL,
  locality_id        TEXT NOT NULL REFERENCES localities(id),
  specialization     TEXT NOT NULL,
  kyb_status         TEXT NOT NULL DEFAULT 'pending',
  completed_checks   INTEGER NOT NULL DEFAULT 0,
  active             BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS payments_ledger (
  id                 TEXT PRIMARY KEY,
  reference_type     TEXT NOT NULL CHECK (reference_type IN ('reservation', 'b2b_order', 'repair', 'commission', 'subscription', 'refund')),
  reference_id       TEXT NOT NULL,
  business_id        TEXT REFERENCES businesses(id),
  amount_paise       BIGINT NOT NULL,
  commission_paise   BIGINT NOT NULL DEFAULT 0,
  mode               TEXT NOT NULL DEFAULT 'counter_upi',
  status             TEXT NOT NULL DEFAULT 'recorded' CHECK (status IN ('recorded', 'pending', 'refunded', 'failed')),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS returns_refunds (
  id                 TEXT PRIMARY KEY,
  entity_type        TEXT NOT NULL,
  entity_id          TEXT NOT NULL,
  consumer_user_id   TEXT REFERENCES users(id),
  reason             TEXT NOT NULL,
  refund_paise       BIGINT NOT NULL DEFAULT 0 CHECK (refund_paise >= 0),
  status             TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'approved', 'rejected', 'refunded')),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS merchant_subscriptions (
  id                 TEXT PRIMARY KEY,
  business_id        TEXT NOT NULL REFERENCES businesses(id),
  plan_code          TEXT NOT NULL,
  monthly_fee_paise  BIGINT NOT NULL DEFAULT 0,
  status             TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'past_due', 'cancelled')),
  started_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notifications_log (
  id                 TEXT PRIMARY KEY,
  user_id            TEXT REFERENCES users(id),
  business_id        TEXT REFERENCES businesses(id),
  channel            TEXT NOT NULL DEFAULT 'in_app',
  title              TEXT NOT NULL,
  message            TEXT NOT NULL,
  read_at            TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_exchange_consumer ON exchange_records (consumer_user_id, status);
CREATE INDEX IF NOT EXISTS idx_payments_ref ON payments_ledger (reference_type, reference_id);
CREATE INDEX IF NOT EXISTS idx_returns_status ON returns_refunds (status);
CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications_log (user_id, created_at DESC);
