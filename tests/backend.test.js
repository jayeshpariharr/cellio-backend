import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createCellioBackend } from '../src/app.js';

function startTestServer() {
  return new Promise((resolve) => {
    const { handler } = createCellioBackend();
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, base: `http://127.0.0.1:${addr.port}/api/v1` });
    });
  });
}

async function api(base, path, { method = 'GET', token, body, headers } = {}) {
  const res = await fetch(`${base}${path}`, {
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
  const { server, base } = await startTestServer();
  t.after(() => server.close());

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

  await t.test('3. B2C Atomic Reservation, Idempotency & Last-Unit Unavailable', async () => {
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

    // Last unit now unavailable publicly
    const pub = await api(base, '/b2c/listings?locality=gunjan');
    assert.equal(pub.json.data.some((x) => x.id === 'lst-1'), false);

    // Cancel releases stock back
    const cancel = await api(base, `/b2c/reservations/${r1.json.data.id}/transition`, {
      method: 'POST', token: buyerToken, body: { status: 'cancelled' },
    });
    assert.equal(cancel.status, 200);
    const pubAfter = await api(base, '/b2c/listings?locality=gunjan');
    assert.equal(pubAfter.json.data.some((x) => x.id === 'lst-1'), true);
  });

  await t.test('4. C2B Blind Bidding: KYB gate, Contact-Leak Block & RePick Intake', async () => {
    // Unverified repair shop blocked from bidding
    const unverifiedBid = await api(base, '/c2b/requests/c2b-1/bids', {
      method: 'POST', token: repairToken, body: { amountPaise: 1150000, note: 'Interested' },
    });
    assert.equal(unverifiedBid.status, 403);

    // Contact-leak blocked
    const leakBid = await api(base, '/c2b/requests/c2b-1/bids', {
      method: 'POST', token: retailToken, body: { amountPaise: 1200000, note: 'WhatsApp 9876543210' },
    });
    assert.equal(leakBid.status, 400);

    // Clean blind bid succeeds -> consumer accepts -> merchant acquires -> RePick inventory created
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

  await t.test('5. B2B Wholesale: Authoritative Slab Pricing & Goods Receipt -> Inventory', async () => {
    const order = await api(base, '/b2b/orders', {
      method: 'POST', token: retailToken,
      body: { wholesaleListingId: 'ws-1', qty: 6, unitPricePaise: 1, totalPaise: 6 }, // tampered price MUST be ignored
    });
    assert.equal(order.status, 201);
    assert.equal(order.json.data.unitPricePaise, 1390000); // 5-9 slab
    assert.equal(order.json.data.totalPaise, 1390000 * 6);

    const conf = await api(base, `/b2b/orders/${order.json.data.id}/confirm`, { method: 'POST', token: wholeToken });
    assert.equal(conf.status, 200);

    const grn = await api(base, `/b2b/orders/${order.json.data.id}/receive`, { method: 'POST', token: retailToken });
    assert.equal(grn.status, 200);
    assert.equal(grn.json.data.inventoryUnit.qty, 6);

    // Double receive blocked
    const dupGrn = await api(base, `/b2b/orders/${order.json.data.id}/receive`, { method: 'POST', token: retailToken });
    assert.equal(dupGrn.status, 409);
  });

  await t.test('6. Repair: Masked IVR, Single Part Deduct, Duplicate Invoice Block & Water-Damage Warranty=0', async () => {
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

  await t.test('7. Admin Ops: KYB Approval, Commercial Config & Immutable Audit Log', async () => {
    const kyb = await api(base, '/admin/merchants/biz-repair-1/kyb', {
      method: 'POST', token: adminToken, body: { kybStatus: 'verified' },
    });
    assert.equal(kyb.status, 200);
    assert.equal(kyb.json.data.kybStatus, 'verified');

    const cfg = await api(base, '/admin/config', {
      method: 'PUT', token: adminToken, body: { newPhoneCommissionPaise: 14900, featureFlags: { livePaymentsEnabled: false } },
    });
    assert.equal(cfg.status, 200);
    assert.equal(cfg.json.data.newPhoneCommissionPaise, 14900);

    const audit = await api(base, '/admin/audit', { token: adminToken });
    assert.equal(audit.status, 200);
    assert.ok(audit.json.data.some((e) => e.action === 'ADMIN_KYB_UPDATE'));
    assert.ok(audit.json.data.some((e) => e.action === 'ADMIN_CONFIG_UPDATE'));
  });
});
