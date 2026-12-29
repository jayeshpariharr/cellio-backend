import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createCellioBackend } from '../src/app.js';
import { removePersistedStore } from '../src/utils/persistence.js';

function startTestServer(options = { persistencePath: null }) {
  return new Promise((resolve) => {
    const { handler, store } = createCellioBackend(options);
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, store, base: `http://127.0.0.1:${addr.port}/api/v1` });
    });
  });
}

async function api(base, reqPath, { method = 'GET', token, body, headers } = {}) {
  const res = await fetch(`${base}${reqPath}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(headers || {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return { status: res.status, json: await res.json() };
}

test('Cellio Backend Authoritative Integration Suite', async (t) => {
  const tmpDb = path.join(os.tmpdir(), `cellio-test-db-${process.pid}-${Date.now()}.json`);
  removePersistedStore(tmpDb);

  const { server, base } = await startTestServer({ persistencePath: tmpDb });
  t.after(() => {
    server.close();
    removePersistedStore(tmpDb);
  });

  const login = async (email) => {
    const r = await api(base, '/auth/login', { method: 'POST', body: { email, password: 'CellioDemo!2026' } });
    assert.equal(r.status, 200);
    return r.json.data.token;
  };

  const adminToken = await login('admin@cellio.demo');
  const retailToken = await login('retailer@cellio.demo');
  const retailTechToken = await login('stafftech@cellio.demo');
  const wholeToken = await login('wholesaler@cellio.demo');
  const repairToken = await login('tech@cellio.demo');
  const buyerToken = await login('buyer@cellio.demo');

  await t.test('1. Auth & Public B2C Redaction (never leaks cost/IMEI/supplier)', async () => {
    const unauth = await api(base, '/inventory');
    assert.equal(unauth.status, 401);

    const pub = await api(base, '/b2c/listings?locality=gunjan');
    assert.equal(pub.status, 200);
    assert.ok(pub.json.data.length >= 2);
    for (const item of pub.json.data) {
      assert.equal(item.purchaseCostPaise, undefined);
      assert.equal(item.imei1, undefined);
      assert.equal(item.supplierNamePrivate, undefined);
    }
  });

  await t.test('2. Tenant Isolation & RBAC Enforcement (technician blocked from finance & admin)', async () => {
    const crossTenant = await api(base, '/inventory?businessId=biz-whole-1', { token: retailToken });
    assert.equal(crossTenant.status, 403);

    const techFin = await api(base, '/finance/summary', { token: retailTechToken });
    assert.equal(techFin.status, 403);

    const merchantAdmin = await api(base, '/admin/overview', { token: retailToken });
    assert.equal(merchantAdmin.status, 403);

    const ownerFin = await api(base, '/finance/summary', { token: retailToken });
    assert.equal(ownerFin.status, 200);
  });

  await t.test('3. B2C Atomic Reservation, Idempotency, Last-Unit Unavailable & Market Feed Sync', async () => {
    const feedBefore = await api(base, '/feed');
    assert.equal(feedBefore.status, 200);
    const f1Before = feedBefore.json.data.find((f) => f.id === 'feed-1');
    assert.equal(f1Before.availabilityStatus, 'available');

    const r1 = await api(base, '/b2c/reservations', {
      method: 'POST', token: buyerToken,
      headers: { 'Idempotency-Key': 'idem-ip16-001' },
      body: { listingId: 'lst-1', qty: 1, lockedPricePaise: 100 }, // tampered price MUST be ignored
    });
    assert.equal(r1.status, 201);
    assert.equal(r1.json.data.lockedPricePaise, 7190000);

    // Idempotent replay returns exact same reservation without double-deducting
    const rReplay = await api(base, '/b2c/reservations', {
      method: 'POST', token: buyerToken,
      headers: { 'Idempotency-Key': 'idem-ip16-001' },
      body: { listingId: 'lst-1', qty: 1 },
    });
    assert.equal(rReplay.status, 200);
    assert.equal(rReplay.json.data.id, r1.json.data.id);

    // Concurrent second buyer trying to grab last unit MUST be rejected
    const rConflict = await api(base, '/b2c/reservations', {
      method: 'POST', token: buyerToken,
      body: { listingId: 'lst-1', qty: 1 },
    });
    assert.equal(rConflict.status, 404);

    // Last unit now unavailable publicly AND Market Feed post automatically unavailable
    const pub = await api(base, '/b2c/listings?locality=gunjan');
    assert.equal(pub.json.data.some((x) => x.id === 'lst-1'), false);
    const feedSold = await api(base, '/feed');
    assert.equal(feedSold.json.data.find((f) => f.id === 'feed-1').availabilityStatus, 'unavailable');

    // Cancel releases stock back AND restores feed post
    const cancel = await api(base, `/b2c/reservations/${r1.json.data.id}/transition`, {
      method: 'POST', token: buyerToken, body: { status: 'cancelled' },
    });
    assert.equal(cancel.status, 200);
    const pubAfter = await api(base, '/b2c/listings?locality=gunjan');
    assert.equal(pubAfter.json.data.some((x) => x.id === 'lst-1'), true);
    const feedBack = await api(base, '/feed');
    assert.equal(feedBack.json.data.find((f) => f.id === 'feed-1').availabilityStatus, 'available');
  });

  await t.test('4. Seller Rejection & Stale Expiry Release Stock Atomically', async () => {
    const rRej = await api(base, '/b2c/reservations', {
      method: 'POST', token: buyerToken,
      body: { listingId: 'lst-1', qty: 1 },
    });
    assert.equal(rRej.status, 201);

    const rej = await api(base, `/b2c/reservations/${rRej.json.data.code}/reject`, {
      method: 'POST', token: retailToken, body: { reason: 'Reserved at walk-in counter' },
    });
    assert.equal(rej.status, 200);
    assert.equal(rej.json.data.status, 'rejected');

    // Create an already-expired reservation and sweep it
    const rExp = await api(base, '/b2c/reservations', {
      method: 'POST', token: buyerToken,
      body: { listingId: 'lst-1', qty: 1, expiresAt: '2020-01-01T00:00:00.000Z' },
    });
    assert.equal(rExp.status, 201);

    const sweep = await api(base, '/b2c/reservations/expire-stale', {
      method: 'POST', token: adminToken,
    });
    assert.equal(sweep.status, 200);
    assert.ok(sweep.json.data.expiredIds.includes(rExp.json.data.id));

    const pubAfter = await api(base, '/b2c/listings?locality=gunjan');
    assert.equal(pubAfter.json.data.some((x) => x.id === 'lst-1'), true);
  });

  await t.test('5. Canonical Grouping: 32 Sellers for iQOO 15 = 1 Card + 3 Summaries + Buy Now Auto-Select', async () => {
    const grouped = await api(base, '/b2c/listings?grouped=true');
    assert.equal(grouped.status, 200);
    const iqCards = grouped.json.data.filter((c) => c.productId === 'prod-iq15');
    assert.equal(iqCards.length, 1); // ZERO duplicate cards!
    assert.ok(iqCards[0].totalOffers >= 32);
    assert.ok(iqCards[0].summaries.bestValue);
    assert.ok(iqCards[0].summaries.lowestTotalPrice);
    assert.ok(iqCards[0].summaries.fastestDelivery);

    const fullOffers = await api(base, '/b2c/products/prod-iq15/offers?sort=lowest_price');
    assert.equal(fullOffers.status, 200);
    assert.ok(fullOffers.json.data.totalOffers >= 32);
    const list = fullOffers.json.data.offers;
    assert.ok(list[0].totalPayablePaise <= list[list.length - 1].totalPayablePaise);
    assert.ok(list[0].scoreBreakdown);

    const buyNow = await api(base, '/b2c/buy-now', {
      method: 'POST', token: buyerToken,
      headers: { 'Idempotency-Key': 'idem-buynow-iq15' },
      body: { productId: 'prod-iq15', preference: 'best_value' },
    });
    assert.equal(buyNow.status, 201);
    assert.equal(buyNow.json.data.reservation.listingId, buyNow.json.data.recommendedOffer.listingId);
  });

  await t.test('6. Deterministic Find My Device & Find It For Me Quote Flow', async () => {
    const fmd = await api(base, '/b2c/find-my-device', {
      method: 'POST',
      body: { query: 'Urgent phone under 20k with great battery backup' },
    });
    assert.equal(fmd.status, 200);
    assert.equal(fmd.json.data.engine, 'deterministic-rules-v1');
    assert.equal(fmd.json.data.interpretedFilters.budgetMaxPaise, 2000000);
    assert.equal(fmd.json.data.interpretedFilters.maxDeliveryMins, 60);
    assert.ok(fmd.json.data.recommendations.length >= 1);
    assert.equal(fmd.json.data.recommendations[0].productId, 'prod-m86');

    const fifm = await api(base, '/b2c/find-it-for-me', {
      method: 'POST', token: buyerToken,
      body: { productQuery: 'iQOO Neo 10R 8/256GB Gaming', budgetMaxPaise: 2800000, localityId: 'heena_arcade', urgency: 'same_day' },
    });
    assert.equal(fifm.status, 201);

    const quote = await api(base, `/b2c/find-it-for-me/${fifm.json.data.id}/respond`, {
      method: 'POST', token: retailToken,
      body: { responseType: 'can_arrange', pricePaise: 2750000, etaMins: 180, note: 'Can arrange same evening' },
    });
    assert.equal(quote.status, 201);
    assert.equal(quote.json.data.request.status, 'quoted');
  });

  await t.test('7. Shared Multi-Channel Inventory Pool (100 - 20 wholesale - 5 retail = 75)', async () => {
    const wSale = await api(base, '/inventory/inv-shared-100/channel-sale', {
      method: 'POST', token: retailToken,
      body: { channel: 'wholesale', qty: 20, referenceId: 'WS-901' },
    });
    assert.equal(wSale.status, 200);
    assert.equal(wSale.json.data.unit.qty, 80);

    const rSale = await api(base, '/inventory/inv-shared-100/channel-sale', {
      method: 'POST', token: retailToken,
      body: { channel: 'retail', qty: 5, referenceId: 'POS-402' },
    });
    assert.equal(rSale.status, 200);
    assert.equal(rSale.json.data.unit.qty, 75);

    // Linked B2C listing reflects exact shared pool qty = 75
    const pub = await api(base, '/b2c/listings?locality=gunjan');
    const m86 = pub.json.data.find((x) => x.id === 'lst-m86-1');
    assert.equal(m86.availableQty, 75);
  });

  await t.test('8. Digital Khata Credit-Limit Ledger (₹50k - ₹18.5k - ₹5k = ₹26.5k & Over-Limit Block)', async () => {
    const listBefore = await api(base, '/khata', { token: wholeToken });
    assert.equal(listBefore.status, 200);
    const acc = listBefore.json.data.find((a) => a.id === 'khata-1');
    assert.equal(acc.creditLimitPaise, 5000000);
    assert.equal(acc.outstandingPaise, 1850000);
    assert.equal(acc.availableCreditPaise, 3150000);

    const debit5k = await api(base, '/khata/khata-1/entries', {
      method: 'POST', token: wholeToken,
      body: { type: 'debit', amountPaise: 500000, note: 'Chargers batch' },
    });
    assert.equal(debit5k.status, 201);
    assert.equal(debit5k.json.data.availableCreditPaise, 2650000);

    // Over-limit debit MUST be rejected by backend
    const overLimit = await api(base, '/khata/khata-1/entries', {
      method: 'POST', token: wholeToken,
      body: { type: 'debit', amountPaise: 3000000, note: 'Exceeds limit' },
    });
    assert.equal(overLimit.status, 409);
  });

  await t.test('9. C2B Blind Bidding: KYB gate, Contact-Leak Block & RePick Intake', async () => {
    const unverifiedBid = await api(base, '/c2b/requests/c2b-1/bids', {
      method: 'POST', token: repairToken, body: { amountPaise: 1150000, note: 'Interested' },
    });
    assert.equal(unverifiedBid.status, 403);

    const leakBid = await api(base, '/c2b/requests/c2b-1/bids', {
      method: 'POST', token: retailToken, body: { amountPaise: 1200000, note: 'WhatsApp 9876543210' },
    });
    assert.equal(leakBid.status, 400);

    const goodBid = await api(base, '/c2b/requests/c2b-1/bids', {
      method: 'POST', token: retailToken, body: { amountPaise: 1220000, note: 'Inspection at Gunjan counter' },
    });
    assert.equal(goodBid.status, 201);

    const acc = await api(base, '/c2b/requests/c2b-1/accept', {
      method: 'POST', token: buyerToken, body: { bidId: goodBid.json.data.id },
    });
    assert.equal(acc.status, 200);

    const acq = await api(base, '/c2b/requests/c2b-1/acquire', {
      method: 'POST', token: retailToken, body: { inspectedGrade: 'Pristine', finalPricePaise: 1220000 },
    });
    assert.equal(acq.status, 201);
    assert.equal(acq.json.data.repickInventoryUnit.conditionGrade, 'Pristine');
  });

  await t.test('10. B2B Wholesale: Authoritative Slab Pricing & Goods Receipt -> Inventory', async () => {
    const order = await api(base, '/b2b/orders', {
      method: 'POST', token: retailToken,
      body: { wholesaleListingId: 'ws-1', qty: 6, unitPricePaise: 1, totalPaise: 6 },
    });
    assert.equal(order.status, 201);
    assert.equal(order.json.data.unitPricePaise, 1390000);
    assert.equal(order.json.data.totalPaise, 1390000 * 6);

    const conf = await api(base, `/b2b/orders/${order.json.data.id}/confirm`, { method: 'POST', token: wholeToken });
    assert.equal(conf.status, 200);

    const grn = await api(base, `/b2b/orders/${order.json.data.id}/receive`, { method: 'POST', token: retailToken });
    assert.equal(grn.status, 200);
    assert.equal(grn.json.data.inventoryUnit.qty, 6);

    const dupGrn = await api(base, `/b2b/orders/${order.json.data.id}/receive`, { method: 'POST', token: retailToken });
    assert.equal(dupGrn.status, 409);
  });

  await t.test('11. Repair: Masked IVR, Single Part Deduct, Duplicate Invoice Block & Water-Damage Warranty=0', async () => {
    const lead = await api(base, '/repair/leads', {
      method: 'POST', token: buyerToken,
      body: { businessId: 'biz-repair-1', deviceModel: 'iPhone 13', issueSummary: 'Water spill', isWaterDamage: true, labourPaise: 80000 },
    });
    assert.equal(lead.status, 201);
    assert.equal(lead.json.data.warrantyDays, 0);
    assert.match(lead.json.data.ivrProxyNumber, /^\+91 80-4710-/);

    const part = await api(base, `/repair/jobs/${lead.json.data.id}/parts`, {
      method: 'POST', token: repairToken, body: { partId: 'sp-1', qty: 1 },
    });
    assert.equal(part.status, 200);
    assert.equal(part.json.data.remainingPartQty, 3);

    const inv = await api(base, `/repair/jobs/${lead.json.data.id}/invoice`, { method: 'POST', token: repairToken });
    assert.equal(inv.status, 200);
    assert.equal(inv.json.data.invoiceTotalPaise, 80000 + 490000);

    const dupInv = await api(base, `/repair/jobs/${lead.json.data.id}/invoice`, { method: 'POST', token: repairToken });
    assert.equal(dupInv.status, 409);
  });

  await t.test('12. Admin Ops: Dynamic Localities, Ranking Weights Sum=100 Validation, KYB & Audit Log', async () => {
    const loc = await api(base, '/admin/localities', {
      method: 'POST', token: adminToken, body: { id: 'navsari', city: 'Navsari', zone: 'Station Road' },
    });
    assert.equal(loc.status, 200);
    assert.ok(loc.json.data.some((l) => l.id === 'navsari'));

    const badWeights = await api(base, '/admin/ranking-weights', {
      method: 'PUT', token: adminToken,
      body: { price: 50, delivery: 15, reliability: 15, reviews: 10, benefits: 10, inventoryAccuracy: 10, cancellations: 5, distance: 5, fairExposure: 5 },
    });
    assert.equal(badWeights.status, 400);

    const goodWeights = await api(base, '/admin/ranking-weights', {
      method: 'PUT', token: adminToken,
      body: { price: 30, delivery: 15, reliability: 15, reviews: 10, benefits: 10, inventoryAccuracy: 10, cancellations: 5, distance: 3, fairExposure: 2 },
    });
    assert.equal(goodWeights.status, 200);
    assert.equal(goodWeights.json.data.price, 30);

    const kyb = await api(base, '/admin/merchants/biz-repair-1/kyb', {
      method: 'POST', token: adminToken, body: { kybStatus: 'verified' },
    });
    assert.equal(kyb.status, 200);

    const audit = await api(base, '/admin/audit', { token: adminToken });
    assert.equal(audit.status, 200);
    assert.ok(audit.json.data.some((e) => e.action === 'ADMIN_RANKING_WEIGHTS_UPDATE'));
    assert.ok(audit.json.data.some((e) => e.action === 'ADMIN_LOCALITY_UPSERT'));
  });

  await t.test('13. Persistence Across Server Restart (disk snapshot reload)', async () => {
    const restarted = await startTestServer({ persistencePath: tmpDb });
    try {
      const login2 = await api(restarted.base, '/auth/login', {
        method: 'POST', body: { email: 'admin@cellio.demo', password: 'CellioDemo!2026' },
      });
      const token2 = login2.json.data.token;

      // Dynamic locality persisted
      const locs = await api(restarted.base, '/localities');
      assert.ok(locs.json.data.some((l) => l.id === 'navsari'));

      // Ranking weights persisted
      const rw = await api(restarted.base, '/admin/ranking-weights', { token: token2 });
      assert.equal(rw.json.data.price, 30);

      // Shared pool 75 qty persisted
      const pub = await api(restarted.base, '/b2c/listings?locality=gunjan');
      assert.equal(pub.json.data.find((x) => x.id === 'lst-m86-1').availableQty, 75);

      // Khata available credit ₹26,500 persisted
      const wholeLogin = await api(restarted.base, '/auth/login', {
        method: 'POST', body: { email: 'wholesaler@cellio.demo', password: 'CellioDemo!2026' },
      });
      const kh = await api(restarted.base, '/khata', { token: wholeLogin.json.data.token });
      assert.equal(kh.json.data.find((a) => a.id === 'khata-1').availableCreditPaise, 2650000);
    } finally {
      restarted.server.close();
    }
  });
});
