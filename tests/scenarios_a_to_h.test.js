import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createCellioBackend } from '../src/app.js';
import { removePersistedStore } from '../src/utils/persistence.js';

function startServer(dbFile) {
  return new Promise((resolve) => {
    const { handler } = createCellioBackend({ persistencePath: dbFile });
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, base: `http://127.0.0.1:${addr.port}/api/v1` });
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

test('Cellio End-to-End Scenarios A through H', async (t) => {
  const dbFile = path.join(os.tmpdir(), `cellio-e2e-${process.pid}-${Date.now()}.json`);
  removePersistedStore(dbFile);
  const { server, base } = await startServer(dbFile);
  t.after(() => {
    server.close();
    removePersistedStore(dbFile);
  });

  const login = async (email) => {
    const r = await api(base, '/auth/login', { method: 'POST', body: { email, password: 'CellioDemo!2026' } });
    assert.equal(r.status, 200, `Login failed for ${email}`);
    return r.json.data.token;
  };

  const adminToken = await login('admin@cellio.demo');
  const retailToken = await login('retailer@cellio.demo');
  const wholeToken = await login('wholesaler@cellio.demo');
  const dealerToken = await login('dealer@cellio.demo');
  const techToken = await login('tech@cellio.demo');
  const buyerToken = await login('buyer@cellio.demo');

  await t.test('SCENARIO A — Consumer Purchase (Admin KYB -> List -> Discover -> Buy Now -> Accept -> Complete -> Admin)', async () => {
    // 1. Admin approves biz-repair-1
    const kyb = await api(base, '/admin/merchants/biz-repair-1/kyb', { method: 'POST', token: adminToken, body: { kybStatus: 'verified' } });
    assert.equal(kyb.status, 200);

    // 2. Retailer publishes a new listing
    const pubLst = await api(base, '/b2c/listings', {
      method: 'POST', token: retailToken,
      body: { productId: 'prod-s25', title: 'Galaxy S25 Special Lot', variantLabel: '12/256GB', conditionGrade: 'New', publicPricePaise: 7699000, availableQty: 2, localityId: 'gunjan' },
    });
    assert.equal(pubLst.status, 201);

    // 3. Consumer discovers & uses Buy Now
    const buy = await api(base, '/b2c/buy-now', {
      method: 'POST', token: buyerToken,
      headers: { 'Idempotency-Key': 'scen-a-buy' },
      body: { productId: 'prod-s25', preference: 'lowest_price' },
    });
    assert.equal(buy.status, 201);
    const resId = buy.json.data.reservation.id;

    // 4. Retailer confirms & completes
    const conf = await api(base, `/b2c/reservations/${resId}/transition`, { method: 'POST', token: retailToken, body: { status: 'confirmed' } });
    assert.equal(conf.status, 200);
    const done = await api(base, `/b2c/reservations/${resId}/transition`, { method: 'POST', token: retailToken, body: { status: 'completed' } });
    assert.equal(done.status, 200);

    // 5. Consumer & Admin see completed order
    const buyerOrders = await api(base, '/b2c/reservations', { token: buyerToken });
    assert.equal(buyerOrders.json.data.find((x) => x.id === resId).status, 'completed');
    const adminOrders = await api(base, '/admin/module/consumer_orders', { token: adminToken });
    assert.equal(adminOrders.status, 200);
    assert.ok(adminOrders.json.data.some((x) => x.id === resId && x.status === 'completed'));
  });

  await t.test('SCENARIO B — Multiple Sellers (32+ Offers -> 1 Card -> Reject -> Restore)', async () => {
    const grouped = await api(base, '/b2c/listings?grouped=true');
    const iq = grouped.json.data.filter((c) => c.productId === 'prod-iq15');
    assert.equal(iq.length, 1);
    assert.ok(iq[0].totalOffers >= 32);

    const offers = await api(base, '/b2c/products/prod-iq15/offers?sort=best_value');
    const chosen = offers.json.data.offers[0];
    const r = await api(base, '/b2c/reservations', {
      method: 'POST', token: buyerToken,
      body: { listingId: chosen.listingId, qty: chosen.availableQty },
    });
    assert.equal(r.status, 201);

    const rej = await api(base, `/b2c/reservations/${r.json.data.id}/reject`, {
      method: 'POST', token: adminToken, body: { reason: 'Test restore' },
    });
    assert.equal(rej.status, 200);
    const offersAfter = await api(base, '/b2c/products/prod-iq15/offers?sort=best_value');
    assert.equal(offersAfter.json.data.offers.find((x) => x.listingId === chosen.listingId).availableQty, chosen.availableQty);
  });

  await t.test('SCENARIO C — Wholesale Shared Pool (100 - 20 - 5 = 75)', async () => {
    const ws = await api(base, '/inventory/inv-shared-100/channel-sale', { method: 'POST', token: retailToken, body: { channel: 'wholesale', qty: 20 } });
    assert.equal(ws.json.data.unit.qty, 80);
    const ret = await api(base, '/inventory/inv-shared-100/channel-sale', { method: 'POST', token: retailToken, body: { channel: 'retail', qty: 5 } });
    assert.equal(ret.json.data.unit.qty, 75);
    const pub = await api(base, '/b2c/listings?locality=gunjan');
    assert.equal(pub.json.data.find((x) => x.id === 'lst-m86-1').availableQty, 75);
  });

  await t.test('SCENARIO D — RePick Full Lifecycle (C2B -> Bids -> Acquire -> Publish -> Sold Out)', async () => {
    const req = await api(base, '/c2b/requests', {
      method: 'POST', token: buyerToken,
      body: { brand: 'Apple', modelName: 'iPhone 14', variantLabel: '128GB Blue', localityId: 'daman', declaredCondition: 'Excellent', estimatedBasePaise: 3200000 },
    });
    assert.equal(req.status, 201);

    const b1 = await api(base, `/c2b/requests/${req.json.data.id}/bids`, { method: 'POST', token: dealerToken, body: { amountPaise: 3350000, note: 'Inspection ready' } });
    assert.equal(b1.status, 201);
    const b2 = await api(base, `/c2b/requests/${req.json.data.id}/bids`, { method: 'POST', token: retailToken, body: { amountPaise: 3300000, note: 'Counter check' } });
    assert.equal(b2.status, 201);

    await api(base, `/c2b/requests/${req.json.data.id}/accept`, { method: 'POST', token: buyerToken, body: { bidId: b1.json.data.id } });
    const acq = await api(base, `/c2b/requests/${req.json.data.id}/acquire`, { method: 'POST', token: dealerToken, body: { inspectedGrade: 'Excellent', finalPricePaise: 3350000 } });
    assert.equal(acq.status, 201);

    const repickLst = await api(base, '/b2c/listings', {
      method: 'POST', token: dealerToken,
      body: { productId: 'prod-ip16', title: 'RePick iPhone 14 (128GB Blue)', variantLabel: '128GB Blue', conditionGrade: 'RePick Excellent', publicPricePaise: 3750000, availableQty: 1, localityId: 'daman' },
    });
    assert.equal(repickLst.status, 201);

    const buyRepick = await api(base, '/b2c/reservations', { method: 'POST', token: buyerToken, body: { listingId: repickLst.json.data.id, qty: 1 } });
    assert.equal(buyRepick.status, 201);
    const pubAfter = await api(base, '/b2c/listings?locality=daman');
    assert.equal(pubAfter.json.data.some((x) => x.id === repickLst.json.data.id), false);
  });

  await t.test('SCENARIO E — Linked Exchange (New Device + Old Buyback -> Effective Upgrade Cost -> Complete)', async () => {
    const exc = await api(base, '/exchanges', {
      method: 'POST', token: buyerToken,
      body: { newListingId: 'lst-1', oldDeviceBrand: 'Xiaomi', oldDeviceModel: 'Note 13 Pro', oldDeviceCondition: 'Good' },
    });
    assert.equal(exc.status, 201);
    const excId = exc.json.data.id;

    const offer = await api(base, `/exchanges/${excId}/offer`, { method: 'POST', token: dealerToken, body: { buybackOfferPaise: 1500000 } });
    assert.equal(offer.status, 200);
    assert.equal(offer.json.data.effectiveUpgradePaise, 7190000 - 1500000);

    const app = await api(base, `/exchanges/${excId}/approve`, { method: 'POST', token: buyerToken });
    assert.equal(app.status, 200);
    assert.ok(app.json.data.linkedReservationId);

    const fin = await api(base, `/exchanges/${excId}/complete`, { method: 'POST', token: dealerToken });
    assert.equal(fin.status, 200);
    assert.equal(fin.json.data.status, 'completed');
  });

  await t.test('SCENARIO F — Repair Single Deduct + Receipt + Admin Review', async () => {
    const lead = await api(base, '/repair/leads', {
      method: 'POST', token: buyerToken,
      body: { businessId: 'biz-repair-1', deviceModel: 'Redmi 9A', issueSummary: 'Display broken', isWaterDamage: false, labourPaise: 50000 },
    });
    assert.equal(lead.status, 201);
    assert.equal(lead.json.data.warrantyDays, 30);

    const part = await api(base, `/repair/jobs/${lead.json.data.id}/parts`, { method: 'POST', token: techToken, body: { partId: 'sp-1', qty: 1 } });
    assert.equal(part.json.data.remainingPartQty, 3);

    const inv = await api(base, `/repair/jobs/${lead.json.data.id}/invoice`, { method: 'POST', token: techToken });
    assert.equal(inv.json.data.invoiceTotalPaise, 50000 + 490000);

    const buyerJobs = await api(base, '/repair/jobs', { token: buyerToken });
    assert.ok(buyerJobs.json.data.some((j) => j.id === lead.json.data.id && j.invoiced));
    const adminRepairs = await api(base, '/admin/module/repairs', { token: adminToken });
    assert.ok(adminRepairs.json.data.some((j) => j.id === lead.json.data.id));
  });

  await t.test('SCENARIO G — Digital Khata (₹50k - ₹18.5k - ₹5k = ₹26.5k, Repay, Over-Limit Block)', async () => {
    const d5 = await api(base, '/khata/khata-1/entries', { method: 'POST', token: wholeToken, body: { type: 'debit', amountPaise: 500000, note: 'Chargers' } });
    assert.equal(d5.json.data.availableCreditPaise, 2650000);

    const repay = await api(base, '/khata/khata-1/entries', { method: 'POST', token: wholeToken, body: { type: 'payment', amountPaise: 350000, note: 'UPI repayment' } });
    assert.equal(repay.json.data.availableCreditPaise, 3000000);

    const over = await api(base, '/khata/khata-1/entries', { method: 'POST', token: wholeToken, body: { type: 'debit', amountPaise: 3500000, note: 'Over limit' } });
    assert.equal(over.status, 409);
  });

  await t.test('SCENARIO H — Find It For Me (Request -> Merchant Offer -> Consumer Accept -> Reservation)', async () => {
    const req = await api(base, '/b2c/find-it-for-me', {
      method: 'POST', token: buyerToken,
      body: { productQuery: 'iQOO Neo 10R Gaming', budgetMaxPaise: 2800000, localityId: 'heena_arcade', urgency: 'same_day' },
    });
    assert.equal(req.status, 201);

    const quote = await api(base, `/b2c/find-it-for-me/${req.json.data.id}/respond`, {
      method: 'POST', token: retailToken,
      body: { responseType: 'can_arrange', pricePaise: 2749000, etaMins: 120, note: 'Sealed unit arranged today' },
    });
    assert.equal(quote.status, 201);

    const acc = await api(base, `/b2c/find-it-for-me/${req.json.data.id}/accept`, {
      method: 'POST', token: buyerToken,
      body: { quoteId: quote.json.data.quote.id },
    });
    assert.equal(acc.status, 201);
    assert.equal(acc.json.data.reservation.status, 'confirmed');
    assert.equal(acc.json.data.reservation.source, 'find_it_for_me');
  });
});
