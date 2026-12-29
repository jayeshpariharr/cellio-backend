/**
 * Deterministic "Find My Device" recommendation engine.
 * Parses natural-language Indian buyer queries (budget, purpose, delivery window, condition)
 * and ranks ONLY real in-stock catalogue items with honest reasons & limitations.
 * Requires ZERO external AI API keys.
 */

export function parseDeviceQuery(rawQuery = '') {
  const q = String(rawQuery || '').toLowerCase();
  const parsed = {
    budgetMinPaise: null,
    budgetMaxPaise: null,
    purposeTags: [],
    maxDeliveryMins: null,
    conditionPreference: 'any', // new | repick | any
  };

  // Match "15k to 20k", "15000-20000", "₹15,000 - ₹20,000"
  const rangeMatch = q.match(/(?:₹|rs\.?\s*)?(\d{1,3}(?:,\d{3})*|\d+)\s*(k)?\s*(?:-|to)\s*(?:₹|rs\.?\s*)?(\d{1,3}(?:,\d{3})*|\d+)\s*(k)?/);
  if (rangeMatch) {
    const a = Number(rangeMatch[1].replace(/,/g, '')) * (rangeMatch[2] ? 1000 : 1);
    const b = Number(rangeMatch[3].replace(/,/g, '')) * (rangeMatch[4] ? 1000 : 1);
    parsed.budgetMinPaise = Math.min(a, b) * 100;
    parsed.budgetMaxPaise = Math.max(a, b) * 100;
  } else {
    const underMatch = q.match(/(?:under|below|max|budget|within)\s*(?:₹|rs\.?\s*)?(\d{1,3}(?:,\d{3})*|\d+)\s*(k)?/);
    if (underMatch) {
      const val = Number(underMatch[1].replace(/,/g, '')) * (underMatch[2] ? 1000 : 1);
      parsed.budgetMaxPaise = val * 100;
    } else {
      const singleK = q.match(/\b(\d{1,3})\s*k\b/);
      if (singleK) {
        parsed.budgetMaxPaise = Number(singleK[1]) * 1000 * 100;
      }
    }
  }

  // Delivery urgency
  if (/\b(urgent|emergency|today|same day|asap|right now|minutes|1 hour|60 min)\b/.test(q)) {
    parsed.maxDeliveryMins = 60;
  } else if (/\b(2 hour|fast)\b/.test(q)) {
    parsed.maxDeliveryMins = 120;
  }

  // Purpose tags
  if (/\b(gam|bgmi|cod|fps|performance|iqoo|snapdragon)\b/.test(q)) parsed.purposeTags.push('gaming');
  if (/\b(battery|power|backup|mah|long lasting|travel)\b/.test(q)) parsed.purposeTags.push('battery');
  if (/\b(camera|photo|selfie|video|vlog|reel)\b/.test(q)) parsed.purposeTags.push('camera');
  if (/\b(flagship|premium|iphone|pro|ultra)\b/.test(q)) parsed.purposeTags.push('flagship');
  if (/\b(student|study|daily|office|calling|basic|budget)\b/.test(q)) parsed.purposeTags.push('daily');

  // Condition
  if (/\b(used|repick|second hand|pre-owned|previously owned)\b/.test(q)) parsed.conditionPreference = 'repick';
  else if (/\b(new|sealed|brand new)\b/.test(q)) parsed.conditionPreference = 'new';

  return parsed;
}

