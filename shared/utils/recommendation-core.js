import { getOrCreateDeviceId } from './device-id.js';

function randomEventId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'evt-' + Date.now() + '-' + Math.random().toString(16).slice(2, 10);
}

export async function fetchRecommendationsCore(client, {
  placement = 'HOME',
  seedSku = null,
  cartSkus = [],
  categoryId = null,
  limit = 8,
  offset = 0,
} = {}) {
  const params = { placement, limit, offset };
  if (seedSku) params.seed_sku = seedSku;
  if (Array.isArray(cartSkus) && cartSkus.length > 0) {
    params.cart_skus = cartSkus.join(',');
  }
  if (categoryId) params.category_id = categoryId;

  try {
    const res = await client.get('/recommendations', {
      params,
      timeout: 4000,
      headers: { 'X-Device-ID': getOrCreateDeviceId() },
    });
    const payload = res?.data ?? res ?? {};
    const items = Array.isArray(payload.items) ? payload.items : [];
    const meta = res?.meta || payload.meta || {};
    return { items, meta, unavailable: false };
  } catch {
    return { items: [], meta: { fallback: true }, unavailable: true };
  }
}

export async function trackTelemetryEventCore(client, {
  eventType = 'CLICK',
  skuId,
  productId = null,
  categoryId = null,
  placement = 'HOME',
  position = null,
  requestId = null,
} = {}) {
  if (!skuId) return { ok: false, skipped: true };
  try {
    await client.post(
      '/telemetry/events',
      {
        events: [
          {
            event_id: randomEventId(),
            event_type: eventType,
            sku_id: String(skuId),
            product_id: productId ? String(productId) : null,
            category_id: categoryId ? String(categoryId) : null,
            placement,
            position,
            request_id: requestId,
          },
        ],
      },
      {
        timeout: 2500,
        headers: { 'X-Device-ID': getOrCreateDeviceId() },
      }
    );
    return { ok: true };
  } catch {
    return { ok: false, unavailable: true };
  }
}

export async function stitchIdentityCore(client) {
  try {
    const res = await client.post(
      '/telemetry/identity/stitch',
      {},
      {
        timeout: 2500,
        headers: { 'X-Device-ID': getOrCreateDeviceId() },
      }
    );
    return { ok: true, data: res?.data ?? res };
  } catch {
    return { ok: false, unavailable: true };
  }
}

export async function fetchOnboardingPreferencesCore(client) {
  try {
    const res = await client.get('/telemetry/preferences', {
      timeout: 3000,
      headers: { 'X-Device-ID': getOrCreateDeviceId() },
    });
    return { ok: true, data: res?.data ?? res ?? {} };
  } catch {
    return { ok: false, data: { should_prompt: false }, unavailable: true };
  }
}

export async function saveOnboardingPreferencesCore(client, { categoryIds = [], skipped = false } = {}) {
  try {
    const res = await client.post(
      '/telemetry/preferences',
      {
        category_ids: Array.isArray(categoryIds) ? categoryIds : [],
        skipped: Boolean(skipped),
      },
      {
        timeout: 3000,
        headers: { 'X-Device-ID': getOrCreateDeviceId() },
      }
    );
    return { ok: true, data: res?.data ?? res ?? {} };
  } catch {
    return { ok: false, unavailable: true };
  }
}
