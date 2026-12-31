import test from 'node:test';
import assert from 'node:assert/strict';
import { setupBrowserMocks } from './test-env.mjs';
import {
  buildAttributeLabelMap,
  buildReplaceSkusPayload,
  buildSingleSkuEntry,
  findExistingSingleSku,
  generateCartesianCombinations,
  generateSkusFromCombos,
  hasCombinationsChanged,
  initializeEditorSkuState,
} from '../apps/seller/src/features/products/components/editor/utils/skuGenerator.js';

setupBrowserMocks();
const { default: apiClient } = await import('../shared/utils/api-client.js');
const { sellerProductApi } = await import('../apps/seller/src/features/products/services/seller-product.api.js');

const PROD_UUID = '01912f31-1000-7000-8000-000000000001';
const SKU_BLACK_M = '01912f31-2000-7000-8000-000000000011';
const SKU_BLACK_L = '01912f31-2000-7000-8000-000000000012';
const SKU_WHITE_M = '01912f31-2000-7000-8000-000000000013';
const SKU_WHITE_L = '01912f31-2000-7000-8000-000000000014';
const SKU_SINGLE = '01912f31-3000-7000-8000-000000000099';

function createMultiSkuProductFixture() {
  return {
    product_id: PROD_UUID,
    status: 'ACTIVE',
    version: 5,
    title: 'Áo thun Cotton',
    slug: 'ao-thun-cotton',
    attribute_definitions: [
      {
        key: 'color',
        label: 'Màu sắc',
        type: 'ENUM',
        is_variant_dimension: true,
        allowed_values: ['Đen', 'Trắng'],
        display_as: 'COLOR_SWATCH',
      },
      {
        key: 'size',
        label: 'Kích thước',
        type: 'ENUM',
        is_variant_dimension: true,
        allowed_values: ['M', 'L'],
        display_as: 'PLAIN',
      },
    ],
    skus: [
      {
        sku_id: SKU_BLACK_M,
        seller_sku: 'AT-BLK-M',
        attributes: { color: 'Đen', size: 'M' },
        price_override: 199000,
        status: 'ACTIVE',
        media_ids: ['media-1'],
      },
      {
        sku_id: SKU_BLACK_L,
        seller_sku: 'AT-BLK-L',
        attributes: { color: 'Đen', size: 'L' },
        price_override: 219000,
        status: 'INACTIVE',
      },
      {
        sku_id: SKU_WHITE_M,
        seller_sku: 'AT-WHT-M',
        attributes: { color: 'Trắng', size: 'M' },
        price_override: 209000,
        status: 'ARCHIVED',
      },
      {
        sku_id: SKU_WHITE_L,
        seller_sku: 'AT-WHT-L',
        attributes: { color: 'Trắng', size: 'L' },
        price_override: 229000,
        status: 'ACTIVE',
      },
    ],
  };
}

function createSingleSkuProductFixture(status = 'ACTIVE') {
  return {
    product_id: PROD_UUID,
    status: 'ACTIVE',
    version: 3,
    title: 'Bình giữ nhiệt',
    slug: 'binh-giu-nhiet',
    attribute_definitions: [],
    skus: [
      {
        sku_id: SKU_SINGLE,
        seller_sku: 'BGN-STD',
        attributes: {},
        price_override: 350000,
        status,
        media_ids: ['media-single'],
      },
    ],
  };
}

