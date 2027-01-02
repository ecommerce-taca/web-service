import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildReplaceSkusPayload,
  initializeEditorSkuState,
  parseOptionalShippingInt,
  validateSkuShippingFields,
} from '../apps/seller/src/features/products/components/editor/utils/skuGenerator.js';

test('parseOptionalShippingInt distinguishes missing (null) from explicit 0', () => {
  assert.equal(parseOptionalShippingInt(null), null);
  assert.equal(parseOptionalShippingInt(undefined), null);
  assert.equal(parseOptionalShippingInt(''), null);
  assert.equal(parseOptionalShippingInt('   '), null);
  assert.equal(parseOptionalShippingInt('0'), 0);
  assert.equal(parseOptionalShippingInt(0), 0);
  assert.equal(parseOptionalShippingInt('450'), 450);
  assert.ok(Number.isNaN(parseOptionalShippingInt('12.5')));
  assert.ok(Number.isNaN(parseOptionalShippingInt('abc')));
});

test('validateSkuShippingFields accepts full dims, empty dims, and zero weight while rejecting invalid/partial', () => {
  assert.equal(
    validateSkuShippingFields([
      { seller_sku: 'SKU-1', weight_gram: '500', length_mm: '200', width_mm: '150', height_mm: '100' },
      { seller_sku: 'SKU-2', weight_gram: '0', length_mm: '', width_mm: '', height_mm: '' },
      { seller_sku: 'SKU-3', weight_gram: '', length_mm: '', width_mm: '', height_mm: '' },
    ]),
    null,
  );
  assert.match(
    validateSkuShippingFields([{ seller_sku: 'SKU-NEG', weight_gram: '-1' }]),
    /Khối lượng/,
  );
  assert.match(
    validateSkuShippingFields([{ seller_sku: 'SKU-PART', length_mm: '200', width_mm: '', height_mm: '100' }]),
    /đầy đủ cả 3 chiều/,
  );
  assert.match(
    validateSkuShippingFields([{ seller_sku: 'SKU-ZERO-DIM', length_mm: '0', width_mm: '10', height_mm: '10' }]),
    /Chiều dài/,
  );
});

test('initializeEditorSkuState and buildReplaceSkusPayload preserve shipping fields without fake defaults', () => {
  const init = initializeEditorSkuState({
    attribute_definitions: [],
    skus: [
      {
        sku_id: '01912f20-7a1b-7c12-9c55-8b1c34a6d921',
        seller_sku: 'SKU-LEGACY',
        attributes: {},
        price_override: 100000,
        weight_gram: 0,
        length_mm: null,
        width_mm: null,
        height_mm: null,
        status: 'ACTIVE',
      },
    ],
  });
  assert.equal(init.skus[0].weight_gram, '0');
  assert.equal(init.skus[0].length_mm, '');

  const { formattedSkus } = buildReplaceSkusPayload({
    isMultiVariant: false,
    attributes: [],
    skus: init.skus,
    singleSkuCode: 'SKU-LEGACY',
    singleSkuPrice: '100000',
    existingProduct: { product_id: '01912f20-7a1b-7c12-9c55-8b1c34a6d920' },
  });
  assert.equal(formattedSkus[0].weight_gram, 0);
  assert.equal('length_mm' in formattedSkus[0], false);
  assert.equal('width_mm' in formattedSkus[0], false);
  assert.equal('height_mm' in formattedSkus[0], false);

  const { formattedSkus: withDims } = buildReplaceSkusPayload({
    isMultiVariant: false,
    attributes: [],
    skus: [{ ...init.skus[0], weight_gram: '500', length_mm: '200', width_mm: '150', height_mm: '100' }],
    singleSkuCode: 'SKU-LEGACY',
    singleSkuPrice: '100000',
    existingProduct: { product_id: '01912f20-7a1b-7c12-9c55-8b1c34a6d920' },
  });
  assert.equal(withDims[0].weight_gram, 500);
  assert.equal(withDims[0].length_mm, 200);
  assert.equal(withDims[0].width_mm, 150);
  assert.equal(withDims[0].height_mm, 100);
});
