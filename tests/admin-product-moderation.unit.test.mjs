import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  executeAdminUnblock,
  formatVndPrice,
  normalizeAdminProductDetail,
  normalizeAdminProductListItem,
  resolveAdminPriceSummary,
  resolveKycStatusMeta,
  resolveShopStatusMeta,
  resolveSkuStatusMeta,
} from '../apps/admin/src/features/products/utils/admin-product-moderation.adapter.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readRepoFile = (relPath) => fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');

// ==========================================
// FE-A01: List & Detail Data Mapping
// ==========================================

test('FE-A01: list adapter preserves full response data without losing fields', () => {
  const raw = {
    product_id: '01912f31-1000-7000-8000-000000000001',
    spu_code: 'SPU-IP16',
    title: 'iPhone 16 Pro Max',
    shop_id: '01912f30-1000-7000-8000-000000000001',
    shop_name: 'Taca Apple Store',
    category_id: 'cat-1',
    category_name: 'Điện thoại',
    status: 'ACTIVE',
    version: 4,
    sku_count: 3,
    price_summary: { base_price: 34990000, sale_price: 32490000, currency: 'VND' },
    cover_media: { media_id: 'm1', url: 'https://cdn.example.com/iphone.webp' },
    risk_level: 'LOW',
    risk_signals: ['Giá hợp lệ'],
    updated_at: '2026-12-01T10:00:00Z',
    extra_backend_flag: true,
  };

  const item = normalizeAdminProductListItem(raw);
  assert.equal(item.product_id, raw.product_id);
  assert.equal(item.spu_code, 'SPU-IP16');
  assert.equal(item.title, 'iPhone 16 Pro Max');
  assert.equal(item.shop_name, 'Taca Apple Store');
  assert.equal(item.sku_count, 3);
  assert.equal(item.cover_media_url, 'https://cdn.example.com/iphone.webp');
  assert.equal(item.price_meta.display_price, 32490000);
  assert.equal(item.price_meta.original_price, 34990000);
  assert.equal(item.version, 4);
  assert.equal(item.extra_backend_flag, true);
});

test('FE-A01: list adapter does not fabricate sku_count=0, shop_name, or invalid cover url when optional fields missing', () => {
  const raw = {
    product_id: '01912f31-1000-7000-8000-000000000002',
    title: 'Minimal BE Item',
    shop_id: 'shop-uuid-only',
    category_id: 'cat-2',
    status: 'BLOCKED',
    cover_media: { url: 'products/raw-object-key.png' }, // raw object_key must be rejected
    updated_at: '2026-12-01T10:00:00Z',
  };

  const item = normalizeAdminProductListItem(raw);
  assert.equal(item.sku_count, null);
  assert.equal(item.shop_name, null);
  assert.equal(item.cover_media_url, null);
  assert.equal(item.price_meta.display_price, null);
  assert.equal(item.version, null);
  assert.deepEqual(item.risk_signals, []);
});

test('FE-A01: list adapter reads media[] cover, product_code, primary_category_id, and base_price fallback', () => {
  const raw = {
    product_id: 'p-3',
    product_code: 'CODE-003',
    title: 'Sản phẩm test',
    primary_category_id: 'cat-primary',
    status: 'ACTIVE',
    price_summary: { base_price: 250000, sale_price: null, currency: 'VND' },
    media: [
      { media_id: 'm1', url: 'https://storage.example/bad.jpg', is_cover: false },
      { media_id: 'm2', url: 'https://cdn.example.com/cover.jpg', is_cover: true },
    ],
  };

  const item = normalizeAdminProductListItem(raw);
  assert.equal(item.spu_code, 'CODE-003');
  assert.equal(item.category_id, 'cat-primary');
  assert.equal(item.cover_media_url, 'https://cdn.example.com/cover.jpg');
  assert.equal(item.price_meta.display_price, 250000);
  assert.equal(item.price_meta.original_price, null);
});