test('1 & 2. Multi-SKU edit with BE attr.key vs display attr.name preserves 100% identity, code, price, status, and payload', () => {
  const product = createMultiSkuProductFixture();
  const state = initializeEditorSkuState(product);

  assert.equal(state.isMultiVariant, true);
  assert.equal(state.attributes[0].key, 'color');
  assert.equal(state.attributes[0].name, 'Màu sắc');
  assert.equal(state.attributes[1].key, 'size');
  assert.equal(state.attributes[1].name, 'Kích thước');
  assert.deepEqual(buildAttributeLabelMap(state.attributes), {
    color: 'Màu sắc',
    size: 'Kích thước',
  });

  // Single SKU fields must NOT leak from skus[0] on a multi-variant product
  assert.equal(state.singleSkuCode, '');
  assert.equal(state.singleSkuPrice, '');

  const combos = generateCartesianCombinations(state.attributes);
  assert.equal(combos.length, 4);
  assert.deepEqual(Object.keys(combos[0]), ['color', 'size']);
  assert.equal(hasCombinationsChanged(combos, state.skus, state.attributes), false);

  // Even when regenerate/sync is explicitly invoked, all 4 SKUs remain intact
  const synced = generateSkusFromCombos(combos, state.skus, 'AT', '', 0, state.attributes);
  assert.equal(synced.length, 4);

  const { attrDefs, formattedSkus } = buildReplaceSkusPayload({
    isMultiVariant: state.isMultiVariant,
    attributes: state.attributes,
    skus: synced,
    existingProduct: product,
  });

  assert.deepEqual(attrDefs.map((d) => ({ key: d.key, label: d.label })), [
    { key: 'color', label: 'Màu sắc' },
    { key: 'size', label: 'Kích thước' },
  ]);
  assert.deepEqual(
    formattedSkus.map((s) => ({
      sku_id: s.sku_id,
      seller_sku: s.seller_sku,
      price_override: s.price_override,
      status: s.status,
      attributes: s.attributes,
      media_ids: s.media_ids,
    })),
    [
      {
        sku_id: SKU_BLACK_M,
        seller_sku: 'AT-BLK-M',
        price_override: 199000,
        status: 'ACTIVE',
        attributes: { color: 'Đen', size: 'M' },
        media_ids: ['media-1'],
      },
      {
        sku_id: SKU_BLACK_L,
        seller_sku: 'AT-BLK-L',
        price_override: 219000,
        status: 'INACTIVE',
        attributes: { color: 'Đen', size: 'L' },
        media_ids: undefined,
      },
      {
        sku_id: SKU_WHITE_M,
        seller_sku: 'AT-WHT-M',
        price_override: 209000,
        status: 'ARCHIVED',
        attributes: { color: 'Trắng', size: 'M' },
        media_ids: undefined,
      },
      {
        sku_id: SKU_WHITE_L,
        seller_sku: 'AT-WHT-L',
        price_override: 229000,
        status: 'ACTIVE',
        attributes: { color: 'Trắng', size: 'L' },
        media_ids: undefined,
      },
    ]
  );
});

test('3. Editing one SKU price does not affect any other SKU price or identity', () => {
  const product = createMultiSkuProductFixture();
  const state = initializeEditorSkuState(product);

  const updatedSkus = state.skus.map((s) =>
    s.id === SKU_BLACK_M ? { ...s, price: '250.000' } : s
  );

  const { formattedSkus } = buildReplaceSkusPayload({
    isMultiVariant: true,
    attributes: state.attributes,
    skus: updatedSkus,
    existingProduct: product,
  });

  const byId = Object.fromEntries(formattedSkus.map((s) => [s.sku_id, s]));
  assert.equal(byId[SKU_BLACK_M].price_override, 250000);
  assert.equal(byId[SKU_BLACK_L].price_override, 219000);
  assert.equal(byId[SKU_WHITE_M].price_override, 209000);
  assert.equal(byId[SKU_WHITE_L].price_override, 229000);
});

test('4. Renaming attribute display name while keeping attr.key preserves all SKUs', () => {
  const product = createMultiSkuProductFixture();
  const state = initializeEditorSkuState(product);

  const renamedAttrs = state.attributes.map((a) =>
    a.key === 'color' ? { ...a, name: 'Màu áo', label: 'Màu áo' } : a
  );
  const combos = generateCartesianCombinations(renamedAttrs);
  assert.equal(hasCombinationsChanged(combos, state.skus, renamedAttrs), false);

  const synced = generateSkusFromCombos(combos, state.skus, 'AT', '', 0, renamedAttrs);
  const { attrDefs, formattedSkus } = buildReplaceSkusPayload({
    isMultiVariant: true,
    attributes: renamedAttrs,
    skus: synced,
    existingProduct: product,
  });

  assert.equal(attrDefs[0].key, 'color');
  assert.equal(attrDefs[0].label, 'Màu áo');
  assert.deepEqual(
    formattedSkus.map((s) => s.sku_id),
    [SKU_BLACK_M, SKU_BLACK_L, SKU_WHITE_M, SKU_WHITE_L]
  );
  assert.equal(formattedSkus[1].status, 'INACTIVE');
  assert.equal(formattedSkus[2].status, 'ARCHIVED');
});

