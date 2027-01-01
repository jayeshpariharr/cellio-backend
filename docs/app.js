/* Cellio · Vapi Electronics Marketplace · Customer Storefront v2 */
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const app = $('#app'), pop = $('#pop');
const esc = x => String(x ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
const rs = x => '₹' + Math.round(Number(x || 0)).toLocaleString('en-IN');
const rsDec = x => '₹' + Number(x || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });

let token = '', role = '', lang = localStorage.lang || 'en', route = '', data = null, seq = 0, toastTimer, busy = false;
const L = (e, h, g) => ({ hi: h, gu: g }[lang] || e);
const link = (p, t, cls = '') => `<a class="${cls}" href="#${esc(p)}">${t}</a>`;
const go = p => { if (location.hash === '#' + p) render(); else location.hash = p; };
function msg(t) { $('#toast').textContent = t; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('#toast').textContent = ''; }, 4200); }
function copyText(t, label = 'Copied') { navigator.clipboard?.writeText(t).catch(() => {}); msg(label + ': ' + t); }

async function api(path, body) {
  const r = await fetch(path, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined
  });
  const o = await r.json();
  if (!r.ok) { if (r.status === 401) token = ''; throw Error(o.error || 'Please refresh and retry.'); }
  return o;
}
function dialog(html, wide = false) {
  pop.className = wide ? 'wide' : '';
  pop.innerHTML = `<button class="close" aria-label="Close" onclick="pop.close()">${icon('x', 18)}</button>${html}`;
  if (!pop.open) pop.showModal();
}
pop.onclose = () => { clearInterval(qrTimer); pop.replaceChildren(); };

/* ===== FEATURE FLAG: Set true anytime to restore all 17 saved electronics categories ===== */
const SHOW_EXTENDED_ELECTRONICS = false;
const P1_CAT_IDS = ['new', 'repick', 'accessories'];
const isVisibleProd = p => SHOW_EXTENDED_ELECTRONICS ? true : (P1_CAT_IDS.includes(p.category) || p.type === 'Feature phone');

/* ===== COMPLETE MARKET ELECTRONICS CATEGORIES (ALL SAVED FOR P2) ===== */
const ALL_CATS = [
  { id: 'new', name: 'Smartphones', hi: 'स्मार्टफ़ोन', gu: 'સ્માર્ટફોન', ico: 'smartphone', img: './media/p82.jpg', tag: '2–4 hr', desc: '5G flagships, mid-range & budget phones' },
  { id: 'repick', name: 'RePick Used', hi: 'RePick पुराने फ़ोन', gu: 'RePick જૂના ફોન', ico: 'rotate', img: './media/r0_main.jpg', tag: 'VIDEO', cls: 'rp', desc: 'Inspected pre-owned phones with clips' },
  { id: 'laptops', name: 'Laptops & PCs', hi: 'लैपटॉप व पीसी', gu: 'લેપટોપ અને પીસી', ico: 'laptop', img: './media/cat_laptop.jpg', tag: 'Today', desc: 'MacBooks, gaming, monitors, printers & Wi-Fi' },
  { id: 'tablets', name: 'Tablets & E-Readers', hi: 'टैबलेट', gu: 'ટેબ્લેટ', ico: 'tablet', img: './media/cat_tablet.jpg', tag: 'Today', desc: 'iPads, Android tabs, styluses & Kindle' },
  { id: 'audio', name: 'Audio & Speakers', hi: 'ऑडियो', gu: 'ઓડિયો', ico: 'headphones', img: './media/cat_headphones.jpg', tag: '2–4 hr', desc: 'TWS earbuds, ANC headphones & soundbars' },
  { id: 'wearables', name: 'Smartwatches', hi: 'स्मार्टवॉच', gu: 'સ્માર્ટવોચ', ico: 'watch', img: './media/cat_smartwatch.jpg', tag: '2–4 hr', desc: 'Watches, fitness trackers & smart rings' },
  { id: 'tv', name: 'Smart TVs', hi: 'स्मार्ट टीवी', gu: 'સ્માર્ટ ટીવી', ico: 'tv', img: './media/cat_tv.jpg', tag: 'INSTALL', cls: 'inst', desc: 'OLED, QLED, Mini-LED TVs & projectors' },
  { id: 'cooling', name: 'ACs & Cooling', hi: 'एसी व कूलर', gu: 'એસી અને કૂલર', ico: 'wind', img: './media/cat_ac.jpg', tag: 'INSTALL', cls: 'inst', desc: 'Inverter split ACs, coolers & BLDC fans' },
  { id: 'refrigerators', name: 'Refrigerators', hi: 'फ़्रिज', gu: 'રેફ્રિજરેટર', ico: 'snowflake', img: './media/cat_fridge.svg', tag: 'INSTALL', cls: 'inst', desc: 'Single, double-door & side-by-side fridges' },
  { id: 'washing', name: 'Washing & Laundry', hi: 'वॉशिंग मशीन', gu: 'વોશિંગ મશીન', ico: 'droplet', img: './media/cat_washer.jpg', tag: 'INSTALL', cls: 'inst', desc: 'Front/top-load washers & dishwashers' },
  { id: 'kitchen', name: 'Kitchen Tech', hi: 'किचन उपकरण', gu: 'કિચન ટેક', ico: 'flame', img: './media/cat_kitchen.jpg', tag: 'Today', desc: 'Air fryers, microwaves, RO, chimneys' },
  { id: 'appliances', name: 'Home Appliances', hi: 'होम अप्लायंस', gu: 'હોમ એપ્લાયન્સ', ico: 'sparkles', img: './media/cat_appliance.jpg', tag: 'Today', desc: 'Vacuums, air purifiers, geysers & irons' },
  { id: 'cameras', name: 'Cameras & Drones', hi: 'कैमरा व ड्रोन', gu: 'કેમેરા અને ડ્રોન', ico: 'camera', img: './media/cat_camera.svg', tag: 'Today', desc: 'Mirrorless, action cams, drones & gimbals' },
  { id: 'gaming', name: 'Gaming & Consoles', hi: 'गेमिंग', gu: 'ગેમિંગ', ico: 'gamepad', img: './media/cat_gaming.svg', tag: 'Today', desc: 'PS5, Xbox, Switch, handhelds & wheels' },
  { id: 'personal_care', name: 'Personal Care', hi: 'पर्सनल केयर', gu: 'પર્સનલ કેર', ico: 'scissors', img: './media/cat_personal_care.svg', tag: '2–4 hr', desc: 'Airwrap, trimmers, shavers & BP monitors' },
  { id: 'smart_home', name: 'Smart Home & Auto', hi: 'स्मार्ट होम', gu: 'સ્માર્ટ હોમ', ico: 'wifi', img: './media/cat_smart_home.svg', tag: 'Today', desc: 'CCTV, locks, inverters, dashcams & tags' },
  { id: 'accessories', name: 'Accessories', hi: 'एक्सेसरीज़', gu: 'એક્સેસરીઝ', ico: 'zap', img: './media/cat_charger.svg', tag: '2–4 hr', desc: 'GaN chargers, cables, power banks & cases' },
  { id: 'reference', name: 'Feature Phones', hi: 'कीपैड फ़ोन', gu: 'કીપેડ ફોન', ico: 'phone', img: './media/p66.jpg', tag: 'REF', desc: '33 keypad & 4G VoLTE reference models' },
];
const CATS = SHOW_EXTENDED_ELECTRONICS ? ALL_CATS : ALL_CATS.filter(c => ['new', 'repick', 'accessories', 'reference'].includes(c.id));
const catBy = id => ALL_CATS.find(c => c.id === id) || ALL_CATS[0];
const catLabel = id => { const c = catBy(id); return L(c.name, c.hi, c.gu); };

/* ===== LOCAL PERSISTED STATE ===== */
const DEFAULT_ADDRS = [
  { id: 'ad1', label: 'Home', name: 'Jayesh Patel (Demo)', mobile: '98250 00101', line1: '204, Royal Residency, Near D-Mart', area: 'Dungra, Vapi', pin: '396195' },
  { id: 'ad2', label: 'Office', name: 'Jayesh Patel (Demo)', mobile: '98250 00101', line1: 'Unit 14, Phase 3 Tech Park', area: 'GIDC, Vapi', pin: '396195' },
  { id: 'ad3', label: 'Family', name: 'Meera Patel (Demo)', mobile: '98250 00202', line1: 'B-12, Green Park Society', area: 'Chala, Vapi', pin: '396191' },
];
const VAPI_PINS = {
  '396191': { zone: 'Chala, Vapi', ok: true, eta: '2–4 hrs bike delivery' },
  '396193': { zone: 'Vapi Town', ok: true, eta: '2–4 hrs bike delivery' },
  '396195': { zone: 'Dungra / GIDC, Vapi', ok: true, eta: '2–4 hrs bike delivery' },
  '396215': { zone: 'Sarigam (Opt-in 18 km)', ok: true, eta: 'Same-day by 8 PM' },
  '396190': { zone: 'Pardi (12 km)', ok: true, eta: 'Same-day by 7 PM' },
  '396145': { zone: 'Udvada (14 km)', ok: true, eta: 'Tomorrow morning' },
  '396230': { zone: 'Silvassa Border (22 km)', ok: true, eta: 'Next-day slot' },
};

let saved = JSON.parse(localStorage.getItem('cellio.saved') || '[]');
let recent = JSON.parse(localStorage.getItem('cellio.recent') || '[]');
let cartItems = JSON.parse(localStorage.getItem('cellio.cartItems') || '[]');
let addresses = JSON.parse(localStorage.getItem('cellio.addrs') || 'null') || DEFAULT_ADDRS;
let selAddrId = localStorage.getItem('cellio.selAddr') || addresses[0].id;
let pinCode = localStorage.getItem('cellio.pin') || '396195';
let appliedCoupon = localStorage.getItem('cellio.coupon') || '';
let checkoutStep = 'address'; // 'address' | 'payment'
let slot = 'Express · Today in 2–4 hrs';
let payMethod = 'upi'; // upi | hosted | split | emi | cod
let paySub = 'upi-app'; // upi-app | upi-id | upi-qr | card | netbank | wallet
let upiApp = 'Google Pay', upiId = '', upiVerified = false;
let cardNum = '', cardName = '', cardExp = '', cardCvv = '', cardFlip = false;
let bankSel = 'HDFC Bank', walletSel = 'Amazon Pay', emiTenure = 6;
let simFailOnce = false, simFailedAlready = false;
let gstWanted = false, gstCompany = '', gstNumber = '';
let pendingKey = '';
let qrTimer = null, qrSecs = 599;

// Filter state
let q = '', brandFilter = [], catFilter = '', maxPrice = 0, condFilter = 'all', onlyStock = false, sortBy = '', limit = 16;
let pdpTab = 'specs', selVarIdx = 0, selColor = '', pdpImgIdx = 0, ackMap = {}, pdpAddons = [], onlyVideo = false;

const persistCart = () => localStorage.setItem('cellio.cartItems', JSON.stringify(cartItems));
const pBy = id => data?.products?.find(p => p.id === id);
const isRep = p => p?.category === 'repick';
const isFeat = p => p?.type === 'Feature phone';
const canBuy = p => !!(p && p.active && p.stock > 0 && p.price > 0 && !isFeat(p));
const selAddr = () => addresses.find(a => a.id === selAddrId) || addresses[0];
const zoneArea = () => selAddr()?.area || 'Dungra, Vapi';
const cartCount = () => cartItems.reduce((s, i) => s + (i.qty || 1), 0);
const cartSubtotal = () => cartItems.reduce((s, i) => s + (i.price || 0) * (i.qty || 1), 0);

function etaShort(p) {
  if (!canBuy(p)) return 'Reference only';
  if (p.deliveryType === 'scheduled_install') return 'Scheduled + Install';
  const h = Number(new Date().toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hourCycle: 'h23' }));
  if (p.deliveryType === 'express') return h >= 20 ? 'Tomorrow 9 AM' : h < 7 ? 'This morning' : 'Today · 2–4 hrs';
  return h >= 20 ? 'Tomorrow morning' : 'Delivery today';
}
function discountPct(p, price = p?.price, mrp = p?.mrp) {
  if (!price || !mrp || mrp <= price) return 0;
  return Math.round(((mrp - price) / mrp) * 100);
}
function logoHtml(b) {
  if (marks[b]) return `<span class="mark" data-b="${esc(b)}">${marks[b]}</span>`;
  const st = (typeof BRAND_STYLE !== 'undefined' && BRAND_STYLE[b]) || 'color:#0b1f3a;font-weight:800';
  return `<span class="mark" data-b="${esc(b)}" style="${st}">${esc(b)}</span>`;
}
function prodImg(p, lazy = true) {
  const src = p.photo || './media/cat_smartphone.svg';
  return `<img alt="${esc(p.name)}" ${lazy ? 'loading="lazy"' : ''} src="${esc(src)}">`;
}

function toggleSave(id, rerender = true) {
  saved = saved.includes(id) ? saved.filter(x => x !== id) : [...saved, id];
  localStorage.setItem('cellio.saved', JSON.stringify(saved));
  msg(saved.includes(id) ? 'Saved to wishlist' : 'Removed from wishlist');
  if (rerender) draw();
}
function pushRecent(id) {
  recent = [id, ...recent.filter(x => x !== id)].slice(0, 10);
  localStorage.setItem('cellio.recent', JSON.stringify(recent));
}

function addToCart(id, buyNow = false, opts = {}) {
  const p = pBy(id);
  if (!canBuy(p)) return msg('This item is currently unavailable for delivery.');
  if (isRep(p) && !ackMap[id] && !opts.ack) {
    msg('Please tick the RePick condition acknowledgement first.');
    return;
  }
  const v = opts.variantId && p.variants ? p.variants.find(vv => vv.id === opts.variantId) : (p.variants?.[0] || null);
  const price = v ? v.price : p.price;
  const variantId = v ? v.id : '';
  const variantLabel = v ? v.label : '';
  const color = opts.color || p.colorOptions?.[0]?.name || '';
  const existing = cartItems.find(i => i.productId === id && (i.variantId || '') === variantId && (i.color || '') === color);
  if (existing) {
    if (isRep(p)) { msg('Unique RePick unit is already in your cart.'); }
    else if (existing.qty < Math.min(p.stock, 10)) existing.qty++;
    else msg('Maximum available stock reached for this item.');
  } else {
    cartItems.push({
      productId: id, qty: 1, variantId, variantLabel, color,
      price, mrp: v?.mrp || p.mrp || price, name: p.name, brand: p.brand,
      category: p.category, photo: p.photo || './media/cat_smartphone.svg',
      deliveryType: p.deliveryType || 'same_day', ack: isRep(p) ? true : false
    });
  }
  // Add any selected optional add-ons
  for (const aid of (opts.addons || [])) {
    const ap = pBy(aid);
    if (ap && canBuy(ap) && !cartItems.some(i => i.productId === aid)) {
      cartItems.push({
        productId: aid, qty: 1, variantId: '', variantLabel: '', color: '',
        price: ap.price, mrp: ap.mrp || ap.price, name: ap.name, brand: ap.brand,
        category: ap.category, photo: ap.photo || './media/cat_charger.svg',
        deliveryType: 'express', ack: false
      });
    }
  }
  pendingKey = '';
  persistCart();
  if (buyNow) { checkoutStep = 'address'; go('/checkout'); }
  else { msg('Added to cart · ' + p.name); draw(); }
}

function updateQty(idx, delta) {
  const it = cartItems[idx];
  if (!it) return;
  const p = pBy(it.productId);
  if (delta > 0 && isRep(p)) return msg('Only 1 unique RePick unit exists.');
  it.qty += delta;
  if (it.qty <= 0) cartItems.splice(idx, 1);
  else if (p && it.qty > p.stock) { it.qty = p.stock; msg('Max local stock: ' + p.stock); }
  pendingKey = '';
  persistCart();
  draw();
}
function removeCartIdx(idx) { cartItems.splice(idx, 1); pendingKey = ''; persistCart(); draw(); }

function quoteTotals(items = cartItems, method = payMethod, coupon = appliedCoupon) {
  if (!data) return { subtotal: 0, mrpTotal: 0, savings: 0, discount: 0, coupon: '', delivery: 0, platform: 0, total: 0, gstIncluded: 0, freeShipLeft: 4999, hasInstall: false };
  let subtotal = 0, mrpTotal = 0, maxDelivery = 0, maxPlatform = 0, hasInstall = false;
  for (const it of items) {
    const p = pBy(it.productId) || it;
    const band = data.pricing[p.category] || data.pricing.new || { delivery: 99, platform: 0 };
    subtotal += (it.price || 0) * (it.qty || 1);
    mrpTotal += (it.mrp || it.price || 0) * (it.qty || 1);
    maxDelivery = Math.max(maxDelivery, band.delivery || 0);
    maxPlatform = Math.max(maxPlatform, band.platform || 0);
    if (p.deliveryType === 'scheduled_install') hasInstall = true;
  }
  const cMap = data.coupons || { FIRST50: { amount: 50, min: 500 }, VAPI100: { amount: 100, min: 2000 }, CELLIO200: { amount: 200, min: 10000 }, FESTIVE500: { amount: 500, min: 35000 } };
  let discount = 0, activeCoupon = '';
  if (coupon && cMap[coupon.toUpperCase()]) {
    const c = cMap[coupon.toUpperCase()];
    if (subtotal >= c.min) { discount = c.amount; activeCoupon = coupon.toUpperCase(); }
  }
  const delivery = (subtotal >= 4999 && maxDelivery <= 99) ? 0 : maxDelivery;
  const total = Math.max(0, subtotal - discount + delivery + maxPlatform);
  const gstIncluded = Math.round(total - (total / 1.18));
  return { subtotal, mrpTotal, savings: Math.max(0, mrpTotal - subtotal), discount, coupon: activeCoupon, delivery, platform: maxPlatform, total, gstIncluded, freeShipLeft: Math.max(0, 4999 - subtotal), hasInstall };
}

