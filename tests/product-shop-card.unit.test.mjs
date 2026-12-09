import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

const { resolveShopIdentifier, buildShopUrl } = await import(
  '../apps/buyer/src/features/products/utils/shopCardLink.js'
);
const { normalizeProduct } = await import('../shared/utils/adapters/product.adapter.js');

const SAMPLE_UUID = '01912f31-7a1b-7c12-9c55-8b1c34a6d921';

describe('ProductShopCard link resolution', () => {
  it('uses slug when shop has slug (priority over shop_id and id)', () => {
    const shop = { slug: 'tgdd-vip-mvp-1', shop_id: SAMPLE_UUID, id: 'legacy-id' };
    assert.equal(resolveShopIdentifier(shop), 'tgdd-vip-mvp-1');
    assert.equal(buildShopUrl(shop), '/shop/tgdd-vip-mvp-1');
  });

  it('uses shop_id UUID when slug is missing', () => {
    const shop = { shop_id: SAMPLE_UUID, name: 'TGDD VIP' };
    assert.equal(resolveShopIdentifier(shop), SAMPLE_UUID);
    assert.equal(buildShopUrl(shop), `/shop/${SAMPLE_UUID}`);
  });

  it('remains compatible when shop only has a valid string id', () => {
    const shop = { id: SAMPLE_UUID, name: 'Legacy Shop' };
    assert.equal(resolveShopIdentifier(shop), SAMPLE_UUID);
    assert.equal(buildShopUrl(shop), `/shop/${SAMPLE_UUID}`);
  });

  it('returns null and never falls back to /shop/1 when identifiers are missing or numeric', () => {
    assert.equal(buildShopUrl(null), null);
    assert.equal(buildShopUrl({ name: 'No ID Shop' }), null);
    assert.equal(buildShopUrl({ slug: '   ', shop_id: '', id: null }), null);
    assert.equal(buildShopUrl({ id: 1, name: 'Numeric Placeholder' }), null);
    assert.equal(buildShopUrl({ id: 0, name: 'Zero Placeholder' }), null);
  });
});

describe('product.adapter normalizeProduct shop_id mapping', () => {
  it('extracts shop_id from raw.shop.shop_id (Product-Catalog-Service DTO)', () => {
    const normalized = normalizeProduct({
      product_id: 'prod-1',
      title: 'iPhone 16',
      shop: {
        shop_id: SAMPLE_UUID,
        slug: 'tgdd-vip-mvp-1',
        name: 'TGDD VIP',
        logo_url: null,
      },
    });
    assert.equal(normalized.shop_id, SAMPLE_UUID);
    assert.equal(normalized.shop.shop_id, SAMPLE_UUID);
    assert.equal(normalized.shop.slug, 'tgdd-vip-mvp-1');
  });

  it('preserves existing shop_id precedence for raw.shop_id, raw.shop.id, and raw.shop_projection.shop_id', () => {
    assert.equal(
      normalizeProduct({ product_id: 'p1', shop_id: 'direct-id', shop: { shop_id: 'nested-id' } }).shop_id,
      'direct-id'
    );
    assert.equal(
      normalizeProduct({ product_id: 'p2', shop: { id: 'mock-shop-id' } }).shop_id,
      'mock-shop-id'
    );
    assert.equal(
      normalizeProduct({ product_id: 'p3', shop_projection: { shop_id: 'proj-shop-id' } }).shop_id,
      'proj-shop-id'
    );
  });
});