test('5. Adding a new attribute value creates only new SKU(s) with empty price and no fake sku_id or 29.490.000 fallback', () => {
  const product = createMultiSkuProductFixture();
  const state = initializeEditorSkuState(product);

  const updatedAttrs = state.attributes.map((a) =>
    a.key === 'size' ? { ...a, values: [...a.values, 'XL'] } : a
  );
  const combos = generateCartesianCombinations(updatedAttrs);
  assert.equal(combos.length, 6);
  assert.equal(hasCombinationsChanged(combos, state.skus, updatedAttrs), true);

  const synced = generateSkusFromCombos(combos, state.skus, 'AT', '', 0, updatedAttrs);
  assert.equal(synced.length, 6);

  const newXlSkus = synced.filter((s) => s.attributes.size === 'XL');
  assert.equal(newXlSkus.length, 2);
  newXlSkus.forEach((s) => {
    assert.equal(s.sku_id, undefined);
    assert.equal(s.price, '');
    assert.notEqual(s.price, '29.490.000');
    assert.notEqual(s.price, '199.000');
    assert.equal(s.stock, 0);
  });

  const { formattedSkus } = buildReplaceSkusPayload({
    isMultiVariant: true,
    attributes: updatedAttrs,
    skus: synced,
    existingProduct: product,
  });

  const existingIds = formattedSkus.filter((s) => s.attributes.size !== 'XL').map((s) => s.sku_id);
  assert.deepEqual(existingIds, [SKU_BLACK_M, SKU_BLACK_L, SKU_WHITE_M, SKU_WHITE_L]);

  formattedSkus
    .filter((s) => s.attributes.size === 'XL')
    .forEach((s) => {
      assert.equal('sku_id' in s, false);
      assert.equal('price_override' in s, false);
    });
});

test('6. Removing an attribute value omits removed SKUs and preserves remaining SKUs verbatim', () => {
  const product = createMultiSkuProductFixture();
  const state = initializeEditorSkuState(product);

  const updatedAttrs = state.attributes.map((a) =>
    a.key === 'color' ? { ...a, values: ['Đen'] } : a
  );
  const combos = generateCartesianCombinations(updatedAttrs);
  const synced = generateSkusFromCombos(combos, state.skus, 'AT', '', 0, updatedAttrs);
  assert.equal(synced.length, 2);

  const { formattedSkus } = buildReplaceSkusPayload({
    isMultiVariant: true,
    attributes: updatedAttrs,
    skus: synced,
    existingProduct: product,
  });

  assert.deepEqual(formattedSkus, [
    {
      sku_id: SKU_BLACK_M,
      seller_sku: 'AT-BLK-M',
      attributes: { color: 'Đen', size: 'M' },
      status: 'ACTIVE',
      price_override: 199000,
      media_ids: ['media-1'],
    },
    {
      sku_id: SKU_BLACK_L,
      seller_sku: 'AT-BLK-L',
      attributes: { color: 'Đen', size: 'L' },
      status: 'INACTIVE',
      price_override: 219000,
    },
  ]);
});

test('7. Editing a Single SKU product preserves sku_id, seller_sku, price, and media_ids', () => {
  const product = createSingleSkuProductFixture('ACTIVE');
  const state = initializeEditorSkuState(product);

  assert.equal(state.isMultiVariant, false);
  assert.equal(state.skus[0].id, SKU_SINGLE);
  assert.equal(state.skus[0].sku_id, SKU_SINGLE);
  assert.notEqual(state.skus[0].id, 'sku-single');
  assert.equal(state.singleSkuCode, 'BGN-STD');
  assert.equal(state.singleSkuPrice, '350.000');

  // Entering step 3 or regenerating must preserve identity
  const regenerated = buildSingleSkuEntry({
    existingSingle: findExistingSingleSku(state.skus, state.attributes),
    singleSkuCode: state.singleSkuCode,
    singleSkuPrice: '390.000',
    spuCode: '',
  });
  assert.equal(regenerated.id, SKU_SINGLE);
  assert.equal(regenerated.sku_id, SKU_SINGLE);

  const { attrDefs, formattedSkus } = buildReplaceSkusPayload({
    isMultiVariant: false,
    attributes: state.attributes,
    skus: [regenerated],
    singleSkuCode: 'BGN-STD',
    singleSkuPrice: '390.000',
    existingProduct: product,
  });

  assert.deepEqual(attrDefs, []);
  assert.deepEqual(formattedSkus, [
    {
      sku_id: SKU_SINGLE,
      seller_sku: 'BGN-STD',
      attributes: {},
      status: 'ACTIVE',
      price_override: 390000,
      media_ids: ['media-single'],
    },
  ]);
});

