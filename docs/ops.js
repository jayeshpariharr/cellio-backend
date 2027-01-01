// Operations workspace (Cellio Business & Central). Authority lives on the server.
const ops = (() => {
let data, role, route, page, central, root, seq = 0, filter = 'all', catSel = '', cursor = 0, writing = false;
const l = (en, hi, gu) => ({ hi, gu }[typeof lang === 'undefined' ? 'en' : lang] || en);
const links = () => ({
  home: [l('Overview', 'आज', 'આજે'), 'home'],
  orders: [l('Orders', 'ऑर्डर', 'ઓર્ડર'), 'orders'],
  stock: [l('Stock', 'स्टॉक', 'સ્ટોક'), 'box'],
  repick: ['Add RePick', 'plus'],
  catalogue: ['Catalogue', 'grid'],
  merchants: ['Merchants', 'store'],
  settlements: [l('Settlements', 'भुगतान', 'ચુકવણી'), 'wallet'],
  pricing: ['Margin Lab', 'chart'],
  reports: ['Reports', 'receipt'],
  flags: ['Risk Flags', 'alert'],
  outbox: ['WhatsApp', 'bell'],
  account: ['Store Profile', 'store'],
  access: ['Permissions', 'lock'],
  audit: ['Audit Log', 'receipt'],
  support: [l('Support', 'सहायता', 'સહાય'), 'help']
});
const SHOW_EXTENDED_OPS = false;
const ALL_OPS_CATS = {
  new: 'New Phones', repick: 'RePick', accessories: 'Accessories', laptops: 'Laptops & PCs',
  tablets: 'Tablets', audio: 'Audio', wearables: 'Wearables', tv: 'Smart TVs',
  cooling: 'ACs & Cooling', refrigerators: 'Refrigerators', washing: 'Washing Machines',
  kitchen: 'Kitchen Tech', appliances: 'Home Appliances', cameras: 'Cameras & Drones',
  gaming: 'Gaming', personal_care: 'Personal Care', smart_home: 'Smart Home & Auto'
};
const categories = SHOW_EXTENDED_OPS ? ALL_OPS_CATS : { new: 'New Phones', repick: 'RePick', accessories: 'Accessories' };
const methods = {
  upi: 'Direct Merchant UPI', hosted: 'Hosted Gateway (Card/NB/Wallet)',
  split: 'Split Payment', emi: 'EMI Preview', cod: 'Pay on Delivery'
};
const sections = () => central
  ? 'home orders merchants catalogue settlements pricing flags reports support outbox access audit'.split(' ')
  : 'home orders stock repick settlements outbox account support'.split(' ');
const tag = (s, t = '') => '<span class="otag ' + t + '">' + esc(s) + '</span>';
const empty = t => '<p class="onothing">' + t + '</p>';
const row = (a, b) => '<div class=orow><span>' + a + '</span><b>' + b + '</b></div>';
const panel = (t, s, b = '') => '<section class=opanel>' + (t ? '<div class=orow><h2>' + t + '</h2>' + b + '</div>' : '') + s + '</section>';
const note = (t, w = false) => '<div class="onote ' + (w ? 'ocaution' : '') + '">' + t + '</div>';
const btn = (t, key, id = '', c = '') => '<button type=button class="' + c + '" data-op="' + key + '" data-key="' + esc(id) + '">' + t + '</button>';
const nav = (k, t, c = '') => btn(t || links()[k][0], 'nav', k, c);
const input = (t, k, v = '', type = 'text', attrs = 'required') => '<label>' + t + '<input type="' + type + '" name="' + k + '" value="' + esc(v) + '" ' + attrs + '></label>';
const num = (t, k, v, attrs = '') => input(t, k, v, 'number', 'required min=0 step=0.01 ' + attrs);
const check = (t, k) => '<label class=ocheck><input type=checkbox name="' + k + '" required>' + t + '</label>';
const form = (k, s, t) => '<form data-opform="' + k + '" class=ocol>' + s + '<button class=oblue>' + t + '</button></form>';
const stamp = t => new Date(t).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
const open = o => ['placed', 'accepted', 'packed', 'picked'].includes(o.status);
const amount = (a, k) => a.reduce((s, o) => s + (Number(o[k]) || 0), 0);
const line = (t, s, b = '', img = '') => '<div class=oline>' + img + '<div class=oflex><b>' + t + '</b><p>' + s + '</p></div>' + b + '</div>';
const pic = p => p?.photo && /^(?:\.?\/?media\/|\/uploads\/|data:image\/(?:png|jpeg|webp|svg\+xml);base64,)/i.test(p.photo)
  ? '<img class=opicture alt="" loading="lazy" src="' + esc(p.photo) + '">'
  : icon('shop', 27);
const metric = (k, t, v) => nav(k, '<div class=orow><small>' + t + '</small>' + icon(links()[k][1]) + '</div><b>' + v + '</b>', 'onum');
const product = o => data.products.find(x => x.id === o.productId);

function orderCard(o) {
  const p = product(o), s = o.status;
  let a = '', n = '';
  if (!central) {
    if (s === 'placed') a = btn(l('Accept', 'स्वीकारें', 'સ્વીકારો'), 'accept', o.id, 'oblue') + btn('Reject', 'reject', o.id, 'ored');
    if (s === 'accepted') { a = btn(l('Check & pack', 'जाँचें व पैक करें', 'તપાસો અને પેક કરો'), 'pack', o.id, 'oblue') + btn('Reject', 'reject', o.id, 'ored'); n = 'Verify exact item, variant & seal before packing.'; }
    if (s === 'packed') n = 'Sealed package ready for Vapi rider pickup.';
    if (s === 'picked') n = 'Out for delivery · Buyer confirms with 6-digit OTP.';
  } else {
    if (['accepted', 'packed'].includes(s) && !o.assigned) a = btn('Assign rider', 'assign', o.id, 'oblue');
    if (s === 'packed' && o.assigned) a = btn('Confirm pickup', 'pickup', o.id, 'oblue');
    if (s === 'disputed' && !o.settled) a += btn('Review refund', 'refund', o.id, 'ored');
    if (s === 'placed') n = 'Awaiting retailer acceptance';
  }
  const metaParts = ['#' + o.id, o.paymentDetail || o.method?.toUpperCase(), o.slot || '', o.coupon ? 'Coupon ' + o.coupon : ''].filter(Boolean).map(esc).join(' · ');
  const itemSum = Array.isArray(o.items) && o.items.length > 1 ? ' (' + o.items.reduce((s2, it) => s2 + (it.qty || 1), 0) + ' items)' : '';
  return '<div class=oline>' + pic(p) +
    '<div class=oflex><b>' + esc(o.name || p?.name) + itemSum + ' · ' + rs(o.total || o.price) + '</b>' +
    '<p>' + metaParts + '</p>' +
    '<p>' + esc(stamp(o.created)) + (o.payout != null ? ' · Est. shop net: <b>' + rs(o.payout) + '</b>' : '') + '</p></div>' +
    tag(s.toUpperCase(), s === 'delivered' || s === 'closed' ? '' : s === 'disputed' || s === 'rejected' || s === 'refunded' ? 'ored' : 'owait') +
    (o.assigned ? tag('Rider Assigned', 'omark') : '') +
    (n || o.reason ? '<p style="width:100%">' + esc(n || o.reason) + '</p>' : '') +
    (a ? '<div class=oaction>' + a + '</div>' : '') + '</div>';
}

function overview() {
  const queue = data.orders.filter(open), hold = data.orders.filter(x => x.status === 'disputed');
  const payments = data.orders.filter(x => x.status === 'delivered' && !x.settled);
  const live = data.products.filter(x => x.active && x.stock > 0 && (SHOW_EXTENDED_OPS || ['new','repick','accessories'].includes(x.category)));
  const catCounts = Object.keys(categories).map(k => [categories[k], data.products.filter(p => p.category === k && p.stock > 0).length]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]);
  const maxC = catCounts[0]?.[1] || 1;
  return '<div class=onums>' +
    metric('orders', 'Active Orders', queue.length) +
    metric(central ? 'catalogue' : 'stock', SHOW_EXTENDED_OPS ? 'Live SKUs (All 17 Cats)' : 'Live SKUs (P1)', live.length) +
    metric('settlements', 'Pending Net Payout', rs(amount(payments, 'payout'))) +
    metric(central ? 'flags' : 'support', central ? 'Disputes' : 'Open Tickets', central ? hold.length : data.tickets.filter(x => !x.resolved).length) +
    '</div><div class=ogrid>' +
    panel('Live Order Queue', queue.slice(0, 6).map(orderCard).join('') || empty('No active orders. Place a demo order in Customer view to see it appear here immediately.'), nav('orders', 'View all →', 'oclean')) +
    '<div class=ocol>' +
    panel('Quick Actions', (central ? ['merchants', 'pricing', 'flags', 'outbox'] : ['repick', 'stock', 'settlements', 'outbox']).map((k, i) => nav(k, icon(links()[k][1]) + ' ' + links()[k][0], i ? '' : 'oblue')).join('')) +
    panel('Category Mix (In Stock)', catCounts.slice(0, 6).map(([name, cnt]) => '<div style="display:grid;gap:3px"><div class=orow><small>' + esc(name) + '</small><small><b>' + cnt + '</b></small></div><div class=obar><i style="width:' + Math.round(cnt / maxC * 100) + '%"></i></div></div>').join('')) +
    panel('Store Status', row(esc(data.merchant.name), tag(data.merchant.approved ? 'Approved' : 'Pending', data.merchant.approved ? '' : 'owait')) + '<p>Vapi 5–25 km · Sandbox Mode</p>' + nav(central ? 'merchants' : 'account', 'Review profile →', 'oclean')) +
    '</div></div>';
}

function orders() {
  const groups = { all: 'All', active: 'Active', placed: 'New', accepted: 'Accepted', packed: 'Packed', picked: 'In Transit', delivered: 'Delivered', closed: 'Closed', disputed: 'Disputed', refunded: 'Refunded' };
  const list = data.orders.filter(o => filter === 'all' || filter === 'id:' + o.id || (filter === 'active' ? open(o) : o.status === filter));
  return '<div class=otrail>' + Object.entries(groups).map(([k, t]) => btn(t, 'filter', k, filter === k ? 'oselected' : '')).join('') + '</div>' +
    panel('', list.map(orderCard).join('') || empty('No matching orders.'));
}

function stock() {
  const opts = Object.entries(categories).map(([k, v]) => '<option value="' + k + '"' + (catSel === k ? ' selected' : '') + '>' + v + '</option>').join('');
  return panel('', '<div class=orow style="gap:10px">' +
    (!central ? nav('repick', '+ Add RePick', 'oblue') : '') +
    '<input aria-label="Search stock" placeholder="Search brand, model, SKU…" id=opSearch style="flex:1;min-width:180px">' +
    '<select id=opCat aria-label="Filter category"><option value="">' + (SHOW_EXTENDED_OPS ? 'All 17 Categories' : 'All P1 Categories') + '</option>' + opts + '</select>' +
    '</div><div id=opList class=ocol></div>');
}
function stockList() {
  const q = (root.querySelector('#opSearch')?.value || '').toLowerCase().trim();
  const c = root.querySelector('#opCat')?.value || '';
  catSel = c;
  const list = data.products
    .filter(p => (SHOW_EXTENDED_OPS || ['new','repick','accessories'].includes(p.category)) && (!c || p.category === c) && (p.name + ' ' + p.brand + ' ' + p.spec + ' ' + p.id + ' ' + p.category).toLowerCase().includes(q))
    .sort((a, b) => Number(b.stock > 0) - Number(a.stock > 0));
  root.querySelector('#opList').innerHTML =
    '<small>' + list.length + ' items shown</small>' +
    list.slice(0, cursor + 16).map(p => line(
      esc(p.name) + ' · ' + (p.price ? rs(p.price) : 'Ref'),
      esc(categories[p.category] || p.category) + ' · ' + esc(p.spec) + ' · <b>' + p.stock + ' in stock</b>',
      '<div class=oaction>' + tag(p.stock < 1 ? 'Out' : p.active ? 'Live' : 'Paused', p.active && p.stock > 0 ? '' : 'owait') +
      (central || p.stock < 1 ? '' : btn(p.active ? 'Pause' : 'Resume', 'stock', p.id) + btn('Edit Price', 'price', p.id, 'oclean')) + '</div>',
      pic(p)
    )).join('') +
    (list.length > cursor + 16 ? btn('Show more (' + (list.length - cursor - 16) + ' remaining)', 'more') : '') +
    (list.length ? '' : empty('No matching items.'));
}

function builder() {
  return note('Use fictional details and demo media only. Keep full IMEI, documents, faces and personal data out of uploads. Small files stay in this browser. Large uploads may clear on reload.') +
    panel('List New RePick Pre-Owned Phone', form('repick', '<div class=otwo>' +
      input('Brand', 'brand') + input('Model', 'name') + input('Storage and colour', 'spec') +
      input('Warranty and issuer', 'warranty') + num('Selling price ₹', 'price', '') + num('Your cost ₹', 'cost', '') +
      num('Battery health %', 'battery', '', 'max=100') +
      '<label>Condition Grade<select name=grade><option>Pristine</option><option>Excellent</option><option selected>Good</option><option>Everyday</option><option>Fair</option></select></label></div>' +
      input('Wear, marks, repairs and parts changed', 'defect') +
      '<div class=otwo><div class=ocol>' + input('Photo · up to 5 MB', 'photo', '', 'file', 'accept="image/jpeg,image/png,image/webp" required') + '<img hidden class=opreview alt="Selected unit" id=opPhoto></div>' +
      '<div class=ocol>' + input('Optional video · up to 10 MB', 'video', '', 'file', 'accept="video/mp4,video/webm"') + '<video hidden id=opVideo controls playsinline></video></div></div>' +
      '<h3>Inspection Checklist</h3>' +
      check('Matched the IMEI and checked ownership and lock status', 'identity') +
      check('Display, cameras, mic, speaker and charging passed', 'hardware') +
      check('Tested network, sensors, buttons and biometrics', 'network') +
      check('Disclosed defects and verified media matches this exact unit', 'condition') +
      '<p>Seller declarations only. Failed checks must stay unpublished.</p>', 'Publish RePick Unit'));
}

function settlements() {
  const list = data.orders;
  return note('Net amount = item value less commission, before tax adjustments. Direct UPI goes directly to the merchant and is reconciled only. All entries are simulated.') +
    panel('Settlement Ledger', list.map(o => {
      const direct = o.method === 'upi', cancel = ['refunded', 'rejected'].includes(o.status);
      const detail = (direct ? 'Direct UPI · ' : esc(o.paymentDetail || o.method) + ' · ') + rs(o.price) + ' less ' + rs(o.commission) + ' comm · ' + esc(o.status) + (o.payoutRef ? ' · ' + esc(o.payoutRef) : '');
      return line('#' + esc(o.id) + ' · ' + (cancel ? 'Reversed' : rs(o.payout) + ' net'), detail,
        cancel ? tag('Refunded', 'ored') : o.settled ? tag(direct ? 'Reconciled' : 'Settled') :
          o.status === 'delivered' ? (central ? btn(direct ? 'Reconcile UPI' : 'Simulate payout', 'settle', o.id, 'oblue') : tag(direct ? 'Awaiting reconciliation' : 'Awaiting provider', 'owait')) :
            tag('On hold', 'owait'));
    }).join('') || empty('No payment records yet.'), btn('Export CSV', 'export', '', 'oclean'));
}

const select = (t, k, v) => '<label>' + t + '<select name="' + k + '">' + Object.entries(v).map(([a, b]) => '<option value="' + a + '">' + b + '</option>').join('') + '</select></label>';

function pricing() {
  const cfg = data.pricing;
  const fees = Object.entries(categories).map(([k, v]) => {
    const c = cfg[k] || cfg.new;
    return '<details ' + (['new', 'repick', 'accessories', 'laptops', 'tv'].includes(k) ? 'open' : '') + '><summary>' + v + ' <small class="muted">(' + c.commission + '% · ₹' + c.delivery + ' del)</small></summary><div class=odata style="margin-top:8px">' +
      Object.entries({ commission: 'Commission %', delivery: 'Delivery ₹', platform: 'Platform ₹', listing: 'Listing ₹', subscription: 'Plan ₹', ads: 'Ads ₹' })
        .map(([j, t]) => num(t, k + '_' + j, c[j] ?? 0, j === 'commission' ? 'max=100' : '')).join('') +
      '</div></details>';
  }).join('');
  return note('Sandbox margin & unit-economics simulator across all 17 categories. New phone commission uses positive seller margin. Existing orders retain quoted rates.', 'warn') +
    '<form class=ogrid data-opform="pricing">' +
    panel('Category & Payment Settings', '<h3>Payment Channel Rates %</h3><div class=odata>' +
      Object.entries(methods).map(([k, t]) => num(t, 'rate_' + k, cfg.rates?.[k] ?? 0, 'max=100')).join('') +
      '</div><h3>Operating Costs Per Order</h3><div class=odata>' +
      ['courier', 'support', 'returns'].map(k => num(k[0].toUpperCase() + k.slice(1) + ' ₹', k, cfg[k] ?? 0)).join('') +
      '</div><h3>Per-Category Rules</h3>' + fees + '<button class=oblue>Save Sandbox Settings</button>') +
    '<div class=ostick>' +
    panel('Unit Economics Calculator',
      select('Category', 'category', categories) +
      select('Payment Method', 'method', methods) +
      num('Selling Price ₹', 'sell', 20000) +
      num('Seller Cost ₹', 'cost', 19000) +
      '<div id=opEstimate class=ocol aria-live=polite></div><small>Before tax & fixed overhead. Edits apply when saved.</small>') +
    '</div></form>';
}

function rates(f) {
  const costs = {};
  for (const k of Object.keys(categories)) {
    costs[k] = {};
    for (const j of ['commission', 'delivery', 'platform', 'listing', 'subscription', 'ads']) {
      costs[k][j] = Number(f.get(k + '_' + j) || 0);
    }
  }
  return {
    ...costs,
    rates: Object.fromEntries(Object.keys(methods).map(k => [k, Number(f.get('rate_' + k) || 0)])),
    courier: Number(f.get('courier') || 0),
    support: Number(f.get('support') || 0),
    returns: Number(f.get('returns') || 0)
  };
}
function estimate() {
  const formEl = root.querySelector('form[data-opform=pricing]');
  if (!formEl) return;
  const f = new FormData(formEl), cfg = rates(f), k = f.get('category'), c = cfg[k];
  const sell = +f.get('sell'), cost = +f.get('cost'), base = Math.round(sell * 100);
  const fee = Math.round((k === 'new' ? Math.max(0, base - Math.round(cost * 100)) : base) * c.commission / 100) / 100;
  const total = (base + Math.round(c.delivery * 100) + Math.round(c.platform * 100)) / 100;
  const gateway = Math.round(Math.round(total * 100) * cfg.rates[f.get('method')] / 100) / 100;
  const opsCost = cfg.courier + cfg.support + cfg.returns;
  const cm = fee + c.delivery + c.platform - gateway - opsCost;
  const cash = v => rs(Math.round(v * 100) / 100);
  const maxB = Math.max(1, fee + c.delivery + c.platform, gateway + opsCost);
  root.querySelector('#opEstimate').innerHTML =
    row('Customer Pays', cash(total)) +
    row('Merchant Receives', cash(sell - fee)) +
    row('Commission', cash(fee)) +
    row('Delivery + Platform', cash(c.delivery + c.platform)) +
    row('Payment Processing Fee', cash(gateway)) +
    row('Service & Ops Costs', cash(opsCost)) +
    '<div style="display:grid;gap:5px;margin:6px 0"><small>Revenue vs Cost</small>' +
    '<div class=obar><i style="background:#047857;width:' + Math.round((fee + c.delivery + c.platform) / maxB * 100) + '%"></i></div>' +
    '<div class=obar><i style="background:#b91c1c;width:' + Math.round((gateway + opsCost) / maxB * 100) + '%"></i></div></div>' +
    '<div class=onote>Contribution Per Order<div class="oreport ' + (cm < 0 ? 'oneg' : 'opos') + '">' + cash(cm) + '</div></div>';
}

function merchants() {
  const m = data.merchant;
  return panel(central ? 'Merchant Review' : 'Business Profile', row(esc(m.name), tag(m.approved ? 'Approved' : 'Awaiting Approval', m.approved ? '' : 'owait')) +
    note('Sandbox store. Existing shop billing remains unchanged. No bank details or raw KYC documents are collected here.') +
    (central ? form('approve', check('Demo identity, store address and payout eligibility reviewed', 'eligibility'), m.approved ? 'Pause This Store' : 'Approve Demo Store') :
      form('onboard', input('Demo Store Name', 'name', m.name, 'text', 'maxlength=80 required') + check('Submitting pauses listings until Central approves.', 'kyc'), 'Send for Approval')));
}

function support() {
  return (central ? '' : panel('Ask for Help', form('ticket', '<label>Related Order<select name=orderId><option value="">General</option>' + data.orders.map(o => '<option value="' + esc(o.id) + '">' + esc(o.id) + '</option>').join('') + '</select></label><label>Issue<textarea name=message required maxlength=600 rows=3 placeholder="Never include OTPs, IMEIs or personal details"></textarea></label>', 'Open Ticket'))) +
    panel('Support Tickets', data.tickets.map(t => line(esc(t.message), esc(t.role) + ' · ' + esc(t.orderId || 'General') + ' · ' + stamp(t.created), t.resolved ? tag('Resolved') : central ? btn('Resolve Ticket', 'resolve', t.id) : tag('Open', 'owait'))).join('') || empty('No tickets yet.')) +
    (central ? note('Resolving a ticket does not refund an order. Process disputed orders in Orders.') : '');
}

function reports() {
  const s = data.orders.filter(x => ['delivered', 'closed'].includes(x.status));
  const r = data.orders.filter(x => ['rejected', 'refunded'].includes(x.status));
  const events = data.audit.filter(a => a.role === 'customer');
  return panel('Completed Orders Summary',
    row('Delivered or Closed', s.length) +
    row('Item GMV', rs(amount(s, 'price'))) +
    row('Commission (Pre-Tax)', rs(amount(s, 'commission'))) +
    row('Processing Cost', rs(amount(s, 'processing'))) +
    row('Order Contribution', rs(amount(s, 'margin'))) +
    row('Rejected or Refunded', r.length) +
    '<p>Historical sandbox pricing excluding fixed overhead. Disputed orders excluded.</p>') +
    panel('Customer Events Funnel', '<p>Recent sample events only.</p>' + [...new Set(events.map(a => a.action))].map(k => row(esc(k), events.filter(a => a.action === k).length)).join(''));
}

function flags() {
  const otps = data.audit.filter(x => x.action === 'otp_mismatch'), rp = data.products.filter(p => p.category === 'repick');
  return note('Only review signals shown. IMEI declaration does not prove ownership. Escalate suspicious items for manual review.', true) +
    panel('Exceptions Queue', data.orders.filter(o => o.status === 'disputed').map(orderCard).join('') +
      (otps.map(e => line('Delivery Code Mismatch', esc(e.detail) + ' · ' + stamp(e.created))).join('') || empty('No recent OTP alerts.'))) +
    panel('RePick Verification Checks', rp.map(p => line(esc(p.name), 'IMEI · ' + esc(p.imei || 'Unknown') + ' · Inspection · ' + esc(p.inspection || 'Unknown'), tag(p.photo ? 'Photo Provided' : 'Missing Photo', p.photo ? '' : 'owait'), pic(p))).join('') || empty('No RePick entries.'));
}

function audit() { return panel('Audit Trail', data.audit.map(a => line(esc(a.action) + ' · ' + esc(a.role), stamp(a.created) + ' · ' + esc(a.detail || ''))).join('') || empty('No changes yet.')); }
function access() {
  return panel('Role Permissions Matrix',
    line('Customer', 'Browse 289 electronics across 17 categories, multi-item cart, sandbox payments, OTP handover, invoice specimen & returns.') +
    line('Merchant (Business)', 'Manage stock across all categories, accept/pack orders, publish RePick inspections, review payouts & WhatsApp drafts.') +
    line('Central Operations', 'Approve retailers, dispatch riders, simulate refunds/settlements, manage pricing/margins, risk flags & audit log.') +
    note('One synthetic identity per role. Production requires verified SSO/MFA and per-merchant scoping.'));
}
function outbox() {
  if (filter.startsWith('id:')) return btn('Back to drafts', 'filter', 'all') + panel('Order Details', data.orders.filter(o => filter === 'id:' + o.id).map(orderCard).join(''));
  return note('Drafts only — zero external WhatsApp messages sent. Confirm opt-in & approved templates before launch.') +
    panel('WhatsApp Outbox Drafts', data.outbox.map(m => line(esc(m.message), stamp(m.created), tag('Draft', 'owait') + (m.orderId ? btn('View order', 'jump', m.orderId) : ''))).join('') || empty('Drafts appear after checkout.'));
}

const pages = { home: overview, stock, catalogue: stock, orders, repick: builder, pricing, merchants, account: merchants, support, outbox, settlements, flags, audit, access, reports };
function render() {
  const old = document.getElementById('opRoot');
  if (!old || root !== old) return;
  const navItems = sections().map(k => nav(k, icon(links()[k][1]) + links()[k][0], page === k ? 'oselected' : '')).join('');
  root.innerHTML = '<div class=owrap><aside class=oside aria-label="Operations menu"><div class=oworld>' +
    (central ? '<strong>Cellio Central</strong>' : '<img alt="Cellio Business" style="width:130px" src="./media/business.png">') +
    '<small>Vapi · ' + (SHOW_EXTENDED_OPS ? '17 Categories' : 'P1 Focus') + ' · Sandbox</small></div>' + navItems + '</aside>' +
    '<div class=omain><div class=ohead><div><div class=oeyebrow>' + esc(central ? 'Central Ops · Vapi' : data.merchant.name) + '</div><h1>' + links()[page][0] + '</h1></div>' +
    btn(icon('rotate', 18) + '<span>Refresh</span>', 'refresh', '', 'osync') + '</div><div hidden id=opError role=alert class="onote ocaution"></div>' +
    (!central && !data.merchant.approved ? note('Store paused. Approval required before listings can be sold.', true) : '') +
    pages[page]() + '</div></div>';
  if (['stock', 'catalogue'].includes(page)) stockList();
  if (page === 'pricing') estimate();
  root.querySelector('.osync').setAttribute('aria-label', 'Refresh');
  const active = root.querySelector('.oselected');
  if (active) { active.setAttribute('aria-current', 'page'); active.parentNode.scrollLeft = Math.max(0, active.offsetLeft - 85); }
}
function error(e) {
  const el = root?.querySelector('#opError');
  if (el) { el.hidden = false; el.textContent = e.message || 'Unable to save. Please retry.'; }
  msg(e.message || 'Unable to save.');
}
async function send(action, payload = {}) {
  if (writing) return;
  writing = true; const version = seq; const pane = root;
  try {
    pane.querySelectorAll('button').forEach(b => b.disabled = true);
    const fresh = await api('/api/action', { ...payload, action });
    if (version !== seq || !pane.isConnected) return;
    data = fresh.products ? fresh : await api('/api/state');
    if (version !== seq || !pane.isConnected) return;
    if (action === 'repick') { msg('RePick published'); go('/merchant/stock'); return; }
    if (action === 'stock' || action === 'price') stockList(); else render();
    msg(({ pricing: 'Demo settings saved', accept: 'Order accepted', pack: 'Marked packed', pickup: 'Customer can now confirm delivery', approve: 'Store status updated', settle: 'Demo ledger updated', refund: 'Refund simulated' })[action] || 'Saved in demo');
  } catch (e) { if (version === seq) error(e); }
  finally { writing = false; pane.querySelectorAll('button').forEach(b => b.disabled = false); }
}
function csv() {
  const cols = ['id', 'status', 'price', 'discount', 'coupon', 'commission', 'payout', 'method', 'paymentDetail', 'payoutInstruction', 'commissionDue', 'settled', 'payoutRef'];
  const file = [cols, ...data.orders.map(o => cols.map(k => o[k] ?? ''))].map(r => r.map(v => '"' + String(v).replace(/^([=+@-])/, "'$1").replaceAll('"', '""') + '"').join(',')).join('\r\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([file], { type: 'text/csv;charset=utf-8' })); a.download = 'Cellio-demo-ledger.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}
function click(e) {
  const target = e.target.closest('button[data-op]'); if (!target || writing) return;
  const { op: k, key: id } = target.dataset;
  const p = data.products.find(v => v.id === id);
  if (k === 'nav') { if (page === id) { filter = 'all'; render(); } else go('/' + role + (id === 'home' ? '' : '/' + id)); return; }
  if (k === 'refresh') { load(role, route); return; }
  if (k === 'jump') { filter = 'id:' + id; render(); return; }
  if (k === 'more') { cursor += 16; stockList(); return; }
  if (k === 'filter') { filter = id; render(); return; }
  if (k === 'export') { csv(); return; }
  if (k === 'stock') { send(k, { id, active: !p.active }); return; }
  if (k === 'price') { const value = prompt('New price in rupees for ' + p.name, p.price); if (value != null && Number(value) > 0) send(k, { id, price: Number(value) }); return; }
  if (k === 'pack') {
    const x = product(data.orders.find(o => o.id === id));
    if (confirm('Confirm exact ' + (x?.name || 'item') + ' matches the order and seal/IMEI was checked before packing?')) send(k, { id, checked: true }); return;
  }
  if (k === 'reject' || k === 'refund') { const reason = prompt('Reason for ' + k + ' and simulated refund'); if (reason?.trim()) send(k, { id, reason: reason.trim() }); return; }
  if (k === 'settle' && !confirm('Complete demo settlement or UPI reconciliation for ' + id + '? No real funds move.')) return;
  send(k, { id });
}
async function read(file, limit) {
  if (!file?.size) return '';
  if (file.size > limit * 1024 * 1024) throw Error('Select a file smaller than ' + limit + ' MB.');
  return await new Promise((resolve, reject) => { const f = new FileReader(); f.onload = () => resolve(f.result); f.onerror = () => reject(Error('File read failed.')); f.readAsDataURL(file); });
}
async function submit(e) {
  e.preventDefault(); if (writing) return;
  const f = e.target, k = f.dataset.opform, fd = new FormData(f), x = Object.fromEntries(fd), version = seq;
  try {
    if (k === 'repick') {
      const button = f.querySelector('button:not([type=button])') || f.lastElementChild;
      button.disabled = true;
      try {
        const [photo, video] = await Promise.all([read(x.photo, 5), read(x.video, 10)]);
        if (version === seq && root.isConnected) await send(k, { ...x, price: +x.price, battery: +x.battery, cost: +x.cost, photo, video, imei: 'Checked', inspection: 'Passed' });
      } finally { button.disabled = false; }
    } else if (k === 'pricing') send(k, { pricing: rates(fd) });
    else if (k === 'approve') send(k, { approved: !data.merchant.approved });
    else send(k, x);
  } catch (err) { error(err); }
}
function preview(e) {
  const input = e.target;
  if (input.id === 'opCat') { cursor = 0; stockList(); return; }
  if (input.type !== 'file') return;
  const el = root.querySelector(input.name === 'photo' ? '#opPhoto' : '#opVideo');
  if (el.src) URL.revokeObjectURL(el.src);
  el.hidden = !input.files[0]; if (!el.hidden) el.src = URL.createObjectURL(input.files[0]);
}
async function load(nextRole, nextRoute) {
  const version = ++seq;
  central = nextRole === 'central'; role = nextRole; route = nextRoute;
  page = String(route).split('/').filter(Boolean)[1] || 'home';
  if (!sections().includes(page)) page = 'home';
  cursor = 0; filter = 'all';
  document.getElementById('app').innerHTML = '<div id="opRoot" class=op><div class=opanel role=status>Loading ' + links()[page][0] + '…</div></div>';
  root = document.getElementById('opRoot');
  root.onclick = click; root.onsubmit = submit; root.onchange = preview;
  root.oninput = e => { if (e.target.id === 'opSearch') { cursor = 0; stockList(); } else if (page === 'pricing') estimate(); };
  try {
    const state = await api('/api/state');
    if (version !== seq || !root.isConnected) return;
    data = state; render();
  } catch (e) { if (version === seq && root.isConnected) root.innerHTML = panel('Could not load', esc(e.message) + btn('Try again', 'refresh')); }
}
return load;
})();
window.ops = ops;
