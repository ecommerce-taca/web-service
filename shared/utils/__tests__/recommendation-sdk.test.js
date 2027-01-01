import test from 'node:test';
import assert from 'node:assert/strict';
import { getOrCreateDeviceId } from '../device-id.js';
import { fetchRecommendationsCore, trackTelemetryEventCore, stitchIdentityCore } from '../recommendation-core.js';

test('getOrCreateDeviceId returns stable dev- prefixed id', () => {
  const id1 = getOrCreateDeviceId();
  const id2 = getOrCreateDeviceId();
  assert.ok(id1.startsWith('dev-'));
  assert.equal(id1, id2);
});

test('fetchRecommendationsCore returns items when service is healthy', async () => {
  const mockClient = {
    get: async (url, cfg) => {
      assert.equal(url, '/recommendations');
      assert.equal(cfg.params.placement, 'HOME');
      assert.ok(cfg.headers['X-Device-ID'].startsWith('dev-'));
      return {
        data: { items: [{ sku_id: 'sku-1', product_id: 'p-1', title: 'MacBook Air M3', price_vnd: 24990000 }] },
        meta: { model_version: 'lgbm_colab_v1' },
      };
    },
  };
  const res = await fetchRecommendationsCore(mockClient, { placement: 'HOME', limit: 4 });
  assert.equal(res.unavailable, false);
  assert.equal(res.items.length, 1);
  assert.equal(res.meta.model_version, 'lgbm_colab_v1');
});

test('fetchRecommendationsCore degrades gracefully when service is offline', async () => {
  const offlineClient = {
    get: async () => {
      throw new Error('ECONNREFUSED');
    },
  };
  const res = await fetchRecommendationsCore(offlineClient, { placement: 'PDP', seedSku: 'sku-1' });
  assert.equal(res.unavailable, true);
  assert.deepEqual(res.items, []);
  assert.equal(res.meta.fallback, true);
});

test('trackTelemetryEventCore and stitchIdentityCore swallow offline errors safely', async () => {
  const offlineClient = {
    post: async () => {
      throw new Error('503 Service Unavailable');
    },
  };
  const r1 = await trackTelemetryEventCore(offlineClient, { eventType: 'CLICK', skuId: 'sku-1' });
  const r2 = await stitchIdentityCore(offlineClient);
  assert.equal(r1.ok, false);
  assert.equal(r1.unavailable, true);
  assert.equal(r2.ok, false);
  assert.equal(r2.unavailable, true);
});