test('8. Single -> Multi does not hijack single sku_id into variant SKUs; toggling back restores snapshot', () => {
  const product = createSingleSkuProductFixture('ACTIVE');
  const state = initializeEditorSkuState(product);
  const singleSnapshot = findExistingSingleSku(state.skus, state.attributes);

  const multiCombos = generateCartesianCombinations(state.attributes);
  const multiSkus = generateSkusFromCombos(multiCombos, state.skus, 'BGN', '', 0, state.attributes);

  assert.equal(multiSkus.length, 2);
  multiSkus.forEach((s) => {
    assert.equal(s.sku_id, undefined);
    assert.notEqual(s.id, SKU_SINGLE);
    assert.equal(s.price, '');
  });

  const { formattedSkus: multiPayload } = buildReplaceSkusPayload({
    isMultiVariant: true,
    attributes: state.attributes,
    skus: multiSkus,
    existingProduct: product,
  });
  multiPayload.forEach((s) => {
    assert.equal('sku_id' in s, false);
    assert.notEqual(s.seller_sku, 'BGN-STD');
  });

  // Toggling back Multi -> Single before save restores original single SKU identity
  const restoredSingle = buildSingleSkuEntry({
    existingSingle: findExistingSingleSku(multiSkus, state.attributes) || singleSnapshot,
    singleSkuCode: singleSnapshot.seller_sku,
    singleSkuPrice: singleSnapshot.price,
  });
  assert.equal(restoredSingle.sku_id, SKU_SINGLE);
  assert.equal(restoredSingle.seller_sku, 'BGN-STD');
  assert.equal(restoredSingle.price, '350.000');
});

test('9. Multi -> Single does not attach skus[0] sku_id, seller_sku, or price to the new single SKU', () => {
  const product = createMultiSkuProductFixture();
  const state = initializeEditorSkuState(product);

  const existingSingle = findExistingSingleSku(state.skus, state.attributes);
  assert.equal(existingSingle, null);

  const singleEntry = buildSingleSkuEntry({
    existingSingle,
    singleSkuCode: state.singleSkuCode,
    singleSkuPrice: state.singleSkuPrice,
    spuCode: 'AT-NEW',
  });
  assert.equal(singleEntry.sku_id, undefined);
  assert.notEqual(singleEntry.seller_sku, 'AT-BLK-M');
  assert.equal(singleEntry.price, '');

  const { attrDefs, formattedSkus } = buildReplaceSkusPayload({
    isMultiVariant: false,
    attributes: state.attributes,
    skus: state.skus, // intentionally pass multi SKUs to confirm payload builder never picks skus[0]
    singleSkuCode: 'AT-SINGLE',
    singleSkuPrice: '180.000',
    existingProduct: product,
  });

  assert.deepEqual(attrDefs, []);
  assert.equal(formattedSkus.length, 1);
  assert.equal('sku_id' in formattedSkus[0], false);
  assert.equal(formattedSkus[0].seller_sku, 'AT-SINGLE');
  assert.equal(formattedSkus[0].price_override, 180000);
  assert.deepEqual(formattedSkus[0].attributes, {});
});

test('10. INACTIVE and ARCHIVED SKUs are never auto-reactivated (Multi and Single)', () => {
  // Single INACTIVE
  const inactiveSingle = createSingleSkuProductFixture('INACTIVE');
  const inactiveState = initializeEditorSkuState(inactiveSingle);
  assert.equal(inactiveState.skus[0].status, 'INACTIVE');
  assert.equal(inactiveState.skus[0].enabled, false);
  const inactivePayload = buildReplaceSkusPayload({
    isMultiVariant: false,
    attributes: inactiveState.attributes,
    skus: inactiveState.skus,
    singleSkuCode: inactiveState.singleSkuCode,
    singleSkuPrice: inactiveState.singleSkuPrice,
    existingProduct: inactiveSingle,
  });
  assert.equal(inactivePayload.formattedSkus[0].status, 'INACTIVE');

  // Single ARCHIVED
  const archivedSingle = createSingleSkuProductFixture('ARCHIVED');
  const archivedState = initializeEditorSkuState(archivedSingle);
  assert.equal(archivedState.skus[0].status, 'ARCHIVED');
  assert.equal(archivedState.skus[0].enabled, false);
  const archivedPayload = buildReplaceSkusPayload({
    isMultiVariant: false,
    attributes: archivedState.attributes,
    skus: archivedState.skus,
    singleSkuCode: archivedState.singleSkuCode,
    singleSkuPrice: archivedState.singleSkuPrice,
    existingProduct: archivedSingle,
  });
  assert.equal(archivedPayload.formattedSkus[0].status, 'ARCHIVED');
});