/* ===== HEADER, NAV, SEARCH, FOOTER ===== */
function renderHeader() {
  const cnt = cartCount();
  const sum = cartSubtotal();
  const navLinks = SHOW_EXTENDED_ELECTRONICS ? [
    ['/home', 'home', L('Home', 'होम', 'હોમ')],
    ['/electronics', 'grid', L('All Electronics', 'सभी इलेक्ट्रॉनिक्स', 'બધા ઇલેક્ટ્રોનિક્સ')],
    ['/new', 'smartphone', L('New Phones', 'नए फ़ोन', 'નવા ફોન')],
    ['/repick', 'rotate', 'RePick'],
    ['/category/laptops', 'laptop', 'Laptops'],
    ['/category/tv', 'tv', 'Smart TVs'],
    ['/category/audio', 'headphones', 'Audio'],
    ['/category/cooling', 'wind', 'ACs'],
    ['/category/refrigerators', 'snowflake', 'Fridges'],
    ['/category/washing', 'droplet', 'Washers'],
    ['/category/kitchen', 'flame', 'Kitchen'],
    ['/category/cameras', 'camera', 'Cameras'],
    ['/category/gaming', 'gamepad', 'Gaming'],
    ['/accessories', 'zap', L('Accessories', 'एक्सेसरीज़', 'એક્સેસરીઝ')],
  ] : [
    ['/home', 'home', L('Home', 'होम', 'હોમ')],
    ['/new', 'smartphone', L('New Phones', 'नए फ़ोन', 'નવા ફોન')],
    ['/repick', 'rotate', 'RePick'],
    ['/accessories', 'zap', L('Accessories', 'एक्सेसरीज़', 'એક્સેસરીઝ')],
  ];
  return `<header>
    <div class="wrap hrow">
      ${link('/home', '<img src="./media/logo.png" alt="Cellio">', 'logo-link')}
      <button type="button" class="loc-btn" onclick="openPinModal()" aria-label="Change delivery location">
        ${icon('pin', 18, 'blue')}
        <span class="loc-txt"><small>Deliver to · ${esc(pinCode)}</small><span class="loc-val">${esc(zoneArea())}</span></span>
        ${icon('chevronDown', 14)}
      </button>
      <div class="search-box">
        <form class="find" onsubmit="event.preventDefault();runSearch(this.s.value)">
          ${icon('search', 18, 'muted')}
          <input id="globalSearch" name="s" autocomplete="off" aria-label="Search electronics" placeholder="${L('Search iPhone, MacBook, AC, TV, earbuds, brands…', 'फ़ोन, लैपटॉप, टीवी, एसी या ब्रांड खोजें…', 'ફોન, લેપટોપ, ટીવી, એસી કે બ્રાન્ડ શોધો…')}" value="${esc(q)}" oninput="liveSuggest(this.value)" onfocus="liveSuggest(this.value)">
          <button class="go-search" type="submit">Search</button>
        </form>
        <div id="searchPop" class="search-pop" hidden></div>
      </div>
      <div class="tools">
        ${link('/saved', icon('heart', 20) + (saved.length ? `<span class="badge">${saved.length}</span>` : '') + '<span class="tlabel">Saved</span>', 'tool')}
        ${link('/cart', icon('cart', 20) + (cnt ? `<span class="badge">${cnt}</span>` : '') + `<span class="tlabel">Cart</span>` + (cnt ? `<span class="cart-sum">${rs(sum)}</span>` : ''), 'tool cart-tool')}
        ${link('/account', icon('account', 20) + '<span class="tlabel">Account</span>', 'tool account-tool')}
      </div>
    </div>
    <nav class="wrap top-nav" aria-label="Product categories">
      ${navLinks.map(([p, i, t]) => link(p, icon(i, 15) + t, (route === p ? 'on ' : '') + (p === '/repick' ? 'nav-repick' : ''))).join('')}
    </nav>
  </header>`;
}

function renderMobileNav() {
  const items = SHOW_EXTENDED_ELECTRONICS ? [
    ['/home', 'home', 'Home'],
    ['/electronics', 'grid', 'All'],
    ['/new', 'smartphone', 'Phones'],
    ['/repick', 'rotate', 'RePick'],
    ['/account', 'account', 'Account'],
  ] : [
    ['/home', 'home', 'Home'],
    ['/new', 'smartphone', 'Phones'],
    ['/repick', 'rotate', 'RePick'],
    ['/accessories', 'zap', 'Accessories'],
    ['/account', 'account', 'Account'],
  ];
  return `<nav class="mobile-nav" aria-label="Mobile navigation">
    ${items.map(([p, i, t]) => link(p, icon(i, 20) + `<span>${t}</span>`, route === p ? 'on' : '')).join('')}
  </nav>`;
}

function runSearch(val) {
  q = String(val || '').trim();
  const sp = $('#searchPop'); if (sp) sp.hidden = true;
  catFilter = ''; brandFilter = []; maxPrice = 0; condFilter = 'all'; onlyStock = false; limit = 16;
  go('/search');
}

function liveSuggest(val) {
  const sp = $('#searchPop');
  if (!sp) return;
  const term = String(val || '').trim().toLowerCase();
  if (!term) {
    sp.hidden = true;
    return;
  }
  const catMatches = CATS.filter(c => (c.name + ' ' + c.desc).toLowerCase().includes(term)).slice(0, 4);
  const words = term.split(/\s+/);
  const prodMatches = data.products.filter(p => isVisibleProd(p) && words.every(w => (p.name + ' ' + p.brand + ' ' + p.spec + ' ' + p.type + ' ' + p.category).toLowerCase().includes(w))).slice(0, 6);
  if (!catMatches.length && !prodMatches.length) {
    sp.innerHTML = `<div class="sp-head">No direct matches</div><div style="padding:10px;font-size:13px" class="muted">Try searching “iPhone”, “Laptop”, “OLED TV”, “AC”, “AirPods”, or “PS5”.</div>`;
    sp.hidden = false;
    return;
  }
  sp.innerHTML =
    (catMatches.length ? `<div class="sp-head">Categories</div><div class="sp-cats">${catMatches.map(c => `<a class="sp-chip" href="#${c.id === 'new' ? '/new' : c.id === 'repick' ? '/repick' : c.id === 'accessories' ? '/accessories' : c.id === 'reference' ? '/reference' : '/category/' + c.id}">${icon(c.ico, 13)} ${esc(c.name)}</a>`).join('')}</div>` : '') +
    (prodMatches.length ? `<div class="sp-head">Products (${prodMatches.length})</div>` + prodMatches.map(p => `<a class="sp-item" href="#/product/${esc(p.id)}"><img class="sp-img" src="${esc(p.photo || './media/cat_smartphone.svg')}" alt=""><div class="sp-meta"><b>${esc(p.name)}</b><small>${esc(p.brand)} · ${esc(catLabel(p.category))}</small></div><span class="sp-price">${p.price ? rs(p.price) : 'Ref'}</span></a>`).join('') : '') +
    `<div style="padding:6px 10px 4px;border-top:1px solid var(--line);margin-top:4px"><button type="button" class="btn-soft btn-sm btn-block" onclick="runSearch($('#globalSearch').value)">View all results for “${esc(val)}” →</button></div>`;
  sp.hidden = false;
}
document.addEventListener('click', e => {
  const sp = $('#searchPop');
  if (sp && !e.target.closest('.search-box')) sp.hidden = true;
});

function renderFooter() {
  return `<footer class="site-footer">
    <div class="wrap">
      <div class="footer-grid">
        <div>
          <img src="./media/logo.png" alt="Cellio" style="height:28px;filter:brightness(0) invert(1);margin-bottom:12px">
          <p style="font-size:13px;line-height:1.55;max-width:300px;margin:0 0 12px">Vapi’s hyperlocal electronics marketplace connecting buyers with verified neighbourhood shops — transparent pricing, open-box OTP handover, and RePick inspection videos.</p>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <span class="pill pill-dark" style="border:1px solid rgba(255,255,255,.2)">Vapi 5–25 km Pilot</span>
            <span class="pill pill-dark" style="border:1px solid rgba(255,255,255,.2)">7 AM – 8 PM Same-Day</span>
          </div>
        </div>
        <div>
          <h4>Shop Cellio Vapi</h4>
          <ul>
            ${SHOW_EXTENDED_ELECTRONICS
              ? [['/new','Smartphones'],['/repick','RePick Pre-Owned'],['/category/laptops','Laptops, Monitors & PCs'],['/category/tv','OLED & QLED Smart TVs'],['/category/cooling','ACs, Coolers & Fans'],['/category/refrigerators','Refrigerators'],['/category/washing','Washing Machines']].map(([p,t])=>`<li>${link(p,t)}</li>`).join('')
              : [['/new','New Smartphones'],['/repick','RePick Pre-Owned'],['/accessories','Accessories & Chargers'],['/reference','Feature Phone Archive'],['/saved','Saved Wishlist']].map(([p,t])=>`<li>${link(p,t)}</li>`).join('')}
          </ul>
        </div>
        <div>
          <h4>${SHOW_EXTENDED_ELECTRONICS ? 'More Categories' : 'Coming in Phase 2 (Saved)'}</h4>
          <ul>
            ${SHOW_EXTENDED_ELECTRONICS
              ? [['/category/audio','Earbuds, Headphones & Audio'],['/category/wearables','Smartwatches & Rings'],['/category/kitchen','Kitchen Electronics'],['/category/appliances','Vacuums & Purifiers'],['/category/cameras','Cameras & Drones'],['/category/gaming','PS5, Xbox & Gaming'],['/category/smart_home','CCTV, Inverters & Auto'],['/accessories','Chargers & Accessories']].map(([p,t])=>`<li>${link(p,t)}</li>`).join('')
              : ['Laptops & PCs','Tablets & E-Readers','Smart TVs & Audio','ACs, Fridges & Washers','Kitchen & Home Appliances','Cameras, Gaming & Smart Home'].map(t=>`<li class="muted" style="opacity:.75">${t}</li>`).join('')}
          </ul>
        </div>
        <div>
          <h4>Cellio Pilot & Support</h4>
          <ul>
            <li>${link('/account','My Account & Addresses')}</li>
            <li>${link('/orders','Order History')}</li>
            <li>${link('/merchant','Cellio Business (Retailers)')}</li>
            <li>${link('/central','Central Operations')}</li>
            <li>${link('/about','About Cellio Vapi')}</li>
            <li>${link('/partner','Partner Your Shop')}</li>
            <li>${link('/policies','Draft Policies & Privacy')}</li>
            <li>${link('/contact','Help & Support')}</li><li><a href="./api-docs.html">Backend API Docs ↗</a></li>
          </ul>
        </div>
      </div>
      <div class="footer-bottom">
        <span>© 2027 Cellio Vapi Pilot · Interactive Prototype (Sandbox only — no live charges, orders, or outbound messages).</span>
        <span>Demo Payments: UPI · Cards · Net Banking · EMI Preview · Pay on Delivery</span>
      </div>
    </div>
  </footer>`;
}

/* ===== PRODUCT CARD ===== */
function prodCard(p) {
  const off = discountPct(p);
  const savedOn = saved.includes(p.id);
  const buyable = canBuy(p);
  const isInst = p.deliveryType === 'scheduled_install';
  const rp = isRep(p);
  const pCount = (p.galleryPhotos?.length || (p.photo ? 1 : 0));
  const badges = [];
  if (rp) badges.push(`<span class="pill pill-orange">${esc(p.grade || 'Inspected')} · ${p.batteryNum || 85}%</span>`);
  else if (isInst) badges.push(`<span class="pill pill-amber">${icon('wrench', 10)} + INSTALL</span>`);
  else if (off >= 15) badges.push(`<span class="pill pill-green">${off}% OFF</span>`);
  return `<article class="pcard ${rp ? 'is-repick' : ''} ${rp && p.isRepresentativePhoto ? 'rep-ref' : ''}">
    <div class="photo">
      <div class="p-badges">${badges.join('')}</div>
      <button type="button" class="save ${savedOn ? 'active' : ''}" aria-label="${savedOn ? 'Remove from saved' : 'Save'} ${esc(p.name)}" onclick="toggleSave('${esc(p.id)}')">${icon(savedOn ? 'heartFill' : 'heart', 17)}</button>
      ${link('/product/' + p.id, `<img src="${esc(p.photo || './media/cat_smartphone.svg')}" alt="${esc(p.name)}">`, 'pimg')}
      ${p.video ? `<button type="button" class="clip" onclick="openClip('${esc(p.id)}')">${icon('play', 12)} Watch clip</button>` : ''}
      ${rp && pCount > 1 ? `<span class="rp-count">${pCount} photos</span>` : p.isRepresentativePhoto && !p.video ? `<span class="rep-dot" title="Representative image">${rp ? 'Model ref' : 'Sample img'}</span>` : ''}
    </div>
    <div class="info">
      <div class="p-brand">
        <span>${esc(p.brand)}</span>
        ${p.rating ? `<span class="p-rate" title="Illustrative sample rating">${icon('starFill', 10)} ${esc(p.rating)}</span>` : ''}
      </div>
      ${link('/product/' + p.id, `<b class="p-title">${esc(p.name)}</b>`)}
      <div class="p-spec">${esc(isRep(p) ? `Battery ${p.batteryNum || 85}% · ${p.spec.split('•')[0]}` : p.spec)}</div>
      <div class="p-price-row">
        <span class="p-price">${p.price ? rs(p.price) : 'Price pending'}</span>
        ${p.mrp > p.price && p.price > 0 ? `<span class="p-mrp">${rs(p.mrp)}</span>` : ''}
        ${off >= 5 && p.price > 0 ? `<span class="p-off">${off}% off</span>` : ''}
      </div>
      <div class="p-foot">
        <span class="p-eta ${isInst ? 'inst' : buyable ? '' : 'ref'}">${icon(isInst ? 'wrench' : buyable ? 'truck' : 'info', 13)} ${etaShort(p)}</span>
        ${buyable && !isRep(p) ? `<button type="button" class="quick-add" onclick="addToCart('${esc(p.id)}',false)">+ Add</button>` : link('/product/' + p.id, '<span class="blue small" style="font-weight:750">View →</span>')}
      </div>
    </div>
  </article>`;
}

/* ===== BRAND RAIL ===== */
const P1_BRANDS = ['Apple', 'Samsung', 'OnePlus', 'Nothing', 'Motorola', 'Google', 'Xiaomi / Redmi', 'OPPO', 'Vivo', 'Realme', 'iQOO', 'POCO', 'Infinix', 'Nokia', 'HMD', 'Lava', 'TECNO', 'itel', 'Jio', 'Anker', 'Spigen'];
const ALL_BRANDS = ['Apple', 'Samsung', 'OnePlus', 'Nothing', 'Motorola', 'Google', 'Xiaomi / Redmi', 'OPPO', 'Vivo', 'Realme', 'iQOO', 'POCO', 'LG', 'Sony', 'Dell', 'HP', 'Lenovo', 'ASUS', 'Acer', 'JBL', 'Bose', 'boAt', 'Marshall', 'Dyson', 'Daikin', 'Voltas', 'Whirlpool', 'Bosch', 'IFB', 'Canon', 'Nikon', 'GoPro', 'DJI', 'PlayStation', 'Nintendo', 'Philips', 'TCL', 'TP-Link', 'Nokia', 'HMD', 'Lava', 'TECNO', 'Infinix', 'Jio'];
const TOP_BRANDS = SHOW_EXTENDED_ELECTRONICS ? ALL_BRANDS : P1_BRANDS;
function brandRail(onClickJs = 'pickBrand') {
  return `<div class="railbox">
    <div class="rail">
      <button type="button" class="${!brandFilter.length ? 'sel' : ''}" onclick="${onClickJs}('')">All Brands</button>
      ${TOP_BRANDS.map(b => `<button type="button" title="${esc(b)}" aria-label="${esc(b)}" class="${brandFilter.includes(b) ? 'sel' : ''}" onclick="${onClickJs}('${esc(b)}')">${logoHtml(b)}</button>`).join('')}
    </div>
    <button type="button" class="nextBrands" aria-label="Scroll brands" onclick="const r=this.previousElementSibling;r.scrollTo({left:r.scrollLeft+r.clientWidth>=r.scrollWidth-5?0:r.scrollLeft+r.clientWidth*.75,behavior:'smooth'})">${icon('chevronRight', 18)}</button>
  </div>`;
}
function pickBrand(b) {
  brandFilter = b ? [b] : [];
  limit = 16;
  if (route === '/home') { catFilter = ''; go(SHOW_EXTENDED_ELECTRONICS ? '/electronics' : '/new'); }
  else draw();
}

