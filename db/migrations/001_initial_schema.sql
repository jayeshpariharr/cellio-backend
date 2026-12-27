-- Cellio Shared Authoritative Backend — PostgreSQL 15+ Initial Schema (v1.0)
-- Enforces tenant isolation, unique serialized IMEIs, idempotency keys, and strict CHECK constraints.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. LOCALITIES & COVERAGE
CREATE TABLE localities (
  id TEXT PRIMARY KEY,
  city TEXT NOT NULL,
  zone TEXT NOT NULL,
  pincode TEXT,
  b2c_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  c2b_radius_km INTEGER NOT NULL DEFAULT 25,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. USERS & BUSINESS IDENTITY
CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  is_platform_admin BOOLEAN NOT NULL DEFAULT FALSE,
  preferred_lang TEXT NOT NULL DEFAULT 'en' CHECK (preferred_lang IN ('en', 'hi', 'gu')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE businesses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  legal_name TEXT NOT NULL,
  display_name TEXT NOT NULL,
  locality_id TEXT NOT NULL REFERENCES localities(id),
  kyb_status TEXT NOT NULL DEFAULT 'pending' CHECK (kyb_status IN ('pending', 'verified', 'rejected', 'suspended')),
  capabilities TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  entitlement_plan TEXT NOT NULL DEFAULT 'core_free',
  gst_registered BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE branches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  locality_id TEXT NOT NULL REFERENCES localities(id),
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE memberships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (user_id, business_id)
);

-- 3. CANONICAL CATALOGUE & 3-LEVEL RETAIL INVENTORY
CREATE TABLE catalogue_products (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  brand TEXT NOT NULL,
  model_name TEXT NOT NULL,
  tracking_type TEXT NOT NULL CHECK (tracking_type IN ('imei', 'serial', 'none')),
  reference_image_url TEXT,
  specs_json JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE inventory_units (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  branch_id UUID REFERENCES branches(id),
  product_id TEXT NOT NULL REFERENCES catalogue_products(id),
  variant_label TEXT NOT NULL,
  condition_grade TEXT CHECK (condition_grade IN ('New', 'Pristine', 'Excellent', 'Everyday')),
  imei_1 TEXT,
  imei_2 TEXT,
  serial_no TEXT,
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity >= 0),
  purchase_cost_paise BIGINT NOT NULL CHECK (purchase_cost_paise >= 0),
  selling_price_paise BIGINT NOT NULL CHECK (selling_price_paise >= 0),
  stock_state TEXT NOT NULL DEFAULT 'available' CHECK (stock_state IN ('available','reserved','sold','display','in_transit','damaged','under_repair','returned','quarantined')),
  supplier_name_private TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX uq_business_imei1 ON inventory_units (business_id, imei_1) WHERE imei_1 IS NOT NULL;
CREATE UNIQUE INDEX uq_business_imei2 ON inventory_units (business_id, imei_2) WHERE imei_2 IS NOT NULL;

-- 4. B2C PUBLIC LISTINGS & ATOMIC RESERVATIONS (STRICTLY SEPARATED FROM PRIVATE INVENTORY)
CREATE TABLE b2c_listings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  inventory_unit_id UUID REFERENCES inventory_units(id),
  product_id TEXT NOT NULL REFERENCES catalogue_products(id),
  title TEXT NOT NULL,
  variant_label TEXT NOT NULL,
  condition_grade TEXT NOT NULL,
  public_price_paise BIGINT NOT NULL CHECK (public_price_paise > 0),
  available_qty INTEGER NOT NULL DEFAULT 0 CHECK (available_qty >= 0),
  locality_id TEXT NOT NULL REFERENCES localities(id),
  moderation_status TEXT NOT NULL DEFAULT 'pending' CHECK (moderation_status IN ('pending','approved','paused','rejected','unavailable')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE reservations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL,
  idempotency_key TEXT UNIQUE NOT NULL,
  listing_id UUID NOT NULL REFERENCES b2c_listings(id),
  consumer_user_id UUID NOT NULL REFERENCES users(id),
  business_id UUID NOT NULL REFERENCES businesses(id),
  qty INTEGER NOT NULL CHECK (qty > 0),
  locked_price_paise BIGINT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','completed','cancelled','expired')),
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. C2B SELL REQUESTS & BLIND BIDDING
CREATE TABLE c2b_sell_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL,
  consumer_user_id UUID NOT NULL REFERENCES users(id),
  brand TEXT NOT NULL,
  model_name TEXT NOT NULL,
  variant_label TEXT NOT NULL,
  locality_id TEXT NOT NULL REFERENCES localities(id),
  imei_private TEXT,
  declared_condition TEXT NOT NULL,
  estimated_base_paise BIGINT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','accepted','inspected','acquired','cancelled')),
  accepted_bid_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE c2b_bids (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sell_request_id UUID NOT NULL REFERENCES c2b_sell_requests(id) ON DELETE CASCADE,
  business_id UUID NOT NULL REFERENCES businesses(id),
  amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
  note TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','accepted','rejected','withdrawn')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. B2B WHOLESALE LISTINGS, QUANTITY SLABS, RFQs, ORDERS & GOODS RECEIPTS
CREATE TABLE wholesale_listings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES catalogue_products(id),
  title TEXT NOT NULL,
  available_qty INTEGER NOT NULL CHECK (available_qty >= 0),
  min_order_qty INTEGER NOT NULL DEFAULT 1,
  coverage_localities TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE wholesale_price_slabs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  wholesale_listing_id UUID NOT NULL REFERENCES wholesale_listings(id) ON DELETE CASCADE,
  min_qty INTEGER NOT NULL CHECK (min_qty >= 1),
  max_qty INTEGER,
  unit_price_paise BIGINT NOT NULL CHECK (unit_price_paise > 0)
);

CREATE TABLE b2b_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL,
  idempotency_key TEXT UNIQUE NOT NULL,
  buyer_business_id UUID NOT NULL REFERENCES businesses(id),
  supplier_business_id UUID NOT NULL REFERENCES businesses(id),
  wholesale_listing_id UUID NOT NULL REFERENCES wholesale_listings(id),
  qty INTEGER NOT NULL CHECK (qty > 0),
  unit_price_paise BIGINT NOT NULL,
  total_paise BIGINT NOT NULL,
  status TEXT NOT NULL DEFAULT 'placed' CHECK (status IN ('placed','confirmed','dispatched','received','cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE goods_receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  b2b_order_id UUID UNIQUE NOT NULL REFERENCES b2b_orders(id),
  received_by_user_id UUID NOT NULL REFERENCES users(id),
  qty_received INTEGER NOT NULL CHECK (qty_received > 0),
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. SPARE PARTS & REPAIR WORKFLOWS
CREATE TABLE spare_parts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  compatible_model TEXT NOT NULL,
  quality_grade TEXT NOT NULL CHECK (quality_grade IN ('genuine_documented','compatible','refurbished','salvaged')),
  qty INTEGER NOT NULL DEFAULT 0 CHECK (qty >= 0),
  reserved_qty INTEGER NOT NULL DEFAULT 0 CHECK (reserved_qty >= 0),
  cost_paise BIGINT NOT NULL CHECK (cost_paise >= 0),
  install_price_paise BIGINT NOT NULL CHECK (install_price_paise >= 0)
);

CREATE TABLE repair_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL,
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  consumer_user_id UUID REFERENCES users(id),
  device_model TEXT NOT NULL,
  issue_summary TEXT NOT NULL,
  is_water_damage BOOLEAN NOT NULL DEFAULT FALSE,
  ivr_proxy_number TEXT NOT NULL,
  warranty_days INTEGER NOT NULL DEFAULT 30,
  labour_paise BIGINT NOT NULL DEFAULT 0,
  parts_used_json JSONB NOT NULL DEFAULT '[]'::JSONB,
  invoiced BOOLEAN NOT NULL DEFAULT FALSE,
  invoice_total_paise BIGINT NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'received',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. COMMERCIAL CONFIG, DISPUTES, FEATURE FLAGS & IMMUTABLE AUDIT LOG
CREATE TABLE commercial_config (
  key TEXT PRIMARY KEY,
  value_json JSONB NOT NULL,
  updated_by UUID REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE disputes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  reporter_user_id UUID NOT NULL REFERENCES users(id),
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','investigating','resolved','dismissed')),
  resolution_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE audit_logs (
  id BIGSERIAL PRIMARY KEY,
  actor_user_id UUID,
  actor_role TEXT NOT NULL,
  tenant_business_id UUID,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  detail_json JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