test('11. Reordered attributes/values still match each existing SKU to its own seller_sku and price', () => {
  const product = createMultiSkuProductFixture();
  const state = initializeEditorSkuState(product);

  // Reverse attribute order and value order
  const reorderedAttrs = [...state.attributes]
    .reverse()
    .map((a) => ({ ...a, values: [...a.values].reverse() }));

  const combos = generateCartesianCombinations(reorderedAttrs);
  assert.equal(hasCombinationsChanged(combos, state.skus, reorderedAttrs), false);

  const synced = generateSkusFromCombos(combos, state.skus, 'AT', '', 0, reorderedAttrs);
  const byId = Object.fromEntries(synced.map((s) => [s.sku_id, s]));

  assert.equal(byId[SKU_BLACK_M].seller_sku, 'AT-BLK-M');
  assert.equal(byId[SKU_BLACK_M].price, '199.000');
  assert.equal(byId[SKU_BLACK_L].seller_sku, 'AT-BLK-L');
  assert.equal(byId[SKU_BLACK_L].price, '219.000');
  assert.equal(byId[SKU_BLACK_L].status, 'INACTIVE');
  assert.equal(byId[SKU_WHITE_M].seller_sku, 'AT-WHT-M');
  assert.equal(byId[SKU_WHITE_M].price, '209.000');
  assert.equal(byId[SKU_WHITE_M].status, 'ARCHIVED');
  assert.equal(byId[SKU_WHITE_L].seller_sku, 'AT-WHT-L');
  assert.equal(byId[SKU_WHITE_L].price, '229.000');
});

test('12. Save payload never emits fake IDs or hardcoded 29.490.000 price for new products', () => {
  const state = initializeEditorSkuState(null);
  assert.equal(state.isMultiVariant, false);
  assert.equal(state.attributes[0].key, 'color');
  assert.equal(state.attributes[1].key, 'size');

  // New single product
  const singlePayload = buildReplaceSkusPayload({
    isMultiVariant: false,
    attributes: state.attributes,
    skus: state.skus,
    singleSkuCode: 'NEW-ITEM-1',
    singleSkuPrice: '',
    existingProduct: null,
  });
  assert.equal('sku_id' in singlePayload.formattedSkus[0], false);
  assert.equal('price_override' in singlePayload.formattedSkus[0], false);

  // New multi product
  const combos = generateCartesianCombinations(state.attributes);
  const multiSkus = generateSkusFromCombos(combos, [], 'NEW', '', 0, state.attributes);
  multiSkus.forEach((s) => {
    assert.equal(s.price, '');
    assert.notEqual(s.price, '29.490.000');
  });

  const multiPayload = buildReplaceSkusPayload({
    isMultiVariant: true,
    attributes: state.attributes,
    skus: multiSkus,
    existingProduct: null,
  });
  multiPayload.formattedSkus.forEach((s) => {
    assert.equal('sku_id' in s, false);
    assert.equal('price_override' in s, false);
    assert.ok(!String(s.sku_id || '').startsWith('sku-'));
  });
  assert.deepEqual(
    multiPayload.attrDefs.map((d) => d.key),
    ['color', 'size']
  );
});

test('13. Canonical variant signature does not collide on delimiter characters inside values', () => {
  const attributes = [
    { id: 1, key: 'a', name: 'A', label: 'A', values: ['x|y', 'x'] },
    { id: 2, key: 'b', name: 'B', label: 'B', values: ['z', 'y|z'] },
  ];
  const existingSkus = [
    {
      sku_id: SKU_BLACK_M,
      seller_sku: 'SKU-1',
      attributes: { a: 'x|y', b: 'z' },
      price_override: 100000,
      status: 'ACTIVE',
    },
    {
      sku_id: SKU_BLACK_L,
      seller_sku: 'SKU-2',
      attributes: { a: 'x', b: 'y|z' },
      price_override: 200000,
      status: 'ACTIVE',
    },
  ];
  const combos = [
    { a: 'x|y', b: 'z' },
    { a: 'x', b: 'y|z' },
  ];

  assert.equal(hasCombinationsChanged(combos, existingSkus, attributes), false);
  const synced = generateSkusFromCombos(combos, existingSkus, 'SPU', '', 0, attributes);
  assert.equal(synced[0].sku_id, SKU_BLACK_M);
  assert.equal(synced[0].price, '100.000');
  assert.equal(synced[1].sku_id, SKU_BLACK_L);
  assert.equal(synced[1].price, '200.000');
});