/* ===== HOME PAGE ===== */
function renderHome() {
  const prods = data.products.filter(isVisibleProd);
  const buyableCount = prods.filter(p => !isFeat(p)).length;
  const countBy = cid => cid === 'reference' ? prods.filter(isFeat).length : prods.filter(p => p.category === cid && !isFeat(p)).length;
  const minBy = cid => {
    const arr = prods.filter(p => (cid === 'reference' ? isFeat(p) : p.category === cid && !isFeat(p)) && p.price > 0);
    return arr.length ? Math.min(...arr.map(x => x.price)) : 0;
  };
  const featuredPhones = ['m82', 'm49', 'm71', 'm80', 's1', 's2', 'm108', 'm10'].map(pBy).filter(Boolean);
  const videoReels = prods.filter(p => p.video);
  const accPicks = prods.filter(p => p.category === 'accessories').slice(0, 8);
  const techPicks = SHOW_EXTENDED_ELECTRONICS ? ['lp1', 'lp6', 'tb1', 'tb4', 'au1', 'au4', 'wr1', 'wr3'].map(pBy).filter(Boolean) : [];
  const homeAppliances = SHOW_EXTENDED_ELECTRONICS ? ['tv1', 'tv5', 'cl1', 'cl2', 'rf1', 'rf3', 'wm1', 'wm2'].map(pBy).filter(Boolean) : [];
  const creatorGaming = SHOW_EXTENDED_ELECTRONICS ? ['cm1', 'cm5', 'cm7', 'gm1', 'gm4', 'kt1', 'ap1', 'sh1'].map(pBy).filter(Boolean) : [];

  return `
  <section class="hero-bento">
    <div class="hero-main">
      <div>
        <span class="eyebrow">${icon('pin', 12)} VAPI HYPERLOCAL · ${SHOW_EXTENDED_ELECTRONICS ? prods.length + ' MARKET SKUs' : buyableCount + ' PHONES & ACCESSORIES'}</span>
        <h1>${SHOW_EXTENDED_ELECTRONICS ? L('Every electronic.<br>Delivered today.', 'हर इलेक्ट्रॉनिक।<br>आज आपके घर।', 'દરેક ઇલેક્ટ્રોનિક.<br>આજે જ ડિલિવરી.') : L('Phones & Accessories.<br>Delivered today.', 'फ़ोन और एक्सेसरीज़।<br>आज आपके घर।', 'ફોન અને એક્સેસરીઝ.<br>આજે જ ડિલિવરી.')}</h1>
        <p>${SHOW_EXTENDED_ELECTRONICS ? 'Phones, laptops, Smart TVs, ACs, appliances & RePick pre-owned phones — sourced from trusted local Vapi retailers with one transparent price.' : 'New 5G smartphones, video-inspected RePick pre-owned phones & genuine accessories — sourced from trusted local Vapi shops with one transparent price.'}</p>
      </div>
      <div class="hero-ctas">
        ${link('/new', `${L('Shop New Phones', 'नए फ़ोन देखें', 'નવા ફોન જુઓ')} ${icon('arrowRight', 16)}`, 'btn-primary')}
        ${link(SHOW_EXTENDED_ELECTRONICS ? '/electronics' : '/accessories', SHOW_EXTENDED_ELECTRONICS ? `All ${prods.length} Electronics` : 'Shop Accessories', 'btn-dark')}
      </div>
    </div>
    ${link('/repick', `<span class="eyebrow">${icon('play', 11)} LIVE INSPECTION CLIPS</span><h2>RePick Pre-Owned</h2><p>Watch the real video clip, battery health & defects before buying.</p><span class="btn-orange btn-sm" style="width:fit-content">Explore RePick →</span>`, 'hero-side hero-repick')}
    ${SHOW_EXTENDED_ELECTRONICS
      ? link('/category/tv', `<span class="eyebrow">${icon('wrench', 11)} SCHEDULED VAN + INSTALL</span><h2>TVs, ACs & Appliances</h2><p>OLED TVs, inverter ACs, fridges & washing machines from local showrooms.</p><img class="mini-prod" src="./media/cat_tv.jpg" alt="Smart TV"><span class="btn-soft btn-sm" style="width:fit-content;background:rgba(255,255,255,.15);color:#fff">Shop Large Appliances →</span>`, 'hero-side hero-appliances')
      : link('/accessories', `<span class="eyebrow">${icon('zap', 11)} 2–4 HR EXPRESS</span><h2>Accessories & Chargers</h2><p>GaN fast chargers, MagSafe cases, earbuds, power banks & braided cables.</p><img class="mini-prod" src="./media/cat_charger.svg" alt="Accessories"><span class="btn-soft btn-sm" style="width:fit-content;background:rgba(255,255,255,.15);color:#fff">Browse Accessories →</span>`, 'hero-side hero-appliances')}
  </section>

  <section class="trust-strip" aria-label="Cellio guarantees">
    <div class="trust-item"><div class="t-ico">${icon('store', 19)}</div><div><b>Local Vapi Shops</b><small>5–25 km serviceable zone</small></div></div>
    <div class="trust-item"><div class="t-ico" style="background:var(--green-s);color:var(--green)">${icon('shield', 19)}</div><div><b>Open-Box OTP Check</b><small>Inspect before sharing code</small></div></div>
    <div class="trust-item"><div class="t-ico" style="background:var(--orange-s);color:var(--orange)">${icon('truck', 19)}</div><div><b>2–4 Hr Express Delivery</b><small>7 AM–8 PM · Free above ₹4,999</small></div></div>
    <div class="trust-item"><div class="t-ico" style="background:#f3e8ff;color:#7e22ce">${icon('receipt', 19)}</div><div><b>One Transparent Price</b><small>GST bill specimen · No surprises</small></div></div>
  </section>

  <div class="sec-head">
    <div><h2>${SHOW_EXTENDED_ELECTRONICS ? 'Every Electronic in the Market' : 'Shop by Category'}</h2><p>${SHOW_EXTENDED_ELECTRONICS ? 'Browse all 17 shopping categories + Feature Phone archive across smartphones, computers, home appliances, cameras, gaming & auto tech.' : 'Vapi P1 Launch Focus: New Smartphones, Video-Inspected RePick & Genuine Accessories (more categories saved for Phase 2).'}</p></div>
    ${link(SHOW_EXTENDED_ELECTRONICS ? '/electronics' : '/new', `View catalogue (${buyableCount}) ${icon('arrowRight', 15)}`, 'more')}
  </div>
  <div class="cat-grid ${SHOW_EXTENDED_ELECTRONICS ? '' : 'cat-grid-p1'}">
    ${CATS.map(c => {
      const target = c.id === 'new' ? '/new' : c.id === 'repick' ? '/repick' : c.id === 'accessories' ? '/accessories' : c.id === 'reference' ? '/reference' : '/category/' + c.id;
      const mn = minBy(c.id);
      return `<a class="cat-card" href="#${target}">
        <span class="c-tag ${c.cls || ''}">${c.tag}</span>
        <div class="c-pic ${c.id === 'repick' ? 'cover' : ''}"><img src="${esc(c.img)}" alt="${esc(c.name)}"></div>
        <b>${esc(L(c.name, c.hi, c.gu))}</b>
        <small><span>${countBy(c.id)} items</span>${mn ? `<span>from ${rs(mn)}</span>` : ''}</small>
      </a>`;
    }).join('')}
  </div>

  <div class="sec-head">
    <div><h2>Shop by Brand</h2><p>${SHOW_EXTENDED_ELECTRONICS ? '40+ global and Indian electronics brands' : 'Top smartphone & accessory brands available in Vapi'}</p></div>
  </div>
  ${brandRail('pickBrand')}

  <div class="sec-head">
    <div><h2>Trending Smartphones Near You</h2><p>One common local price per variant · Same-day express dispatch</p></div>
    ${link('/new', `All ${countBy('new')} phones ${icon('arrowRight', 15)}`, 'more')}
  </div>
  <div class="grid">${featuredPhones.map(prodCard).join('')}</div>

  <div class="sec-head">
    <div><h2>${icon('play', 20, 'orange')} Watch Before You Pick · RePick</h2><p>Real pre-owned phone inspection videos — inspect battery health, body marks & lock status</p></div>
    ${link('/repick', `All ${countBy('repick')} RePick units ${icon('arrowRight', 15)}`, 'more')}
  </div>
  <div class="reel-row">
    ${videoReels.map(p => `<div class="reel-card" role="button" tabindex="0" onclick="openClip('${esc(p.id)}')" onkeydown="if(event.key==='Enter')openClip('${esc(p.id)}')">
      <img src="${esc(p.photo)}" alt="${esc(p.name)}">
      <div class="reel-ov">
        <span class="pill pill-orange" style="font-size:10px">${esc(p.batteryNum || 85)}% BAT</span>
        <span class="play-btn">${icon('play', 20)}</span>
        <div><b>${esc(p.name)}</b><br><small>${rs(p.price)} · ${esc(p.grade)}</small></div>
      </div>
    </div>`).join('')}
  </div>

  <div class="sec-head">
    <div><h2>Accessories & Everyday Essentials</h2><p>Fast chargers, power banks, MagSafe cases, tempered glass, cables & earbuds</p></div>
    ${link('/accessories', `All ${countBy('accessories')} accessories ${icon('arrowRight', 15)}`, 'more')}
  </div>
  <div class="grid">${accPicks.map(prodCard).join('')}</div>

  ${SHOW_EXTENDED_ELECTRONICS ? `
  <div class="sec-head">
    <div><h2>Laptops, Tablets, Audio & Wearables</h2><p>Work, study, ANC sound & health tracking delivered from Vapi tech stores</p></div>
    ${link('/category/laptops', `Explore tech ${icon('arrowRight', 15)}`, 'more')}
  </div>
  <div class="grid">${techPicks.map(prodCard).join('')}</div>

  <div class="sec-head">
    <div><h2>Smart TVs, ACs, Refrigerators & Washers</h2><p>Scheduled van delivery with professional wall-mount & installation slots</p></div>
    ${link('/category/tv', `View appliances ${icon('arrowRight', 15)}`, 'more')}
  </div>
  <div class="grid">${homeAppliances.map(prodCard).join('')}</div>

  <div class="sec-head">
    <div><h2>Cameras, Gaming, Kitchen & Smart Home</h2><p>Creator gear, PS5/Xbox, air fryers, Dyson vacuums, CCTV & inverters</p></div>
    ${link('/electronics', `Browse all ${icon('arrowRight', 15)}`, 'more')}
  </div>
  <div class="grid">${creatorGaming.map(prodCard).join('')}</div>` : ''}

  <div class="sec-head"><div><h2>How Cellio Vapi Works</h2><p>Built around neighbourhood trust and zero guesswork</p></div></div>
  <div class="steps-grid">
    <div class="step-card"><span class="step-num">1</span><div><h3>Pick your exact model</h3><p>Choose storage, colour, and compare total price including delivery upfront. For RePick, watch the real clip first.</p></div></div>
    <div class="step-card"><span class="step-num">2</span><div><h3>Local shop confirms & packs</h3><p>A verified Vapi retailer confirms exact stock, checks seal/IMEI integrity, and prepares your GST specimen invoice.</p></div></div>
    <div class="step-card"><span class="step-num">3</span><div><h3>Inspect, then share OTP</h3><p>Open the box and verify the device before sharing your 6-digit delivery OTP. Something wrong? Refuse handover immediately.</p></div></div>
  </div>
  <p class="muted small" style="text-align:center;margin:20px 0 0">Sandbox preview · 25 km Vapi pilot zone · Reference pricing dated Dec 2026–Jan 2027 · Shared category images marked “Sample img”. Real transactions disabled.</p>
  `;
}