test('FE-A01: detail adapter maps skus (price/stock/status), media, block_reason, and audit_summary accurately', () => {
  const listFallback = normalizeAdminProductListItem({
    product_id: 'p-10',
    title: 'Serum X9',
    shop_id: 'shop-10',
    status: 'BLOCKED',
    updated_at: '2026-12-01T10:00:00Z',
  });

  const detail = normalizeAdminProductDetail(
    {
      product_id: 'p-10',
      title: 'Serum X9',
      status: 'BLOCKED',
      version: 7,
      shop_id: 'shop-10',
      shop_projection: { shop_id: 'shop-10', status: 'SUSPENDED', kyc_status: 'NEEDS_INFO' },
      block_reason: 'Chứa tuyên bố điều trị bệnh không có giấy phép',
      price_summary: { base_price: 450000, sale_price: 299000, currency: 'VND' },
      media: [
        { media_id: 'm-1', url: 'https://cdn.example.com/serum.jpg', is_cover: true },
        { media_id: 'm-2', url: 'products/invalid-raw-key.jpg', is_cover: false },
      ],
      skus: [
        {
          sku_id: 'sku-1',
          seller_sku: 'SRM-30ML',
          attributes: { volume: '30ml' },
          price_override: 299000,
          status: 'ACTIVE',
          stock_display: { status: 'IN_STOCK', available_qty_snapshot: 12 },
        },
        {
          sku_id: 'sku-2',
          seller_sku: 'SRM-50ML',
          attributes: { volume: '50ml' },
          price_override: null,
          status: 'INACTIVE',
          stock_display: null,
        },
      ],
      audit_summary: [
        { action: 'BLOCK', actor_user_id: 'admin-1', reason: 'Claim y tế', occurred_at: '2026-12-02T09:00:00Z' },
      ],
    },
    listFallback
  );

  assert.equal(detail.version, 7);
  assert.equal(detail.block_reason, 'Chứa tuyên bố điều trị bệnh không có giấy phép');
  assert.equal(detail.cover_media_url, 'https://cdn.example.com/serum.jpg');
  assert.equal(detail.media.length, 1);
  assert.equal(detail.skus.length, 2);
  assert.equal(detail.skus[0].price_display, 299000);
  assert.equal(detail.skus[0].available_qty, 12);
  assert.equal(detail.skus[0].status_meta.tone, 'success');
  assert.equal(detail.skus[1].price_display, null);
  assert.equal(detail.skus[1].available_qty, null);
  assert.equal(detail.skus[1].status_meta.label, 'Tạm ẩn');
  assert.equal(detail.skus[1].status_meta.tone, 'warning');
  assert.equal(detail.audit_summary[0].actor, 'admin-1');
  assert.equal(detail.shop_status_meta.code, 'SUSPENDED');
  assert.equal(detail.kyc_status_meta.code, 'NEEDS_INFO');
});

test('FE-A01: detail adapter distinguishes omitted skus (null) vs empty array ([]) and never invents block_reason', () => {
  const omitted = normalizeAdminProductDetail({ product_id: 'p-11', status: 'BLOCKED' });
  assert.equal(omitted.skus, null);
  assert.equal(omitted.sku_count, null);
  assert.equal(omitted.block_reason, null);
  assert.deepEqual(omitted.audit_summary, []);

  const emptySkus = normalizeAdminProductDetail({ product_id: 'p-12', status: 'DRAFT', skus: [] });
  assert.deepEqual(emptySkus.skus, []);
  assert.equal(emptySkus.sku_count, 0);

  assert.equal(resolveAdminPriceSummary({ base_price: 0, sale_price: 0 }).display_price, null);
  assert.equal(formatVndPrice(null), '—');
  assert.equal(formatVndPrice(150000), '150.000 ₫');
  assert.equal(resolveSkuStatusMeta('ARCHIVED').tone, 'neutral');
});

// ==========================================
// FE-A02: Shop & KYC Status Fallback
// ==========================================

