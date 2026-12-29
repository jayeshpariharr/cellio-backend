/**
 * Explainable Fair Ranking Engine for Cellio Canonical Product Grouping.
 *
 * Weights sum to 100 and can be configured dynamically by Platform Admin.
 * Keeps sponsored ad slots strictly separate from organic offer ranking.
 */

export const DEFAULT_RANKING_WEIGHTS = {
  price: 25,
  delivery: 15,
  reliability: 15,
  reviews: 10,
  benefits: 10,
  inventoryAccuracy: 10,
  cancellations: 5,
  distance: 5,
  fairExposure: 5,
};

export function normalizeWeights(weights) {
  const merged = { ...DEFAULT_RANKING_WEIGHTS, ...(weights || {}) };
  const keys = Object.keys(DEFAULT_RANKING_WEIGHTS);
  const clean = {};
  let sum = 0;
  for (const k of keys) {
    const v = Math.max(0, Number(merged[k]));
    clean[k] = Number.isFinite(v) ? v : DEFAULT_RANKING_WEIGHTS[k];
    sum += clean[k];
  }
  if (sum <= 0) return { ...DEFAULT_RANKING_WEIGHTS };
  return clean;
}

export function validateRankingWeights(input) {
  const keys = Object.keys(DEFAULT_RANKING_WEIGHTS);
  const out = {};
  let sum = 0;
  for (const k of keys) {
    if (input[k] === undefined || input[k] === null) {
      return { ok: false, error: `Missing weight field: ${k}` };
    }
    const v = Number(input[k]);
    if (!Number.isFinite(v) || v < 0 || v > 100) {
      return { ok: false, error: `Invalid weight for ${k}: must be 0..100` };
    }
    out[k] = v;
    sum += v;
  }
  if (Math.round(sum * 100) !== 10000) {
    return { ok: false, error: `Weights must sum to exactly 100 (received ${sum})` };
  }
  return { ok: true, weights: out };
}

