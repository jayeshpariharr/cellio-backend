(() => {
const realFetch = window.fetch.bind(window);
const key = 'cellio.ghpages.v4', clone = x => JSON.parse(JSON.stringify(x));
const randomUUID = () => crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('');
const randomInt = (a, b) => Math.floor(a + Math.random() * (b - a));
const sessions = new Map();
if (!crypto.randomUUID) crypto.randomUUID = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('');
try { localStorage.getItem(key); } catch {
  const mem = Object.create(null);
  Object.defineProperty(window, 'localStorage', { value: Object.assign(mem, { getItem: k => mem[k] ?? null, setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => { delete mem[k]; } }) });
}
let store;
try { store = JSON.parse(localStorage.getItem(key)); } catch {}
store ||= { config: {}, products: {}, orders: {}, requests: {}, tickets: {}, audit: {}, outbox: {} };
window.addEventListener('storage', e => { if (e.key === key && e.newValue) store = JSON.parse(e.newValue); });
const get = (t, id) => clone(store[t][id] ?? null);
const put = (t, id, row) => store[t][id] = clone(row);
const list = t => clone(t === 'products' ? Object.values(store[t]) : Object.values(store[t]).reverse());
function tx(work) {
  const backup = clone(store);
  try {
    const v = work();
    try { localStorage.setItem(key, JSON.stringify(store)); } catch {}
    return v;
  } catch (e) { store = backup; throw e; }
}
function upload(src, video = false) {
  if (video && !src) return '';
  requireThat((video ? /^data:video\/(mp4|webm);base64,/ : /^data:image\/(png|jpeg|webp);base64,/).test(src), 'Unsupported local media.');
  return src;
}
const toRel = u => (typeof u === 'string' && u.startsWith('/media/')) ? '.' + u : u;
const roles = {
  customer:['order','cancel','deliver','return','ticket','event'],
  merchant:['accept','reject','pack','price','stock','repick','onboard','ticket','event'],
  central:['approve','assign','pickup','refund','settle','resolve','pricing','event']
};
const now=()=>new Date().toISOString();
function requireThat(ok,message,status=400){
  if(!ok) throw Object.assign(new Error(message),{status});
}
function str(x,max=120){
  requireThat(typeof x==='string' && x.trim().length>0 && x.length<=max,'Provide valid text (maximum '+max+' characters).');
  return x.trim();
}
function number(x, min=0, max=10000000) {
  requireThat(Number.isFinite(x)&&x>=min&&x<=max&&Math.abs(x*100-Math.round(x*100))<1e-5,'Invalid amount or percentage.');
  return x;
}
function bool(x){requireThat(typeof x==='boolean','Select yes or no.');return x;}
const paise=x=>Math.round(x*100);
const money=x=>Math.round(x)/100;
const category=(commission,delivery=99)=>({commission,delivery,platform:0,listing:0,subscription:0,ads:0});
const allCats=['new','repick','accessories','laptops','tablets','audio','wearables','tv','cooling','refrigerators','washing','kitchen','appliances','cameras','gaming','personal_care','smart_home'];
const initial={
  new:category(8,99),repick:category(2,99),accessories:category(0,99),
  laptops:category(5,199),tablets:category(6,99),audio:category(8,49),wearables:category(8,49),
  tv:category(6,299),cooling:category(6,399),refrigerators:category(5,399),washing:category(5,349),
  kitchen:category(8,99),appliances:category(7,149),cameras:category(5,199),gaming:category(6,149),
  personal_care:category(8,49),smart_home:category(8,99),
  rates:{upi:0,hosted:2,split:2,cod:0,emi:2},courier:80,support:0,returns:0
};
const COUPONS={
  FIRST50:{amount:50,min:500,label:'First order demo offer'},
  VAPI100:{amount:100,min:2000,label:'Vapi launch demo credit'},
  CELLIO200:{amount:200,min:10000,label:'Electronics demo saving'},
  FESTIVE500:{amount:500,min:35000,label:'Big electronics demo saving'}
};
function validatePricing(config){
  requireThat(config && typeof config==='object' && !Array.isArray(config),'Pricing fields missing.');
  const checkCat=(tpl,obj)=>{
    requireThat(obj && typeof obj==='object' && !Array.isArray(obj),'Pricing category fields missing.');
    return Object.fromEntries(Object.entries(tpl).map(([k,v])=>[k,number(obj[k],0,k==='commission'?100:10000000)]));
  };
  const out={};
  for(const k of allCats){
    const src=config[k]??initial[k];
    out[k]=checkCat(initial[k],src);
  }
  const rateSrc=config.rates??{};
  out.rates={};
  for(const m of ['upi','hosted','split','cod','emi']){
    const val=rateSrc[m]??initial.rates[m];
    out.rates[m]=number(val,0,100);
  }
  out.courier=number(config.courier,0,10000000);
  out.support=number(config.support,0,10000000);
  out.returns=number(config.returns,0,10000000);
  return out;
}
function getBand(config,cat){
  return config[cat] || initial[cat] || config.new || initial.new;
}
function calculate(p, method, config){
  const band=getBand(config,p.category);
  const rates=config.rates || initial.rates;
  requireThat(Object.hasOwn(rates,method),'Unknown payment method.');
  const base=paise(p.price), delivery=paise(band.delivery), platform=paise(band.platform);
  const total=base+delivery+platform;
  const basis=p.category==='new'?Math.max(0,base-paise(p.cost)):base;
  const commission=Math.round(basis*band.commission/100);
  const processing=Math.round(total*rates[method]/100);
  const expenses=processing+paise(config.courier)+paise(config.support)+paise(config.returns);
  return {price:p.price,delivery:band.delivery,platform:band.platform,total:money(total),
    commission:money(commission),payout:money(base-commission),processing:money(processing),
    margin:money(commission+delivery+platform-expenses),rate:rates[method]};
}
function computeCart(entries, method, config, couponCode){
  const rates=config.rates || initial.rates;
  requireThat(Object.hasOwn(rates,method),'Unknown payment method.');
  let subtotal=0,maxDelivery=0,maxPlatform=0,commission=0;
  for(const e of entries){
    const band=getBand(config,e.product.category);
    const lineBase=paise(e.unitPrice)*e.qty;
    subtotal+=lineBase;
    maxDelivery=Math.max(maxDelivery,paise(band.delivery));
    maxPlatform=Math.max(maxPlatform,paise(band.platform));
    const basis=e.product.category==='new'?Math.max(0,lineBase-paise(e.unitCost)*e.qty):lineBase;
    commission+=Math.round(basis*band.commission/100);
  }
  let discount=0,appliedCoupon='';
  if(couponCode){
    const code=String(couponCode).trim().toUpperCase();
    const c=COUPONS[code];
    if(c && subtotal>=paise(c.min)){discount=paise(c.amount);appliedCoupon=code;}
  }
  const delivery=subtotal>=paise(4999)&&maxDelivery<=paise(99)?0:maxDelivery;
  const total=Math.max(0,subtotal-discount+delivery+maxPlatform);
  const processing=Math.round(total*rates[method]/100);
  const expenses=processing+paise(config.courier)+paise(config.support)+paise(config.returns);
  return {
    price:money(subtotal),discount:money(discount),coupon:appliedCoupon,
    delivery:money(delivery),platform:money(maxPlatform),total:money(total),
    commission:money(commission),payout:money(subtotal-commission),
    processing:money(processing),margin:money(commission+delivery+maxPlatform-discount-expenses),
    rate:rates[method]
  };
}
// Replace these synthetic adapters only after a provider agreement and compliance review.
// Never accept a browser redirect or a screenshot as evidence of live payment.
const providers=Object.fromEntries(['upi','hosted','split','cod','emi'].map(method=>[method,{
  capture(id){return {method,paid:method!=='cod',payment:method==='cod'?'simulated_cod':'simulated_capture',paymentRef:'DEMO-'+method.toUpperCase()+'-'+id}},
  refund(o){return {paid:false,payment:'simulated_refund',refundRef:'DEMO-R-'+o.id}},
  settle(o){return {settled:true,payoutRef:(method==='upi'?'DEMO-RECON-':'DEMO-S-')+o.id,settledAt:now()}}
}]));


let initPromise;
let seedData = [], laterData = {};
function initSeed(){ if(!get('config','pricing'))tx(()=>{
    const input=seedData;
    for(const p of input){
      requireThat(p.id!=null&&!get('products',p.id),'Duplicate or missing seed ID.');
      put('products',p.id,{...p,id:String(p.id),price:Number(p.price||0),cost:Number(p.cost||0),
        stock:Number(p.stock||0),active:p.active??(p.stock>0&&p.price>0)});
    }
    put('config','merchant',{name:'Vapi Electronics Hub',approved:true});
    put('config','pricing',initial);
  }); }

  const merchant=()=>get('config','merchant'),pricing=()=>get('config','pricing');
  function entry(table,fields){
    const id=randomUUID();put(table,id,{id,...fields,created:now()});return id;
  }
  const audit=(role,action,detail)=>entry('audit',{role,action,detail});
  function state(role){
    const buyer=role==='customer',central=role==='central',m=merchant(),cfg=pricing();
    const products=list('products').map(p=>{
      if(!buyer)return {...p,active:!!(p.active&&p.stock>0&&p.price>0)};
      const {cost,serial,...safe}=p;
      if(safe.variants)safe.variants=safe.variants.map(({cost:vc,...vs})=>vs);
      return {...safe,active:!!(m.approved&&p.active&&p.stock>0&&p.price>0)};
    });
    const orders=list('orders').map(o=>{
      const {otp,attempts,commission,rate,margin,processing,payout,settledAt,payoutRef,settled,...shared}=o;
      if(buyer)return {...shared,...(o.status==='picked'?{otp}:{})};
      delete shared.address;
      return {...shared,commission,payout,settled,settledAt,payoutRef,
        commissionDue:o.method==='upi'&&o.paid&&!settled?commission:0,
        payoutInstruction:o.method==='upi'?'reconcile_direct_only':'provider_simulation',...(central?{rate,margin,processing}:{})};
    });
    const safePricing=buyer
      ? Object.fromEntries(allCats.map(c=>[c,{delivery:getBand(cfg,c).delivery,platform:getBand(cfg,c).platform}]))
      : cfg;
    return {products,orders,tickets:list('tickets').filter(t=>central||t.role===role),
      merchant:buyer?{approved:m.approved}:m,
      pricing:safePricing,coupons:buyer?COUPONS:undefined,
      outbox:buyer?[]:list('outbox'),audit:central?list('audit').slice(0,300):[]};
  }
  function action(role,x){
    const a=x.action;
    requireThat(roles[role].includes(a),'Action not available to your demo role.',403);
    const product=id=>{
      const p=get('products',id);requireThat(p,'Item not found.',404);return p;
    };
    let id=String(x.id||'');
    if(a==='event'){
      audit(role,str(x.event,64),String(x.productId||'').slice(0,64));return;
    }
    if(a==='pricing')put('config','pricing',validatePricing(x.pricing));
    else if(a==='approve')put('config','merchant',{...merchant(),approved:bool(x.approved)});
    else if(a==='onboard')put('config','merchant',{name:str(x.name,80),approved:false});
    else if(a==='ticket'){
      if(x.orderId)requireThat(get('orders',x.orderId),'Unknown order.',404);
      id=entry('tickets',{role,message:str(x.message,600),orderId:x.orderId||'',resolved:false});
    }else if(a==='resolve'){
      const t=get('tickets',id);requireThat(t,'Unknown ticket.',404);put('tickets',id,{...t,resolved:true});
    }else if(a==='repick'){
      requireThat(merchant().approved,'Store approval required.',409);
      requireThat(x.imei==='Checked'&&x.inspection==='Passed','Finish IMEI and inspection checks first.',409);
      id='RP-'+randomUUID().slice(0,8);
      const p={id,brand:str(x.brand),name:str(x.name),spec:str(x.spec,240),category:'repick',type:'Smartphone',
        price:number(x.price,1),mrp:Math.round(number(x.price,1)*1.3),cost:number(x.cost),stock:1,active:true,
        photo:upload(x.photo),video:upload(x.video,true),battery:number(x.battery,1,100),batteryNum:number(x.battery,1,100),
        defect:str(x.defect,300),warranty:str(x.warranty),grade:str(x.grade),imei:'Checked',inspection:'Passed',
        conditionScore:x.grade==='Excellent'?92:x.grade==='Good'?87:78,deliveryType:'express',hsn:'8517',gstRate:18,
        seller:merchant().name};
      put('products',id,p);
    }else if(a==='stock'||a==='price'){
      requireThat(merchant().approved,'Store approval required.',409);
      const p=product(id);
      requireThat(p.stock>0,'Reserved, sold or catalogue-only unit.',409);
      if(a==='price')p.price=number(x.price,1);
      else p.active=bool(x.active);
      put('products',id,p);
    }else if(a==='order'){
      const key=str(x.key,160),address=str(x.address,350),method=str(x.method,12);
      const isMulti=Array.isArray(x.items)&&x.items.length>0;
      const rawItems=isMulti?x.items:[{productId:x.productId,qty:1,variantId:x.variantId||'',color:x.color||'',ack:x.ack}];
      const fingerprint=JSON.stringify(isMulti?[rawItems.map(i=>[i.productId,i.qty,i.variantId||'',i.color||'']),method,address,x.coupon||'',x.expectedTotal]:[String(x.productId),method,address,x.expectedTotal]);
      const prev=get('requests',key);
      if(prev){
        requireThat(prev.fingerprint===fingerprint,'This request belongs to a different checkout.',409);
        return prev.orderId;
      }
      requireThat(merchant().approved,'Store temporarily unavailable for delivery.',409);
      const resolved=[];
      for(const ri of rawItems){
        const p=product(ri.productId);
        const qty=Math.floor(Number(ri.qty||1));
        requireThat(qty>=1&&qty<=10,'Invalid quantity.');
        requireThat(p.active&&p.stock>=qty&&p.price>0&&p.type!=='Feature phone','Unavailable for delivery. Refresh the catalogue.',409);
        if(p.category==='repick')requireThat(ri.ack===true||x.ack===true,'Review this phone’s condition before continuing.');
        let unitPrice=p.price,unitCost=p.cost,variantLabel='';
        if(ri.variantId&&Array.isArray(p.variants)){
          const v=p.variants.find(vv=>vv.id===ri.variantId);
          requireThat(v,'Selected variant unavailable.',409);
          unitPrice=v.price;unitCost=v.cost??Math.round(v.price*0.95);variantLabel=v.label;
        }
        resolved.push({product:p,qty,unitPrice,unitCost,variantId:ri.variantId||'',variantLabel,color:String(ri.color||'').slice(0,40)});
      }
      const amounts=isMulti
        ? computeCart(resolved,method,pricing(),x.coupon)
        : {...calculate({...resolved[0].product,price:resolved[0].unitPrice,cost:resolved[0].unitCost},method,pricing()),discount:0,coupon:''};
      requireThat(number(x.expectedTotal)===amounts.total,'Total changed. Review the latest quote.',409);
      const primary=resolved[0].product;
      const prefix=({new:'N-',repick:'R-',accessories:'A-'})[primary.category]||'E-';
      id=prefix+(101+list('orders').length);
      const orderItems=resolved.map(r=>({
        productId:r.product.id,name:r.product.name,spec:r.product.spec,variantLabel:r.variantLabel,
        color:r.color,qty:r.qty,price:r.unitPrice,hsn:r.product.hsn||'8517',gstRate:r.product.gstRate||18,
        category:r.product.category,photo:r.product.photo||''
      }));
      const o={id,productId:primary.id,name:resolved.length>1?primary.name+' + '+(resolved.length-1)+' more':primary.name,
        spec:[resolved[0].variantLabel,resolved[0].color].filter(Boolean).join(' · ')||primary.spec,
        warranty:primary.warranty,category:primary.category,seller:primary.seller||'Vapi Electronics Hub',
        items:orderItems,slot:String(x.slot||'').slice(0,80),paymentDetail:String(x.paymentDetail||'').slice(0,80),
        gstin:String(x.gstin||'').slice(0,20),customerName:String(x.customerName||'').slice(0,80),
        address,created:now(),updated:now(),status:'placed',receipt:'',reason:'',assigned:false,settled:false,
        ...amounts,...providers[method].capture(id)};
      for(const r of resolved){
        const fresh=get('products',r.product.id);
        fresh.stock-=r.qty;
        put('products',fresh.id,fresh);
      }
      put('orders',id,o);
      put('requests',key,{fingerprint,orderId:id});
      entry('outbox',{orderId:id,message:'New demo order '+id+' · '+o.name+'. Open Cellio Business to review.',channel:'WhatsApp',status:'Draft'});
    }else{
      const o=get('orders',id);requireThat(o,'Unknown order.',404);
      const valid=(...states)=>requireThat(states.includes(o.status),'Order changed. Refresh and try again.',409);
      if(a==='accept'){
        valid('placed');requireThat(merchant().approved,'Store approval required.',409);o.status='accepted';
      }else if(a==='pack'){
        valid('accepted');requireThat(x.checked===true,'Check the unit before packing.');o.status='packed';
      }else if(a==='assign'){
        valid('accepted','packed');o.assigned=true;
      }else if(a==='pickup'){
        valid('packed');requireThat(o.assigned,'Assign a rider first.',409);
        o.status='picked';o.otp=String(randomInt(100000,1000000));o.attempts=0;
      }else if(a==='deliver'){
        valid('picked');
        requireThat(o.attempts<5,'Code locked. Contact support.',429);
        if(String(x.otp)!==o.otp){
          o.attempts++;put('orders',id,o);audit(role,'otp_mismatch',id);
          return {error:'Incorrect delivery code.'};
        }
        o.status='delivered';o.receipt='DEMO-'+id;if(o.method==='cod'){o.paid=true;o.payment='simulated_cod_collected';}delete o.otp;
      }else if(a==='return'){
        valid('delivered');o.reason=str(x.reason,500);o.status='disputed';
        entry('tickets',{role,message:o.reason,orderId:id,resolved:false});
      }else if(a==='settle'){
        valid('delivered');requireThat(o.paid&&!o.settled,'Payout unavailable.',409);
        Object.assign(o,providers[o.method].settle(o));o.status='closed';
      }else if(['cancel','reject','refund'].includes(a)){
        if(a==='cancel')valid('placed','accepted','packed');
        if(a==='reject')valid('placed','accepted');
        if(a==='refund')valid('placed','accepted','packed','disputed');
        if(o.status!=='disputed'){
          const toRestore=Array.isArray(o.items)&&o.items.length?o.items:[{productId:o.productId,qty:1}];
          for(const it of toRestore){
            const p=get('products',it.productId);
            if(p){p.stock+=(it.qty||1);put('products',p.id,p);}
          }
        }
        o.reason=x.reason?str(x.reason,500):a;
        o.status=a==='reject'?'rejected':'refunded';Object.assign(o,providers[o.method].refund(o));
      }else requireThat(false,'Unknown action.');
      o.updated=now();put('orders',id,o);
      entry('outbox',{orderId:id,message:'Demo order '+id+' · '+o.status,channel:'WhatsApp',status:'Draft'});
    }
    audit(role,a,id);return id;
  }
  
const send = (obj, status = 200) => ({ status, ok: status === 200, json: async () => obj });
const canMp4 = !!document.createElement('video').canPlayType('video/mp4');
initPromise = (async () => {
  const [sr, lr] = await Promise.all([realFetch('./seed.json?v=4'), realFetch('./later.json?v=4')]);
  seedData = await sr.json();
  laterData = await lr.json();
  initSeed();
})();
window.fetch = async (path, opts = {}) => {
  const pStr = String(path);
  if (!pStr.startsWith('/api/') && !pStr.endsWith('later.json')) return realFetch(path, opts);
  try {
    await initPromise;
    const x = JSON.parse(opts.body || '{}');
    if (pStr.endsWith('later.json')) return send(laterData);
    if (pStr === '/api/login') {
      requireThat(Object.hasOwn(roles, x.role) && String(x.otp) === '123456', 'Invalid demo code or role.', 401);
      const token = randomUUID(); sessions.set(token, x.role); return send({ token, role: x.role });
    }
    const role = sessions.get(opts.headers?.Authorization?.split(' ')[1]);
    requireThat(role, 'Sign in to the demo', 401);
    requireThat(['/api/state', '/api/action'].includes(pStr), 'Static demo only', 404);
    const resultId = pStr === '/api/action' ? tx(() => action(role, x)) : undefined;
    if (resultId?.error) return send(resultId, 400);
    const view = state(role);
    for (const p of view.products) {
      p.photo = toRel(p.photo);
      if (Array.isArray(p.galleryPhotos)) p.galleryPhotos = p.galleryPhotos.map(g => ({ ...g, src: toRel(g.src) }));
      if (p.video) p.video = toRel(canMp4 ? p.video : p.video.replace('.mp4', '.webm'));
    }
    for (const o of (view.orders || [])) {
      if (Array.isArray(o.items)) for (const it of o.items) it.photo = toRel(it.photo);
    }
    return send({ ...view, resultId });
  } catch (e) { return send({ error: e.message }, e.status || 400); }
};
})();
