-- Cellio Shared Backend — Migration 002: Ecosystem Expansion
-- Canonical ranking weights, Find It For Me procurement requests,
-- Digital Khata credit-limit ledger, Market Feed stock sync,
-- multi-channel inventory deductions, and business metrics.

CREATE TABLE IF NOT EXISTS ranking_configs (
  id                TEXT PRIMARY KEY DEFAULT 'global',
  price_w           NUMERIC(5,2) NOT NULL DEFAULT 25 CHECK (price_w >= 0 AND price_w <= 100),
  delivery_w        NUMERIC(5,2) NOT NULL DEFAULT 15 CHECK (delivery_w >= 0 AND delivery_w <= 100),
  reliability_w     NUMERIC(5,2) NOT NULL DEFAULT 15 CHECK (reliability_w >= 0 AND reliability_w <= 100),
  reviews_w         NUMERIC(5,2) NOT NULL DEFAULT 10 CHECK (reviews_w >= 0 AND reviews_w <= 100),
  benefits_w        NUMERIC(5,2) NOT NULL DEFAULT 10 CHECK (benefits_w >= 0 AND benefits_w <= 100),
  inv_accuracy_w    NUMERIC(5,2) NOT NULL DEFAULT 10 CHECK (inv_accuracy_w >= 0 AND inv_accuracy_w <= 100),
  cancellations_w   NUMERIC(5,2) NOT NULL DEFAULT 5  CHECK (cancellations_w >= 0 AND cancellations_w <= 100),
  distance_w        NUMERIC(5,2) NOT NULL DEFAULT 5  CHECK (distance_w >= 0 AND distance_w <= 100),
  fair_exposure_w   NUMERIC(5,2) NOT NULL DEFAULT 5  CHECK (fair_exposure_w >= 0 AND fair_exposure_w <= 100),
  updated_by        TEXT REFERENCES users(id),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT ranking_weights_sum_100 CHECK (
    price_w + delivery_w + reliability_w + reviews_w + benefits_w +
    inv_accuracy_w + cancellations_w + distance_w + fair_exposure_w = 100
  )
);

CREATE TABLE IF NOT EXISTS find_it_for_me_requests (
  id                TEXT PRIMARY KEY,
  consumer_user_id  TEXT NOT NULL REFERENCES users(id),
  product_query     TEXT NOT NULL,
  budget_max_paise  BIGINT CHECK (budget_max_paise IS NULL OR budget_max_paise >= 0),
  locality_id       TEXT NOT NULL REFERENCES localities(id),
  urgency           TEXT NOT NULL DEFAULT 'same_day' CHECK (urgency IN ('urgent_1h', 'same_day', 'flexible')),
  status            TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'quoted', 'accepted', 'closed')),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS find_it_for_me_responses (
  id                TEXT PRIMARY KEY,
  request_id        TEXT NOT NULL REFERENCES find_it_for_me_requests(id) ON DELETE CASCADE,
  business_id       TEXT NOT NULL REFERENCES businesses(id),
  response_type     TEXT NOT NULL CHECK (response_type IN ('available_now', 'can_arrange', 'alternative')),
  price_paise       BIGINT NOT NULL CHECK (price_paise >= 0),
  eta_mins          INTEGER NOT NULL CHECK (eta_mins > 0),
  note              TEXT DEFAULT '',
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS khata_accounts (
  id                        TEXT PRIMARY KEY,
  business_id               TEXT NOT NULL REFERENCES businesses(id),
  counterparty_business_id  TEXT REFERENCES businesses(id),
  counterparty_label        TEXT NOT NULL,
  credit_limit_paise        BIGINT NOT NULL CHECK (credit_limit_paise >= 0),
  outstanding_paise         BIGINT NOT NULL DEFAULT 0 CHECK (outstanding_paise >= 0),
  status                    TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'frozen', 'closed')),
  updated_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT khata_within_limit CHECK (outstanding_paise <= credit_limit_paise)
);

CREATE TABLE IF NOT EXISTS khata_entries (
  id                TEXT PRIMARY KEY,
  khata_account_id  TEXT NOT NULL REFERENCES khata_accounts(id) ON DELETE CASCADE,
  entry_type        TEXT NOT NULL CHECK (entry_type IN ('debit', 'payment')),
  amount_paise      BIGINT NOT NULL CHECK (amount_paise > 0),
  note              TEXT DEFAULT '',
  created_by        TEXT REFERENCES users(id),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS market_feed_posts (
  id                   TEXT PRIMARY KEY,
  business_id          TEXT NOT NULL REFERENCES businesses(id),
  linked_listing_id    TEXT REFERENCES b2c_listings(id) ON DELETE SET NULL,
  caption              TEXT NOT NULL,
  availability_status  TEXT NOT NULL DEFAULT 'available' CHECK (availability_status IN ('available', 'unavailable', 'expired')),
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS inventory_channel_movements (
  id                 TEXT PRIMARY KEY,
  inventory_unit_id  TEXT NOT NULL REFERENCES inventory_units(id) ON DELETE CASCADE,
  business_id        TEXT NOT NULL REFERENCES businesses(id),
  channel            TEXT NOT NULL CHECK (channel IN ('retail', 'wholesale', 'walk_in', 'repair_use', 'restock')),
  qty_delta          INTEGER NOT NULL,
  qty_after          INTEGER NOT NULL CHECK (qty_after >= 0),
  reference_id       TEXT,
  created_by         TEXT REFERENCES users(id),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_fifm_locality_status ON find_it_for_me_requests (locality_id, status);
CREATE INDEX IF NOT EXISTS idx_khata_business ON khata_accounts (business_id);
CREATE INDEX IF NOT EXISTS idx_feed_listing ON market_feed_posts (linked_listing_id);
CREATE INDEX IF NOT EXISTS idx_channel_mov_unit ON inventory_channel_movements (inventory_unit_id, created_at DESC);