test('FE-A02: missing/null/empty shop & KYC statuses never fall back to ACTIVE or APPROVED', () => {
  for (const empty of [null, undefined, '', '   ']) {
    const shopMeta = resolveShopStatusMeta(empty);
    assert.equal(shopMeta.label, 'Chưa có dữ liệu');
    assert.equal(shopMeta.tone, 'neutral');
    assert.equal(shopMeta.verified, false);
    assert.notEqual(shopMeta.code, 'ACTIVE');

    const kycMeta = resolveKycStatusMeta(empty);
    assert.equal(kycMeta.label, 'Chưa có dữ liệu');
    assert.equal(kycMeta.tone, 'neutral');
    assert.equal(kycMeta.verified, false);
    assert.notEqual(kycMeta.code, 'APPROVED');
  }
});

test('FE-A02: unknown shop & KYC statuses render neutral unverified status', () => {
  const shopUnknown = resolveShopStatusMeta('FREEZE_MANUAL');
  assert.equal(shopUnknown.tone, 'neutral');
  assert.equal(shopUnknown.verified, false);
  assert.match(shopUnknown.label, /Không xác định/);

  const kycUnknown = resolveKycStatusMeta('REVERIFY_QUEUE');
  assert.equal(kycUnknown.tone, 'neutral');
  assert.equal(kycUnknown.verified, false);
  assert.match(kycUnknown.label, /Không xác định/);
});

test('FE-A02: API failure marks shop & KYC statuses as failed to load without inferring from stale data', () => {
  const detail = normalizeAdminProductDetail(
    null,
    {
      product_id: 'p-err',
      status: 'BLOCKED',
      shop_projection: { status: 'ACTIVE', kyc_status: 'APPROVED' },
    },
    { loadError: true }
  );

  assert.equal(detail._detail_load_error, true);
  assert.equal(detail.shop_projection, null);
  assert.equal(detail.shop_status_meta.label, 'Không thể tải dữ liệu');
  assert.equal(detail.shop_status_meta.verified, false);
  assert.equal(detail.kyc_status_meta.label, 'Không thể tải dữ liệu');
  assert.equal(detail.kyc_status_meta.verified, false);
});

test('FE-A02: valid statuses map accurately and never cross-infer Shop ACTIVE <-> KYC APPROVED', () => {
  assert.deepEqual(resolveShopStatusMeta('ACTIVE'), { code: 'ACTIVE', label: 'Đang hoạt động', tone: 'success', verified: true });
  assert.deepEqual(resolveShopStatusMeta('SUSPENDED'), { code: 'SUSPENDED', label: 'Tạm ngưng', tone: 'danger', verified: true });
  assert.deepEqual(resolveKycStatusMeta('APPROVED'), { code: 'APPROVED', label: 'Đã duyệt', tone: 'success', verified: true });
  assert.deepEqual(resolveKycStatusMeta('REJECTED'), { code: 'REJECTED', label: 'Đã từ chối', tone: 'danger', verified: true });

  const activeShopNoKyc = normalizeAdminProductDetail({
    product_id: 'p-cross-1',
    shop_projection: { status: 'ACTIVE', kyc_status: null },
  });
  assert.equal(activeShopNoKyc.shop_status_meta.code, 'ACTIVE');
  assert.equal(activeShopNoKyc.kyc_status_meta.label, 'Chưa có dữ liệu');
  assert.equal(activeShopNoKyc.kyc_status_meta.verified, false);

  const approvedKycNoShop = normalizeAdminProductDetail({
    product_id: 'p-cross-2',
    shop_projection: { status: null, kyc_status: 'APPROVED' },
  });
  assert.equal(approvedKycNoShop.shop_status_meta.label, 'Chưa có dữ liệu');
  assert.equal(approvedKycNoShop.shop_status_meta.verified, false);
  assert.equal(approvedKycNoShop.kyc_status_meta.code, 'APPROVED');
});

// ==========================================
// FE-A03: Unblock Failure Must Keep Modal Open
// ==========================================

