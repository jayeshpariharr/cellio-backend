/**
 * Shared Cellio API Client (v1) — reusable across Consumer Web, Business Web, Admin & Mobile.
 * Uses authoritative /api/v1 endpoints; frontend never computes final prices, slabs, or roles.
 */
export function createCellioApiClient(baseUrl = 'http://localhost:4000/api/v1', getToken = () => null) {
  async function request(path, options = {}) {
    const token = getToken();
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${baseUrl}${path}`, { ...options, headers });
    const json = await res.json().catch(() => ({ ok: false, error: 'Invalid response' }));
    if (!res.ok || !json.ok) throw new Error(json.error || `HTTP ${res.status}`);
    return json.data;
  }

  return {
    health: () => request('/health'),
    login: (email, password) => request('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
    me: () => request('/auth/me'),
    localities: () => request('/localities'),
    listPublicB2C: (locality) => request(`/b2c/listings${locality ? `?locality=${encodeURIComponent(locality)}` : ''}`),
    createReservation: (listingId, qty, idempotencyKey) =>
      request('/b2c/reservations', { method: 'POST', headers: { 'Idempotency-Key': idempotencyKey }, body: JSON.stringify({ listingId, qty }) }),
    transitionReservation: (id, status) =>
      request(`/b2c/reservations/${encodeURIComponent(id)}/transition`, { method: 'POST', body: JSON.stringify({ status }) }),
    listC2BRequests: () => request('/c2b/requests'),
    createC2BRequest: (payload) => request('/c2b/requests', { method: 'POST', body: JSON.stringify(payload) }),
    submitC2BBid: (requestId, payload) => request(`/c2b/requests/${encodeURIComponent(requestId)}/bids`, { method: 'POST', body: JSON.stringify(payload) }),
    acceptC2BBid: (requestId, bidId) => request(`/c2b/requests/${encodeURIComponent(requestId)}/accept`, { method: 'POST', body: JSON.stringify({ bidId }) }),
    acquireC2BUnit: (requestId, payload) => request(`/c2b/requests/${encodeURIComponent(requestId)}/acquire`, { method: 'POST', body: JSON.stringify(payload) }),
    listB2BWholesale: () => request('/b2b/listings'),
    placeB2BOrder: (wholesaleListingId, qty) => request('/b2b/orders', { method: 'POST', body: JSON.stringify({ wholesaleListingId, qty }) }),
    confirmB2BOrder: (id) => request(`/b2b/orders/${encodeURIComponent(id)}/confirm`, { method: 'POST' }),
    receiveB2BOrder: (id) => request(`/b2b/orders/${encodeURIComponent(id)}/receive`, { method: 'POST' }),
    createRepairLead: (payload) => request('/repair/leads', { method: 'POST', body: JSON.stringify(payload) }),
    consumeRepairPart: (jobId, partId, qty) => request(`/repair/jobs/${encodeURIComponent(jobId)}/parts`, { method: 'POST', body: JSON.stringify({ partId, qty }) }),
    invoiceRepairJob: (jobId) => request(`/repair/jobs/${encodeURIComponent(jobId)}/invoice`, { method: 'POST' }),
    adminOverview: () => request('/admin/overview'),
    adminSetKyb: (bizId, kybStatus) => request(`/admin/merchants/${encodeURIComponent(bizId)}/kyb`, { method: 'POST', body: JSON.stringify({ kybStatus }) }),
    adminModerateListing: (id, moderationStatus) => request(`/admin/listings/${encodeURIComponent(id)}/moderate`, { method: 'POST', body: JSON.stringify({ moderationStatus }) }),
    adminUpsertLocality: (payload) => request('/admin/localities', { method: 'POST', body: JSON.stringify(payload) }),
    adminResolveDispute: (id, payload) => request(`/admin/disputes/${encodeURIComponent(id)}`, { method: 'POST', body: JSON.stringify(payload) }),
    adminUpdateConfig: (payload) => request('/admin/config', { method: 'PUT', body: JSON.stringify(payload) }),
    adminAudit: () => request('/admin/audit'),
  };
}