function clamp01(n) {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

function hashRotation(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 1000;
}

/**
 * Computes explainable offer list & 3 summary cards (Best Value, Lowest Total Price, Fastest Delivery)
 * for a single canonical product across all eligible merchants.
 */
export function rankProductOffers({
  product,
  listings,
  businesses,
  weights,
  sort = 'best_value',
  locality = 'all',
  maxDeliveryMins = null,
  maxPricePaise = null,
  rotationSeed = null,
}) {
  const w = normalizeWeights(weights);
  const weightSum = Object.values(w).reduce((a, b) => a + b, 0) || 100;
  const seed = rotationSeed || new Date().toISOString().slice(0, 10);

  let eligible = listings
    .filter((l) => l.productId === product.id && l.moderationStatus === 'approved' && l.availableQty > 0);

  if (locality && locality !== 'all') {
    const locMatches = eligible.filter((l) => l.localityId === locality);
    if (locMatches.length > 0) eligible = locMatches;
  }

  const enriched = eligible.map((l) => {
    const biz = businesses.find((b) => b.id === l.businessId);
    const deliveryMins = Number(l.deliveryEtaMins) || 45;
    const distanceKm = Number(l.distanceKm) || 3.5;
    const deliveryFeePaise = Number(l.deliveryFeePaise) || 0;
    const totalPayablePaise = l.publicPricePaise + deliveryFeePaise;
    const reliabilityScore = clamp01(biz?.metrics?.reliabilityScore ?? 0.85);
    const ratingAvg = biz?.metrics?.ratingAvg ?? null; // null if no genuine reviews yet
    const reviewCount = biz?.metrics?.reviewCount ?? 0;
    const inventoryAccuracy = clamp01(biz?.metrics?.inventoryAccuracy ?? 0.9);
    const cancellationRate = clamp01(biz?.metrics?.cancellationRate ?? 0.05);
    const benefitsValuePaise = Number(l.benefitsValuePaise) || 0;
    const bundleItems = Array.isArray(l.bundleItems) ? l.bundleItems : [];
    const fairExposureRaw = hashRotation(`${biz?.id || l.businessId}:${seed}`) / 1000;

    return {
      listingId: l.id,
      businessId: l.businessId,
      sellerLabel: biz ? `${biz.displayName}` : 'Local Partner',
      sellerPublicZoneLabel: `Partner • ${String(l.localityId || '').toUpperCase()}`,
      kybVerified: biz ? biz.kybStatus === 'verified' : false,
      localityId: l.localityId,
      variantLabel: l.variantLabel,
      conditionGrade: l.conditionGrade,
      publicPricePaise: l.publicPricePaise,
      deliveryFeePaise,
      totalPayablePaise,
      availableQty: l.availableQty,
      deliveryEtaMins: deliveryMins,
      distanceKm,
      bundleItems,
      benefitsValuePaise,
      pickupAvailable: Boolean(l.pickupAvailable ?? true),
      verifiedLocalMetrics: {
        reliabilityScore,
        ratingAvg,
        reviewCount,
        inventoryAccuracy,
        cancellationRate,
      },
      _fairExposureRaw: fairExposureRaw,
    };
  });

  if (maxDeliveryMins != null && Number.isFinite(Number(maxDeliveryMins))) {
    eligible = null; // unused below
  }
  const filtered = enriched.filter((o) => {
    if (maxDeliveryMins != null && Number.isFinite(Number(maxDeliveryMins)) && o.deliveryEtaMins > Number(maxDeliveryMins)) return false;
    if (maxPricePaise != null && Number.isFinite(Number(maxPricePaise)) && o.totalPayablePaise > Number(maxPricePaise)) return false;
    return true;
  });

  if (filtered.length === 0) {
    return {
      product,
      totalOffers: 0,
      summaries: { bestValue: null, lowestTotalPrice: null, fastestDelivery: null },
      offers: [],
      appliedWeights: w,
      sort,
    };
  }

  const prices = filtered.map((o) => o.totalPayablePaise);
  const minPrice = Math.min(...prices);
  const maxPrice = Math.max(...prices);
  const priceSpan = Math.max(1, maxPrice - minPrice);

  const etas = filtered.map((o) => o.deliveryEtaMins);
  const minEta = Math.min(...etas);
  const maxEta = Math.max(...etas);
  const etaSpan = Math.max(1, maxEta - minEta);

  const dists = filtered.map((o) => o.distanceKm);
  const minDist = Math.min(...dists);
  const maxDist = Math.max(...dists);
  const distSpan = Math.max(0.1, maxDist - minDist);

  const maxBenefits = Math.max(1, ...filtered.map((o) => o.benefitsValuePaise));

  const scored = filtered.map((o) => {
    const priceNorm = maxPrice === minPrice ? 1 : clamp01(1 - (o.totalPayablePaise - minPrice) / priceSpan);
    const deliveryNorm = maxEta === minEta ? 1 : clamp01(1 - (o.deliveryEtaMins - minEta) / etaSpan);
    const distanceNorm = maxDist === minDist ? 1 : clamp01(1 - (o.distanceKm - minDist) / distSpan);
    const reliabilityNorm = o.verifiedLocalMetrics.reliabilityScore;
    // Honest: no fabricated rating — unreviewed sellers get neutral 0.5 baseline so new shops aren't buried
    const reviewsNorm = o.verifiedLocalMetrics.ratingAvg != null ? clamp01(o.verifiedLocalMetrics.ratingAvg / 5) : 0.5;
    const benefitsNorm = clamp01(o.benefitsValuePaise / maxBenefits);
    const invAccNorm = o.verifiedLocalMetrics.inventoryAccuracy;
    const cancelNorm = clamp01(1 - o.verifiedLocalMetrics.cancellationRate);
    const fairNorm = o._fairExposureRaw;

    const score = (
      priceNorm * w.price +
      deliveryNorm * w.delivery +
      reliabilityNorm * w.reliability +
      reviewsNorm * w.reviews +
      benefitsNorm * w.benefits +
      invAccNorm * w.inventoryAccuracy +
      cancelNorm * w.cancellations +
      distanceNorm * w.distance +
      fairNorm * w.fairExposure
    ) / weightSum;

    const { _fairExposureRaw, ...clean } = o;
    const reasons = [];
    if (o.totalPayablePaise === minPrice) reasons.push('Lowest total price');
    if (o.deliveryEtaMins === minEta) reasons.push('Fastest delivery');
    if (o.bundleItems.length > 0) reasons.push(`Includes ${o.bundleItems.length} bonus item(s)`);
    if (o.verifiedLocalMetrics.reliabilityScore >= 0.92) reasons.push('High fulfilment reliability');
    if (reasons.length === 0) reasons.push('Balanced local price & ETA');

    return {
      ...clean,
      rankScore: Number((score * 100).toFixed(2)),
      scoreBreakdown: {
        price: Number((priceNorm * w.price).toFixed(2)),
        delivery: Number((deliveryNorm * w.delivery).toFixed(2)),
        reliability: Number((reliabilityNorm * w.reliability).toFixed(2)),
        reviews: Number((reviewsNorm * w.reviews).toFixed(2)),
        benefits: Number((benefitsNorm * w.benefits).toFixed(2)),
        inventoryAccuracy: Number((invAccNorm * w.inventoryAccuracy).toFixed(2)),
        cancellations: Number((cancelNorm * w.cancellations).toFixed(2)),
        distance: Number((distanceNorm * w.distance).toFixed(2)),
        fairExposure: Number((fairNorm * w.fairExposure).toFixed(2)),
      },
      explanation: reasons,
    };
  });

  const bestValue = [...scored].sort((a, b) => b.rankScore - a.rankScore || a.totalPayablePaise - b.totalPayablePaise)[0];
  const lowestTotalPrice = [...scored].sort((a, b) => a.totalPayablePaise - b.totalPayablePaise || a.deliveryEtaMins - b.deliveryEtaMins)[0];
  const fastestDelivery = [...scored].sort((a, b) => a.deliveryEtaMins - b.deliveryEtaMins || a.totalPayablePaise - b.totalPayablePaise)[0];

  let sorted = [...scored];
  if (sort === 'lowest_price') sorted.sort((a, b) => a.totalPayablePaise - b.totalPayablePaise || b.rankScore - a.rankScore);
  else if (sort === 'fastest_delivery') sorted.sort((a, b) => a.deliveryEtaMins - b.deliveryEtaMins || a.totalPayablePaise - b.totalPayablePaise);
  else if (sort === 'nearest') sorted.sort((a, b) => a.distanceKm - b.distanceKm || a.totalPayablePaise - b.totalPayablePaise);
  else sorted.sort((a, b) => b.rankScore - a.rankScore || a.totalPayablePaise - b.totalPayablePaise);

  return {
    product,
    totalOffers: sorted.length,
    summaries: {
      bestValue,
      lowestTotalPrice,
      fastestDelivery,
    },
    offers: sorted,
    appliedWeights: w,
    sort,
  };
}