test('14. Clearing singleSkuPrice on an existing Single SKU does not silently revert to old price', () => {
  const product = createSingleSkuProductFixture('ACTIVE');
  const state = initializeEditorSkuState(product);

  const clearedEntry = buildSingleSkuEntry({
    existingSingle: findExistingSingleSku(state.skus, state.attributes),
    singleSkuCode: state.singleSkuCode,
    singleSkuPrice: '',
    spuCode: '',
  });
  assert.equal(clearedEntry.sku_id, SKU_SINGLE);
  assert.equal(clearedEntry.price, '');

  const { formattedSkus } = buildReplaceSkusPayload({
    isMultiVariant: false,
    attributes: state.attributes,
    skus: [clearedEntry],
    singleSkuCode: state.singleSkuCode,
    singleSkuPrice: '',
    existingProduct: product,
  });
  assert.equal(formattedSkus[0].sku_id, SKU_SINGLE);
  assert.equal('price_override' in formattedSkus[0], false);
});

test('15. Multi-SKU payload omits stale legacy Single/mismatched SKUs instead of hijacking sku_id via allowed_values[0]', async () => {
  const staleSingleId = '01912f31-9000-7000-8000-000000000077';
  const stalePartialId = '01912f31-9000-7000-8000-000000000088';
  const product = createMultiSkuProductFixture();
  product.skus.push(
    {
      sku_id: staleSingleId,
      seller_sku: 'OLD-SINGLE',
      attributes: {},
      price_override: 150000,
      status: 'INACTIVE',
    },
    {
      sku_id: stalePartialId,
      seller_sku: 'OLD-PARTIAL',
      attributes: { color: 'Đen' }, // missing required 'size' dimension
      price_override: 160000,
      status: 'ARCHIVED',
    }
  );

  const state = initializeEditorSkuState(product);
  const { attrDefs, formattedSkus } = buildReplaceSkusPayload({
    isMultiVariant: true,
    attributes: state.attributes,
    skus: state.skus,
    existingProduct: product,
  });

  // Must keep ONLY the 4 valid dimension-matched SKUs
  assert.deepEqual(
    formattedSkus.map((s) => s.sku_id),
    [SKU_BLACK_M, SKU_BLACK_L, SKU_WHITE_M, SKU_WHITE_L]
  );

  // Confirm actual final HTTP body sent by sellerProductApi.replaceSkus
  const originalPut = apiClient.put;
  let capturedCall = null;
  apiClient.put = async (url, body) => {
    capturedCall = { url, body };
    return { data: { version: 6 } };
  };
  try {
    await sellerProductApi.replaceSkus(PROD_UUID, {
      attribute_definitions: attrDefs,
      skus: formattedSkus,
      version: 5,
    });
  } finally {
    apiClient.put = originalPut;
  }

  assert.equal(capturedCall.url, `/seller/products/${PROD_UUID}/skus`);
  assert.equal(capturedCall.body.version, 5);
  assert.deepEqual(
    capturedCall.body.skus.map((s) => ({
      sku_id: s.sku_id,
      seller_sku: s.seller_sku,
      status: s.status,
      price_override: s.price_override,
      attributes: s.attributes,
      media_ids: s.media_ids,
    })),
    [
      {
        sku_id: SKU_BLACK_M,
        seller_sku: 'AT-BLK-M',
        status: 'ACTIVE',
        price_override: 199000,
        attributes: { color: 'Đen', size: 'M' },
        media_ids: ['media-1'],
      },
      {
        sku_id: SKU_BLACK_L,
        seller_sku: 'AT-BLK-L',
        status: 'INACTIVE',
        price_override: 219000,
        attributes: { color: 'Đen', size: 'L' },
        media_ids: undefined,
      },
      {
        sku_id: SKU_WHITE_M,
        seller_sku: 'AT-WHT-M',
        status: 'ARCHIVED',
        price_override: 209000,
        attributes: { color: 'Trắng', size: 'M' },
        media_ids: undefined,
      },
      {
        sku_id: SKU_WHITE_L,
        seller_sku: 'AT-WHT-L',
        status: 'ACTIVE',
        price_override: 229000,
        attributes: { color: 'Trắng', size: 'L' },
        media_ids: undefined,
      },
    ]
  );
  assert.ok(!capturedCall.body.skus.some((s) => s.sku_id === staleSingleId || s.sku_id === stalePartialId));
});