/* ===== CATALOG / CATEGORY / SEARCH / SAVED ===== */
function renderCatalog(mode) {
  if (!SHOW_EXTENDED_ELECTRONICS && !['electronics','search','saved','reference','new','repick','accessories'].includes(mode)) {
    const info = catBy(mode);
    return `<div class="card" style="margin:36px auto;max-width:600px;text-align:center;padding:38px 24px">
      <span class="pill pill-amber">PHASE 2 · SAVED IN CATALOGUE</span>
      <h1 style="margin:10px 0 6px">${esc(info.name)}</h1>
      <p class="muted">This category is safely saved in the catalogue and temporarily hidden during the Vapi P1 launch (New Phones, RePick & Accessories).</p>
      <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:18px">
        ${link('/new', 'Browse New Phones', 'btn-primary')}
        ${link('/accessories', 'Browse Accessories', 'btn-soft')}
      </div>
    </div>`;
  }
  const isAll = mode === 'electronics', isSearch = mode === 'search', isSaved = mode === 'saved', isRef = mode === 'reference';
  let baseCat = isAll || isSearch || isSaved ? catFilter : mode;
  let list = data.products.filter(p => {
    if (!isVisibleProd(p)) return false;
    if (isSaved) return saved.includes(p.id);
    if (isRef) return isFeat(p);
    if (isSearch) {
      const words = q.toLowerCase().split(/\s+/).filter(Boolean);
      const hay = (p.name + ' ' + p.brand + ' ' + p.spec + ' ' + p.type + ' ' + p.category).toLowerCase();
      if (!words.every(w => hay.includes(w))) return false;
      if (catFilter && p.category !== catFilter) return false;
      return true;
    }
    if (baseCat) return baseCat === 'new' ? (p.category === 'new' && !isFeat(p)) : p.category === baseCat;
    return !isFeat(p);
  });
  const availBrands = [...new Set(list.map(p => p.brand))].filter(b => b && b !== 'Accessories').sort();
  if (brandFilter.length) list = list.filter(p => brandFilter.includes(p.brand));
  if (maxPrice > 0) list = list.filter(p => p.price > 0 && p.price <= maxPrice);
  if (condFilter === 'new') list = list.filter(p => p.category !== 'repick');
  if (condFilter === 'repick') list = list.filter(isRep);
  if (onlyStock) list = list.filter(canBuy);
  if (mode === 'repick' && onlyVideo) list = list.filter(p => !!p.video);

  list.sort((a, b) => {
    if (sortBy === 'price_asc') return (a.price || 9e9) - (b.price || 9e9);
    if (sortBy === 'price_desc') return (b.price || 0) - (a.price || 0);
    if (sortBy === 'discount') return discountPct(b) - discountPct(a);
    if (sortBy === 'rating') return (b.rating || 0) - (a.rating || 0);
    if (sortBy === 'name') return a.name.localeCompare(b.name);
    const prio = ['m82', 'm49', 'm71', 'm80', 's1', 's2', 'lp1', 'tv1', 'au1', 'r0'];
    return Number(canBuy(b)) - Number(canBuy(a)) || ((prio.indexOf(a.id) + 1 || 99) - (prio.indexOf(b.id) + 1 || 99));
  });

  const heading = isSaved ? 'Saved Wishlist' : isSearch ? `Search: “${esc(q || 'All')}”` : isAll ? (SHOW_EXTENDED_ELECTRONICS ? 'All Market Electronics' : 'Phones & Accessories') : isRef ? 'Feature Phone Archive' : catLabel(mode);
  const sub = isSaved ? `${list.length} saved items` : isAll ? `${list.length} items ready across Vapi` : baseCat ? catBy(baseCat).desc : `${list.length} matching products`;

  return `
  <div class="crumb">${link('/home', 'Home')} ${icon('chevronRight', 12)} <b>${heading}</b></div>
  <div class="sec-head" style="margin-top:6px">
    <div><h1>${heading}</h1><p>${esc(sub)}</p></div>
    <button type="button" class="mob-filter-btn btn-soft" onclick="document.querySelector('.filters').classList.toggle('open')">${icon('sliders', 16)} Filters</button>
  </div>
  ${mode === 'repick' ? `<div class="repick-banner">
    <div><b>${icon('shield', 16)} RePick Inspected Pre-Owned · Every Unit Is Unique</b><p>Real multi-angle photos & video inspection clips before you pay · Masked IMEI · Open-box OTP check at doorstep.</p></div>
    <div class="repick-stats">
      <button type="button" class="f-chip ${!onlyVideo ? 'on' : ''}" onclick="onlyVideo=false;draw()">All RePick (${data.products.filter(isRep).length})</button>
      <button type="button" class="f-chip ${onlyVideo ? 'on' : ''}" onclick="onlyVideo=true;draw()">${icon('play', 12)} With Video (${data.products.filter(p => isRep(p) && p.video).length})</button>
    </div>
  </div>` : ''}
  ${isAll || isSearch ? `<div class="cat-pills">
    <button type="button" class="cat-pill ${!catFilter ? 'on' : ''}" onclick="catFilter='';limit=16;draw()">All (${data.products.filter(p => isVisibleProd(p) && !isFeat(p)).length})</button>
    ${CATS.filter(c => c.id !== 'reference').map(c => `<button type="button" class="cat-pill ${catFilter === c.id ? 'on' : ''}" onclick="catFilter='${c.id}';brandFilter=[];limit=16;draw()">${icon(c.ico, 14)} ${esc(c.name)}</button>`).join('')}
  </div>` : ''}
  ${!isSaved && !isRef ? brandRail('pickBrandInline') : ''}
  <div class="cat-layout">
    <aside class="filters" aria-label="Filters">
      <h3>Filters <button type="button" class="btn-ghost btn-sm" onclick="clearFilters()">Reset</button><button type="button" class="mob-filter-btn btn-sm" onclick="document.querySelector('.filters').classList.remove('open')">Done</button></h3>
      <div class="f-group">
        <h4>Budget</h4>
        <div class="f-chips">
          ${[[0,'Any'],[5000,'≤ ₹5K'],[15000,'≤ ₹15K'],[25000,'≤ ₹25K'],[50000,'≤ ₹50K'],[100000,'≤ ₹1L']].map(([v,t]) => `<button type="button" class="f-chip ${maxPrice===v?'on':''}" onclick="maxPrice=${v};draw()">${t}</button>`).join('')}
        </div>
      </div>
      <div class="f-group">
        <h4>Availability</h4>
        <label class="f-check"><input type="checkbox" ${onlyStock?'checked':''} onchange="onlyStock=this.checked;draw()"><span>In stock & deliverable</span></label>
      </div>
      <div class="f-group">
        <h4>Condition</h4>
        <div class="f-chips">
          ${[['all','All'],['new','Brand New'],['repick','RePick Used']].map(([v,t])=>`<button type="button" class="f-chip ${condFilter===v?'on':''}" onclick="condFilter='${v}';draw()">${t}</button>`).join('')}
        </div>
      </div>
      <div class="f-group">
        <h4>Brands (${availBrands.length})</h4>
        <div class="f-list">
          ${availBrands.map(b => `<label class="f-check"><input type="checkbox" ${brandFilter.includes(b)?'checked':''} onchange="toggleBrand('${esc(b)}')"><span>${esc(b)}</span></label>`).join('')}
        </div>
      </div>
    </aside>
    <div>
      <div class="results-bar">
        <div class="active-chips">
          <b class="small tabular">${list.length} results</b>
          ${brandFilter.map(b => `<button type="button" class="f-chip on" onclick="toggleBrand('${esc(b)}')">${esc(b)} ×</button>`).join('')}
          ${maxPrice ? `<button type="button" class="f-chip on" onclick="maxPrice=0;draw()">≤ ${rs(maxPrice)} ×</button>` : ''}
          ${onlyStock ? `<button type="button" class="f-chip on" onclick="onlyStock=false;draw()">In stock ×</button>` : ''}
          ${catFilter && (isAll||isSearch) ? `<button type="button" class="f-chip on" onclick="catFilter='';draw()">${esc(catLabel(catFilter))} ×</button>` : ''}
        </div>
        <select aria-label="Sort results" onchange="sortBy=this.value;draw()" style="min-height:36px;padding:6px 12px;font-size:13px">
          ${[['','Recommended'],['price_asc','Price: Low → High'],['price_desc','Price: High → Low'],['discount','Biggest Savings'],['rating','Top Sample Rating'],['name','Name A → Z']].map(([v,l])=>`<option value="${v}" ${sortBy===v?'selected':''}>${l}</option>`).join('')}
        </select>
      </div>
      ${!list.length ? `<div class="card" style="text-align:center;padding:42px 20px">${icon('search', 36, 'muted')}<h3>No matching electronics found</h3><p class="muted">Try broadening your budget, clearing brand filters, or checking the feature phone archive.</p><div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:14px"><button class="btn-primary" onclick="clearFilters()">Clear all filters</button>${link('/reference', 'Browse Feature Phones', 'btn-soft')}</div></div>`
      : `<div class="grid grid-3">${list.slice(0, limit).map(prodCard).join('')}</div>` +
        (list.length > limit ? `<div style="text-align:center;margin:24px 0"><button class="btn-soft btn-lg" onclick="limit+=24;draw()">Show more (${list.length - limit} remaining)</button></div>` : '')}
    </div>
  </div>`;
}
function pickBrandInline(b) { brandFilter = b ? [b] : []; limit = 16; draw(); }
function toggleBrand(b) { brandFilter = brandFilter.includes(b) ? brandFilter.filter(x => x !== b) : [...brandFilter, b]; limit = 16; draw(); }
function clearFilters() { brandFilter = []; catFilter = ''; maxPrice = 0; condFilter = 'all'; onlyStock = false; q = ''; sortBy = ''; limit = 16; draw(); }

/* ===== PRODUCT DETAIL PAGE (PDP) ===== */
function renderProduct(id) {
  const p = pBy(id);
  if (!p) return `<div class="card" style="margin:30px 0;text-align:center"><h2>Product not found</h2><p class="muted">It may have been removed or renamed.</p>${link('/home', 'Back to Home →', 'btn-primary')}</div>`;
  const isR = isRep(p);
  const buyable = canBuy(p);
  const vars = p.variants || [];
  if (selVarIdx >= vars.length) selVarIdx = 0;
  const activeVar = vars[selVarIdx] || null;
  const price = activeVar ? activeVar.price : p.price;
  const mrp = activeVar?.mrp || p.mrp || 0;
  const off = discountPct(p, price, mrp);
  const colors = p.colorOptions || [];
  if (!selColor || !colors.some(c => c.name === selColor)) selColor = colors[0]?.name || '';
  const band = data.pricing[p.category] || data.pricing.new || { delivery: 99, platform: 0 };
  const addonsAmt = pdpAddons.reduce((s, aid) => s + (pBy(aid)?.price || 0), 0);
  const delFee = price >= 4999 && band.delivery <= 99 ? 0 : band.delivery;
  const totalPreview = price + addonsAmt + delFee + (band.platform || 0);
  const pinInfo = VAPI_PINS[pinCode];
  const compatAcc = data.products.filter(x => {
    if (x.category !== 'accessories' || !canBuy(x) || x.id === p.id) return false;
    const isAppleOnly = /magsafe|iphone|apple 20w/i.test(x.name + ' ' + x.spec);
    if (isAppleOnly && p.brand !== 'Apple') return false;
    if (['tv', 'cooling', 'refrigerators', 'washing', 'kitchen', 'appliances'].includes(p.category)) return /surge|plug|battery|cable/i.test(x.name + ' ' + x.spec);
    return true;
  }).slice(0, 4);
  const similar = data.products.filter(x => x.id !== p.id && x.category === p.category && !isFeat(x)).slice(0, 4);
  const recentProds = recent.filter(rid => rid !== p.id).map(pBy).filter(Boolean).slice(0, 4);
  const gPhotos = Array.isArray(p.galleryPhotos) && p.galleryPhotos.length ? p.galleryPhotos : [{ src: p.photo || './media/cat_smartphone.svg', label: 'Studio' }];
  const gallery = [
    ...gPhotos.map(gp => ({ type: 'img', src: gp.src, label: gp.label || 'Photo' })),
    ...(p.video ? [{ type: 'video', src: p.video, poster: p.photo, label: 'Video Clip' }] : []),
    { type: 'specs', label: 'Specs Card' },
    { type: 'inbox', label: 'In the Box' },
  ];
  const vidIdx = gallery.findIndex(g => g.type === 'video');
  const curG = gallery[pdpImgIdx] || gallery[0];
  const emiMo = price > 0 ? Math.round((price * 1.075) / 6) : 0;

  return `
  <div class="crumb">
    ${link('/home', 'Home')} ${icon('chevronRight', 12)}
    ${link(p.category === 'new' ? '/new' : p.category === 'repick' ? '/repick' : p.category === 'accessories' ? '/accessories' : '/category/' + p.category, esc(catLabel(p.category)))}
    ${icon('chevronRight', 12)}
    <span>${esc(p.brand)}</span> ${icon('chevronRight', 12)} <b>${esc(p.name)}</b>
  </div>

  <div class="pdp-grid">
    <!-- Left Sticky Gallery -->
    <div class="pdp-media">
      <div class="pdp-stage ${curG.type === 'video' ? 'video-mode' : ''} ${isR && !p.isRepresentativePhoto && curG.type === 'img' ? 'rp-photo' : ''}" onclick="${curG.type === 'img' ? `openZoom('${esc(curG.src)}','${esc(p.name)} · ${esc(curG.label)}')` : ''}">
        ${curG.type !== 'video' ? `<div class="stage-tools" onclick="event.stopPropagation()">
          <button type="button" aria-label="Wishlist" onclick="toggleSave('${esc(p.id)}')" class="${saved.includes(p.id) ? 'red' : ''}">${icon(saved.includes(p.id) ? 'heartFill' : 'heart', 18)}</button>
          <button type="button" aria-label="Share product link" onclick="copyText(location.href,'Product link copied')">${icon('share', 17)}</button>
        </div>` : `<div class="vid-bar" onclick="event.stopPropagation()">
          <button type="button" onclick="pdpImgIdx=0;draw()">← Photos</button>
          <button type="button" onclick="openClip('${esc(p.id)}')">${icon('eye', 13)} Theater View</button>
        </div>`}
        ${curG.type === 'img' ? `<img src="${esc(curG.src)}" alt="${esc(p.name)}">` :
          curG.type === 'video' ? `<video playsinline muted autoplay loop controls poster="${esc(curG.poster)}" src="${esc(curG.src)}" onerror="if(this.src.includes('.mp4')){this.onerror=null;this.src=this.src.replace('.mp4','.webm')}"></video>` :
          curG.type === 'specs' ? `<div style="width:100%;padding:12px;cursor:default"><h3>Key Highlights</h3>${(p.highlights || []).map(h => `<p style="display:flex;gap:8px;align-items:center;font-size:13.5px;margin:8px 0">${icon('checkCircle', 16, 'green')} ${esc(h)}</p>`).join('')}</div>` :
          `<div style="width:100%;padding:12px;cursor:default"><h3>What’s in the Box</h3>${(p.inBox || []).map(h => `<p style="display:flex;gap:8px;align-items:center;font-size:13.5px;margin:8px 0">${icon('box', 16, 'blue')} ${esc(h)}</p>`).join('')}</div>`}
        ${p.video && curG.type === 'img' ? `<div class="stage-clip" style="display:flex;gap:6px" onclick="event.stopPropagation()"><button type="button" class="btn-orange btn-sm" onclick="pdpImgIdx=${vidIdx};draw()">${icon('play', 13)} Play Video Inline</button><button type="button" class="btn-dark btn-sm" onclick="openClip('${esc(p.id)}')">Theater</button></div>` : ''}
      </div>
      <div class="pdp-thumbs">
        ${gallery.map((g, idx) => `<button type="button" class="pdp-thumb ${pdpImgIdx === idx ? 'on' : ''}" onclick="pdpImgIdx=${idx};draw()" title="${esc(g.label)}">
          ${g.type === 'img' ? `<img src="${esc(g.src)}" alt="${esc(g.label)}">` : icon(g.type === 'video' ? 'play' : g.type === 'specs' ? 'fileText' : 'box', 20) + `<span>${esc(g.label)}</span>`}
        </button>`).join('')}
      </div>
      ${p.isRepresentativePhoto ? `<p class="small muted" style="text-align:center;margin:8px 0 0">${icon('info', 12)} ${isR ? 'Model reference photo — confirm live unit photos & video from shop before OTP.' : 'Representative studio photo for demo catalogue.'}</p>` : isR ? `<p class="small green" style="text-align:center;margin:8px 0 0;font-weight:650">${icon('checkCircle', 12)} ${gPhotos.length} real angle crops + inspection video (demo unit)</p>` : ''}
    </div>

    <!-- Center Product Info & Config -->
    <div class="pdp-info card">
      <div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px">
          <span class="pill ${isR ? 'pill-orange' : 'pill-blue'}">${isR ? `REPICK · ${esc(p.grade || 'Pre-Owned')}` : esc(p.brand)}</span>
          <span class="pill pill-green">${buyable ? 'In Stock · Vapi' : 'Reference Only'}</span>
          ${p.deliveryType === 'scheduled_install' ? `<span class="pill pill-amber">${icon('wrench', 11)} Installation Available</span>` : ''}
        </div>
        <h1>${esc(p.name)}</h1>
        <div class="pdp-rating-row">
          <span class="rating-pill">${esc(p.rating || 4.4)} ${icon('starFill', 12)}</span>
          <span class="muted">${esc(p.reviewCount || 84)} illustrative sample ratings</span>
          <span class="muted">· SKU: <b>${esc(activeVar?.id || p.id).toUpperCase()}</b></span>
        </div>
      </div>

      <div class="pdp-price-card">
        <div class="pdp-price-main">
          <strong>${price > 0 ? rs(price) : 'Price pending'}</strong>
          ${mrp > price && price > 0 ? `<span class="mrp">${rs(mrp)}</span><span class="off">Save ${rs(mrp - price)} (${off}%)</span>` : ''}
        </div>
        <div class="muted small" style="margin-top:4px">Inclusive of all taxes (GST ${p.gstRate || 18}% · HSN ${esc(p.hsn || '8517')}) · One common local price</div>
        ${price >= 3000 ? `<div class="emi-line"><span>${icon('creditCard', 15, 'blue')} EMI from <b>${rs(emiMo)}/mo</b> (6 mo preview)</span><button type="button" class="btn-soft btn-sm" onclick="openEmiModal(${price})">View plans</button></div>` : ''}
      </div>

      ${vars.length ? `<div class="var-block">
        <h4>Select Configuration / Capacity</h4>
        <div class="var-row">
          ${vars.map((v, i) => `<button type="button" class="var-btn ${selVarIdx === i ? 'on' : ''}" onclick="selVarIdx=${i};draw()"><b>${esc(v.label)}</b><small>${rs(v.price)}</small></button>`).join('')}
        </div>
      </div>` : ''}

      ${colors.length ? `<div class="var-block">
        <h4>Finish / Colour: <b style="color:var(--ink);text-transform:none">${esc(selColor)}</b></h4>
        <div class="var-row">
          ${colors.map(c => `<button type="button" class="swatch-wrap ${selColor === c.name ? 'on' : ''}" onclick="selColor='${esc(c.name)}';draw()"><span class="swatch-dot" style="background:${esc(c.hex)}"></span>${esc(c.name)}</button>`).join('')}
        </div>
      </div>` : ''}

      <div class="offers-list">
        <div class="offer-row">${icon('percent', 16)}<div><b>Demo Offer · Code VAPI100 / CELLIO200</b> — Apply at cart or checkout for instant ₹100–₹500 sandbox savings on eligible orders.</div></div>
        ${price >= 12000 && !isR ? `<div class="offer-row">${icon('refresh', 16)}<div><b>Exchange Your Old Device (P2 Preview)</b> — Estimate trade-in value instantly. <button type="button" class="btn-ghost btn-sm" style="margin-left:6px;min-height:28px" onclick="openExchangeModal(${price})">Check value</button></div></div>` : ''}
      </div>

      <div>
        <h4 style="font-size:12.5px;color:var(--muted);text-transform:uppercase;letter-spacing:.5px;margin:0 0 8px">Key Highlights</h4>
        <div class="hl-grid">
          ${(p.highlights || []).filter(Boolean).map(h => `<div class="hl-item">${icon('checkCircle', 15)}<span>${esc(h)}</span></div>`).join('')}
        </div>
      </div>

      ${!isR && buyable && compatAcc.length ? `<div>
        <h4 style="font-size:12.5px;color:var(--muted);text-transform:uppercase;letter-spacing:.5px;margin:0 0 8px">Optional Add-ons (Unchecked by default)</h4>
        <div style="display:grid;gap:7px">
          ${compatAcc.slice(0, 2).map(a => `<label class="addon-row">
            <input type="checkbox" ${pdpAddons.includes(a.id) ? 'checked' : ''} onchange="toggleAddon('${esc(a.id)}')">
            <img src="${esc(a.photo || './media/cat_charger.svg')}" alt="" style="width:36px;height:36px;object-fit:contain">
            <span style="flex:1"><b>${esc(a.name)}</b><br><small class="muted">${esc(a.spec)}</small></span>
            <b class="tabular">+${rs(a.price)}</b>
          </label>`).join('')}
        </div>
      </div>` : ''}
    </div>

    <!-- Right Sticky Buy Box -->
    <aside class="card pdp-buybox">
      <div>
        <div class="muted small" style="font-weight:700;text-transform:uppercase;letter-spacing:.5px">Delivered Total Estimate</div>
        <div style="font-size:28px;font-weight:850;letter-spacing:-.8px;margin:2px 0" class="tabular">${buyable ? rs(totalPreview) : 'Reference'}</div>
        <div class="small ${buyable ? 'green' : 'muted'}" style="font-weight:700">${buyable ? `● ${p.stock} unit${p.stock > 1 ? 's' : ''} ready in Vapi` : 'Catalogue reference · Not purchasable'}</div>
      </div>

      <div style="border-top:1px solid var(--line);padding-top:12px">
        <div class="small" style="font-weight:700;margin-bottom:6px">${icon('pin', 14, 'blue')} Check Vapi Delivery Slot</div>
        <div class="pin-checker">
          <input id="pdpPin" inputmode="numeric" maxlength="6" placeholder="PIN (e.g. 396195)" value="${esc(pinCode)}">
          <button type="button" class="btn-soft btn-sm" onclick="checkPin($('#pdpPin').value)">Check</button>
        </div>
        <div class="pin-result ${pinInfo?.ok ? '' : 'bad'}" style="margin-top:8px">
          ${icon(pinInfo?.ok ? 'truck' : 'alert', 16)}
          <span>${pinInfo?.ok ? `<b>${esc(pinInfo.zone)}</b><br>${p.deliveryType === 'scheduled_install' ? 'Scheduled van + installation slot available' : esc(pinInfo.eta)}` : `PIN ${esc(pinCode)} is outside the Vapi 5–25 km demo map. Try 396191, 396193 or 396195.`}</span>
        </div>
      </div>

      ${buyable ? `
        <div style="border-top:1px solid var(--line);padding-top:8px">
          <div class="line"><span>Item ${addonsAmt ? '+ Add-ons' : ''}</span><b class="tabular">${rs(price + addonsAmt)}</b></div>
          <div class="line"><span>${p.deliveryType === 'scheduled_install' ? 'Van + Install' : 'Express Delivery'}</span><b class="tabular ${delFee === 0 ? 'green' : ''}">${delFee === 0 ? 'FREE' : rs(delFee)}</b></div>
          ${band.platform ? `<div class="line"><span>Platform Fee</span><b class="tabular">${rs(band.platform)}</b></div>` : ''}
          <div class="line total"><span>Total</span><span>${rs(totalPreview)}</span></div>
        </div>
        ${isR ? `<label class="addon-row" style="background:var(--orange-s);border-color:#fdba74">
          <input type="checkbox" ${ackMap[p.id] ? 'checked' : ''} onchange="ackMap['${esc(p.id)}']=this.checked;draw()">
          <span style="font-size:12px">I reviewed this exact RePick unit, disclosed marks, battery %, and pending verification checks.</span>
        </label>` : ''}
        <button type="button" class="btn-primary btn-lg btn-block" onclick="addToCart('${esc(p.id)}',true,{variantId:'${esc(activeVar?.id || '')}',color:'${esc(selColor)}',addons:[${pdpAddons.map(a => `'${esc(a)}'`).join(',')}]})">${icon('zap', 17)} ${L('Buy Now', 'अभी खरीदें', 'હમણાં ખરીદો')}</button>
        <button type="button" class="btn-soft btn-block" onclick="addToCart('${esc(p.id)}',false,{variantId:'${esc(activeVar?.id || '')}',color:'${esc(selColor)}',addons:[${pdpAddons.map(a => `'${esc(a)}'`).join(',')}]})">${icon('cart', 17)} ${L('Add to Cart', 'कार्ट में डालें', 'કાર્ટમાં ઉમેરો')}</button>
      ` : `<div class="pin-result bad">${icon('info', 16)}<span>Reference model only. Confirm stock with a local Vapi shop before ordering.</span></div>`}

      <div class="seller-card">
        <div style="display:flex;justify-content:space-between;align-items:center"><b>${icon('store', 14, 'blue')} ${esc(p.seller || 'Vapi Electronics Hub')}</b><span class="pill pill-green" style="font-size:10px">Verified Demo</span></div>
        <span class="muted">Avg. confirmation time: ~8 min · Keeps own billing</span>
        <span class="muted">${icon('shield', 12)} Warranty: ${esc(p.warranty || 'Pending confirmation')}</span>
      </div>

      <div class="trust-mini">
        <div>${icon('shield', 14)} Open-Box Check</div>
        <div>${icon('lock', 14)} OTP Handover</div>
        <div>${icon('receipt', 14)} GST Specimen</div>
        <div>${icon('rotate', 14)} Local Support</div>
      </div>
    </aside>
  </div>

  ${isR ? renderPassport(p) : ''}

  <div class="tabs" role="tablist">
    ${[['specs','Technical Specifications'],['box','In the Box & Warranty'],['reviews','Sample Reviews'],['faq','Delivery & FAQs']].map(([k,t]) => `<button type="button" role="tab" aria-selected="${pdpTab === k}" class="tab-btn ${pdpTab === k ? 'on' : ''}" onclick="pdpTab='${k}';draw()">${t}</button>`).join('')}
  </div>
  <div class="tab-body">
    ${pdpTab === 'specs' ? `<table class="spec-table">${Object.entries(p.specs || {}).map(([k,v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}<tr><th>HSN Code</th><td>${esc(p.hsn || '8517')} (GST ${p.gstRate || 18}% Inclusive)</td></tr><tr><th>Fulfilment Zone</th><td>Vapi 5–25 km Pilot (Demo)</td></tr></table>` :
      pdpTab === 'box' ? `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:18px"><div><h3>Inside the Package</h3><ul>${(p.inBox || []).map(x => `<li style="margin:6px 0">${esc(x)}</li>`).join('')}</ul></div><div><h3>Warranty & Return Terms (Draft)</h3><p class="muted"><b>Warranty:</b> ${esc(p.warranty || 'Pending confirmation')}</p><p class="muted"><b>Returns:</b> Inspect the sealed item before sharing the 6-digit handover OTP. If damaged or mismatched, refuse delivery or raise a dispute ticket within your pilot order tracker. Final legal policy pending CA/counsel approval.</p></div></div>` :
      pdpTab === 'reviews' ? `<p class="sandbox-banner">${icon('info', 16)} Illustrative sample reviews for interface demonstration only — not verified real customer reviews.</p>${[['Rohan S. · Chala','5.0','Sample: “Received in ~3 hours, opened the seal in front of the rider and checked everything before sharing OTP.”'],['Priya M. · Dungra','4.5','Sample: “Total delivered price matched checkout exactly. Demo invoice looks clean.”'],['Amit K. · GIDC','4.0','Sample: “Nice to know which local Vapi shop has stock before ordering.”']].map(([u,r,t]) => `<div class="rev-card"><div style="display:flex;justify-content:space-between;margin-bottom:5px"><b>${esc(u)}</b><span class="rating-pill">${r} ★</span></div><p style="margin:0;font-size:13.5px" class="muted">${esc(t)}</p></div>`).join('')}` :
      `${[['How does Open-Box OTP handover work?','After your order is picked up, a 6-digit OTP appears only inside your order tracker. Check the seal, model, colour, and physical condition before reading the OTP to the rider.'],['Will I get a GST invoice?','Live pilot orders will carry the fulfilling retailer’s verified tax invoice. In this sandbox, a printable Demo Specimen invoice is generated after delivery.'],['How does installation work for ACs, TVs, and Appliances?','Large appliances use scheduled van slots. Technician installation charges (if any beyond standard free brand install) will be confirmed before final slot lock.'],['Can I cancel before dispatch?','Yes! Any order in Placed, Confirmed, or Packed state can be cancelled directly from the Tracking screen and stock is restored immediately.']].map(([q1,a1]) => `<details class="faq-item"><summary>${esc(q1)}</summary><p>${esc(a1)}</p></details>`).join('')}`}
  </div>

  ${similar.length ? `<div class="sec-head"><div><h2>Similar in ${esc(catLabel(p.category))}</h2></div></div><div class="grid">${similar.map(prodCard).join('')}</div>` : ''}
  ${!isR && compatAcc.length ? `<div class="sec-head"><div><h2>Frequently Bought Together</h2><p>Fast-moving accessories from local shops</p></div>${link('/accessories', 'All accessories →', 'more')}</div><div class="grid">${compatAcc.map(prodCard).join('')}</div>` : ''}
  ${recentProds.length ? `<div class="sec-head"><div><h2>Recently Viewed</h2></div></div><div class="grid">${recentProds.map(prodCard).join('')}</div>` : ''}

  ${buyable ? `<div class="mob-buy-bar">
    <div style="flex:1;min-width:0"><b class="tabular" style="font-size:18px;display:block">${rs(totalPreview)}</b><small class="green">${etaShort(p)}</small></div>
    <button type="button" class="btn-soft btn-sm" onclick="addToCart('${esc(p.id)}',false,{variantId:'${esc(activeVar?.id || '')}',color:'${esc(selColor)}'})">+ Cart</button>
    <button type="button" class="btn-primary btn-sm" style="padding:10px 18px" onclick="addToCart('${esc(p.id)}',true,{variantId:'${esc(activeVar?.id || '')}',color:'${esc(selColor)}'})">Buy Now</button>
  </div>` : ''}`;
}

function renderPassport(p) {
  const bat = p.batteryNum || 86;
  const r = 32, circ = 2 * Math.PI * r, off = circ * (1 - bat / 100);
  const grades = ['Fair', 'Everyday', 'Good', 'Excellent', 'Pristine'];
  const gIdx = Math.max(0, grades.indexOf(p.grade || 'Good'));
  return `<section class="passport">
    <div class="pass-top">
      <div class="bat-ring">
        <svg viewBox="0 0 76 76"><circle cx="38" cy="38" r="${r}" fill="none" stroke="#fed7aa" stroke-width="7"/><circle cx="38" cy="38" r="${r}" fill="none" stroke="${bat >= 85 ? '#047857' : '#ea580c'}" stroke-width="7" stroke-dasharray="${circ}" stroke-dashoffset="${off}" stroke-linecap="round"/></svg>
        <b>${bat}%</b>
      </div>
      <div style="flex:1;min-width:200px">
        <span class="pill pill-orange">REPICK DIGITAL PASSPORT</span>
        <h2 style="margin:6px 0 3px;font-size:21px">Condition Grade: ${esc(p.grade || 'Good')} (${p.conditionScore || 86}/100)</h2>
        <div class="grade-bar">${grades.map((_, i) => `<span class="grade-seg ${i <= gIdx ? 'on' : ''}"></span>`).join('')}</div>
        <small class="muted">Masked IMEI: <b>${esc(p.maskedImei || '•••• •••• 4821')}</b> · Status: ${esc(p.imei)} · Inspection: ${esc(p.inspection)}</small>
      </div>
      ${p.video ? `<button type="button" class="btn-orange" onclick="openClip('${esc(p.id)}')">${icon('play', 16)} Watch Unit Video</button>` : ''}
    </div>
    ${p.defect ? `<div class="sandbox-banner" style="margin-top:12px;margin-bottom:0">${icon('alert', 16)} <span><b>Disclosed Notes:</b> ${esc(p.defect)}</span></div>` : ''}
    <div class="check-grid">
      ${(p.inspectionChecks || []).map(g => `<div class="check-group"><h4>${esc(g.group)}</h4>${g.items.map(([k, v]) => `<div class="check-item"><span>${esc(k)}</span><span class="${/pend|unver/i.test(v) ? 'pend' : 'ok'}">${/pend|unver/i.test(v) ? '' : icon('check', 13)} ${esc(v)}</span></div>`).join('')}</div>`).join('')}
    </div>
    <p class="small muted" style="margin:12px 0 0">Sample evidence only. Live RePick listings require original device photos, seller ownership proof, and CEIR/IMEI verification before checkout.</p>
  </section>`;
}

function toggleAddon(aid) {
  pdpAddons = pdpAddons.includes(aid) ? pdpAddons.filter(x => x !== aid) : [...pdpAddons, aid];
  draw();
}
function checkPin(val) {
  const clean = String(val || '').replace(/\D/g, '').slice(0, 6);
  if (clean.length !== 6) return msg('Enter a valid 6-digit PIN code.');
  pinCode = clean; localStorage.setItem('cellio.pin', clean);
  msg(VAPI_PINS[clean] ? `Deliverable · ${VAPI_PINS[clean].zone}` : `Outside Vapi demo PIN map (try 396191–396195)`);
  draw();
}

/* ===== CART PAGE ===== */
function renderCart() {
  if (!cartItems.length) {
    return `<div class="card" style="text-align:center;padding:56px 20px;margin:28px auto;max-width:560px">
      <div style="width:72px;height:72px;border-radius:50%;background:var(--blue-s);color:var(--blue);display:grid;place-items:center;margin:0 auto 14px">${icon('cart', 34)}</div>
      <h2>Your cart is empty</h2>
      <p class="muted">Explore smartphones, laptops, OLED TVs, ACs, appliances, audio, gaming & RePick phones available across Vapi.</p>
      <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:18px">
        ${link('/new', 'Browse Smartphones', 'btn-primary')}
        ${link('/electronics', 'All Electronics', 'btn-soft')}
      </div>
    </div>`;
  }
  const qt = quoteTotals();
  const upsells = data.products.filter(x => x.category === 'accessories' && canBuy(x) && !cartItems.some(c => c.productId === x.id)).slice(0, 4);
  const pct = Math.min(100, Math.round((qt.subtotal / 4999) * 100));
  return `
  <div class="step-bar">
    <div class="step-node active"><span class="sn">1</span><span class="st-lbl">Cart</span></div>
    <div class="step-line"></div>
    <div class="step-node"><span class="sn">2</span><span class="st-lbl">Address & Slot</span></div>
    <div class="step-line"></div>
    <div class="step-node"><span class="sn">3</span><span class="st-lbl">Payment</span></div>
  </div>
  <div class="checkout-grid">
    <div>
      ${!qt.hasInstall ? `<div class="free-ship-bar">${qt.freeShipLeft > 0 ? `Add <b>${rs(qt.freeShipLeft)}</b> more to unlock <b>FREE Express Delivery</b>!` : `${icon('checkCircle', 15)} <b>Unlocked!</b> You get FREE Express Delivery on this order.`}<div class="free-ship-track"><div class="free-ship-fill" style="width:${pct}%"></div></div></div>` : ''}
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
          <h2 style="margin:0">Shopping Cart (${cartCount()})</h2>
          <button type="button" class="btn-ghost btn-sm" onclick="if(confirm('Clear your cart?')){cartItems=[];persistCart();draw()}">Clear all</button>
        </div>
        ${cartItems.map((it, idx) => {
          const p = pBy(it.productId);
          return `<div class="cart-item">
            <img class="ci-img" src="${esc(it.photo || './media/cat_smartphone.svg')}" alt="">
            <div class="ci-mid">
              ${link('/product/' + it.productId, `<b>${esc(it.name)}</b>`)}
              <div class="small muted">${[it.variantLabel, it.color, p?.brand].filter(Boolean).map(esc).join(' · ')}</div>
              <div class="small ${p && canBuy(p) ? 'green' : 'red'}" style="margin-top:3px;font-weight:650">${p && canBuy(p) ? etaShort(p) : 'Currently unavailable — remove item'}</div>
              <div style="display:flex;align-items:center;gap:12px;margin-top:10px;flex-wrap:wrap">
                <div class="qty-box">
                  <button type="button" aria-label="Decrease quantity" onclick="updateQty(${idx},-1)">${icon('minus', 14)}</button>
                  <span>${it.qty}</span>
                  <button type="button" aria-label="Increase quantity" onclick="updateQty(${idx},1)">${icon('plus', 14)}</button>
                </div>
                <button type="button" class="btn-ghost btn-sm" onclick="toggleSave('${esc(it.productId)}',false);removeCartIdx(${idx})">${icon('heart', 13)} Save for later</button>
                <button type="button" class="btn-ghost btn-sm red" onclick="removeCartIdx(${idx})">${icon('trash', 13)} Remove</button>
              </div>
            </div>
            <div style="text-align:right" class="tabular">
              <b style="font-size:16px">${rs(it.price * it.qty)}</b>
              ${it.mrp > it.price ? `<div class="small muted" style="text-decoration:line-through">${rs(it.mrp * it.qty)}</div>` : ''}
            </div>
          </div>`;
        }).join('')}
      </div>
      ${upsells.length ? `<div class="sec-head"><div><h3>Complete Your Setup</h3><p class="small muted">Compatible accessories ready for same-day delivery</p></div></div><div class="grid">${upsells.map(prodCard).join('')}</div>` : ''}
    </div>
    <aside class="card summary-sticky">
      <h3 style="margin:0 0 10px">Order Summary</h3>
      ${renderCouponWidget(qt)}
      <div class="line"><span>Items MRP</span><span class="tabular">${rs(qt.mrpTotal)}</span></div>
      ${qt.savings ? `<div class="line"><span>Market Savings</span><span class="green tabular">−${rs(qt.savings)}</span></div>` : ''}
      ${qt.discount ? `<div class="line"><span>Coupon (${esc(qt.coupon)})</span><span class="green tabular">−${rs(qt.discount)}</span></div>` : ''}
      <div class="line"><span>${qt.hasInstall ? 'Scheduled Van + Install' : 'Express Delivery'}</span><span class="tabular ${qt.delivery === 0 ? 'green' : ''}">${qt.delivery === 0 ? 'FREE' : rs(qt.delivery)}</span></div>
      ${qt.platform ? `<div class="line"><span>Platform Fee</span><span class="tabular">${rs(qt.platform)}</span></div>` : ''}
      <div class="line total"><span>Total Payable</span><span>${rs(qt.total)}</span></div>
      <p class="small muted" style="margin:4px 0 14px">Includes approx. ${rs(qt.gstIncluded)} GST (CGST + SGST informational split).</p>
      <button type="button" class="btn-primary btn-lg btn-block" onclick="checkoutStep='address';go('/checkout')">Proceed to Checkout ${icon('arrowRight', 17)}</button>
      <div class="trust-pay"><span>🔒 Sandbox Secure</span><span>📦 Open-Box OTP</span><span>🧾 GST Specimen</span></div>
    </aside>
  </div>`;
}

function renderCouponWidget(qt) {
  return `<div class="coupon-box">
    <form class="coupon-row" onsubmit="event.preventDefault();applyCoupon(this.code.value)">
      <input name="code" placeholder="Enter coupon (e.g. VAPI100)" value="${esc(appliedCoupon)}">
      <button type="submit" class="btn-soft btn-sm">Apply</button>
      ${qt.coupon ? `<button type="button" class="btn-ghost btn-sm" onclick="appliedCoupon='';localStorage.removeItem('cellio.coupon');pendingKey='';draw()">Remove</button>` : ''}
    </form>
    <div class="coupon-chips">
      ${['FIRST50', 'VAPI100', 'CELLIO200', 'FESTIVE500'].map(c => `<button type="button" class="coupon-chip ${qt.coupon === c ? 'on' : ''}" onclick="applyCoupon('${c}')">${c}</button>`).join('')}
    </div>
  </div>`;
}
function applyCoupon(code) {
  const c = String(code || '').trim().toUpperCase();
  const cMap = data.coupons || { FIRST50: { amount: 50, min: 500 }, VAPI100: { amount: 100, min: 2000 }, CELLIO200: { amount: 200, min: 10000 }, FESTIVE500: { amount: 500, min: 35000 } };
  if (!cMap[c]) return msg('Unknown demo coupon. Try FIRST50, VAPI100, CELLIO200, or FESTIVE500.');
  const sub = cartSubtotal();
  if (sub < cMap[c].min) return msg(`${c} requires minimum cart value ${rs(cMap[c].min)}.`);
  appliedCoupon = c; localStorage.setItem('cellio.coupon', c); pendingKey = '';
  msg(`Applied ${c} · Saved ${rs(cMap[c].amount)} (demo offer)`); draw();
}

/* ===== MULTI-STEP CHECKOUT & PAYMENT PAGE ===== */
function renderCheckout() {
  if (!cartItems.length) { go('/cart'); return ''; }
  const qt = quoteTotals();
  const isPay = checkoutStep === 'payment';
  const curAddr = selAddr();
  return `
  <div class="step-bar">
    <a href="#/cart" class="step-node done"><span class="sn">${icon('check', 14)}</span><span class="st-lbl">Cart</span></a>
    <div class="step-line done"></div>
    <button type="button" style="border:0;background:transparent;padding:0" class="step-node ${isPay ? 'done' : 'active'}" onclick="checkoutStep='address';draw()"><span class="sn">${isPay ? icon('check', 14) : '2'}</span><span class="st-lbl">Address & Slot</span></button>
    <div class="step-line ${isPay ? 'done' : ''}"></div>
    <div class="step-node ${isPay ? 'active' : ''}"><span class="sn">3</span><span class="st-lbl">Payment</span></div>
  </div>
  <div class="checkout-grid">
    <div>
      ${!isPay ? renderAddressStep(qt, curAddr) : renderPaymentStep(qt, curAddr)}
    </div>
    <aside class="card summary-sticky">
      <h3 style="margin:0 0 10px">Order Summary (${cartCount()})</h3>
      <div style="max-height:230px;overflow:auto;margin-bottom:8px">
        ${cartItems.map(it => `<div class="sum-item">
          <img src="${esc(it.photo || './media/cat_smartphone.svg')}" alt="">
          <div class="si-txt"><b>${esc(it.name)}</b><small>Qty ${it.qty}${it.variantLabel ? ' · ' + esc(it.variantLabel) : ''}${it.color ? ' · ' + esc(it.color) : ''}</small></div>
          <b class="small tabular">${rs(it.price * it.qty)}</b>
        </div>`).join('')}
      </div>
      ${renderCouponWidget(qt)}
      <div class="line"><span>Subtotal</span><span class="tabular">${rs(qt.subtotal)}</span></div>
      ${qt.discount ? `<div class="line"><span>Coupon (${esc(qt.coupon)})</span><span class="green tabular">−${rs(qt.discount)}</span></div>` : ''}
      <div class="line"><span>${qt.hasInstall ? 'Van + Install' : 'Delivery'}</span><span class="tabular ${qt.delivery === 0 ? 'green' : ''}">${qt.delivery === 0 ? 'FREE' : rs(qt.delivery)}</span></div>
      ${qt.platform ? `<div class="line"><span>Platform Fee</span><span class="tabular">${rs(qt.platform)}</span></div>` : ''}
      <div class="line total"><span>Total Payable</span><span>${rs(qt.total)}</span></div>
      <p class="small muted" style="margin:4px 0 0">Incl. ~${rs(qt.gstIncluded)} GST (CGST+SGST) · ${esc(curAddr.area)}</p>
      <div class="sandbox-banner" style="margin-top:14px;margin-bottom:0;font-size:11.5px">${icon('shield', 15)} No Cellio custody · Direct/Provider simulation only · Zero real money moved.</div>
      <div class="trust-pay"><span>256-bit SSL Sandbox</span><span>Open-Box OTP</span><span>UPI / Cards / EMI</span></div>
    </aside>
  </div>`;
}

function renderAddressStep(qt, curAddr) {
  const slots = qt.hasInstall
    ? [['Tomorrow · 10 AM–1 PM', 'Scheduled Van + Install'], ['Tomorrow · 2 PM–6 PM', 'Scheduled Van + Install'], ['Day After · 10 AM–1 PM', 'Weekend-friendly Slot']]
    : [['Express · Today in 2–4 hrs', 'Fastest bike dispatch'], ['Evening · Today 6–9 PM', 'After-office slot'], ['Tomorrow · 9 AM–12 PM', 'Guaranteed morning']];
  if (!slots.some(s => s[0] === slot)) slot = slots[0][0];
  return `<div class="card" style="display:grid;gap:18px">
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">
      <h2 style="margin:0">1. Choose Delivery Address</h2>
      <button type="button" class="btn-soft btn-sm" onclick="openAddAddress()">${icon('plus', 14)} Add New Address</button>
    </div>
    <div class="addr-grid">
      ${addresses.map(a => `<button type="button" class="addr-card ${selAddrId === a.id ? 'on' : ''}" onclick="selAddrId='${esc(a.id)}';localStorage.setItem('cellio.selAddr',selAddrId);pendingKey='';draw()">
        <div style="display:flex;justify-content:space-between;width:100%"><span class="pill ${selAddrId === a.id ? 'pill-blue' : 'pill-dark'}">${esc(a.label)}</span>${selAddrId === a.id ? icon('checkCircle', 16, 'blue') : ''}</div>
        <b>${esc(a.name)}</b>
        <small>${esc(a.line1)}, ${esc(a.area)} – ${esc(a.pin)}</small>
        <small>Mobile: ${esc(a.mobile)}</small>
      </button>`).join('')}
    </div>

    <div>
      <h3 style="margin:0 0 10px">2. Pick Delivery Window</h3>
      <div class="slot-grid">
        ${slots.map(([t, s]) => `<button type="button" class="slot-card ${slot === t ? 'on' : ''}" onclick="slot='${esc(t)}';draw()">
          <b style="font-size:13px">${esc(t)}</b>
          <small class="muted">${esc(s)}</small>
        </button>`).join('')}
      </div>
    </div>

    <div style="border-top:1px solid var(--line);padding-top:14px">
      <label class="addon-row" style="border:0;padding:4px 0;background:transparent">
        <input type="checkbox" ${gstWanted ? 'checked' : ''} onchange="gstWanted=this.checked;draw()">
        <span><b>I want a GST Business Invoice</b> <small class="muted">(optional demo fields)</small></span>
      </label>
      ${gstWanted ? `<div class="form-grid" style="margin-top:10px">
        <label class="field">Company / Firm Name<input value="${esc(gstCompany)}" oninput="gstCompany=this.value" placeholder="e.g. Patel Traders Pvt Ltd"></label>
        <label class="field">GSTIN (15 characters)<input value="${esc(gstNumber)}" maxlength="15" oninput="gstNumber=this.value.toUpperCase()" placeholder="24ABCDE1234F1Z5"></label>
      </div>` : ''}
    </div>

    <button type="button" class="btn-primary btn-lg btn-block" onclick="checkoutStep='payment';draw()">Continue to Payment · ${rs(qt.total)} ${icon('arrowRight', 17)}</button>
  </div>`;
}

function makeFakeQr(seedText, size = 132) {
  let h = 2166136261;
  for (let i = 0; i < seedText.length; i++) { h ^= seedText.charCodeAt(i); h = Math.imul(h, 16777619); }
  const n = 21, cell = size / n;
  let rects = '';
  const finder = (ox, oy) => `<rect x="${ox*cell}" y="${oy*cell}" width="${7*cell}" height="${7*cell}" fill="#0b1f3a"/><rect x="${(ox+1)*cell}" y="${(oy+1)*cell}" width="${5*cell}" height="${5*cell}" fill="#fff"/><rect x="${(ox+2)*cell}" y="${(oy+2)*cell}" width="${3*cell}" height="${3*cell}" fill="#0b1f3a"/>`;
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    const inF = (r < 8 && c < 8) || (r < 8 && c >= n - 8) || (r >= n - 8 && c < 8);
    if (inF) continue;
    h ^= (r * 31 + c * 17); h = Math.imul(h, 16777619);
    if ((h >>> 0) % 2 === 0) rects += `<rect x="${c*cell}" y="${r*cell}" width="${cell+.3}" height="${cell+.3}" fill="#0b1f3a"/>`;
  }
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" xmlns="http://www.w3.org/2000/svg"><rect width="${size}" height="${size}" fill="#fff"/>${rects}${finder(0,0)}${finder(n-7,0)}${finder(0,n-7)}</svg>`;
}