test('FE-A03: unblock success invokes onSuccess and allows modal to close', async () => {
  let successCalled = 0;
  let errorCalled = 0;
  let modalClosed = false;

  const mockApi = {
    unblockProduct: async (id, payload) => ({ data: { product_id: id, status: 'INACTIVE', version: payload.version + 1 } }),
  };

  await executeAdminUnblock({
    productId: 'p-1',
    version: 3,
    reason: 'Đã khắc phục',
    api: mockApi,
    throwOnError: true,
    onSuccess: () => { successCalled += 1; },
    onError: () => { errorCalled += 1; },
  });
  modalClosed = true;

  assert.equal(successCalled, 1);
  assert.equal(errorCalled, 0);
  assert.equal(modalClosed, true);
});

test('FE-A03: unblock API failure throws, triggers error feedback, never triggers success, and keeps modal open', async () => {
  let successCalled = 0;
  let capturedErrorMsg = '';
  let modalClosed = false;

  const mockApi = {
    unblockProduct: async () => {
      const err = new Error('Request failed');
      err.response = {
        status: 500,
        data: { error: { code: 'INTERNAL_ERROR', message: 'Lỗi máy chủ tạm thời' } },
      };
      throw err;
    },
  };

  let modalError = '';
  try {
    await executeAdminUnblock({
      productId: 'p-1',
      version: 3,
      reason: 'Kiểm tra lại',
      api: mockApi,
      throwOnError: true,
      onSuccess: () => { successCalled += 1; },
      onError: (_err, safeMsg) => { capturedErrorMsg = safeMsg; },
    });
    modalClosed = true;
  } catch {
    modalError = capturedErrorMsg;
  }

  assert.equal(successCalled, 0);
  assert.equal(modalClosed, false);
  assert.ok(modalError.length > 0);
});

test('FE-A03: retry after unblock failure succeeds and closes modal cleanly (plus 409 triggers onConflict)', async () => {
  let attempt = 0;
  let conflictCalled = 0;
  let successCalled = 0;
  let modalClosed = false;

  const mockApi = {
    unblockProduct: async (_id, payload) => {
      attempt += 1;
      if (attempt === 1) {
        const err = new Error('Conflict');
        err.response = { status: 409, data: { error: { code: 'PRODUCT_VERSION_CONFLICT' } } };
        throw err;
      }
      return { data: { status: 'INACTIVE', version: payload.version + 1 } };
    },
  };

  // Attempt 1 fails -> stays open, triggers conflict refresh
  await assert.rejects(() =>
    executeAdminUnblock({
      productId: 'p-2',
      version: 2,
      reason: 'Retry test',
      api: mockApi,
      throwOnError: true,
      onSuccess: () => { successCalled += 1; },
      onConflict: () => { conflictCalled += 1; },
    })
  );
  assert.equal(conflictCalled, 1);
  assert.equal(successCalled, 0);
  assert.equal(modalClosed, false);

  // Attempt 2 succeeds -> closes modal
  await executeAdminUnblock({
    productId: 'p-2',
    version: 3,
    reason: 'Retry test',
    api: mockApi,
    throwOnError: true,
    onSuccess: () => { successCalled += 1; },
    onConflict: () => { conflictCalled += 1; },
  });
  modalClosed = true;
  assert.equal(successCalled, 1);
  assert.equal(modalClosed, true);
});

test('FE-A03: missing version never falls back to version=1 when detail fetch fails', async () => {
  let unblockCalled = false;
  const mockApi = {
    getAdminProductById: async () => { throw new Error('Network error'); },
    unblockProduct: async () => { unblockCalled = true; },
  };

  await assert.rejects(() =>
    executeAdminUnblock({
      productId: 'p-3',
      version: null,
      reason: 'Test',
      api: mockApi,
      throwOnError: true,
    })
  );
  assert.equal(unblockCalled, false);
});

// ==========================================
// Static Wiring Checks on Modal & Page
// ==========================================