test('16. sellerProductApi.replaceSkus strips fake/non-v7 IDs and keeps UUIDv7 + ARCHIVED intact in final HTTP body', async () => {
  const originalPut = apiClient.put;
  let capturedBody = null;
  apiClient.put = async (_url, body) => {
    capturedBody = body;
    return { data: { version: 2 } };
  };
  try {
    await sellerProductApi.replaceSkus(PROD_UUID, {
      attribute_definitions: [
        { key: 'color', label: 'Màu sắc', type: 'ENUM', is_variant_dimension: true, allowed_values: ['Đen', 'Trắng', 'Đỏ'] },
      ],
      skus: [
        { sku_id: SKU_BLACK_M, seller_sku: 'VALID-V7', attributes: { color: 'Đen' }, price_override: 199000, status: 'ARCHIVED', media_ids: ['m-1'] },
        { sku_id: 'sku-gen-1-fake', seller_sku: 'FAKE-GEN', attributes: { color: 'Trắng' }, status: 'ACTIVE' },
        { sku_id: '550e8400-e29b-41d4-a716-446655440000', seller_sku: 'UUID-V4', attributes: { color: 'Đỏ' }, status: 'INACTIVE' },
      ],
      version: 1,
    });
  } finally {
    apiClient.put = originalPut;
  }

  assert.equal(capturedBody.skus[0].sku_id, SKU_BLACK_M);
  assert.equal(capturedBody.skus[0].status, 'ARCHIVED');
  assert.deepEqual(capturedBody.skus[0].media_ids, ['m-1']);
  assert.equal('sku_id' in capturedBody.skus[1], false);
  assert.equal('sku_id' in capturedBody.skus[2], false);
});

