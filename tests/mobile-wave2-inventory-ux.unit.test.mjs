import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  flattenCategoryTree,
  formatFacetAttributeLabel,
  normalizeCatalogCard,
  normalizePublicShop,
  normalizeRemoteProductDetail,
  normalizeSearchItem,
  resolveCategoryIdFromTree,
} from '../mobile/src/features/home/services/catalog-mapper.js';
import {
  isRawUuidSkuLabel,
  mapCartItemFromApi,
  resolveReadableCartVariant,
} from '../mobile/src/features/cart/services/cart-mapper.js';
import { buildAddressPayload } from '../mobile/src/features/account/services/account-mapper.js';

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('[P1-06] Mobile catalog mappers sanitize raw object_key and mock storage.example URLs', () => {
  const card = normalizeCatalogCard({
    product_id: 'p1',
    title: 'Tai nghe',
    cover_media: { url: 'https://storage.example/products/p1.jpg' },
    stock_display: { status: 'LOW_STOCK' },
  });
  assert.equal(card.image, '');
  assert.equal(card.stockStatus, 'LOW_STOCK');

  const searchItem = normalizeSearchItem({
    product_id: 'p2',
    title: 'Loa',
    cover_url: 'products/private-key.jpg',
  });
  assert.equal(searchItem.image, '');

  const detail = normalizeRemoteProductDetail({
    product_id: 'p3',
    title: 'Bàn phím',
    tax_rate_bps: 1000,
    media: [
      { url: 'https://storage.example/bad.png', is_cover: true },
      { url: 'https://cdn.taca.vn/ok.png', is_cover: false },
    ],
    shop: { shop_id: 's1', name: 'Shop A', logo_url: 'shops/raw-key.png' },
  });
  assert.deepEqual(detail.images, ['https://cdn.taca.vn/ok.png']);
  assert.equal(detail.shop.logo_url, '');
  assert.equal(detail.taxRateBps, 1000);

  const shop = normalizePublicShop({ id: 's1', name: 'Shop A', logo_url: 'https://storage.example/logo.png' });
  assert.equal(shop.logo_url, '');
});

test('[P1-08] Category tree flattens subcategories, resolves slug -> UUID, and formats facet keys in Vietnamese', () => {
  const tree = [
    {
      id: 'cat-root-1',
      slug: 'dien-tu',
      name: 'Điện tử',
      children: [
        { id: 'cat-sub-1', slug: 'dien-thoai', name: 'Điện thoại', children: [] },
      ],
    },
  ];
  const flat = flattenCategoryTree(tree);
  assert.equal(flat.length, 2);
  assert.equal(flat[1].depth, 1);
  assert.equal(resolveCategoryIdFromTree(tree, 'dien-thoai'), 'cat-sub-1');
  assert.equal(resolveCategoryIdFromTree(tree, 'cat-sub-1'), 'cat-sub-1');
  assert.equal(formatFacetAttributeLabel('color'), 'Màu sắc');
  assert.equal(formatFacetAttributeLabel('screen_size'), 'Kích thước màn hình');
  assert.equal(formatFacetAttributeLabel('custom_attr'), 'Custom attr');
});

test('[P2-09] Cart mapper filters raw UUID sku_label_snapshot while preserving UNKNOWN status rule', () => {
  const uuid = '11111111-2222-3333-4444-555555555555';
  assert.equal(isRawUuidSkuLabel(uuid), true);
  assert.equal(isRawUuidSkuLabel(`SKU: ${uuid}`), true);
  assert.equal(resolveReadableCartVariant({ sku_label_snapshot: `SKU: ${uuid}` }, {}), 'Bản tiêu chuẩn');
  assert.equal(resolveReadableCartVariant({ sku_label_snapshot: 'Đen · 256GB' }, {}), 'Đen · 256GB');

  const mapped = mapCartItemFromApi({
    item_id: 'i1',
    product_id: 'p1',
    sku_id: uuid,
    sku_label_snapshot: `SKU: ${uuid}`,
    availability_status: 'UNKNOWN',
    quantity: 1,
    unit_price_snapshot: 100000,
  });
  assert.equal(mapped.variant, 'Bản tiêu chuẩn');
  assert.equal(mapped.availabilityMessage, null);
});

test('[P2-02] Address payload enforces BE max lengths (120 / 255 / 12)', () => {
  assert.throws(
    () =>
      buildAddressPayload({
        recipient: 'A'.repeat(121),
        phone: '0912345678',
        line1: '123 Street',
        province_code: '79',
        ward_code: '27187',
      }),
    /120 ký tự/
  );
  assert.throws(
    () =>
      buildAddressPayload({
        recipient: 'Nguyễn A',
        phone: '0912345678',
        line1: '123 Street',
        postal_code: '1234567890123',
        province_code: '79',
        ward_code: '27187',
      }),
    /12 ký tự/
  );
});

test('[P1-05, P1-07, P1-16, P2] Structural checks for PDP sync, Search facets, Deals timer, Tab Bar SafeArea & A11y', () => {
  const pdpHook = read('mobile/src/features/products/hooks/useMobileProductDetail.js');
  assert.match(pdpHook, /useFocusEffect/);
  assert.match(pdpHook, /staleTime:\s*3000/);
  assert.match(pdpHook, /allGroupsSelected\s*&&\s*!matchedSku/);

  const searchHook = read('mobile/src/features/search/hooks/useMobileSearch.js');
  assert.match(searchHook, /facets:\s*firstPage\?\.facets \?\? lastPage\?\.facets \?\? null/);

  const dealsSrc = read('mobile/app/(tabs)/deals.jsx');
  assert.match(dealsSrc, /dataUpdatedAt/);
  assert.doesNotMatch(dealsSrc, /selectedSlot === '09:00'/);

  const tabsSrc = read('mobile/app/(tabs)/_layout.jsx');
  assert.match(tabsSrc, /useSafeAreaInsets/);
  assert.match(tabsSrc, /title:\s*'Ưu đãi'/);

  const followingSrc = read('mobile/app/account/following.jsx');
  assert.doesNotMatch(followingSrc, /label="Official"/);

  const forgotSrc = read('mobile/app/(auth)/forgot-password.jsx');
  assert.doesNotMatch(forgotSrc, /\(Token\)/);

  const apiClientSrc = read('shared/utils/create-api-client.js');
  assert.match(apiClientSrc, /isArrayBufferLike/);
});