function detectCardNet(num) {
  const d = num.replace(/\D/g, '');
  if (d.startsWith('4')) return 'VISA';
  if (/^(5[1-5]|2[2-7])/.test(d)) return 'MASTERCARD';
  if (/^(60|65|81|82)/.test(d)) return 'RUPAY';
  return 'CARD';
}
function fmtCardNum(v) { return v.replace(/\D/g, '').slice(0, 16).replace(/(.{4})/g, '$1 ').trim(); }

function renderPaymentStep(qt, curAddr) {
  const fmtTimer = `${String(Math.floor(qrSecs / 60)).padStart(2, '0')}:${String(qrSecs % 60).padStart(2, '0')}`;
  const cardFmt = fmtCardNum(cardNum) || '4532 •••• •••• 8842';
  const net = detectCardNet(cardNum);
  const banks = ['HDFC Bank', 'ICICI Bank', 'State Bank of India', 'Axis Bank', 'Kotak Mahindra', 'Bank of Baroda'];
  const emiRows = [[3, 0], [6, 15], [9, 15], [12, 16]];
  const lowestMo = Math.round((qt.total * (1 + 16 / 100)) / 12);
  const payOpts = [
    { key: 'upi', sub: 'upi-app', ico: 'qr', title: 'UPI (GPay, PhonePe, Paytm, QR)', desc: 'Instant · Zero demo convenience fee · Direct to merchant simulation', badge: 'RECOMMENDED' },
    { key: 'hosted', sub: 'card', ico: 'creditCard', title: 'Credit / Debit Card', desc: 'Visa, Mastercard, RuPay · 3D interactive preview (never stores raw card)', badge: '' },
    { key: 'hosted', sub: 'netbank', ico: 'bank', title: 'Net Banking', desc: 'HDFC, ICICI, SBI, Axis, Kotak, BOB & 15+ Indian banks', badge: '' },
    { key: 'emi', sub: 'emi', ico: 'calendar', title: 'EMI / No-Cost EMI (Preview)', desc: `Plans from ${rs(lowestMo)}/mo (12 mo) or 3 mo No-Cost* · P3 preview`, badge: 'PREVIEW' },
    { key: 'hosted', sub: 'wallet', ico: 'wallet', title: 'Wallets (Amazon Pay, Mobikwik)', desc: 'Simulated instant wallet debit', badge: '' },
    { key: 'cod', sub: 'cod', ico: 'banknote', title: 'Pay on Delivery (Open-Box Check)', desc: 'Inspect your sealed order at the doorstep, then pay via UPI/cash', badge: '' },
  ];
  const activeKey = paySub === 'upi-app' || paySub === 'upi-id' || paySub === 'upi-qr' ? 'upi' : paySub;

  return `<div class="card">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;flex-wrap:wrap;gap:8px">
      <div><h2 style="margin:0">Select Payment Method</h2><small class="muted">Delivering to ${esc(curAddr.line1)}, ${esc(curAddr.area)} · ${esc(slot)}</small></div>
      <button type="button" class="btn-ghost btn-sm" onclick="checkoutStep='address';draw()">← Change Address</button>
    </div>
    <div class="sandbox-banner">${icon('lock', 16)} <span><b>Sandbox Payment Simulation</b> — Zero real charges, card debits, or bank transfers occur. Use sample inputs only.</span></div>

    ${payOpts.map(o => {
      const isOn = (o.key === 'upi' && payMethod === 'upi') || (o.sub === paySub && payMethod === o.key);
      return `<div class="pay-opt ${isOn ? 'on' : ''}">
        <button type="button" class="pay-head" onclick="selectPay('${o.key}','${o.sub}')">
          <span class="pay-radio"></span>
          <span class="ph-ico">${icon(o.ico, 20)}</span>
          <span class="ph-txt"><b>${o.title} ${o.badge ? `<span class="pill ${o.badge === 'RECOMMENDED' ? 'pill-green' : 'pill-amber'}" style="margin-left:5px;font-size:9.5px">${o.badge}</span>` : ''}</b><small>${o.desc}</small></span>
        </button>
        ${isOn ? `<div class="pay-body">${renderPayDetail(o, qt, fmtTimer, cardFmt, net, banks, emiRows)}</div>` : ''}
      </div>`;
    }).join('')}

    <label class="addon-row" style="margin:12px 0;background:var(--bg)">
      <input type="checkbox" ${simFailOnce ? 'checked' : ''} onchange="simFailOnce=this.checked;simFailedAlready=false">
      <span class="small">QA Mode: Simulate a declined payment on first click (lets you test retry recovery)</span>
    </label>

    <button type="button" class="btn-primary btn-lg btn-block" onclick="submitCheckout(${qt.total})">
      ${icon('lock', 17)} ${payMethod === 'cod' ? `Confirm Pay-on-Delivery Order · ${rs(qt.total)}` : `Pay ${rs(qt.total)} Securely (Sandbox)`}
    </button>
  </div>`;
}