test('17. Repeated toggle sequence Single -> Multi -> edit -> Single -> Multi -> Single preserves latest edits in both snapshots', async () => {
  // Mirror useProductEditorForm's exact state + snapshot refs across multiple toggles
  const product = createSingleSkuProductFixture('ACTIVE');
  const init = initializeEditorSkuState(product);
  let isMultiVariant = init.isMultiVariant;
  let attributes = init.attributes;
  let skus = init.skus;
  let singleSkuCode = init.singleSkuCode;
  let singleSkuPrice = init.singleSkuPrice;
  let singleSkuSnapshot = findExistingSingleSku(skus, attributes);
  let multiSkusSnapshot = null;

  const toggleMode = (multi) => {
    if (Boolean(multi) === isMultiVariant) return;
    const combos = generateCartesianCombinations(attributes);
    if (!multi) {
      multiSkusSnapshot = skus;
      const existingSingle = findExistingSingleSku(skus, attributes) || singleSkuSnapshot;
      const nextSingle = buildSingleSkuEntry({
        existingSingle,
        singleSkuCode: existingSingle ? (existingSingle.seller_sku || existingSingle.code || '') : singleSkuCode,
        singleSkuPrice: existingSingle ? existingSingle.price : singleSkuPrice,
      });
      isMultiVariant = false;
      skus = [nextSingle];
      singleSkuCode = nextSingle.seller_sku;
      singleSkuPrice = nextSingle.price;
    } else {
      const currentSingle = findExistingSingleSku(skus, attributes);
      if (currentSingle) {
        singleSkuSnapshot = buildSingleSkuEntry({
          existingSingle: currentSingle,
          singleSkuCode,
          singleSkuPrice,
        });
      }
      const pool = Array.isArray(multiSkusSnapshot) ? multiSkusSnapshot : skus;
      skus = generateSkusFromCombos(combos, pool, 'BGN', '', 0, attributes);
      isMultiVariant = true;
    }
  };

  // Step 1: Edit single price & toggle to Multi
  singleSkuPrice = '410.000';
  toggleMode(true);
  assert.equal(isMultiVariant, true);
  assert.equal(skus.length, 2);

  // Step 2: Set price for first variant & add a new value 'Đỏ'
  skus = skus.map((s, idx) => (idx === 0 ? { ...s, price: '420.000', seller_sku: 'BGN-BLK' } : s));
  attributes = attributes.map((a) => (a.key === 'color' ? { ...a, values: [...a.values, 'Đỏ'] } : a));
  skus = generateSkusFromCombos(generateCartesianCombinations(attributes), skus, 'BGN', '', 0, attributes);
  assert.equal(skus.length, 3);

  // Step 3: Toggle back to Single -> latest Single price '410.000' & real sku_id restored
  toggleMode(false);
  assert.equal(singleSkuPrice, '410.000');
  assert.equal(skus[0].sku_id, SKU_SINGLE);

  // Step 4: Toggle to Multi again -> latest Multi SKUs (incl. BGN-BLK = 420.000 & 'Đỏ') restored
  toggleMode(true);
  assert.equal(skus.length, 3);
  const blk = skus.find((s) => s.attributes.color === 'Đen');
  assert.equal(blk.seller_sku, 'BGN-BLK');
  assert.equal(blk.price, '420.000');
  assert.equal(blk.sku_id, undefined); // never hijacked single sku_id

  // Step 5: Toggle back to Single & send final payload via sellerProductApi.replaceSkus
  toggleMode(false);
  const { attrDefs, formattedSkus } = buildReplaceSkusPayload({
    isMultiVariant,
    attributes,
    skus,
    singleSkuCode,
    singleSkuPrice,
    existingProduct: product,
    rememberedSingleSku: singleSkuSnapshot,
  });

  const originalPut = apiClient.put;
  let capturedBody = null;
  apiClient.put = async (_url, body) => {
    capturedBody = body;
    return { data: { version: 4 } };
  };
  try {
    await sellerProductApi.replaceSkus(PROD_UUID, {
      attribute_definitions: attrDefs,
      skus: formattedSkus,
      version: 3,
    });
  } finally {
    apiClient.put = originalPut;
  }

  assert.deepEqual(capturedBody.attribute_definitions, []);
  assert.deepEqual(capturedBody.skus, [
    {
      sku_id: SKU_SINGLE,
      seller_sku: 'BGN-STD',
      attributes: {},
      status: 'ACTIVE',
      price_override: 410000,
      media_ids: ['media-single'],
    },
  ]);
});

test('18. Multi -> Single -> edit attribute while Single -> Multi restores existing Multi SKUs and adds only new combos', () => {
  const product = createMultiSkuProductFixture();
  const init = initializeEditorSkuState(product);
  let isMultiVariant = init.isMultiVariant;
  let attributes = init.attributes;
  let skus = init.skus;
  let singleSkuSnapshot = null;
  let multiSkusSnapshot = skus;

  // Toggle Multi -> Single
  multiSkusSnapshot = skus;
  isMultiVariant = false;
  skus = [buildSingleSkuEntry({ existingSingle: findExistingSingleSku(skus, attributes) })];

  // User visits Step 2 while in Single mode and adds 'XL' to size + renames color label
  attributes = attributes.map((a) => {
    if (a.key === 'color') return { ...a, name: 'Màu áo', label: 'Màu áo' };
    if (a.key === 'size') return { ...a, values: [...a.values, 'XL'] };
    return a;
  });

  // Toggle back Single -> Multi
  const combos = generateCartesianCombinations(attributes);
  skus = generateSkusFromCombos(combos, multiSkusSnapshot, 'AT', '', 0, attributes);
  isMultiVariant = true;
  assert.equal(singleSkuSnapshot, null);
  assert.equal(skus.length, 6);

  const { formattedSkus } = buildReplaceSkusPayload({
    isMultiVariant,
    attributes,
    skus,
    existingProduct: product,
  });
  const byId = Object.fromEntries(formattedSkus.filter((s) => s.sku_id).map((s) => [s.sku_id, s]));
  assert.equal(Object.keys(byId).length, 4);
  assert.equal(byId[SKU_BLACK_M].price_override, 199000);
  assert.equal(byId[SKU_BLACK_L].status, 'INACTIVE');
  assert.equal(byId[SKU_WHITE_M].status, 'ARCHIVED');
  assert.equal(byId[SKU_WHITE_L].price_override, 229000);
  assert.equal(formattedSkus.filter((s) => !s.sku_id).length, 2);
});