export function recommendDevices({ query, structured = {}, catalogueProducts, b2cListings }) {
  const parsed = parseDeviceQuery(query);
  const budgetMin = structured.budgetMinPaise ?? parsed.budgetMinPaise;
  const budgetMax = structured.budgetMaxPaise ?? parsed.budgetMaxPaise;
  const maxEta = structured.maxDeliveryMins ?? parsed.maxDeliveryMins;
  const condPref = structured.conditionPreference || parsed.conditionPreference || 'any';
  const tags = Array.isArray(structured.purposeTags) && structured.purposeTags.length > 0
    ? structured.purposeTags
    : parsed.purposeTags;

  const grouped = new Map();
  for (const l of b2cListings) {
    if (l.moderationStatus !== 'approved' || l.availableQty <= 0) continue;
    const isRepick = String(l.conditionGrade || '').toLowerCase().includes('repick') || String(l.conditionGrade || '').toLowerCase() !== 'new';
    if (condPref === 'new' && isRepick) continue;
    if (condPref === 'repick' && !isRepick) continue;
    const existing = grouped.get(l.productId);
    if (!existing) {
      grouped.set(l.productId, {
        productId: l.productId,
        minPricePaise: l.publicPricePaise,
        maxPricePaise: l.publicPricePaise,
        fastestEtaMins: Number(l.deliveryEtaMins) || 45,
        offerCount: 1,
        conditionSample: l.conditionGrade,
        listingId: l.id,
      });
    } else {
      existing.minPricePaise = Math.min(existing.minPricePaise, l.publicPricePaise);
      existing.maxPricePaise = Math.max(existing.maxPricePaise, l.publicPricePaise);
      existing.fastestEtaMins = Math.min(existing.fastestEtaMins, Number(l.deliveryEtaMins) || 45);
      existing.offerCount += 1;
    }
  }

  const candidates = [];
  for (const prod of catalogueProducts) {
    const agg = grouped.get(prod.id);
    if (!agg) continue;

    let score = 50;
    const reasons = [];
    const limitations = [];

    if (budgetMax != null) {
      if (agg.minPricePaise <= budgetMax && (budgetMin == null || agg.minPricePaise >= budgetMin * 0.85)) {
        score += 25;
        reasons.push(`Fits within budget (starting ₹${(agg.minPricePaise / 100).toLocaleString('en-IN')})`);
      } else if (agg.minPricePaise > budgetMax) {
        score -= Math.min(30, Math.round((agg.minPricePaise - budgetMax) / Math.max(1, budgetMax) * 40));
        limitations.push(`Starts ₹${((agg.minPricePaise - budgetMax) / 100).toLocaleString('en-IN')} above stated max budget`);
      } else {
        score += 10;
        reasons.push(`Below budget range (₹${(agg.minPricePaise / 100).toLocaleString('en-IN')})`);
      }
    } else {
      reasons.push(`Available locally from ₹${(agg.minPricePaise / 100).toLocaleString('en-IN')}`);
    }

    const pTags = Array.isArray(prod.purposeTags) ? prod.purposeTags : [];
    const matchedTags = tags.filter((t) => pTags.includes(t));
    if (matchedTags.length > 0) {
      score += matchedTags.length * 15;
      reasons.push(`Matches purpose: ${matchedTags.join(', ')}`);
    } else if (tags.length > 0) {
      limitations.push(`Not specifically tagged for ${tags.join(', ')}`);
    }

    if (maxEta != null) {
      if (agg.fastestEtaMins <= maxEta) {
        score += 15;
        reasons.push(`Fastest local ETA ~${agg.fastestEtaMins} min`);
      } else {
        score -= 10;
        limitations.push(`Fastest local ETA is ~${agg.fastestEtaMins} min (above ${maxEta} min target)`);
      }
    } else {
      reasons.push(`Earliest local delivery/pickup ~${agg.fastestEtaMins} min`);
    }

    if (agg.offerCount >= 3) {
      score += 8;
      reasons.push(`${agg.offerCount} local shops competing on price`);
    } else {
      reasons.push(`${agg.offerCount} local shop offer(s) available`);
    }

    if (!prod.verifiedSpecsAvailable) {
      limitations.push('Confirm exact RAM/storage & box contents with seller before paying');
    }

    candidates.push({
      productId: prod.id,
      brand: prod.brand,
      modelName: prod.modelName,
      category: prod.category,
      referenceImageUrl: prod.referenceImageUrl,
      purposeTags: pTags,
      startingPricePaise: agg.minPricePaise,
      fastestEtaMins: agg.fastestEtaMins,
      offerCount: agg.offerCount,
      condition: agg.conditionSample,
      matchScore: Math.max(0, Math.min(100, score)),
      reasons,
      limitations,
    });
  }

  candidates.sort((a, b) => b.matchScore - a.matchScore || a.startingPricePaise - b.startingPricePaise);

  return {
    engine: 'deterministic-rules-v1',
    note: 'Deterministic local catalogue matcher (no external AI API). Shows only real in-stock listings.',
    interpretedFilters: {
      budgetMinPaise: budgetMin,
      budgetMaxPaise: budgetMax,
      maxDeliveryMins: maxEta,
      purposeTags: tags,
      conditionPreference: condPref,
    },
    recommendations: candidates.slice(0, 5),
  };
}