function selectPay(m, s) {
  payMethod = m; paySub = s; pendingKey = '';
  clearInterval(qrTimer);
  if (s === 'upi-qr') {
    qrSecs = 599;
    qrTimer = setInterval(() => {
      if (qrSecs > 0) qrSecs--;
      const el = $('#qrTimerTxt'); if (el) el.textContent = `${String(Math.floor(qrSecs / 60)).padStart(2, '0')}:${String(qrSecs % 60).padStart(2, '0')}`;
    }, 1000);
  }
  draw();
}

function renderPayDetail(o, qt, fmtTimer, cardFmt, net, banks, emiRows) {
  if (o.key === 'upi') {
    return `
      <div class="f-chips" style="margin:6px 0 12px">
        ${[['upi-app','UPI Apps'],['upi-id','Enter UPI ID'],['upi-qr','Scan QR Code']].map(([k,t]) => `<button type="button" class="f-chip ${paySub === k ? 'on' : ''}" onclick="selectPay('upi','${k}')">${t}</button>`).join('')}
      </div>
      ${paySub === 'upi-app' ? `<div class="upi-apps">${['Google Pay', 'PhonePe', 'Paytm', 'BHIM UPI'].map(a => `<button type="button" class="upi-app ${upiApp === a ? 'on' : ''}" onclick="upiApp='${a}';draw()">${a}</button>`).join('')}</div><p class="small muted">Selected: <b>${esc(upiApp)}</b> · Opens simulated UPI collect request on confirmation.</p>` :
        paySub === 'upi-id' ? `<div style="display:flex;gap:8px;flex-wrap:wrap"><input id="upiIn" placeholder="example@okaxis" value="${esc(upiId)}" oninput="upiId=this.value;upiVerified=false" style="flex:1;min-width:190px"><button type="button" class="btn-soft" onclick="verifyUpi()">Verify VPA</button></div>${upiVerified ? `<p class="small green" style="margin:6px 0 0;font-weight:700">${icon('checkCircle', 14)} Verified sandbox handle: ${esc(upiId)}</p>` : `<p class="small muted" style="margin:6px 0 0">Try any handle containing “@” (e.g. jayesh@okhdfcbank)</p>`}` :
        `<div class="qr-wrap"><div class="qr-box">${makeFakeQr('CELLIO-VAPI-' + qt.total)}</div><div style="flex:1;min-width:160px"><b style="font-size:15px">Scan to Pay ${rs(qt.total)}</b><p class="small muted" style="margin:4px 0 8px">Demo QR — do NOT scan with real money apps.</p><div class="small" style="font-weight:700;margin-bottom:6px">Expires in <span id="qrTimerTxt" class="orange tabular">${fmtTimer}</span></div><button type="button" class="btn-ghost btn-sm" onclick="copyText('cellio.demo@okaxis','Demo VPA copied')">${icon('copy', 13)} cellio.demo@okaxis</button></div></div>`}`;
  }
  if (o.sub === 'card') {
    return `
      <div class="card-scene"><div class="card-3d ${cardFlip ? 'flipped' : ''}" id="card3d">
        <div class="card-face">
          <div style="display:flex;justify-content:space-between;align-items:center"><div class="card-chip"></div><b style="font-size:14px;letter-spacing:1.2px">${net}</b></div>
          <div class="card-num" id="cvNum">${esc(cardFmt)}</div>
          <div class="card-meta"><div>Card Holder<b id="cvName">${esc(cardName || 'SAMPLE BUYER')}</b></div><div>Expires<b id="cvExp">${esc(cardExp || '12/29')}</b></div></div>
        </div>
        <div class="card-face back">
          <div class="card-strip"></div>
          <div class="card-cvv-bar" id="cvCvv">${esc(cardCvv ? '•'.repeat(cardCvv.length) : '•••')}</div>
          <p style="padding:0 20px;font-size:10px;opacity:.7;margin-top:auto">Sandbox preview only. Raw card details never leave this browser.</p>
        </div>
      </div></div>
      <div class="form-grid">
        <label class="field full">Card Number (Sample Only)<input inputmode="numeric" maxlength="19" placeholder="4532 0151 1283 8842" value="${esc(cardNum)}" oninput="this.value=cardNum=fmtCardNum(this.value);$('#cvNum').textContent=this.value||'4532 •••• •••• 8842';"></label>
        <label class="field full">Name on Card<input placeholder="SAMPLE BUYER" value="${esc(cardName)}" oninput="cardName=this.value.toUpperCase();$('#cvName').textContent=cardName||'SAMPLE BUYER'"></label>
        <label class="field">Expiry (MM/YY)<input maxlength="5" placeholder="12/29" value="${esc(cardExp)}" oninput="let v=this.value.replace(/\\D/g,'').slice(0,4);if(v.length>2)v=v.slice(0,2)+'/'+v.slice(2);this.value=cardExp=v;$('#cvExp').textContent=v||'12/29'"></label>
        <label class="field">CVV<input maxlength="4" type="password" inputmode="numeric" placeholder="•••" value="${esc(cardCvv)}" onfocus="cardFlip=true;$('#card3d')?.classList.add('flipped')" onblur="cardFlip=false;$('#card3d')?.classList.remove('flipped')" oninput="cardCvv=this.value.replace(/\\D/g,'').slice(0,4);$('#cvCvv').textContent=cardCvv?'•'.repeat(cardCvv.length):'•••'"></label>
      </div>`;
  }
  if (o.sub === 'netbank') {
    return `<div class="bank-grid">${banks.map(b => `<button type="button" class="bank-tile ${bankSel === b ? 'on' : ''}" onclick="bankSel='${b}';draw()">${b}</button>`).join('')}</div>
      <select onchange="bankSel=this.value" style="width:100%;margin-top:6px">${[...banks, 'Canara Bank', 'Punjab National Bank', 'Union Bank of India', 'IDFC FIRST Bank', 'IndusInd Bank', 'Yes Bank', 'Federal Bank'].map(b => `<option ${bankSel === b ? 'selected' : ''}>${b}</option>`).join('')}</select>`;
  }
  if (o.sub === 'emi') {
    return `<p class="small muted" style="margin:4px 0 8px">Illustrative partner EMI preview (not a credit offer). Confirm lender T&Cs before live launch.</p>
      <table class="emi-table"><thead><tr><th></th><th>Tenure</th><th>Interest</th><th>Monthly</th><th>Total Cost</th></tr></thead><tbody>
        ${emiRows.map(([m, rate]) => {
          const tot = Math.round(qt.total * (1 + (rate / 100) * (m / 12)));
          const mo = Math.round(tot / m);
          return `<tr class="${emiTenure === m ? 'sel' : ''}" onclick="emiTenure=${m};draw()" style="cursor:pointer"><td><input type="radio" name="emi" ${emiTenure === m ? 'checked' : ''} style="min-height:16px"></td><td>${m} mo</td><td>${rate === 0 ? 'No-Cost*' : rate + '% p.a.'}</td><td>${rs(mo)}/mo</td><td>${rs(tot)}</td></tr>`;
        }).join('')}
      </tbody></table>`;
  }
  if (o.sub === 'wallet') {
    return `<div class="upi-apps">${['Amazon Pay', 'Mobikwik', 'Freecharge', 'PhonePe Wallet'].map(w => `<button type="button" class="upi-app ${walletSel === w ? 'on' : ''}" onclick="walletSel='${w}';draw()">${w}</button>`).join('')}</div>`;
  }
  return `<p class="small muted" style="margin:6px 0 0">${icon('shield', 14, 'green')} Pay with UPI or cash at your doorstep <b>only after inspecting the sealed package</b> and verifying the item matches your order.</p>`;
}

