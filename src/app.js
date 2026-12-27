import { createSeedStore } from './seed/vapiSeed.js';
import { verifyPassword, signToken, verifyToken, hasContactLeak, projectPublicB2CListing } from './utils/security.js';

export const VALID_STOCK_TRANSITIONS = {
  available: ['reserved', 'sold', 'display', 'in_transit', 'damaged', 'under_repair', 'quarantined'],
  reserved: ['available', 'sold', 'cancelled'],
  display: ['available', 'under_repair', 'sold'],
  in_transit: ['available', 'damaged'],
  under_repair: ['available', 'damaged', 'quarantined'],
  returned: ['available', 'under_repair', 'quarantined'],
  damaged: ['under_repair', 'quarantined'],
  quarantined: ['available', 'damaged'],
  sold: ['returned'],
};

const FINANCE_ROLES = new Set(['owner', 'accountant', 'platform_admin']);
const INVENTORY_ROLES = new Set(['owner', 'store_manager', 'inventory_manager', 'sales_executive']);
const REPAIR_ROLES = new Set(['owner', 'workshop_manager', 'senior_technician', 'technician', 'receptionist']);

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1024 * 1024) {
        reject(new Error('Payload too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw.trim()) return resolve({});
      try { resolve(JSON.parse(raw)); } catch { reject(new Error('Invalid JSON body')); }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, body, origin) {
  const allowed = (process.env.CORS_ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const allowOrigin = !origin || !allowed.length || allowed.includes(origin) ? (origin || '*') : allowed[0];
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, Idempotency-Key',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(JSON.stringify(body));
}

export function createCellioBackend() {
  const store = createSeedStore();

  function audit(actor, action, entityType, entityId, detail = {}, tenantBusinessId = null) {
    store.counters.audit += 1;
    const entry = {
      id: store.counters.audit,
      at: new Date().toISOString(),
      actorUserId: actor ? actor.id : 'anonymous',
      actorRole: actor ? actor.role : 'guest',
      tenantBusinessId: tenantBusinessId || (actor ? actor.businessId : null),
      action,
      entityType,
      entityId,
      detail,
    };
    store.auditLogs.unshift(entry);
    return entry;
  }

  function getAuthUser(req) {
    const auth = req.headers.authorization || '';
    if (!auth.startsWith('Bearer ')) return null;
    const decoded = verifyToken(auth.slice(7).trim());
    if (!decoded) return null;
    return store.users.find((u) => u.id === decoded.sub) || null;
  }

  function getBusiness(id) {
    return store.businesses.find((b) => b.id === id) || null;
  }

  function computeWholesaleUnitPricePaise(slabs, qty) {
    const matching = slabs
      .filter((s) => qty >= s.minQty && (s.maxQty == null || qty <= s.maxQty))
      .sort((a, b) => b.minQty - a.minQty)[0];
    return matching ? matching.unitPricePaise : null;
  }

  async function handler(req, res) {
    const origin = req.headers.origin;
    if (req.method === 'OPTIONS') return sendJson(res, 204, {}, origin);

    const url = new URL(req.url || '/', 'http://localhost');
    const path = url.pathname;
    const method = req.method || 'GET';

    let body = {};
    if (['POST', 'PUT', 'PATCH'].includes(method)) {
      try { body = await readJsonBody(req); } catch (err) { return sendJson(res, 400, { ok: false, error: err.message }, origin); }
    }

    // ---- HEALTH ----
    if (method === 'GET' && path === '/api/v1/health') {
      return sendJson(res, 200, { ok: true, data: { service: 'cellio-backend', version: '1.0.0', mode: 'authoritative-in-memory-dev', ts: new Date().toISOString() } }, origin);
    }

    // ---- AUTH ----
    if (method === 'POST' && path === '/api/v1/auth/login') {
      const email = String(body.email || '').trim().toLowerCase();
      const user = store.users.find((u) => u.email.toLowerCase() === email);
      if (!user || !verifyPassword(body.password || '', user.passwordHash)) {
        return sendJson(res, 401, { ok: false, error: 'Invalid credentials' }, origin);
      }
      const token = signToken({ sub: user.id, role: user.role, businessId: user.businessId, isPlatformAdmin: user.isPlatformAdmin });
      const business = user.businessId ? getBusiness(user.businessId) : null;
      return sendJson(res, 200, {
        ok: true,
        data: {
          token,
          user: { id: user.id, email: user.email, fullName: user.fullName, role: user.role, businessId: user.businessId, isPlatformAdmin: user.isPlatformAdmin },
          business,
        },
      }, origin);
    }

    if (method === 'GET' && path === '/api/v1/localities') {
      return sendJson(res, 200, { ok: true, data: store.localities.filter((l) => l.active) }, origin);
    }

    // ---- PUBLIC B2C DISCOVERY (REDACTED — NEVER LEAKS COST / IMEI / SUPPLIER) ----
    if (method === 'GET' && path === '/api/v1/b2c/listings') {
      const locality = url.searchParams.get('locality');
      const items = store.b2cListings
        .filter((l) => l.moderationStatus === 'approved' && l.availableQty > 0)
        .filter((l) => !locality || locality === 'all' || l.localityId === locality)
        .map((l) => projectPublicB2CListing(l, getBusiness(l.businessId), store.catalogueProducts.find((p) => p.id === l.productId)));
      return sendJson(res, 200, { ok: true, data: items }, origin);
    }

    // ---- REQUIRE AUTH FOR ALL REMAINING ROUTES ----
    const actor = getAuthUser(req);
    if (!actor) return sendJson(res, 401, { ok: false, error: 'Authentication required' }, origin);

    if (method === 'GET' && path === '/api/v1/auth/me') {
      return sendJson(res, 200, {
        ok: true,
        data: {
          user: { id: actor.id, email: actor.email, fullName: actor.fullName, role: actor.role, businessId: actor.businessId, isPlatformAdmin: actor.isPlatformAdmin },
          business: actor.businessId ? getBusiness(actor.businessId) : null,
        },
      }, origin);
    }

    // ---- TENANT INVENTORY (PRIVATE — STRICT TENANT & ROLE CHECK) ----
    if (method === 'GET' && path === '/api/v1/inventory') {
      if (!actor.businessId || !INVENTORY_ROLES.has(actor.role)) {
        return sendJson(res, 403, { ok: false, error: 'Forbidden: inventory permission required' }, origin);
      }
      const reqBiz = url.searchParams.get('businessId');
      if (reqBiz && reqBiz !== actor.businessId) {
        return sendJson(res, 403, { ok: false, error: 'Forbidden: cross-tenant access denied' }, origin);
      }
      const units = store.inventoryUnits.filter((u) => u.businessId === actor.businessId).map((u) => {
        if (!FINANCE_ROLES.has(actor.role)) {
          const { purchaseCostPaise, supplierNamePrivate, ...safe } = u;
          return safe;
        }
        return u;
      });
      return sendJson(res, 200, { ok: true, data: units }, origin);
    }

    if (method === 'POST' && path === '/api/v1/inventory/units') {
      if (!actor.businessId || !INVENTORY_ROLES.has(actor.role)) {
        return sendJson(res, 403, { ok: false, error: 'Forbidden' }, origin);
      }
      const imei1 = body.imei1 ? String(body.imei1).trim() : null;
      if (imei1 && store.inventoryUnits.some((u) => u.businessId === actor.businessId && (u.imei1 === imei1 || u.imei2 === imei1))) {
        return sendJson(res, 409, { ok: false, error: 'Duplicate IMEI in business inventory' }, origin);
      }
      const unit = {
        id: `inv-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        businessId: actor.businessId,
        productId: String(body.productId || 'prod-ip16'),
        variantLabel: String(body.variantLabel || 'Standard'),
        conditionGrade: body.conditionGrade || 'New',
        imei1,
        imei2: body.imei2 || null,
        qty: Math.max(1, Number(body.qty) || 1),
        purchaseCostPaise: Math.max(0, Number(body.purchaseCostPaise) || 0),
        sellingPricePaise: Math.max(0, Number(body.sellingPricePaise) || 0),
        stockState: 'available',
        supplierNamePrivate: String(body.supplierNamePrivate || ''),
      };
      store.inventoryUnits.push(unit);
      audit(actor, 'INVENTORY_ADD', 'inventory_unit', unit.id, { imei1, qty: unit.qty });
      return sendJson(res, 201, { ok: true, data: unit }, origin);
    }

    // ---- B2C RESERVATIONS (IDEMPOTENT + ATOMIC STOCK LOCK) ----
    if (method === 'POST' && path === '/api/v1/b2c/reservations') {
      const idemKey = req.headers['idempotency-key'] || body.idempotencyKey;
      if (idemKey && store.idempotencyCache[`res:${idemKey}`]) {
        return sendJson(res, 200, { ok: true, data: store.idempotencyCache[`res:${idemKey}`], replayed: true }, origin);
      }
      const listing = store.b2cListings.find((l) => l.id === body.listingId);
      if (!listing || listing.moderationStatus !== 'approved') {
        return sendJson(res, 404, { ok: false, error: 'Listing unavailable' }, origin);
      }
      const qty = Math.max(1, Number(body.qty) || 1);
      if (listing.availableQty < qty) {
        return sendJson(res, 409, { ok: false, error: 'Insufficient stock' }, origin);
      }
      // Server authoritatively locks stock & uses canonical DB price (ignores client price!)
      listing.availableQty -= qty;
      if (listing.availableQty === 0) listing.moderationStatus = 'unavailable';
      store.counters.res += 1;
      const reservation = {
        id: `res-${store.counters.res}`,
        code: `VM-${store.counters.res}`,
        idempotencyKey: idemKey || null,
        listingId: listing.id,
        consumerUserId: actor.id,
        businessId: listing.businessId,
        qty,
        lockedPricePaise: listing.publicPricePaise,
        status: 'pending',
        expiresAt: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
        createdAt: new Date().toISOString(),
      };
      store.reservations.push(reservation);
      if (idemKey) store.idempotencyCache[`res:${idemKey}`] = reservation;
      audit(actor, 'RESERVATION_CREATE', 'reservation', reservation.id, { listingId: listing.id, qty, lockedPricePaise: reservation.lockedPricePaise }, listing.businessId);
      return sendJson(res, 201, { ok: true, data: reservation }, origin);
    }

    const resTransMatch = path.match(/^\/api\/v1\/b2c\/reservations\/([^/]+)\/transition$/);
    if (method === 'POST' && resTransMatch) {
      const r = store.reservations.find((x) => x.id === resTransMatch[1]);
      if (!r) return sendJson(res, 404, { ok: false, error: 'Reservation not found' }, origin);
      if (actor.businessId !== r.businessId && actor.id !== r.consumerUserId && !actor.isPlatformAdmin) {
        return sendJson(res, 403, { ok: false, error: 'Forbidden' }, origin);
      }
      const next = body.status;
      if (next === 'cancelled' && ['pending', 'confirmed'].includes(r.status)) {
        r.status = 'cancelled';
        const listing = store.b2cListings.find((l) => l.id === r.listingId);
        if (listing) {
          listing.availableQty += r.qty;
          if (listing.moderationStatus === 'unavailable') listing.moderationStatus = 'approved';
        }
        audit(actor, 'RESERVATION_CANCEL', 'reservation', r.id, { restoredQty: r.qty }, r.businessId);
        return sendJson(res, 200, { ok: true, data: r }, origin);
      }
      if (next === 'confirmed' && actor.businessId === r.businessId && r.status === 'pending') {
        r.status = 'confirmed';
        audit(actor, 'RESERVATION_CONFIRM', 'reservation', r.id, {}, r.businessId);
        return sendJson(res, 200, { ok: true, data: r }, origin);
      }
      if (next === 'completed' && actor.businessId === r.businessId && r.status === 'confirmed') {
        r.status = 'completed';
        audit(actor, 'RESERVATION_COMPLETE', 'reservation', r.id, {}, r.businessId);
        return sendJson(res, 200, { ok: true, data: r }, origin);
      }
      return sendJson(res, 409, { ok: false, error: `Invalid transition ${r.status} -> ${next}` }, origin);
    }

    // ---- C2B SELL REQUESTS & BLIND BIDDING (KYB + CONTACT-LEAK GUARD) ----
    if (method === 'GET' && path === '/api/v1/c2b/requests') {
      const list = store.c2bRequests.map((reqItem) => {
        const { imeiPrivate, ...safe } = reqItem;
        return { ...safe, contactMasked: true };
      });
      return sendJson(res, 200, { ok: true, data: list }, origin);
    }

    if (method === 'POST' && path === '/api/v1/c2b/requests') {
      if (hasContactLeak(body.modelName) || hasContactLeak(body.note)) {
        return sendJson(res, 400, { ok: false, error: 'Contact details are blocked inside C2B listings' }, origin);
      }
      store.counters.c2b += 1;
      const item = {
        id: `c2b-${store.counters.c2b}`,
        code: `VM-S${store.counters.c2b}`,
        consumerUserId: actor.id,
        brand: String(body.brand || ''),
        modelName: String(body.modelName || ''),
        variantLabel: String(body.variantLabel || ''),
        localityId: String(body.localityId || 'gunjan'),
        imeiPrivate: body.imei ? String(body.imei) : null,
        declaredCondition: body.declaredCondition || 'Excellent',
        estimatedBasePaise: Math.max(0, Number(body.estimatedBasePaise) || 0),
        status: 'open',
        acceptedBidId: null,
      };
      store.c2bRequests.unshift(item);
      audit(actor, 'C2B_REQUEST_CREATE', 'c2b_request', item.id, { brand: item.brand, modelName: item.modelName });
      const { imeiPrivate, ...safe } = item;
      return sendJson(res, 201, { ok: true, data: safe }, origin);
    }

    const c2bBidMatch = path.match(/^\/api\/v1\/c2b\/requests\/([^/]+)\/bids$/);
    if (method === 'POST' && c2bBidMatch) {
      const biz = actor.businessId ? getBusiness(actor.businessId) : null;
      if (!biz || biz.kybStatus !== 'verified' || !biz.capabilities.includes('buy_used_c2b')) {
        return sendJson(res, 403, { ok: false, error: 'KYB-verified business with buy_used_c2b capability required' }, origin);
      }
      const reqItem = store.c2bRequests.find((x) => x.id === c2bBidMatch[1]);
      if (!reqItem || reqItem.status !== 'open') {
        return sendJson(res, 404, { ok: false, error: 'Sell request not open for bidding' }, origin);
      }
      if (hasContactLeak(body.note)) {
        return sendJson(res, 400, { ok: false, error: 'Contact numbers, WhatsApp, or email are blocked in blind bids' }, origin);
      }
      const bid = {
        id: `bid-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        sellRequestId: reqItem.id,
        businessId: biz.id,
        bidderLabel: biz.displayName,
        amountPaise: Math.max(100, Number(body.amountPaise) || 0),
        note: String(body.note || ''),
        status: 'active',
        createdAt: new Date().toISOString(),
      };
      store.c2bBids.push(bid);
      audit(actor, 'C2B_BID_SUBMIT', 'c2b_bid', bid.id, { sellRequestId: reqItem.id, amountPaise: bid.amountPaise }, biz.id);
      return sendJson(res, 201, { ok: true, data: bid }, origin);
    }

    const c2bAcceptMatch = path.match(/^\/api\/v1\/c2b\/requests\/([^/]+)\/accept$/);
    if (method === 'POST' && c2bAcceptMatch) {
      const reqItem = store.c2bRequests.find((x) => x.id === c2bAcceptMatch[1]);
      if (!reqItem || reqItem.consumerUserId !== actor.id) return sendJson(res, 403, { ok: false, error: 'Only seller can accept a bid' }, origin);
      const bid = store.c2bBids.find((b) => b.id === body.bidId && b.sellRequestId === reqItem.id);
      if (!bid) return sendJson(res, 404, { ok: false, error: 'Bid not found' }, origin);
      reqItem.status = 'accepted';
      reqItem.acceptedBidId = bid.id;
      bid.status = 'accepted';
      audit(actor, 'C2B_BID_ACCEPT', 'c2b_request', reqItem.id, { bidId: bid.id, amountPaise: bid.amountPaise }, bid.businessId);
      return sendJson(res, 200, { ok: true, data: { request: reqItem, acceptedBid: bid } }, origin);
    }

    const c2bAcquireMatch = path.match(/^\/api\/v1\/c2b\/requests\/([^/]+)\/acquire$/);
    if (method === 'POST' && c2bAcquireMatch) {
      const reqItem = store.c2bRequests.find((x) => x.id === c2bAcquireMatch[1]);
      if (!reqItem || reqItem.status !== 'accepted') return sendJson(res, 409, { ok: false, error: 'Request must be accepted first' }, origin);
      const bid = store.c2bBids.find((b) => b.id === reqItem.acceptedBidId);
      if (!bid || bid.businessId !== actor.businessId) return sendJson(res, 403, { ok: false, error: 'Forbidden' }, origin);
      reqItem.status = 'acquired';
      const unit = {
        id: `inv-repick-${Date.now()}`,
        businessId: actor.businessId,
        productId: 'prod-m86',
        variantLabel: reqItem.variantLabel,
        conditionGrade: body.inspectedGrade || reqItem.declaredCondition,
        imei1: reqItem.imeiPrivate,
        imei2: null,
        qty: 1,
        purchaseCostPaise: Number(body.finalPricePaise) || bid.amountPaise,
        sellingPricePaise: Number(body.resalePricePaise) || Math.round(bid.amountPaise * 1.15),
        stockState: 'available',
        supplierNamePrivate: 'C2B Acquisition',
      };
      store.inventoryUnits.push(unit);
      audit(actor, 'C2B_ACQUIRE_INTAKE', 'inventory_unit', unit.id, { sellRequestId: reqItem.id }, actor.businessId);
      return sendJson(res, 201, { ok: true, data: { request: reqItem, repickInventoryUnit: unit } }, origin);
    }

    // ---- B2B WHOLESALE (AUTHORITATIVE SLAB PRICING + ORDER + GRN) ----
    if (method === 'GET' && path === '/api/v1/b2b/listings') {
      const biz = actor.businessId ? getBusiness(actor.businessId) : null;
      if (!biz || (!biz.capabilities.includes('buy_wholesale') && !biz.capabilities.includes('sell_wholesale'))) {
        return sendJson(res, 403, { ok: false, error: 'Wholesale capability required' }, origin);
      }
      return sendJson(res, 200, { ok: true, data: store.wholesaleListings.filter((w) => w.active) }, origin);
    }

    if (method === 'POST' && path === '/api/v1/b2b/orders') {
      const biz = actor.businessId ? getBusiness(actor.businessId) : null;
      if (!biz || !biz.capabilities.includes('buy_wholesale')) {
        return sendJson(res, 403, { ok: false, error: 'buy_wholesale capability required' }, origin);
      }
      const ws = store.wholesaleListings.find((w) => w.id === body.wholesaleListingId && w.active);
      if (!ws) return sendJson(res, 404, { ok: false, error: 'Wholesale listing not found' }, origin);
      const qty = Math.max(1, Number(body.qty) || 0);
      if (qty > ws.availableQty) return sendJson(res, 409, { ok: false, error: 'Insufficient wholesale stock' }, origin);
      // Authoritative server-side slab calculation (explicitly ignores body.unitPricePaise / body.totalPaise!)
      const unitPricePaise = computeWholesaleUnitPricePaise(ws.slabs, qty);
      if (!unitPricePaise) return sendJson(res, 400, { ok: false, error: 'Quantity outside configured pricing slabs' }, origin);
      ws.availableQty -= qty;
      store.counters.b2b += 1;
      const order = {
        id: `b2b-${store.counters.b2b}`,
        code: `PO-${store.counters.b2b}`,
        buyerBusinessId: biz.id,
        supplierBusinessId: ws.supplierBusinessId,
        wholesaleListingId: ws.id,
        qty,
        unitPricePaise,
        totalPaise: unitPricePaise * qty,
        status: 'placed',
        createdAt: new Date().toISOString(),
      };
      store.b2bOrders.push(order);
      audit(actor, 'B2B_ORDER_CREATE', 'b2b_order', order.id, { qty, unitPricePaise, totalPaise: order.totalPaise }, biz.id);
      return sendJson(res, 201, { ok: true, data: order }, origin);
    }

    const b2bConfirmMatch = path.match(/^\/api\/v1\/b2b\/orders\/([^/]+)\/confirm$/);
    if (method === 'POST' && b2bConfirmMatch) {
      const order = store.b2bOrders.find((o) => o.id === b2bConfirmMatch[1]);
      if (!order) return sendJson(res, 404, { ok: false, error: 'Order not found' }, origin);
      if (actor.businessId !== order.supplierBusinessId) return sendJson(res, 403, { ok: false, error: 'Only supplier may confirm' }, origin);
      order.status = 'confirmed';
      audit(actor, 'B2B_ORDER_CONFIRM', 'b2b_order', order.id, {}, order.supplierBusinessId);
      return sendJson(res, 200, { ok: true, data: order }, origin);
    }

    const b2bReceiveMatch = path.match(/^\/api\/v1\/b2b\/orders\/([^/]+)\/receive$/);
    if (method === 'POST' && b2bReceiveMatch) {
      const order = store.b2bOrders.find((o) => o.id === b2bReceiveMatch[1]);
      if (!order) return sendJson(res, 404, { ok: false, error: 'Order not found' }, origin);
      if (actor.businessId !== order.buyerBusinessId) return sendJson(res, 403, { ok: false, error: 'Only buyer may receive goods' }, origin);
      if (order.status === 'received') return sendJson(res, 409, { ok: false, error: 'Goods already received' }, origin);
      if (order.status !== 'confirmed') return sendJson(res, 409, { ok: false, error: 'Order must be confirmed by supplier first' }, origin);
      order.status = 'received';
      const grn = { id: `grn-${Date.now()}`, b2bOrderId: order.id, qtyReceived: order.qty, receivedByUserId: actor.id, receivedAt: new Date().toISOString() };
      store.goodsReceipts.push(grn);
      const ws = store.wholesaleListings.find((w) => w.id === order.wholesaleListingId);
      const unit = {
        id: `inv-grn-${Date.now()}`,
        businessId: actor.businessId,
        productId: ws ? ws.productId : 'prod-m86',
        variantLabel: 'Wholesale Lot',
        conditionGrade: 'New',
        imei1: null,
        imei2: null,
        qty: order.qty,
        purchaseCostPaise: order.unitPricePaise,
        sellingPricePaise: Math.round(order.unitPricePaise * 1.12),
        stockState: 'available',
        supplierNamePrivate: order.supplierBusinessId,
      };
      store.inventoryUnits.push(unit);
      audit(actor, 'B2B_GRN_RECEIVE', 'goods_receipt', grn.id, { orderId: order.id, qty: order.qty }, actor.businessId);
      return sendJson(res, 200, { ok: true, data: { order, grn, inventoryUnit: unit } }, origin);
    }

    // ---- REPAIR (MASKED IVR + SINGLE-DEDUCT PARTS + DUPLICATE INVOICE GUARD) ----
    if (method === 'POST' && path === '/api/v1/repair/leads') {
      store.counters.rpr += 1;
      const job = {
        id: `rpr-${store.counters.rpr}`,
        code: `RPR-${store.counters.rpr}`,
        businessId: String(body.businessId || 'biz-repair-1'),
        consumerUserId: actor.id,
        deviceModel: String(body.deviceModel || 'Unknown'),
        issueSummary: String(body.issueSummary || ''),
        isWaterDamage: Boolean(body.isWaterDamage),
        ivrProxyNumber: `+91 80-4710-${String(1000 + (store.counters.rpr % 8999))}`,
        warrantyDays: body.isWaterDamage ? 0 : 30,
        labourPaise: Math.max(0, Number(body.labourPaise) || 50000),
        partsUsed: [],
        invoiced: false,
        invoiceTotalPaise: 0,
        status: 'received',
      };
      store.repairJobs.push(job);
      audit(actor, 'REPAIR_LEAD_CREATE', 'repair_job', job.id, { isWaterDamage: job.isWaterDamage }, job.businessId);
      return sendJson(res, 201, { ok: true, data: job }, origin);
    }

    const repPartMatch = path.match(/^\/api\/v1\/repair\/jobs\/([^/]+)\/parts$/);
    if (method === 'POST' && repPartMatch) {
      const job = store.repairJobs.find((j) => j.id === repPartMatch[1]);
      if (!job) return sendJson(res, 404, { ok: false, error: 'Repair job not found' }, origin);
      if (actor.businessId !== job.businessId || !REPAIR_ROLES.has(actor.role)) {
        return sendJson(res, 403, { ok: false, error: 'Forbidden' }, origin);
      }
      const part = store.spareParts.find((p) => p.id === body.partId && p.businessId === actor.businessId);
      if (!part) return sendJson(res, 404, { ok: false, error: 'Spare part not found' }, origin);
      const qty = Math.max(1, Number(body.qty) || 1);
      if (part.qty < qty) return sendJson(res, 409, { ok: false, error: 'Insufficient spare part quantity' }, origin);
      part.qty -= qty; // Deducted EXACTLY ONCE here (never again on invoicing!)
      job.partsUsed.push({ partId: part.id, name: part.name, qty, installPricePaise: part.installPricePaise });
      audit(actor, 'REPAIR_PART_CONSUME', 'repair_job', job.id, { partId: part.id, qty }, job.businessId);
      return sendJson(res, 200, { ok: true, data: { job, remainingPartQty: part.qty } }, origin);
    }

    const repInvMatch = path.match(/^\/api\/v1\/repair\/jobs\/([^/]+)\/invoice$/);
    if (method === 'POST' && repInvMatch) {
      const job = store.repairJobs.find((j) => j.id === repInvMatch[1]);
      if (!job) return sendJson(res, 404, { ok: false, error: 'Repair job not found' }, origin);
      if (actor.businessId !== job.businessId || !REPAIR_ROLES.has(actor.role)) {
        return sendJson(res, 403, { ok: false, error: 'Forbidden' }, origin);
      }
      if (job.invoiced) return sendJson(res, 409, { ok: false, error: 'Job already invoiced (duplicate blocked)' }, origin);
      const partsTotal = job.partsUsed.reduce((s, p) => s + p.installPricePaise * p.qty, 0);
      job.invoiceTotalPaise = job.labourPaise + partsTotal;
      job.invoiced = true;
      job.status = 'delivered';
      audit(actor, 'REPAIR_INVOICE', 'repair_job', job.id, { totalPaise: job.invoiceTotalPaise, warrantyDays: job.warrantyDays }, job.businessId);
      return sendJson(res, 200, { ok: true, data: job }, origin);
    }

    // ---- FINANCE (STRICTLY OWNER / ACCOUNTANT / ADMIN — NEVER TECHNICIAN!) ----
    if (method === 'GET' && path === '/api/v1/finance/summary') {
      if (!actor.businessId || !FINANCE_ROLES.has(actor.role)) {
        return sendJson(res, 403, { ok: false, error: 'Forbidden: finance permission denied for this role' }, origin);
      }
      const repairRev = store.repairJobs.filter((j) => j.businessId === actor.businessId && j.invoiced).reduce((s, j) => s + j.invoiceTotalPaise, 0);
      const invVal = store.inventoryUnits.filter((u) => u.businessId === actor.businessId && u.stockState === 'available').reduce((s, u) => s + u.purchaseCostPaise * u.qty, 0);
      return sendJson(res, 200, { ok: true, data: { repairRevenuePaise: repairRev, inventoryCostValuationPaise: invVal } }, origin);
    }

    // ---- PLATFORM ADMIN ROUTES (STRICTLY isPlatformAdmin ONLY) ----
    if (path.startsWith('/api/v1/admin/')) {
      if (!actor.isPlatformAdmin) {
        return sendJson(res, 403, { ok: false, error: 'Forbidden: platform admin access only' }, origin);
      }

      if (method === 'GET' && path === '/api/v1/admin/overview') {
        return sendJson(res, 200, {
          ok: true,
          data: {
            businesses: store.businesses,
            users: store.users.map(({ passwordHash, ...u }) => u),
            listings: store.b2cListings,
            localities: store.localities,
            disputes: store.disputes,
            commercialConfig: store.commercialConfig,
            metrics: {
              totalBusinesses: store.businesses.length,
              pendingKyb: store.businesses.filter((b) => b.kybStatus === 'pending').length,
              activeB2CListings: store.b2cListings.filter((l) => l.moderationStatus === 'approved').length,
              openDisputes: store.disputes.filter((d) => d.status === 'open').length,
              totalReservations: store.reservations.length,
              totalB2BOrders: store.b2bOrders.length,
              totalRepairJobs: store.repairJobs.length,
              auditCount: store.auditLogs.length,
            },
          },
        }, origin);
      }

      const kybMatch = path.match(/^\/api\/v1\/admin\/merchants\/([^/]+)\/kyb$/);
      if (method === 'POST' && kybMatch) {
        const biz = getBusiness(kybMatch[1]);
        if (!biz) return sendJson(res, 404, { ok: false, error: 'Business not found' }, origin);
        if (!['verified', 'rejected', 'suspended', 'pending'].includes(body.kybStatus)) {
          return sendJson(res, 400, { ok: false, error: 'Invalid KYB status' }, origin);
        }
        biz.kybStatus = body.kybStatus;
        audit(actor, 'ADMIN_KYB_UPDATE', 'business', biz.id, { kybStatus: biz.kybStatus }, biz.id);
        return sendJson(res, 200, { ok: true, data: biz }, origin);
      }

      const modMatch = path.match(/^\/api\/v1\/admin\/listings\/([^/]+)\/moderate$/);
      if (method === 'POST' && modMatch) {
        const lst = store.b2cListings.find((l) => l.id === modMatch[1]);
        if (!lst) return sendJson(res, 404, { ok: false, error: 'Listing not found' }, origin);
        if (!['approved', 'paused', 'rejected', 'pending', 'unavailable'].includes(body.moderationStatus)) {
          return sendJson(res, 400, { ok: false, error: 'Invalid moderation status' }, origin);
        }
        lst.moderationStatus = body.moderationStatus;
        audit(actor, 'ADMIN_LISTING_MODERATE', 'b2c_listing', lst.id, { moderationStatus: lst.moderationStatus }, lst.businessId);
        return sendJson(res, 200, { ok: true, data: lst }, origin);
      }

      if (method === 'POST' && path === '/api/v1/admin/localities') {
        const id = String(body.id || '').trim().toLowerCase();
        if (!id || !body.city || !body.zone) return sendJson(res, 400, { ok: false, error: 'id, city, and zone are required' }, origin);
        const existing = store.localities.find((l) => l.id === id);
        if (existing) Object.assign(existing, { city: body.city, zone: body.zone, b2cEnabled: body.b2cEnabled ?? existing.b2cEnabled, c2bRadiusKm: Number(body.c2bRadiusKm) || existing.c2bRadiusKm, active: body.active ?? existing.active });
        else store.localities.push({ id, city: body.city, zone: body.zone, pincode: body.pincode || '', b2cEnabled: Boolean(body.b2cEnabled ?? true), c2bRadiusKm: Number(body.c2bRadiusKm) || 25, active: true });
        audit(actor, 'ADMIN_LOCALITY_UPSERT', 'locality', id, { city: body.city, zone: body.zone });
        return sendJson(res, 200, { ok: true, data: store.localities }, origin);
      }

      const dspMatch = path.match(/^\/api\/v1\/admin\/disputes\/([^/]+)$/);
      if (method === 'POST' && dspMatch) {
        const d = store.disputes.find((x) => x.id === dspMatch[1]);
        if (!d) return sendJson(res, 404, { ok: false, error: 'Dispute not found' }, origin);
        d.status = body.status || 'resolved';
        d.resolutionNote = String(body.resolutionNote || '');
        audit(actor, 'ADMIN_DISPUTE_UPDATE', 'dispute', d.id, { status: d.status });
        return sendJson(res, 200, { ok: true, data: d }, origin);
      }

      if (method === 'PUT' && path === '/api/v1/admin/config') {
        if (body.newPhoneCommissionPaise != null) store.commercialConfig.newPhoneCommissionPaise = Math.max(0, Number(body.newPhoneCommissionPaise));
        if (body.listingPack10Paise != null) store.commercialConfig.listingPack10Paise = Math.max(0, Number(body.listingPack10Paise));
        if (body.technicianMonthlyMinPaise != null) store.commercialConfig.technicianMonthlyMinPaise = Math.max(0, Number(body.technicianMonthlyMinPaise));
        if (body.featureFlags && typeof body.featureFlags === 'object') {
          store.commercialConfig.featureFlags = { ...store.commercialConfig.featureFlags, ...body.featureFlags };
        }
        audit(actor, 'ADMIN_CONFIG_UPDATE', 'commercial_config', 'global', body);
        return sendJson(res, 200, { ok: true, data: store.commercialConfig }, origin);
      }

      if (method === 'GET' && path === '/api/v1/admin/audit') {
        return sendJson(res, 200, { ok: true, data: store.auditLogs.slice(0, 100) }, origin);
      }
    }

    return sendJson(res, 404, { ok: false, error: `Route not found: ${method} ${path}` }, origin);
  }

  return { handler, store };
}