test('FE-A01/A02/A03 wiring checks on ProductDetailModal and AdminProductsPage', () => {
  const modalSrc = readRepoFile('apps/admin/src/features/products/components/ProductDetailModal.jsx');
  const pageSrc = readRepoFile('apps/admin/src/features/products/pages/AdminProductsPage.jsx');

  // No dangerous hardcoded fallbacks
  assert.ok(!modalSrc.includes("|| 'Đang hoạt động'"));
  assert.ok(!modalSrc.includes("|| 'Đã phê duyệt'"));
  assert.ok(!modalSrc.includes('Vi phạm chính sách sàn thương mại điện tử.'));

  // SKU price column & status-aware badge & safe close
  assert.ok(modalSrc.includes('Giá SKU'));
  assert.ok(modalSrc.includes('getStatusToneBadgeClass'));
  assert.ok(modalSrc.includes('getSafeErrorMessage'));
  assert.ok(modalSrc.includes('disabled={unblocking || !canModerate}'));
  assert.ok(modalSrc.includes('hasDetailError'));

  // Page resets modal key per product, separates modal throw vs quick unblock catch
  assert.ok(pageSrc.includes('normalizeAdminProductListItem'));
  assert.ok(pageSrc.includes('normalizeAdminProductDetail'));
  assert.ok(pageSrc.includes('throwOnError: true'));
  assert.ok(pageSrc.includes('throwOnError: false'));
  assert.ok(pageSrc.includes('onUnblock={handleUnblockFromModal}'));
  assert.ok(pageSrc.includes('key={selectedProduct?.product_id'));
  assert.ok(!pageSrc.includes('resolvedVersion = res?.data?.version ?? 1'));
  assert.ok(!pageSrc.includes('resolvedVersion = 1'));
  assert.ok(pageSrc.includes('detailRequestIdRef'));
  assert.ok(pageSrc.includes('preserveExisting: true'));
  assert.ok(modalSrc.includes('detailLoading &&'));
});

test('FE-A01/A03 regression: invalid version values are rejected and explicit empty media does not resurrect stale cover', async () => {
  // Invalid versions must never coerce to 0 or NaN
  for (const badVersion of ['', '   ', 'abc', 0, -1, 1.5, false, Number.NaN, Number.POSITIVE_INFINITY]) {
    const item = normalizeAdminProductListItem({ product_id: 'p-bad-ver', version: badVersion });
    assert.equal(item.version, null);
    const detail = normalizeAdminProductDetail({ product_id: 'p-bad-ver', version: badVersion });
    assert.equal(detail.version, null);
  }

  let unblockCalled = false;
  const mockApi = {
    getAdminProductById: async () => ({ data: { version: 0 } }),
    unblockProduct: async () => {
      unblockCalled = true;
    },
  };
  await assert.rejects(() =>
    executeAdminUnblock({
      productId: 'p-bad-ver',
      version: '',
      reason: 'Retry',
      api: mockApi,
      throwOnError: true,
    })
  );
  await assert.rejects(() =>
    executeAdminUnblock({
      productId: 'p-bad-ver',
      version: -2,
      reason: 'Retry',
      api: mockApi,
      throwOnError: true,
    })
  );
  assert.equal(unblockCalled, false);

  // Explicit cover_media: null / media: [] from detail must NOT resurrect stale list cover URL
  const detailClearedMedia = normalizeAdminProductDetail(
    { product_id: 'p-img', cover_media: null, media: [] },
    { product_id: 'p-img', cover_media: { url: 'https://cdn.example.com/stale.jpg' } }
  );
  assert.equal(detailClearedMedia.cover_media_url, null);
  assert.deepEqual(detailClearedMedia.media, []);
});

test('FE-A03 regression: quick unblock with throwOnError=false resolves safely without unhandled rejection', async () => {
  let errorMsg = '';
  let successCalled = 0;
  const result = await executeAdminUnblock({
    productId: 'p-quick',
    version: 5,
    api: {
      unblockProduct: async () => {
        const err = new Error('Server down');
        err.response = { status: 503 };
        throw err;
      },
    },
    throwOnError: false,
    onSuccess: () => {
      successCalled += 1;
    },
    onError: (_err, safeMsg) => {
      errorMsg = safeMsg;
    },
  });

  assert.equal(result.ok, false);
  assert.equal(successCalled, 0);
  assert.ok(errorMsg.length > 0);
});