function verifyUpi() {
  if (!/^[\w.-]+@[\w.-]+$/.test(upiId.trim())) return msg('Enter a valid UPI ID (e.g. name@okaxis).');
  upiVerified = true; msg('Sandbox UPI handle verified!'); draw();
}

async function submitCheckout(expectedTotal) {
  if (busy) return;
  if (paySub === 'upi-id' && !/^[\w.-]+@[\w.-]+$/.test(upiId.trim())) return msg('Enter and verify a valid UPI ID or switch to UPI Apps / QR.');
  const curAddr = selAddr();
  let paymentDetail = '';
  if (payMethod === 'upi') paymentDetail = paySub === 'upi-app' ? `UPI · ${upiApp}` : paySub === 'upi-id' ? `UPI · ${upiId.trim()}` : 'UPI · Dynamic Demo QR';
  else if (paySub === 'card') {
    const last4 = cardNum.replace(/\D/g, '').slice(-4) || '8842';
    paymentDetail = `${detectCardNet(cardNum)} •••• ${last4}`;
  } else if (paySub === 'netbank') paymentDetail = `Net Banking · ${bankSel}`;
  else if (paySub === 'wallet') paymentDetail = `Wallet · ${walletSel}`;
  else if (payMethod === 'emi') paymentDetail = `EMI Preview · ${emiTenure} months`;
  else paymentDetail = 'Pay on Delivery (Open-Box Check)';

  // Show realistic 3-stage processing modal
  dialog(`<div class="proc-box">
    <div class="spin"></div>
    <h3>Completing Your Demo Order</h3>
    <p class="muted small">Please do not refresh or pay again…</p>
    <div class="proc-steps">
      <div class="proc-step run" id="ps1">${icon('clock', 16)} Locking exact local inventory in Vapi…</div>
      <div class="proc-step" id="ps2">${icon('lock', 16)} Verifying ${esc(paymentDetail)}…</div>
      <div class="proc-step" id="ps3">${icon('store', 16)} Notifying local Vapi retailer…</div>
    </div>
  </div>`);
  busy = true;
  try {
    await new Promise(r => setTimeout(r, 550));
    $('#ps1').className = 'proc-step done'; $('#ps1').innerHTML = `${icon('checkCircle', 16)} Local stock reserved`;
    $('#ps2').className = 'proc-step run';
    await new Promise(r => setTimeout(r, 650));
    if (simFailOnce && !simFailedAlready) {
      simFailedAlready = true;
      pop.innerHTML = `<button class="close" onclick="pop.close()">${icon('x', 18)}</button><div class="proc-box">
        <div style="width:54px;height:54px;border-radius:50%;background:var(--red-s);color:var(--red);display:grid;place-items:center;margin:0 auto 12px">${icon('alert', 28)}</div>
        <h3>Simulated Payment Declined</h3>
        <p class="muted small">Bank gateway timed out (sandbox test). No order was charged and your cart is safely preserved.</p>
        <div style="display:flex;gap:10px;justify-content:center;margin-top:16px">
          <button class="btn-soft" onclick="pop.close()">Switch Method</button>
          <button class="btn-primary" onclick="pop.close();submitCheckout(${expectedTotal})">Retry Payment</button>
        </div>
      </div>`;
      return;
    }
    pendingKey ||= crypto.randomUUID();
    const res = await api('/api/action', {
      action: 'order', key: pendingKey, method: payMethod,
      items: cartItems.map(i => ({ productId: i.productId, qty: i.qty, variantId: i.variantId || '', color: i.color || '', ack: !!i.ack })),
      coupon: appliedCoupon, slot, paymentDetail,
      gstin: gstWanted ? gstNumber : '',
      customerName: curAddr.name,
      address: `${curAddr.line1}, ${curAddr.area} - ${curAddr.pin}`,
      expectedTotal
    });
    $('#ps2').className = 'proc-step done'; $('#ps2').innerHTML = `${icon('checkCircle', 16)} Payment channel verified (sandbox)`;
    $('#ps3').className = 'proc-step done'; $('#ps3').innerHTML = `${icon('checkCircle', 16)} Order #${esc(res.resultId)} placed!`;
    data = res;
    cartItems = []; persistCart(); pendingKey = ''; appliedCoupon = ''; localStorage.removeItem('cellio.coupon'); simFailedAlready = false;
    await new Promise(r => setTimeout(r, 450));
    pop.close();
    go('/track/' + res.resultId);
  } catch (e) {
    pop.close();
    msg(e.message);
  } finally { busy = false; }
}

/* ===== ORDER TRACKING, HANDOVER OTP & GST SPECIMEN INVOICE ===== */
const STEPS = ['placed', 'accepted', 'packed', 'picked', 'delivered'];
const STATES = { placed: 'Order Placed', accepted: 'Shop Confirmed', packed: 'QC Checked & Packed', picked: 'Out for Delivery', delivered: 'Delivered', closed: 'Completed', refunded: 'Refund Simulated', disputed: 'Under Review', rejected: 'Declined' };

function renderTrack(id) {
  const o = data.orders.find(x => x.id === id);
  if (!o) return `<div class="card" style="margin:26px auto;text-align:center"><h2>Order not found</h2>${link('/home', 'Back to Home', 'btn-primary')}</div>`;
  const idx = STEPS.indexOf(o.status);
  const bad = ['refunded', 'rejected', 'disputed'].includes(o.status);
  const items = Array.isArray(o.items) && o.items.length ? o.items : [{ name: o.name, qty: 1, price: o.price, hsn: '8517', gstRate: 18, variantLabel: o.spec }];

  return `
  <div class="track-hero ${bad ? 'warn' : ''}">
    <div class="track-check" style="${bad ? 'background:var(--amber)' : ''}">${icon(bad ? 'alert' : 'checkCircle', 28)}</div>
    <div style="flex:1;min-width:200px">
      <div class="small muted" style="font-weight:750">ORDER #${esc(o.id)} <button type="button" class="btn-ghost btn-sm" style="min-height:24px;padding:2px 7px;margin-left:4px" onclick="copyText('${esc(o.id)}','Order ID copied')">${icon('copy', 12)} Copy</button></div>
      <h1 style="margin:2px 0;font-size:25px">${esc(STATES[o.status] || o.status)}</h1>
      <div class="small muted">${esc(o.slot || 'Standard local slot')} · ${esc(o.address)}</div>
    </div>
    <button type="button" class="btn-soft no-print" onclick="render()">${icon('refresh', 15)} Refresh</button>
  </div>

  <div class="checkout-grid">
    <div style="display:grid;gap:18px">
      <div class="card">
        <h3 style="margin:0 0 12px">Live Order Progress</h3>
        <div class="timeline">
          ${STEPS.map((st, j) => `<div class="tl-row ${idx > j || o.status === 'closed' ? 'done' : ''} ${idx === j ? 'cur' : ''}">
            <span class="tl-dot">${icon(j <= idx || o.status === 'closed' ? 'check' : 'clock', 14)}</span>
            <div><b>${STATES[st]}</b><br><small class="muted">${st === 'placed' ? new Date(o.created).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }) : st === 'accepted' ? 'Seller confirmed exact unit' : st === 'packed' ? 'IMEI / QC check & tamper seal' : st === 'picked' ? 'Rider on the way inside Vapi zone' : 'Handover verified via OTP'}</small></div>
          </div>`).join('')}
        </div>
        ${idx === 3 ? `
          <div class="map-card">
            <svg viewBox="0 0 420 130" style="width:100%;display:block">
              <rect width="420" height="130" fill="#eaf2fb"/>
              <path d="M0 40 L420 20 M0 95 L420 112 M120 0 L150 130 M290 0 L265 130" stroke="#fff" stroke-width="8"/>
              <path d="M46 94 Q130 94 170 58 T366 44" fill="none" stroke="#1054db" stroke-width="5" stroke-dasharray="10 5"/>
              <circle cx="46" cy="94" r="9" fill="#0b1f3a"/><text x="46" y="118" text-anchor="middle" font-size="11" font-weight="700" fill="#334155">Shop</text>
              <circle cx="212" cy="55" r="11" fill="#ea580c" stroke="#fff" stroke-width="3"/><text x="212" y="36" text-anchor="middle" font-size="11" font-weight="800" fill="#c2410c">Rider (Demo)</text>
              <circle cx="366" cy="44" r="9" fill="#047857"/><text x="366" y="68" text-anchor="middle" font-size="11" font-weight="700" fill="#047857">You</text>
            </svg>
          </div>
          <div style="background:var(--blue-s);border:1.5px solid #93c5fd;border-radius:14px;padding:16px;text-align:center;margin-top:10px">
            <div class="small blue" style="font-weight:800;letter-spacing:.6px">HANDOVER VERIFICATION OTP (DEMO)</div>
            <div style="font-size:32px;font-weight:900;letter-spacing:7px;margin:4px 0" class="tabular">${esc(o.otp)}</div>
            <p class="small muted" style="margin:0 0 8px">Inspect box, seal & model first. Share OTP only if everything matches.</p>
            <form onsubmit="event.preventDefault();submitOtp('${esc(o.id)}',this)">
              <div class="otp-boxes">${[0,1,2,3,4,5].map(i => `<input maxlength="1" inputmode="numeric" aria-label="OTP digit ${i+1}" oninput="if(this.value&&this.nextElementSibling)this.nextElementSibling.focus()" onpaste="handleOtpPaste(event,this)">`).join('')}</div>
              <button type="submit" class="btn-primary btn-block">Verify OTP & Confirm Delivery</button>
            </form>
            <button type="button" class="btn-danger btn-sm" style="margin-top:10px" onclick="act('ticket',{orderId:'${esc(o.id)}',message:'Handover refused — requesting review.'},()=>go('/account'))">Refuse / Report a Problem</button>
          </div>` : ''}
        ${idx >= 0 && idx < 3 ? `<div style="margin-top:12px" class="no-print"><button type="button" class="btn-danger btn-sm" onclick="if(confirm('Cancel this order and restore stock?'))act('cancel',{id:'${esc(o.id)}'})">Cancel Order</button></div>` : ''}
        ${o.status === 'delivered' ? `<form class="no-print" style="margin-top:14px;display:flex;gap:8px;flex-wrap:wrap" onsubmit="event.preventDefault();act('return',{id:'${esc(o.id)}',reason:this.reason.value})"><input name="reason" required placeholder="Report a defect or request return…" style="flex:1;min-width:200px"><button class="btn-danger">Request Return</button></form>` : ''}
      </div>

      ${o.receipt ? renderInvoice(o, items) : `<div class="card no-print"><h3 style="margin:0 0 6px">GST Specimen Invoice</h3><p class="muted small" style="margin:0">Your printable invoice specimen becomes available immediately after delivery OTP verification.</p></div>`}
    </div>

    <aside class="card summary-sticky">
      <h3 style="margin:0 0 10px">Order Details</h3>
      ${items.map(it => `<div class="sum-item"><div class="si-txt"><b>${esc(it.name)}</b><small>Qty ${it.qty || 1}${it.variantLabel ? ' · ' + esc(it.variantLabel) : ''}${it.color ? ' · ' + esc(it.color) : ''}</small></div><b class="small tabular">${rs((it.price || o.price) * (it.qty || 1))}</b></div>`).join('')}
      <div class="line"><span>Payment Method</span><b>${esc(o.paymentDetail || o.method.toUpperCase())}</b></div>
      <div class="line"><span>Payment Ref</span><small class="tabular">${esc(o.paymentRef || '—')}</small></div>
      <div class="line"><span>Delivery</span><span class="tabular">${o.delivery ? rs(o.delivery) : 'FREE'}</span></div>
      ${o.discount ? `<div class="line"><span>Coupon (${esc(o.coupon)})</span><span class="green tabular">−${rs(o.discount)}</span></div>` : ''}
      <div class="line total"><span>Total Paid</span><span>${rs(o.total)}</span></div>
      <p class="small muted">Seller: ${esc(o.seller || 'Vapi Electronics Hub')} · Warranty: ${esc(o.warranty || 'See invoice')}</p>
      <div style="display:grid;gap:8px;margin-top:12px" class="no-print">
        ${link('/home', 'Continue Shopping →', 'btn-soft btn-block')}
        ${link('/account', 'Need Help?', 'btn-ghost btn-sm btn-block')}
      </div>
    </aside>
  </div>`;
}

function renderInvoice(o, items) {
  const cgst = Math.round((o.price - o.price / 1.18) / 2);
  return `<div class="invoice">
    <span class="inv-water">DEMO SPECIMEN · NOT A TAX INVOICE</span>
    <div class="inv-head">
      <div><img src="./media/logo.png" alt="Cellio" style="height:26px;margin-bottom:6px"><div class="small muted"><b>${esc(o.seller || 'Vapi Electronics Hub')}</b><br>Vapi, Valsad, Gujarat · GSTIN: 24AABCU9603R1ZM (Sample)</div></div>
      <div style="text-align:right"><b style="font-size:16px">TAX INVOICE SPECIMEN</b><div class="small muted">Invoice No: <b>${esc(o.receipt)}</b><br>Order: ${esc(o.id)}<br>Date: ${new Date(o.created).toLocaleDateString('en-IN')}</div></div>
    </div>
    <div class="small" style="margin-bottom:10px"><b>Bill To:</b> ${esc(o.customerName || 'Sample Buyer')} · ${esc(o.address)}${o.gstin ? ` · GSTIN: ${esc(o.gstin)}` : ''}</div>
    <table class="inv-table"><thead><tr><th>Item</th><th>HSN</th><th>Qty</th><th>Taxable</th><th>GST</th><th>Total</th></tr></thead><tbody>
      ${items.map(it => {
        const lineTot = (it.price || o.price) * (it.qty || 1);
        const tax = Math.round(lineTot - lineTot / (1 + (it.gstRate || 18) / 100));
        return `<tr><td>${esc(it.name)}</td><td>${esc(it.hsn || '8517')}</td><td>${it.qty || 1}</td><td>${rs(lineTot - tax)}</td><td>${rs(tax)}</td><td>${rs(lineTot)}</td></tr>`;
      }).join('')}
    </tbody></table>
    <div style="display:flex;justify-content:space-between;align-items:flex-end;flex-wrap:wrap;gap:14px">
      <div class="small muted">CGST (9%): ${rs(cgst)} · SGST (9%): ${rs(cgst)}<br>Payment: ${esc(o.paymentDetail || o.method)} · Ref: ${esc(o.paymentRef || 'DEMO')}<br><b>Specimen only — confirm real tax invoice with CA.</b></div>
      <div style="text-align:right"><b>Grand Total: ${rs(o.total)}</b><div class="no-print" style="margin-top:8px"><button type="button" class="btn-primary btn-sm" onclick="window.print()">${icon('print', 14)} Print / Save PDF</button></div></div>
    </div>
  </div>`;
}

function handleOtpPaste(e, el) {
  const txt = (e.clipboardData?.getData('text') || '').replace(/\D/g, '').slice(0, 6);
  if (!txt) return;
  e.preventDefault();
  const inputs = [...el.parentElement.querySelectorAll('input')];
  txt.split('').forEach((ch, i) => { if (inputs[i]) inputs[i].value = ch; });
}
function submitOtp(id, form) {
  const code = [...form.querySelectorAll('.otp-boxes input')].map(i => i.value).join('');
  if (code.length !== 6) return msg('Enter all 6 digits.');
  act('deliver', { id, otp: code });
}

