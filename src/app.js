import { createSeedStore } from './seed/vapiSeed.js';
import { verifyPassword, signToken, verifyToken, hasContactLeak, projectPublicB2CListing } from './utils/security.js';
import { DEFAULT_RANKING_WEIGHTS, rankProductOffers, validateRankingWeights } from './utils/ranking.js';
import { recommendDevices } from './utils/findMyDevice.js';
import { resolveDefaultDbPath, loadPersistedStore, savePersistedStore } from './utils/persistence.js';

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

export function createCellioBackend(options = {}) {
  const persistencePath = options.persistencePath === undefined ? resolveDefaultDbPath() : options.persistencePath;
  const loaded = persistencePath ? loadPersistedStore(persistencePath) : null;
  const store = loaded || createSeedStore();

  // Ensure newer collections exist even when resuming an older snapshot
  if (!store.rankingWeights) store.rankingWeights = { ...DEFAULT_RANKING_WEIGHTS };
  if (!store.findItForMeRequests) store.findItForMeRequests = [];
  if (!store.khataAccounts) store.khataAccounts = [];
  if (!store.marketFeedPosts) store.marketFeedPosts = [];
  if (!store.inventoryChannelMovements) store.inventoryChannelMovements = [];
  if (!store.exchangeRecords) store.exchangeRecords = [];
  if (!store.brands) store.brands = [];
  if (!store.categories) store.categories = [];
  if (!store.productVariants) store.productVariants = [];
  if (!store.sparePartCompat) store.sparePartCompat = [];
  if (!store.inspectionPartners) store.inspectionPartners = [];
  if (!store.paymentsLedger) store.paymentsLedger = [];
  if (!store.returnsRefunds) store.returnsRefunds = [];
  if (!store.merchantSubscriptions) store.merchantSubscriptions = [];
  if (!store.notificationsLog) store.notificationsLog = [];
  if (!store.counters.fifm) store.counters.fifm = store.findItForMeRequests.length;
  if (!store.counters.feed) store.counters.feed = store.marketFeedPosts.length;
  if (!store.counters.khataEntry) store.counters.khataEntry = 1;
  if (!store.counters.exc) store.counters.exc = 101;
  if (!store.counters.lst) store.counters.lst = 200;
  if (!store.counters.ntf) store.counters.ntf = 1;

  function persist() {
    if (persistencePath) savePersistedStore(persistencePath, store);
  }

  function syncFeedForListing(listing) {
    if (!listing) return;
    const available = listing.moderationStatus === 'approved' && listing.availableQty > 0;
    for (const post of store.marketFeedPosts) {
      if (post.linkedListingId === listing.id) {
        post.availabilityStatus = available ? 'available' : 'unavailable';
      }
    }
  }

  function releaseReservationStock(reservation) {
    const listing = store.b2cListings.find((l) => l.id === reservation.listingId);
    if (listing) {
      listing.availableQty += reservation.qty;
      if (listing.moderationStatus === 'unavailable' && listing.availableQty > 0) {
        listing.moderationStatus = 'approved';
      }
      if (listing.inventoryUnitId) {
        const unit = store.inventoryUnits.find((u) => u.id === listing.inventoryUnitId);
        if (unit) {
          unit.qty += reservation.qty;
          unit.stockState = 'available';
        }
      }
      syncFeedForListing(listing);
    }
  }

  function createReservationRecord(actor, listing, qty, idemKey, extra = {}) {
    listing.availableQty -= qty;
    if (listing.inventoryUnitId) {
      const unit = store.inventoryUnits.find((u) => u.id === listing.inventoryUnitId);
      if (unit) unit.qty = Math.max(0, unit.qty - qty);
    }
    if (listing.availableQty === 0) listing.moderationStatus = 'unavailable';
    syncFeedForListing(listing);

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
      deliveryFeePaise: Number(listing.deliveryFeePaise) || 0,
      totalPayablePaise: listing.publicPricePaise * qty + (Number(listing.deliveryFeePaise) || 0),
      source: extra.source || 'direct',
      status: 'pending',
      expiresAt: extra.expiresAt || new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
      createdAt: new Date().toISOString(),
    };
    store.reservations.push(reservation);
    if (idemKey) store.idempotencyCache[`res:${idemKey}`] = reservation;
    audit(actor, 'RESERVATION_CREATE', 'reservation', reservation.id, {
      listingId: listing.id,
      qty,
      lockedPricePaise: reservation.lockedPricePaise,
      source: reservation.source,
    }, listing.businessId);
    persist();
    return reservation;
  }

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
      return sendJson(res, 200, {
        ok: true,
        data: {
          service: 'cellio-backend',
          version: '1.2.0',
          environment: process.env.CELLIO_ENV || 'development',
          mode: persistencePath ? 'authoritative-json-persisted-dev' : 'authoritative-in-memory-test',
          persisted: Boolean(persistencePath),
          postgresConfigured: Boolean(process.env.DATABASE_URL),
          localities: store.localities.filter((l) => l.active).length,
          businesses: store.businesses.length,
          activeB2CListings: store.b2cListings.filter((l) => l.moderationStatus === 'approved' && l.availableQty > 0).length,
          ts: new Date().toISOString(),
        },
      }, origin);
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

    // ---- PUBLIC B2C DISCOVERY (CANONICAL + REDACTED — NEVER LEAKS COST / IMEI / SUPPLIER) ----
    if (method === 'GET' && path === '/api/v1/b2c/listings') {
      const locality = url.searchParams.get('locality');
      const grouped = url.searchParams.get('grouped') === 'true';
      const approved = store.b2cListings
        .filter((l) => l.moderationStatus === 'approved' && l.availableQty > 0)
        .filter((l) => !locality || locality === 'all' || l.localityId === locality);

      if (grouped) {
        const seen = new Set();
        const canonicalCards = [];
        for (const l of approved) {
          if (seen.has(l.productId)) continue;
          seen.add(l.productId);
          const product = store.catalogueProducts.find((p) => p.id === l.productId);
          if (!product) continue;
          const ranked = rankProductOffers({
            product,
            listings: store.b2cListings,
            businesses: store.businesses,
            weights: store.rankingWeights,
            locality: locality || 'all',
          });
          canonicalCards.push({
            productId: product.id,
            brand: product.brand,
            modelName: product.modelName,
            category: product.category,
            referenceImageUrl: product.referenceImageUrl,
            totalOffers: ranked.totalOffers,
            summaries: {
              bestValue: ranked.summaries.bestValue,
              lowestTotalPrice: ranked.summaries.lowestTotalPrice,
              fastestDelivery: ranked.summaries.fastestDelivery,
            },
          });
        }
        return sendJson(res, 200, { ok: true, data: canonicalCards }, origin);
      }

      const items = approved.map((l) => projectPublicB2CListing(l, getBusiness(l.businessId), store.catalogueProducts.find((p) => p.id === l.productId)));
      return sendJson(res, 200, { ok: true, data: items }, origin);
    }

    // ---- CANONICAL PRODUCT OFFERS (1 CARD + 3 SUMMARIES + FULL SORTABLE LIST) ----
    const productOffersMatch = path.match(/^\/api\/v1\/b2c\/products\/([^/]+)\/offers$/);
    if (method === 'GET' && productOffersMatch) {
      const product = store.catalogueProducts.find((p) => p.id === productOffersMatch[1]);
      if (!product) return sendJson(res, 404, { ok: false, error: 'Canonical product not found' }, origin);
      const ranked = rankProductOffers({
        product,
        listings: store.b2cListings,
        businesses: store.businesses,
        weights: store.rankingWeights,
        sort: url.searchParams.get('sort') || 'best_value',
        locality: url.searchParams.get('locality') || 'all',
        maxDeliveryMins: url.searchParams.get('maxDeliveryMins'),
        maxPricePaise: url.searchParams.get('maxPricePaise'),
      });
      return sendJson(res, 200, { ok: true, data: ranked }, origin);
    }

    // ---- DETERMINISTIC FIND MY DEVICE (NO EXTERNAL AI KEY REQUIRED) ----
    if (method === 'POST' && path === '/api/v1/b2c/find-my-device') {
      const result = recommendDevices({
        query: body.query || '',
        structured: body.filters || {},
        catalogueProducts: store.catalogueProducts,
        b2cListings: store.b2cListings,
      });
      return sendJson(res, 200, { ok: true, data: result }, origin);
    }

    // ---- PUBLIC MARKET FEED (SYNCED WITH LISTING STOCK) ----
    if (method === 'GET' && path === '/api/v1/feed') {
      const enriched = store.marketFeedPosts.map((p) => {
        const lst = p.linkedListingId ? store.b2cListings.find((l) => l.id === p.linkedListingId) : null;
        return {
          ...p,
          linkedAvailableQty: lst ? lst.availableQty : null,
          availabilityStatus: lst ? (lst.moderationStatus === 'approved' && lst.availableQty > 0 ? 'available' : 'unavailable') : p.availabilityStatus,
        };
      });
      return sendJson(res, 200, { ok: true, data: enriched }, origin);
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

    // ---- B2C LISTING PUBLISH (MERCHANT -> CONSUMER) ----
    if (method === 'POST' && path === '/api/v1/b2c/listings') {
      if (!actor.businessId) return sendJson(res, 403, { ok: false, error: 'Business account required' }, origin);
      const biz = getBusiness(actor.businessId);
      if (!biz || biz.kybStatus !== 'verified') {
        return sendJson(res, 403, { ok: false, error: 'KYB-verified business required to publish listings' }, origin);
      }
      store.counters.lst += 1;
      const lst = {
        id: `lst-${store.counters.lst}`,
        businessId: actor.businessId,
        inventoryUnitId: body.inventoryUnitId || null,
        productId: String(body.productId || 'prod-ip16'),
        title: String(body.title || 'New Listing'),
        variantLabel: String(body.variantLabel || 'Standard'),
        conditionGrade: String(body.conditionGrade || 'New'),
        publicPricePaise: Math.max(100, Number(body.publicPricePaise) || 0),
        deliveryFeePaise: Math.max(0, Number(body.deliveryFeePaise) || 0),
        deliveryEtaMins: Math.max(10, Number(body.deliveryEtaMins) || 45),
        distanceKm: Number(body.distanceKm) || 2.0,
        pickupAvailable: true,
        bundleItems: Array.isArray(body.bundleItems) ? body.bundleItems : [],
        benefitsValuePaise: Number(body.benefitsValuePaise) || 0,
        availableQty: Math.max(1, Number(body.availableQty) || 1),
        localityId: String(body.localityId || biz.localityId || 'gunjan'),
        moderationStatus: 'approved',
      };
      store.b2cListings.unshift(lst);
      audit(actor, 'B2C_LISTING_PUBLISH', 'b2c_listing', lst.id, { productId: lst.productId, publicPricePaise: lst.publicPricePaise, conditionGrade: lst.conditionGrade }, actor.businessId);
      persist();
      return sendJson(res, 201, { ok: true, data: lst }, origin);
    }

    // ---- BUYER / SELLER RESERVATIONS LIST ----
    if (method === 'GET' && path === '/api/v1/b2c/reservations') {
      const items = store.reservations.filter((r) =>
        actor.isPlatformAdmin || r.consumerUserId === actor.id || (actor.businessId && r.businessId === actor.businessId)
      );
      return sendJson(res, 200, { ok: true, data: items }, origin);
    }

    // ---- LINKED DEVICE EXCHANGE TRANSACTIONS ----
    if (method === 'GET' && path === '/api/v1/exchanges') {
      const items = store.exchangeRecords.filter((x) =>
        actor.isPlatformAdmin || x.consumerUserId === actor.id || (actor.businessId && (x.dealerBusinessId === actor.businessId || !x.dealerBusinessId))
      );
      return sendJson(res, 200, { ok: true, data: items }, origin);
    }

    if (method === 'POST' && path === '/api/v1/exchanges') {
      const lst = store.b2cListings.find((l) => l.id === body.newListingId);
      if (!lst) return sendJson(res, 404, { ok: false, error: 'Target new listing not found' }, origin);
      store.counters.exc += 1;
      const exc = {
        id: `exc-${store.counters.exc}`,
        code: `EXC-${store.counters.exc}`,
        consumerUserId: actor.id,
        newListingId: lst.id,
        newDevicePricePaise: lst.publicPricePaise,
        oldDeviceBrand: String(body.oldDeviceBrand || ''),
        oldDeviceModel: String(body.oldDeviceModel || ''),
        oldDeviceCondition: String(body.oldDeviceCondition || 'Good'),
        dealerBusinessId: null,
        buybackOfferPaise: null,
        effectiveUpgradePaise: null,
        linkedReservationId: null,
        status: 'requested',
        createdAt: new Date().toISOString(),
      };
      store.exchangeRecords.unshift(exc);
      audit(actor, 'EXCHANGE_CREATE', 'exchange', exc.id, { newListingId: lst.id, oldDeviceModel: exc.oldDeviceModel });
      persist();
      return sendJson(res, 201, { ok: true, data: exc }, origin);
    }

    const excOfferMatch = path.match(/^\/api\/v1\/exchanges\/([^/]+)\/offer$/);
    if (method === 'POST' && excOfferMatch) {
      if (!actor.businessId) return sendJson(res, 403, { ok: false, error: 'Dealer business required' }, origin);
      const exc = store.exchangeRecords.find((x) => x.id === excOfferMatch[1]);
      if (!exc) return sendJson(res, 404, { ok: false, error: 'Exchange record not found' }, origin);
      const offerPaise = Math.max(0, Number(body.buybackOfferPaise) || 0);
      exc.dealerBusinessId = actor.businessId;
      exc.buybackOfferPaise = offerPaise;
      exc.effectiveUpgradePaise = Math.max(0, exc.newDevicePricePaise - offerPaise);
      exc.status = 'offered';
      audit(actor, 'EXCHANGE_OFFER', 'exchange', exc.id, { buybackOfferPaise: offerPaise, effectiveUpgradePaise: exc.effectiveUpgradePaise }, actor.businessId);
      persist();
      return sendJson(res, 200, { ok: true, data: exc }, origin);
    }

    const excApproveMatch = path.match(/^\/api\/v1\/exchanges\/([^/]+)\/approve$/);
    if (method === 'POST' && excApproveMatch) {
      const exc = store.exchangeRecords.find((x) => x.id === excApproveMatch[1]);
      if (!exc || exc.consumerUserId !== actor.id) return sendJson(res, 403, { ok: false, error: 'Only consumer may approve valuation' }, origin);
      if (exc.status !== 'offered') return sendJson(res, 409, { ok: false, error: 'No pending dealer offer to approve' }, origin);
      exc.status = 'approved';
      const lst = store.b2cListings.find((l) => l.id === exc.newListingId);
      if (lst && lst.availableQty > 0) {
        const resRec = createReservationRecord(actor, lst, 1, `exc-res-${exc.id}`, { source: 'exchange' });
        exc.linkedReservationId = resRec.id;
      }
      audit(actor, 'EXCHANGE_APPROVE', 'exchange', exc.id, { effectiveUpgradePaise: exc.effectiveUpgradePaise });
      persist();
      return sendJson(res, 200, { ok: true, data: exc }, origin);
    }

    const excCompleteMatch = path.match(/^\/api\/v1\/exchanges\/([^/]+)\/complete$/);
    if (method === 'POST' && excCompleteMatch) {
      const exc = store.exchangeRecords.find((x) => x.id === excCompleteMatch[1]);
      if (!exc) return sendJson(res, 404, { ok: false, error: 'Exchange record not found' }, origin);
      if (exc.status !== 'approved') return sendJson(res, 409, { ok: false, error: 'Exchange must be approved first' }, origin);
      exc.status = 'completed';
      if (exc.linkedReservationId) {
        const r = store.reservations.find((x) => x.id === exc.linkedReservationId);
        if (r) r.status = 'completed';
      }
      audit(actor, 'EXCHANGE_COMPLETE', 'exchange', exc.id, { effectiveUpgradePaise: exc.effectiveUpgradePaise }, exc.dealerBusinessId);
      persist();
      return sendJson(res, 200, { ok: true, data: exc }, origin);
    }

    // ---- B2B ORDERS & REPAIR JOBS & NOTIFICATIONS LIST ----
    if (method === 'GET' && path === '/api/v1/b2b/orders') {
      const items = store.b2bOrders.filter((o) =>
        actor.isPlatformAdmin || (actor.businessId && (o.buyerBusinessId === actor.businessId || o.supplierBusinessId === actor.businessId))
      );
      return sendJson(res, 200, { ok: true, data: items }, origin);
    }

    if (method === 'GET' && path === '/api/v1/repair/jobs') {
      const items = store.repairJobs.filter((j) =>
        actor.isPlatformAdmin || j.consumerUserId === actor.id || (actor.businessId && j.businessId === actor.businessId)
      );
      return sendJson(res, 200, { ok: true, data: items }, origin);
    }

    if (method === 'GET' && path === '/api/v1/notifications') {
      const items = store.notificationsLog.filter((n) =>
        actor.isPlatformAdmin || n.userId === actor.id || (actor.businessId && n.businessId === actor.businessId)
      );
      return sendJson(res, 200, { ok: true, data: items }, origin);
    }

    // ---- FIND IT FOR ME ACCEPT -> CREATE LINKED RESERVATION ----
    const fifmAcceptMatch = path.match(/^\/api\/v1\/b2c\/find-it-for-me\/([^/]+)\/accept$/);
    if (method === 'POST' && fifmAcceptMatch) {
      const reqItem = store.findItForMeRequests.find((r) => r.id === fifmAcceptMatch[1]);
      if (!reqItem || reqItem.consumerUserId !== actor.id) return sendJson(res, 403, { ok: false, error: 'Only requesting consumer may accept quote' }, origin);
      const quote = reqItem.responses.find((q) => q.id === body.quoteId);
      if (!quote) return sendJson(res, 404, { ok: false, error: 'Quote not found' }, origin);
      reqItem.status = 'accepted';
      reqItem.acceptedQuoteId = quote.id;
      store.counters.res += 1;
      const reservation = {
        id: `res-${store.counters.res}`,
        code: `VM-${store.counters.res}`,
        idempotencyKey: `fifm-${quote.id}`,
        listingId: null,
        consumerUserId: actor.id,
        businessId: quote.businessId,
        qty: 1,
        lockedPricePaise: quote.pricePaise,
        deliveryFeePaise: 0,
        totalPayablePaise: quote.pricePaise,
        source: 'find_it_for_me',
        status: 'confirmed',
        expiresAt: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
        createdAt: new Date().toISOString(),
      };
      store.reservations.push(reservation);
      audit(actor, 'FIND_IT_FOR_ME_ACCEPT', 'find_it_for_me', reqItem.id, { quoteId: quote.id, reservationId: reservation.id }, quote.businessId);
      persist();
      return sendJson(res, 201, { ok: true, data: { request: reqItem, reservation } }, origin);
    }

    // ---- MARKET FEED CREATE (MERCHANT) ----
    if (method === 'POST' && path === '/api/v1/feed') {
      if (!actor.businessId) return sendJson(res, 403, { ok: false, error: 'Business account required' }, origin);
      const caption = String(body.caption || '').trim();
      if (!caption) return sendJson(res, 400, { ok: false, error: 'caption is required' }, origin);
      if (hasContactLeak(caption)) return sendJson(res, 400, { ok: false, error: 'Contact numbers blocked in Market Feed posts' }, origin);
      const linked = body.linkedListingId ? store.b2cListings.find((l) => l.id === body.linkedListingId && l.businessId === actor.businessId) : null;
      store.counters.feed += 1;
      const post = {
        id: `feed-${store.counters.feed}`,
        businessId: actor.businessId,
        linkedListingId: linked ? linked.id : null,
        caption,
        availabilityStatus: linked ? (linked.moderationStatus === 'approved' && linked.availableQty > 0 ? 'available' : 'unavailable') : 'available',
        createdAt: new Date().toISOString(),
      };
      store.marketFeedPosts.unshift(post);
      audit(actor, 'FEED_POST_CREATE', 'market_feed_post', post.id, { linkedListingId: post.linkedListingId }, actor.businessId);
      persist();
      return sendJson(res, 201, { ok: true, data: post }, origin);
    }

    // ---- FIND IT FOR ME (PROCUREMENT REQUESTS) ----
    if (method === 'GET' && path === '/api/v1/b2c/find-it-for-me') {
      const data = actor.isPlatformAdmin || actor.businessId
        ? store.findItForMeRequests
        : store.findItForMeRequests.filter((r) => r.consumerUserId === actor.id);
      return sendJson(res, 200, { ok: true, data }, origin);
    }

    if (method === 'POST' && path === '/api/v1/b2c/find-it-for-me') {
      const productQuery = String(body.productQuery || '').trim();
      if (!productQuery) return sendJson(res, 400, { ok: false, error: 'productQuery is required' }, origin);
      if (hasContactLeak(productQuery)) return sendJson(res, 400, { ok: false, error: 'Contact details blocked in request text' }, origin);
      store.counters.fifm += 1;
      const reqItem = {
        id: `fifm-${store.counters.fifm}`,
        consumerUserId: actor.id,
        productQuery,
        budgetMaxPaise: body.budgetMaxPaise != null ? Math.max(0, Number(body.budgetMaxPaise)) : null,
        localityId: String(body.localityId || 'gunjan'),
        urgency: ['urgent_1h', 'same_day', 'flexible'].includes(body.urgency) ? body.urgency : 'same_day',
        status: 'open',
        responses: [],
        createdAt: new Date().toISOString(),
      };
      store.findItForMeRequests.unshift(reqItem);
      audit(actor, 'FIND_IT_FOR_ME_CREATE', 'find_it_for_me', reqItem.id, { productQuery, localityId: reqItem.localityId });
      persist();
      return sendJson(res, 201, { ok: true, data: reqItem }, origin);
    }

    const fifmRespondMatch = path.match(/^\/api\/v1\/b2c\/find-it-for-me\/([^/]+)\/respond$/);
    if (method === 'POST' && fifmRespondMatch) {
      if (!actor.businessId) return sendJson(res, 403, { ok: false, error: 'Merchant account required' }, origin);
      const reqItem = store.findItForMeRequests.find((r) => r.id === fifmRespondMatch[1]);
      if (!reqItem) return sendJson(res, 404, { ok: false, error: 'Request not found' }, origin);
      const responseType = ['available_now', 'can_arrange', 'alternative'].includes(body.responseType) ? body.responseType : 'can_arrange';
      if (hasContactLeak(body.note)) return sendJson(res, 400, { ok: false, error: 'Contact details blocked in merchant quote' }, origin);
      const quote = {
        id: `fifmr-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        businessId: actor.businessId,
        sellerLabel: getBusiness(actor.businessId)?.displayName || 'Local Partner',
        responseType,
        pricePaise: Math.max(0, Number(body.pricePaise) || 0),
        etaMins: Math.max(10, Number(body.etaMins) || 60),
        note: String(body.note || ''),
        createdAt: new Date().toISOString(),
      };
      reqItem.responses.push(quote);
      reqItem.status = 'quoted';
      audit(actor, 'FIND_IT_FOR_ME_RESPOND', 'find_it_for_me', reqItem.id, { responseType, pricePaise: quote.pricePaise }, actor.businessId);
      persist();
      return sendJson(res, 201, { ok: true, data: { request: reqItem, quote } }, origin);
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
      persist();
      return sendJson(res, 201, { ok: true, data: unit }, origin);
    }

    // ---- SHARED MULTI-CHANNEL INVENTORY SALE (e.g. 100 - 20 wholesale - 5 retail = 75) ----
    const chSaleMatch = path.match(/^\/api\/v1\/inventory\/([^/]+)\/channel-sale$/);
    if (method === 'POST' && chSaleMatch) {
      if (!actor.businessId || !INVENTORY_ROLES.has(actor.role)) {
        return sendJson(res, 403, { ok: false, error: 'Forbidden' }, origin);
      }
      const unit = store.inventoryUnits.find((u) => u.id === chSaleMatch[1] && u.businessId === actor.businessId);
      if (!unit) return sendJson(res, 404, { ok: false, error: 'Inventory unit not found' }, origin);
      const channel = ['retail', 'wholesale', 'walk_in', 'repair_use', 'restock'].includes(body.channel) ? body.channel : 'retail';
      const qty = Math.max(1, Number(body.qty) || 0);
      if (channel !== 'restock' && unit.qty < qty) {
        return sendJson(res, 409, { ok: false, error: `Insufficient shared pool stock (${unit.qty} available)` }, origin);
      }
      const delta = channel === 'restock' ? qty : -qty;
      unit.qty += delta;
      if (unit.qty === 0) unit.stockState = 'sold';
      else unit.stockState = 'available';

      // Keep every B2C listing linked to this shared inventory unit in exact sync
      for (const lst of store.b2cListings) {
        if (lst.inventoryUnitId === unit.id) {
          lst.availableQty = unit.qty;
          lst.moderationStatus = unit.qty > 0 ? 'approved' : 'unavailable';
          syncFeedForListing(lst);
        }
      }

      const mov = {
        id: `mov-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        inventoryUnitId: unit.id,
        businessId: actor.businessId,
        channel,
        qtyDelta: delta,
        qtyAfter: unit.qty,
        referenceId: body.referenceId || null,
        createdBy: actor.id,
        createdAt: new Date().toISOString(),
      };
      store.inventoryChannelMovements.push(mov);
      audit(actor, 'INVENTORY_CHANNEL_SALE', 'inventory_unit', unit.id, { channel, qtyDelta: delta, qtyAfter: unit.qty }, actor.businessId);
      persist();
      return sendJson(res, 200, { ok: true, data: { unit, movement: mov } }, origin);
    }

    // ---- DIGITAL KHATA CREDIT-LIMIT LEDGER (SERVER-ENFORCED) ----
    if (method === 'GET' && path === '/api/v1/khata') {
      if (!actor.businessId) return sendJson(res, 403, { ok: false, error: 'Business account required' }, origin);
      const accounts = store.khataAccounts
        .filter((a) => a.businessId === actor.businessId || a.counterpartyBusinessId === actor.businessId)
        .map((a) => ({
          ...a,
          availableCreditPaise: Math.max(0, a.creditLimitPaise - a.outstandingPaise),
        }));
      return sendJson(res, 200, { ok: true, data: accounts }, origin);
    }

    if (method === 'POST' && path === '/api/v1/khata') {
      if (!actor.businessId || !FINANCE_ROLES.has(actor.role)) {
        return sendJson(res, 403, { ok: false, error: 'Finance role required to create Khata account' }, origin);
      }
      const creditLimitPaise = Math.max(0, Number(body.creditLimitPaise) || 0);
      const acc = {
        id: `khata-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        businessId: actor.businessId,
        counterpartyBusinessId: body.counterpartyBusinessId || null,
        counterpartyLabel: String(body.counterpartyLabel || 'Partner Account'),
        creditLimitPaise,
        outstandingPaise: 0,
        status: 'active',
        entries: [],
      };
      store.khataAccounts.push(acc);
      audit(actor, 'KHATA_CREATE', 'khata_account', acc.id, { creditLimitPaise }, actor.businessId);
      persist();
      return sendJson(res, 201, { ok: true, data: { ...acc, availableCreditPaise: acc.creditLimitPaise } }, origin);
    }

    const khataEntryMatch = path.match(/^\/api\/v1\/khata\/([^/]+)\/entries$/);
    if (method === 'POST' && khataEntryMatch) {
      if (!actor.businessId || !FINANCE_ROLES.has(actor.role)) {
        return sendJson(res, 403, { ok: false, error: 'Finance role required for Khata entries' }, origin);
      }
      const acc = store.khataAccounts.find((a) => a.id === khataEntryMatch[1]);
      if (!acc) return sendJson(res, 404, { ok: false, error: 'Khata account not found' }, origin);
      if (acc.businessId !== actor.businessId && !actor.isPlatformAdmin) {
        return sendJson(res, 403, { ok: false, error: 'Only credit-granting business can post entries' }, origin);
      }
      const type = body.type === 'payment' ? 'payment' : 'debit';
      const amountPaise = Math.max(1, Number(body.amountPaise) || 0);
      if (type === 'debit' && acc.outstandingPaise + amountPaise > acc.creditLimitPaise) {
        return sendJson(res, 409, {
          ok: false,
          error: `Credit limit exceeded. Available: ₹${((acc.creditLimitPaise - acc.outstandingPaise) / 100).toLocaleString('en-IN')}`,
        }, origin);
      }
      if (type === 'debit') acc.outstandingPaise += amountPaise;
      else acc.outstandingPaise = Math.max(0, acc.outstandingPaise - amountPaise);
      store.counters.khataEntry += 1;
      const entry = {
        id: `ke-${store.counters.khataEntry}`,
        type,
        amountPaise,
        note: String(body.note || ''),
        createdAt: new Date().toISOString(),
      };
      acc.entries.push(entry);
      audit(actor, type === 'debit' ? 'KHATA_DEBIT' : 'KHATA_PAYMENT', 'khata_account', acc.id, { amountPaise, outstandingPaise: acc.outstandingPaise }, actor.businessId);
      persist();
      return sendJson(res, 201, {
        ok: true,
        data: {
          accountId: acc.id,
          entry,
          creditLimitPaise: acc.creditLimitPaise,
          outstandingPaise: acc.outstandingPaise,
          availableCreditPaise: Math.max(0, acc.creditLimitPaise - acc.outstandingPaise),
        },
      }, origin);
    }

    // ---- BUY NOW AUTO-RECOMMEND (BEST ELIGIBLE OFFER + ATOMIC LOCK) ----
    if (method === 'POST' && path === '/api/v1/b2c/buy-now') {
      const idemKey = req.headers['idempotency-key'] || body.idempotencyKey;
      if (idemKey && store.idempotencyCache[`res:${idemKey}`]) {
        return sendJson(res, 200, { ok: true, data: { reservation: store.idempotencyCache[`res:${idemKey}`] }, replayed: true }, origin);
      }
      const product = store.catalogueProducts.find((p) => p.id === body.productId);
      if (!product) return sendJson(res, 404, { ok: false, error: 'Product not found' }, origin);
      const ranked = rankProductOffers({
        product,
        listings: store.b2cListings,
        businesses: store.businesses,
        weights: store.rankingWeights,
        locality: body.locality || 'all',
        maxDeliveryMins: body.maxDeliveryMins ?? null,
      });
      if (!ranked.summaries.bestValue) {
        return sendJson(res, 409, { ok: false, error: 'No eligible in-stock offer available' }, origin);
      }
      const mode = body.preference === 'lowest_price'
        ? 'lowestTotalPrice'
        : (body.preference === 'fastest_delivery' ? 'fastestDelivery' : 'bestValue');
      const chosen = ranked.summaries[mode] || ranked.summaries.bestValue;
      const listing = store.b2cListings.find((l) => l.id === chosen.listingId);
      const qty = Math.max(1, Number(body.qty) || 1);
      if (!listing || listing.availableQty < qty) {
        return sendJson(res, 409, { ok: false, error: 'Selected offer ran out of stock' }, origin);
      }
      const reservation = createReservationRecord(actor, listing, qty, idemKey, { source: `buy_now_${mode}` });
      return sendJson(res, 201, {
        ok: true,
        data: {
          reservation,
          recommendedOffer: chosen,
          summaries: ranked.summaries,
          totalOffersConsidered: ranked.totalOffers,
        },
      }, origin);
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
      const reservation = createReservationRecord(actor, listing, qty, idemKey, {
        source: 'direct',
        expiresAt: body.expiresAt,
      });
      return sendJson(res, 201, { ok: true, data: reservation }, origin);
    }

    if (method === 'POST' && path === '/api/v1/b2c/reservations/expire-stale') {
      const nowMs = Date.now();
      const expired = [];
      for (const r of store.reservations) {
        if (['pending', 'confirmed'].includes(r.status) && new Date(r.expiresAt).getTime() <= nowMs) {
          r.status = 'expired';
          releaseReservationStock(r);
          expired.push(r.id);
          audit(actor, 'RESERVATION_EXPIRE_RELEASE', 'reservation', r.id, { restoredQty: r.qty }, r.businessId);
        }
      }
      if (expired.length > 0) persist();
      return sendJson(res, 200, { ok: true, data: { expiredCount: expired.length, expiredIds: expired } }, origin);
    }

    const resRejectMatch = path.match(/^\/api\/v1\/b2c\/reservations\/([^/]+)\/reject$/);
    if (method === 'POST' && resRejectMatch) {
      const r = store.reservations.find((x) => x.id === resRejectMatch[1] || x.code === resRejectMatch[1]);
      if (!r) return sendJson(res, 404, { ok: false, error: 'Reservation not found' }, origin);
      if (actor.businessId !== r.businessId && !actor.isPlatformAdmin) {
        return sendJson(res, 403, { ok: false, error: 'Only fulfilling seller or admin can reject' }, origin);
      }
      if (!['pending', 'confirmed'].includes(r.status)) {
        return sendJson(res, 409, { ok: false, error: `Cannot reject reservation in status ${r.status}` }, origin);
      }
      r.status = 'rejected';
      r.rejectionReason = String(body.reason || 'Stock unavailable at counter');
      releaseReservationStock(r);
      audit(actor, 'RESERVATION_REJECT', 'reservation', r.id, { restoredQty: r.qty, reason: r.rejectionReason }, r.businessId);
      persist();
      return sendJson(res, 200, { ok: true, data: r }, origin);
    }

    const resTransMatch = path.match(/^\/api\/v1\/b2c\/reservations\/([^/]+)\/transition$/);
    if (method === 'POST' && resTransMatch) {
      const r = store.reservations.find((x) => x.id === resTransMatch[1] || x.code === resTransMatch[1]);
      if (!r) return sendJson(res, 404, { ok: false, error: 'Reservation not found' }, origin);
      if (actor.businessId !== r.businessId && actor.id !== r.consumerUserId && !actor.isPlatformAdmin) {
        return sendJson(res, 403, { ok: false, error: 'Forbidden' }, origin);
      }
      const next = body.status;
      if (next === 'cancelled' && ['pending', 'confirmed'].includes(r.status)) {
        r.status = 'cancelled';
        releaseReservationStock(r);
        audit(actor, 'RESERVATION_CANCEL', 'reservation', r.id, { restoredQty: r.qty }, r.businessId);
        persist();
        return sendJson(res, 200, { ok: true, data: r }, origin);
      }
      if (next === 'confirmed' && actor.businessId === r.businessId && r.status === 'pending') {
        r.status = 'confirmed';
        audit(actor, 'RESERVATION_CONFIRM', 'reservation', r.id, {}, r.businessId);
        persist();
        return sendJson(res, 200, { ok: true, data: r }, origin);
      }
      if (next === 'completed' && actor.businessId === r.businessId && r.status === 'confirmed') {
        r.status = 'completed';
        audit(actor, 'RESERVATION_COMPLETE', 'reservation', r.id, {}, r.businessId);
        persist();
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
      persist();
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
      persist();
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
      persist();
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
      persist();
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
      persist();
      return sendJson(res, 201, { ok: true, data: order }, origin);
    }

    const b2bConfirmMatch = path.match(/^\/api\/v1\/b2b\/orders\/([^/]+)\/confirm$/);
    if (method === 'POST' && b2bConfirmMatch) {
      const order = store.b2bOrders.find((o) => o.id === b2bConfirmMatch[1]);
      if (!order) return sendJson(res, 404, { ok: false, error: 'Order not found' }, origin);
      if (actor.businessId !== order.supplierBusinessId) return sendJson(res, 403, { ok: false, error: 'Only supplier may confirm' }, origin);
      order.status = 'confirmed';
      audit(actor, 'B2B_ORDER_CONFIRM', 'b2b_order', order.id, {}, order.supplierBusinessId);
      persist();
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
      persist();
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
      persist();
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
      part.qty -= qty;
      job.partsUsed.push({ partId: part.id, name: part.name, qty, installPricePaise: part.installPricePaise });
      audit(actor, 'REPAIR_PART_CONSUME', 'repair_job', job.id, { partId: part.id, qty }, job.businessId);
      persist();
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
      persist();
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
            rankingWeights: store.rankingWeights,
            commercialConfig: store.commercialConfig,
            metrics: {
              totalBusinesses: store.businesses.length,
              pendingKyb: store.businesses.filter((b) => b.kybStatus === 'pending').length,
              activeB2CListings: store.b2cListings.filter((l) => l.moderationStatus === 'approved' && l.availableQty > 0).length,
              openDisputes: store.disputes.filter((d) => d.status === 'open').length,
              totalReservations: store.reservations.length,
              totalB2BOrders: store.b2bOrders.length,
              totalRepairJobs: store.repairJobs.length,
              totalFindItForMe: store.findItForMeRequests.length,
              auditCount: store.auditLogs.length,
            },
          },
        }, origin);
      }

      if (method === 'GET' && path === '/api/v1/admin/ranking-weights') {
        return sendJson(res, 200, { ok: true, data: store.rankingWeights }, origin);
      }

      if (method === 'PUT' && path === '/api/v1/admin/ranking-weights') {
        const check = validateRankingWeights(body);
        if (!check.ok) return sendJson(res, 400, { ok: false, error: check.error }, origin);
        store.rankingWeights = check.weights;
        audit(actor, 'ADMIN_RANKING_WEIGHTS_UPDATE', 'ranking', 'global', check.weights);
        persist();
        return sendJson(res, 200, { ok: true, data: store.rankingWeights }, origin);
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
        persist();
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
        syncFeedForListing(lst);
        audit(actor, 'ADMIN_LISTING_MODERATE', 'b2c_listing', lst.id, { moderationStatus: lst.moderationStatus }, lst.businessId);
        persist();
        return sendJson(res, 200, { ok: true, data: lst }, origin);
      }

      if (method === 'POST' && path === '/api/v1/admin/localities') {
        const id = String(body.id || '').trim().toLowerCase();
        if (!id || !body.city || !body.zone) return sendJson(res, 400, { ok: false, error: 'id, city, and zone are required' }, origin);
        const existing = store.localities.find((l) => l.id === id);
        if (existing) Object.assign(existing, { city: body.city, zone: body.zone, b2cEnabled: body.b2cEnabled ?? existing.b2cEnabled, c2bRadiusKm: Number(body.c2bRadiusKm) || existing.c2bRadiusKm, active: body.active ?? existing.active });
        else store.localities.push({ id, city: body.city, zone: body.zone, pincode: body.pincode || '', b2cEnabled: Boolean(body.b2cEnabled ?? true), c2bRadiusKm: Number(body.c2bRadiusKm) || 25, active: true });
        audit(actor, 'ADMIN_LOCALITY_UPSERT', 'locality', id, { city: body.city, zone: body.zone });
        persist();
        return sendJson(res, 200, { ok: true, data: store.localities }, origin);
      }

      const dspMatch = path.match(/^\/api\/v1\/admin\/disputes\/([^/]+)$/);
      if (method === 'POST' && dspMatch) {
        const d = store.disputes.find((x) => x.id === dspMatch[1]);
        if (!d) return sendJson(res, 404, { ok: false, error: 'Dispute not found' }, origin);
        d.status = body.status || 'resolved';
        d.resolutionNote = String(body.resolutionNote || '');
        audit(actor, 'ADMIN_DISPUTE_UPDATE', 'dispute', d.id, { status: d.status });
        persist();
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
        persist();
        return sendJson(res, 200, { ok: true, data: store.commercialConfig }, origin);
      }

      if (method === 'GET' && path === '/api/v1/admin/audit') {
        return sendJson(res, 200, { ok: true, data: store.auditLogs.slice(0, 100) }, origin);
      }

      // ---- UNIFIED ADMIN MODULES REGISTRY (30+ REAL BACKEND-BACKED MODULES) ----
      const modDataMatch = path.match(/^\/api\/v1\/admin\/module\/([^/]+)$/);
      if (method === 'GET' && modDataMatch) {
        const name = modDataMatch[1];
        const map = {
          customers: store.users.filter((u) => u.role === 'consumer').map(({ passwordHash, ...u }) => u),
          businesses: store.businesses,
          kyb: store.businesses,
          catalogue: store.catalogueProducts,
          brands: store.brands,
          categories: store.categories,
          specs: store.catalogueProducts.map((p) => ({ id: p.id, brand: p.brand, modelName: p.modelName, purposeTags: p.purposeTags || [], verifiedSpecsAvailable: Boolean(p.verifiedSpecsAvailable) })),
          variants: store.productVariants,
          compatibility: store.sparePartCompat,
          listings: store.b2cListings,
          inventory: store.inventoryUnits,
          consumer_orders: store.reservations,
          wholesale_orders: store.b2bOrders,
          repick: store.b2cListings.filter((l) => String(l.conditionGrade || '').toLowerCase() !== 'new'),
          quotations: store.c2bBids,
          exchanges: store.exchangeRecords,
          repairs: store.repairJobs,
          inspection_partners: store.inspectionPartners,
          requirements: store.findItForMeRequests,
          payments: store.paymentsLedger,
          commissions: store.paymentsLedger.filter((p) => p.referenceType === 'commission'),
          subscriptions: store.merchantSubscriptions,
          complaints: store.disputes,
          returns: store.returnsRefunds,
          notifications: store.notificationsLog,
          staff: store.users.map(({ passwordHash, ...u }) => u),
          audit: store.auditLogs.slice(0, 200),
          localities: store.localities,
          ranking: [store.rankingWeights],
          flags: Object.entries(store.commercialConfig.featureFlags || {}).map(([key, enabled]) => ({ id: key, key, enabled })),
          config: [store.commercialConfig],
          analytics: [
            {
              metric: 'Total Businesses', value: store.businesses.length,
            },
            {
              metric: 'Active B2C Listings', value: store.b2cListings.filter((l) => l.moderationStatus === 'approved' && l.availableQty > 0).length,
            },
            {
              metric: 'Reservations / Orders', value: store.reservations.length,
            },
            {
              metric: 'Wholesale B2B Orders', value: store.b2bOrders.length,
            },
            {
              metric: 'Exchange Records', value: store.exchangeRecords.length,
            },
            {
              metric: 'Repair Jobs', value: store.repairJobs.length,
            },
            {
              metric: 'Open Requirements (Find It For Me)', value: store.findItForMeRequests.length,
            },
            {
              metric: 'Total Audit Events', value: store.auditLogs.length,
            },
          ],
        };
        if (!Object.prototype.hasOwnProperty.call(map, name)) {
          return sendJson(res, 404, { ok: false, error: `Unknown admin module: ${name}` }, origin);
        }
        return sendJson(res, 200, { ok: true, data: map[name] }, origin);
      }
    }

    return sendJson(res, 404, { ok: false, error: `Route not found: ${method} ${path}` }, origin);
  }

  return { handler, store, persistencePath };
}