/* ===== ACCOUNT, ORDERS & INFO ===== */
function renderAccount() {
  return `<div class="sec-head"><div><h1>My Account</h1><p>Manage delivery addresses, saved items, orders & demo support tickets</p></div></div>
  <div class="checkout-grid">
    <div style="display:grid;gap:18px">
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px"><h3 style="margin:0">Saved Delivery Addresses</h3><button type="button" class="btn-soft btn-sm" onclick="openAddAddress()">+ Add Address</button></div>
        <div class="addr-grid">
          ${addresses.map(a => `<div class="addr-card ${selAddrId === a.id ? 'on' : ''}" onclick="selAddrId='${esc(a.id)}';localStorage.setItem('cellio.selAddr',selAddrId);draw()">
            <span class="pill pill-blue">${esc(a.label)}</span><b>${esc(a.name)}</b><small>${esc(a.line1)}, ${esc(a.area)} – ${esc(a.pin)}</small><small>${esc(a.mobile)}</small>
          </div>`).join('')}
        </div>
      </div>
      <div class="card">
        <h3 style="margin:0 0 10px">Order History (${data.orders.length})</h3>
        ${data.orders.length ? data.orders.map(o => `<a class="line" href="#/track/${esc(o.id)}"><div><b>#${esc(o.id)} · ${esc(o.name)}</b><br><small class="muted">${new Date(o.created).toLocaleDateString('en-IN')} · ${rs(o.total)}</small></div><span class="pill ${o.status === 'delivered' || o.status === 'closed' ? 'pill-green' : 'pill-blue'}">${esc(STATES[o.status] || o.status)}</span></a>`).join('') : `<p class="muted small">No demo orders yet. ${link('/new', 'Browse phones →', 'blue')}</p>`}
      </div>
    </div>
    <div style="display:grid;gap:18px">
      <div class="card">
        <h3 style="margin:0 0 10px">Help & Support</h3>
        <form style="display:grid;gap:10px" onsubmit="event.preventDefault();act('ticket',{message:this.note.value},()=>{this.reset();msg('Ticket created!')})">
          <textarea name="note" rows="3" required placeholder="Describe your issue (never share OTP or UPI PIN)"></textarea>
          <button type="submit" class="btn-primary">Create Support Ticket</button>
        </form>
        <div style="margin-top:12px">${data.tickets.map(t => `<div class="line"><span>${esc(t.message)}</span><span class="pill ${t.resolved ? 'pill-green' : 'pill-amber'}">${t.resolved ? 'Resolved' : 'Open'}</span></div>`).join('')}</div>
      </div>
      <div class="card">
        <h3 style="margin:0 0 8px">Demo Session</h3>
        <p class="small muted">Public sandbox OTP is <b>123456</b>. Switch roles anytime from the top bar.</p>
        <form style="display:flex;gap:8px" onsubmit="event.preventDefault();api('/api/login',{role:'customer',otp:this.code.value}).then(x=>{token=x.token;msg('Session verified')}).catch(e=>msg(e.message))">
          <input name="code" placeholder="Demo OTP 123456" style="flex:1"><button class="btn-soft">Verify</button>
        </form>
      </div>
    </div>
  </div>`;
}

/* ===== MODALS ===== */
function openClip(id) {
  const vids = data.products.filter(p => p.video);
  const i = vids.findIndex(p => p.id === id);
  const p = vids[i] || pBy(id);
  if (!p) return;
  pop.className = 'theater';
  pop.innerHTML = `<button class="close" aria-label="Close" onclick="pop.close()">${icon('x', 18)}</button>
    <div class="theater-grid">
      <div class="theater-vid">
        <video playsinline autoplay loop muted controls poster="${esc(p.photo)}" src="${esc(p.video)}"></video>
        <div class="theater-speed">
          ${[0.5, 1, 1.5].map(sp => `<button type="button" class="${sp === 1 ? 'on' : ''}" onclick="const v=pop.querySelector('video');v.playbackRate=${sp};this.parentElement.querySelectorAll('button').forEach(b=>b.classList.remove('on'));this.classList.add('on')">${sp}×</button>`).join('')}
          <button type="button" onclick="const v=pop.querySelector('video');v.muted=!v.muted;this.textContent=v.muted?'Unmute':'Mute'">Unmute</button>
        </div>
      </div>
      <div class="theater-side">
        <span class="pill pill-orange" style="width:fit-content">REPICK VIDEO · ${i + 1} / ${vids.length}</span>
        <h3>${esc(p.name)}</h3>
        <div style="display:flex;align-items:baseline;gap:8px;font-variant-numeric:tabular-nums">
          <strong style="font-size:24px;color:#fff">${rs(p.price)}</strong>
          ${p.mrp > p.price ? `<span style="color:#94a3b8;text-decoration:line-through;font-size:13px">${rs(p.mrp)}</span>` : ''}
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <span class="pill pill-dark" style="border:1px solid rgba(255,255,255,.2)">${esc(p.grade || 'Good')} (${p.conditionScore || 86}/100)</span>
          <span class="pill pill-green">${p.batteryNum || 85}% Battery</span>
          <span class="pill pill-blue">${esc(p.maskedImei || '•••• 4821')}</span>
        </div>
        <p style="font-size:12.5px;color:#cbd5e1;line-height:1.5;margin:4px 0">${esc(p.defect || 'Demo footage only — verify exact unit & seal before sharing OTP.')}</p>
        <div style="font-size:12px;color:#94a3b8">${icon('store', 13)} ${esc(p.seller || 'Vapi Electronics Hub')}</div>
        <div style="display:flex;gap:8px;margin-top:6px;flex-wrap:wrap">
          <button type="button" class="btn-soft btn-sm" style="background:rgba(255,255,255,.12);color:#fff" onclick="openClip('${esc(vids[(i + vids.length - 1) % vids.length].id)}')">← Prev</button>
          ${link('/product/' + p.id, 'Open Passport & Buy', 'btn-orange btn-sm')}
          <button type="button" class="btn-soft btn-sm" style="background:rgba(255,255,255,.12);color:#fff" onclick="openClip('${esc(vids[(i + 1) % vids.length].id)}')">Next →</button>
        </div>
        <div class="theater-strip" aria-label="Switch RePick clip">
          ${vids.map(vp => `<button type="button" class="${vp.id === p.id ? 'on' : ''}" title="${esc(vp.name)}" onclick="openClip('${esc(vp.id)}')"><img src="${esc(vp.photo)}" alt="${esc(vp.name)}"></button>`).join('')}
        </div>
      </div>
    </div>`;
  if (!pop.open) pop.showModal();
  const v = pop.querySelector('video');
  v.onerror = () => { v.onerror = null; if (p.video?.startsWith('./media/') || p.video?.startsWith('./media/')) v.src = p.video.replace('.mp4', '.webm'); else msg('Video unavailable'); };
}

function openZoom(src, name) {
  dialog(`<h3>${esc(name)}</h3><img src="${esc(src)}" alt="${esc(name)}" style="max-height:70vh;margin:auto;object-fit:contain">`, true);
}

function openPinModal() {
  dialog(`<h3>Choose Delivery Area · Vapi</h3>
    <p class="small muted">Cellio serves a 5–25 km pilot radius around Vapi with same-day express delivery and scheduled installation slots.</p>
    <div style="display:flex;gap:8px;margin:12px 0"><input id="mPin" maxlength="6" inputmode="numeric" value="${esc(pinCode)}" placeholder="Enter 6-digit PIN" style="flex:1"><button class="btn-primary" onclick="checkPin($('#mPin').value);pop.close()">Check</button></div>
    <div style="display:grid;gap:6px">
      ${Object.entries(VAPI_PINS).map(([p, info]) => `<button type="button" class="addr-card ${pinCode === p ? 'on' : ''}" onclick="pinCode='${p}';localStorage.setItem('cellio.pin','${p}');const m=addresses.find(a=>a.pin==='${p}');if(m){selAddrId=m.id;localStorage.setItem('cellio.selAddr',selAddrId)};pop.close();msg('Location set to ${esc(info.zone)}');draw()"><b>${esc(info.zone)} · ${p}</b><small>${esc(info.eta)}</small></button>`).join('')}
    </div>`);
}

function openAddAddress() {
  dialog(`<h3>Add Delivery Address</h3>
    <form class="form-grid" onsubmit="event.preventDefault();saveNewAddress(this)">
      <label class="field">Full Name<input name="name" required placeholder="Your name (demo)"></label>
      <label class="field">Mobile<input name="mobile" required maxlength="12" placeholder="98250 00000"></label>
      <label class="field full">Flat / House / Society<input name="line1" required placeholder="House no, building, landmark"></label>
      <label class="field">Vapi Area<select name="area">${['Dungra, Vapi','Chala, Vapi','Gunjan, Vapi','GIDC, Vapi','Vapi Town','Sarigam','Pardi','Udvada'].map(a=>`<option>${a}</option>`).join('')}</select></label>
      <label class="field">PIN Code<input name="pin" required maxlength="6" inputmode="numeric" value="396195"></label>
      <label class="field full">Type<select name="label"><option>Home</option><option>Office</option><option>Other</option></select></label>
      <button type="submit" class="btn-primary field full">Save Address</button>
    </form>`);
}
function saveNewAddress(form) {
  const fd = new FormData(form);
  const a = { id: 'ad' + Date.now(), name: fd.get('name'), mobile: fd.get('mobile'), line1: fd.get('line1'), area: fd.get('area'), pin: fd.get('pin'), label: fd.get('label') };
  addresses = [a, ...addresses];
  selAddrId = a.id;
  localStorage.setItem('cellio.addrs', JSON.stringify(addresses));
  localStorage.setItem('cellio.selAddr', selAddrId);
  pop.close(); msg('Address saved'); draw();
}

function openEmiModal(price) {
  dialog(`<h3>EMI Plans Preview · ${rs(price)}</h3>
    <p class="sandbox-banner" style="font-size:11.5px">${icon('info', 14)} Planned P3 feature — illustrative lender math only, not a real loan offer.</p>
    <table class="emi-table"><thead><tr><th>Tenure</th><th>Interest</th><th>Monthly EMI</th><th>Total Payable</th></tr></thead><tbody>
      ${[[3,0],[6,15],[9,15],[12,16],[18,16.5]].map(([m, r]) => { const t = Math.round(price * (1 + (r / 100) * (m / 12))); return `<tr><td>${m} months</td><td>${r===0?'No-Cost*':r+'% p.a.'}</td><td><b>${rs(Math.round(t/m))}/mo</b></td><td>${rs(t)}</td></tr>`; }).join('')}
    </tbody></table>`);
}

function openExchangeModal(newPrice) {
  dialog(`<h3>Old Device Exchange Estimator</h3>
    <p class="sandbox-banner" style="font-size:11.5px">${icon('info', 14)} Planned P2 feature — illustrative valuation preview only. Not deducted in sandbox checkout.</p>
    <div style="display:grid;gap:10px">
      <label class="field">Device Brand<select id="exBrand" onchange="calcEx(${newPrice})"><option value="1">Apple iPhone</option><option value="0.72">Samsung Galaxy S/A</option><option value="0.6">OnePlus / Pixel</option><option value="0.45">Xiaomi / Vivo / OPPO / Realme</option></select></label>
      <label class="field">Original Tier<select id="exTier" onchange="calcEx(${newPrice})"><option value="22000">Flagship (₹60K+)</option><option value="12000">Mid-Range (₹25K–₹50K)</option><option value="6000">Budget (Under ₹20K)</option></select></label>
      <label class="field">Condition<select id="exCond" onchange="calcEx(${newPrice})"><option value="1">Flawless + Box & Bill</option><option value="0.82">Good · Minor Scratches</option><option value="0.55">Heavy Wear / Cracked Back</option></select></label>
      <div class="pdp-price-card" id="exOut" style="text-align:center"></div>
    </div>`);
  calcEx(newPrice);
}
function calcEx(np) {
  const v = Math.round(Number($('#exTier').value) * Number($('#exBrand').value) * Number($('#exCond').value) / 100) * 100;
  $('#exOut').innerHTML = `<div class="small muted">Estimated Trade-in Value</div><strong style="font-size:28px;color:var(--green)">Up to ${rs(v)}</strong><div class="small muted" style="margin-top:4px">Effective preview price: <b>${rs(Math.max(0, np - v))}</b></div>`;
}

function pickLanguage() {
  dialog(`<h3>Choose Language</h3><div style="display:grid;gap:8px">${[['en','English'],['hi','हिन्दी (Hindi)'],['gu','ગુજરાતી (Gujarati)']].map(([c,t]) => `<button type="button" class="${lang === c ? 'btn-primary' : 'btn-soft'}" onclick="localStorage.lang=lang='${c}';render()">${t}</button>`).join('')}</div><p class="small muted" style="margin-top:12px">Core menus and hero copy translate immediately. Detailed specs remain in English.</p>`);
}

/* ===== ACTIONS & ROUTER ===== */
async function act(action, body, done) {
  if (busy) return; busy = true;
  try {
    const res = await api('/api/action', { action, ...body });
    if (role !== 'customer') return;
    data = res;
    if (done) done(res); else draw();
  } catch (e) { msg(e.message); }
  finally { busy = false; }
}

function draw() {
  const parts = route.split('/').filter(Boolean);
  const k = parts[0] || 'home', arg = parts[1] || '';
  const active = data.orders.find(o => STEPS.slice(0, 4).includes(o.status));
  const infos = {
    about: ['About Cellio Vapi', 'Cellio connects Vapi buyers with verified local electronics retailers — keeping existing shop billing intact while offering transparent pricing, open-box OTP verification, and RePick video inspections.'],
    partner: ['Partner With Cellio', 'Own a mobile or electronics shop in Vapi? Try the Business dashboard to manage stock, inspect RePick units, accept orders, and track simulated settlements.'],
    policies: ['Draft Policies & Compliance', 'Sandbox preview only. Seller of record disclosures, GST/TCS treatment, return windows, warranty issuers, CEIR verification, and DPDP privacy notices await CA and legal review prior to any paid launch.'],
    contact: ['Help & Support', 'Create a local support ticket from your Account page. No external WhatsApp, SMS, or email messages are dispatched by this sandbox.']
  };
  let body = '';
  if (k === 'home') body = renderHome();
  else if (k === 'category') body = renderCatalog(arg || 'new');
  else if (['electronics', 'new', 'repick', 'accessories', 'reference', 'search', 'saved'].includes(k)) body = renderCatalog(k);
  else if (k === 'product') body = renderProduct(arg);
  else if (k === 'cart') body = renderCart();
  else if (k === 'checkout') body = renderCheckout();
  else if (k === 'track') body = renderTrack(arg);
  else if (k === 'account' || k === 'orders') body = renderAccount();
  else if (infos[k]) body = `<div class="card" style="margin:26px auto;max-width:740px"><h1>${esc(infos[k][0])}</h1><p class="muted" style="line-height:1.65">${esc(infos[k][1])}</p><div style="margin-top:16px">${link(k === 'partner' ? '/merchant/account' : '/account', k === 'partner' ? 'Open Cellio Business →' : 'Go to Account & Support →', 'btn-primary')}</div></div>`;
  else body = `<div class="card" style="margin:26px auto;text-align:center"><h2>Page not found</h2>${link('/home', 'Back to Home', 'btn-primary')}</div>`;

  const hasMobBuy = k === 'product' && canBuy(pBy(arg));
  app.innerHTML = `<div class="shop ${hasMobBuy ? 'has-mob-buy' : ''}">
    ${renderHeader()}
    <main class="wrap">${body}</main>
    ${renderFooter()}
    ${renderMobileNav()}
    ${active && !['track', 'checkout', 'product', 'home'].includes(k) ? link('/track/' + active.id, `${icon('truck', 16)} ${esc(STATES[active.status])} · Track →`, 'track-fab') : ''}
  </div>`;
  const selBrand = $('.rail .sel');
  if (selBrand) selBrand.parentNode.scrollLeft = Math.max(0, selBrand.offsetLeft - 60);
}

async function render() {
  const n = ++seq, prev = route;
  route = location.hash.slice(1) || '/home';
  if (prev !== route) {
    if (!route.startsWith('/search')) q = '';
    if (route.startsWith('/product/')) { selVarIdx = 0; selColor = ''; pdpImgIdx = 0; pdpTab = 'specs'; pdpAddons = []; pushRecent(route.split('/')[2]); }
    limit = 16;
  }
  if (pop.open) pop.close();
  window.scrollTo(0, 0);
  document.documentElement.scrollTop = 0;
  document.body.scrollTop = 0;
  document.documentElement.lang = lang;
  const next = /^\/merchant(\/|$)/.test(route) ? 'merchant' : /^\/central(\/|$)/.test(route) ? 'central' : 'customer';
  if (role !== next) { role = next; token = ''; data = null; }
  $('#demo').innerHTML = `<b>CELLIO DEMO</b>
    ${[['customer', 'Customer', '/home'], ['merchant', 'Business', '/merchant'], ['central', 'Central', '/central']].map(([r, t, p]) => link(p, t, role === r ? 'current' : '')).join('')}
    <button type="button" class="current" onclick="pickLanguage()">${lang.toUpperCase()} ▾</button>
    <button type="button" class="size" onclick="document.body.classList.toggle('phoneMode')">${icon('smartphone', 14)} Phone View</button>
    <span class="demo-pill">${icon('shield', 13)} Sandbox · No Real Charges</span>`;

  app.innerHTML = `<div class="wrap"><div class="loading-shell">${icon('sparkles', 28, 'blue')}<p>Loading Cellio Vapi electronics marketplace…</p></div></div>`;
  try {
    if (route.startsWith('/later/')) {
      const a = (await (await fetch('./later.json')).json())[route];
      if (n === seq && a) app.innerHTML = `<div class="shop wrap"><div class="card" style="margin:30px auto;max-width:720px"><span class="pill pill-amber">${esc(a[7])} · Planned Route Spec</span><h1 style="margin:8px 0">${esc(a[0])}</h1><p class="muted">${esc(a[3])}</p><p class="small"><b>QA Acceptance Criterion:</b> ${esc(a[9])}</p>${link('/home', '← Return to Live Storefront', 'btn-primary')}</div></div>`;
      return;
    }
    if (!token) { const x = await api('/api/login', { role, otp: '123456' }); if (n !== seq) return; token = x.token; }
    if (role !== 'customer') return await ops(role, route);
    const d = await api('/api/state');
    if (n !== seq) return;
    data = d;
    draw();
    if (route.startsWith('/product/')) api('/api/action', { action: 'event', event: 'product_view', productId: route.split('/')[2] }).catch(() => {});
  } catch (e) {
    if (n === seq) app.innerHTML = `<div class="wrap"><div class="card" style="margin:26px auto;text-align:center"><p>${esc(navigator.onLine ? e.message : 'Offline — reconnect to verify live stock.')}</p><button class="btn-primary" onclick="render()">Retry</button></div></div>`;
  }
}

window.onhashchange = render;
render();
setInterval(async () => {
  if (role !== 'customer' || !data || busy || document.hidden || !route.startsWith('/track/')) return;
  const n = seq;
  try { const d = await api('/api/state'); if (n === seq && JSON.stringify(d.orders) !== JSON.stringify(data.orders)) { data = d; draw(); } } catch {}
}, 5000);
if (false && location.protocol !== 'file:') navigator.serviceWorker.register('/sw.js').catch(() => {});
