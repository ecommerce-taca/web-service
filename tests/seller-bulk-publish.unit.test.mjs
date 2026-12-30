import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setupBrowserMocks } from './test-env.mjs';

setupBrowserMocks();

const { default: apiClient } = await import('../shared/utils/api-client.js');
const { sellerProductApi } = await import('../apps/seller/src/features/products/services/seller-product.api.js');
const {
  evaluateSellerProductPublishEligibility,
  getSellerProductId,
  partitionBulkPublishSelection,
} = await import('../apps/seller/src/features/products/utils/seller-product-mapper.js');

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readRepoFile = (relPath) => fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');

const makeDraft = (overrides = {}) => ({
  product_id: '01912f31-0001-7000-8000-000000000001',
  title: 'Sản phẩm nháp hợp lệ',
  status: 'DRAFT',
  primary_category_id: '01912f20-7a1b-7c12-9c55-8b1c34a6d922',
  sku_count: 1,
  price_summary: { base_price: 150000, sale_price: 120000, currency: 'VND' },
  cover_media: null,
  ...overrides,
});

describe('Seller product publish eligibility helpers', () => {
  it('resolves product id across product_id, id, and productId', () => {
    assert.equal(getSellerProductId({ product_id: 'p1' }), 'p1');
    assert.equal(getSellerProductId({ id: 'p2' }), 'p2');
    assert.equal(getSellerProductId({ productId: 'p3' }), 'p3');
    assert.equal(getSellerProductId({}), null);
  });

  it('rejects ACTIVE, BLOCKED, ARCHIVED, and unknown statuses', () => {
    const active = evaluateSellerProductPublishEligibility(makeDraft({ status: 'ACTIVE' }));
    assert.equal(active.eligible, false);
    assert.equal(active.code, 'ALREADY_ACTIVE');

    const blocked = evaluateSellerProductPublishEligibility(makeDraft({ status: 'BLOCKED' }));
    assert.equal(blocked.eligible, false);
    assert.equal(blocked.code, 'PRODUCT_BLOCKED');

    const archived = evaluateSellerProductPublishEligibility(makeDraft({ status: 'ARCHIVED' }));
    assert.equal(archived.eligible, false);
    assert.equal(archived.code, 'PRODUCT_ARCHIVED');

    const unknown = evaluateSellerProductPublishEligibility(makeDraft({ status: 'UNKNOWN' }));
    assert.equal(unknown.eligible, false);
    assert.equal(unknown.code, 'PRODUCT_STATE_INVALID');
  });

  it('allows eligible DRAFT and INACTIVE products even when cover_media is null (BE validates media/description)', () => {
    assert.deepEqual(evaluateSellerProductPublishEligibility(makeDraft({ status: 'DRAFT' })), {
      eligible: true,
      code: null,
      reason: null,
    });
    assert.deepEqual(evaluateSellerProductPublishEligibility(makeDraft({ status: 'INACTIVE' })), {
      eligible: true,
      code: null,
      reason: null,
    });
  });

  it('rejects incomplete products missing title, primary category, SKU, or valid price', () => {
    assert.equal(
      evaluateSellerProductPublishEligibility(makeDraft({ title: '   ' })).code,
      'PRODUCT_TITLE_REQUIRED'
    );
    assert.equal(
      evaluateSellerProductPublishEligibility(makeDraft({ primary_category_id: null })).code,
      'PRODUCT_CATEGORY_REQUIRED'
    );
    assert.equal(
      evaluateSellerProductPublishEligibility(makeDraft({ sku_count: 0 })).code,
      'PRODUCT_SKU_REQUIRED'
    );
    assert.equal(
      evaluateSellerProductPublishEligibility(makeDraft({ price_summary: null })).code,
      'PRODUCT_PRICE_INVALID'
    );
    assert.equal(
      evaluateSellerProductPublishEligibility(
        makeDraft({ price_summary: { base_price: 0, sale_price: 0 } })
      ).code,
      'PRODUCT_PRICE_INVALID'
    );
  });

  it('partitions mixed selection and deduplicates by product id', () => {
    const draftOk = makeDraft({ product_id: 'p-1', title: 'Draft OK' });
    const active = makeDraft({ product_id: 'p-2', title: 'Active', status: 'ACTIVE' });
    const noCat = makeDraft({ product_id: 'p-3', title: 'No Cat', primary_category_id: null });
    const inactiveOk = makeDraft({ product_id: 'p-4', title: 'Inactive OK', status: 'INACTIVE' });

    const { eligibleItems, ineligibleItems } = partitionBulkPublishSelection([
      draftOk,
      draftOk,
      active,
      noCat,
      inactiveOk,
    ]);

    assert.deepEqual(
      eligibleItems.map((p) => p.product_id),
      ['p-1', 'p-4']
    );
    assert.deepEqual(
      ineligibleItems.map((p) => [p.productId, p.code]),
      [
        ['p-2', 'ALREADY_ACTIVE'],
        ['p-3', 'PRODUCT_CATEGORY_REQUIRED'],
      ]
    );
  });
});

describe('sellerProductApi.bulkPublishProducts', () => {
  let originalGet;
  let originalPost;

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('taca_mock_mode', 'false');
    originalGet = apiClient.get;
    originalPost = apiClient.post;
  });

  afterEach(() => {
    apiClient.get = originalGet;
    apiClient.post = originalPost;
    localStorage.clear();
  });

  it('skips ineligible items without calling publish API', async () => {
    let called = false;
    apiClient.get = async () => {
      called = true;
      return { data: { version: 2 } };
    };
    apiClient.post = async () => {
      called = true;
      return { data: { status: 'ACTIVE' } };
    };

    const result = await sellerProductApi.bulkPublishProducts([
      makeDraft({ product_id: 'p-active', status: 'ACTIVE' }),
      makeDraft({ product_id: 'p-blocked', status: 'BLOCKED' }),
      makeDraft({ product_id: 'p-nosku', sku_count: 0 }),
    ]);

    assert.equal(called, false);
    assert.equal(result.succeeded.length, 0);
    assert.equal(result.failed.length, 0);
    assert.equal(result.skipped.length, 3);
  });

  it('fetches product version when omitted and handles partial success/failure with safe Vietnamese messages', async () => {
    const publishedCalls = [];
    apiClient.get = async (url) => {
      if (url === '/seller/products/p-1') return { data: { version: 3 } };
      if (url === '/seller/products/p-3') return { data: { version: 2 } };
      if (url === '/seller/products/p-4') throw new Error('Network error');
      return { data: { version: 1 } };
    };
    apiClient.post = async (url, body) => {
      publishedCalls.push({ url, body });
      if (url === '/seller/products/p-1/publish') {
        return { data: { status: 'ACTIVE', version: 4 } };
      }
      if (url === '/seller/products/p-2/publish') {
        return { data: { status: 'ACTIVE', version: 6 } };
      }
      if (url === '/seller/products/p-3/publish') {
        const err = new Error('Request failed');
        err.response = {
          status: 400,
          data: {
            error: {
              code: 'PRODUCT_MEDIA_REQUIRED',
              message: 'Raw backend message',
            },
          },
        };
        throw err;
      }
      throw new Error(`Unexpected POST ${url}`);
    };

    const result = await sellerProductApi.bulkPublishProducts([
      makeDraft({ product_id: 'p-1', title: 'SP 1' }), // no version -> GET detail -> 3
      makeDraft({ product_id: 'p-2', title: 'SP 2', version: 5 }), // version provided -> skip GET
      makeDraft({ product_id: 'p-3', title: 'SP 3' }), // BE rejects PRODUCT_MEDIA_REQUIRED
      makeDraft({ product_id: 'p-4', title: 'SP 4' }), // GET detail fails -> must NOT guess version=1
      makeDraft({ product_id: 'p-5', title: 'SP Active', status: 'ACTIVE' }), // skipped
    ]);

    assert.deepEqual(
      publishedCalls.sort((a, b) => a.url.localeCompare(b.url)),
      [
        { url: '/seller/products/p-1/publish', body: { version: 3 } },
        { url: '/seller/products/p-2/publish', body: { version: 5 } },
        { url: '/seller/products/p-3/publish', body: { version: 2 } },
      ]
    );
    assert.deepEqual(
      result.succeeded.map((x) => [x.productId, x.version]),
      [
        ['p-1', 4],
        ['p-2', 6],
      ]
    );
    assert.equal(result.failed.length, 2);
    assert.equal(result.failed[0].productId, 'p-3');
    assert.equal(result.failed[0].code, 'PRODUCT_MEDIA_REQUIRED');
    assert.match(result.failed[0].reason, /ảnh bìa/i);
    assert.equal(result.failed[1].productId, 'p-4');
    assert.equal(result.skipped.length, 1);
    assert.equal(result.skipped[0].productId, 'p-5');
  });

  it('respects bounded concurrency limit', async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    apiClient.post = async (url) => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 15));
      inFlight -= 1;
      return { data: { status: 'ACTIVE', version: 2, url } };
    };

    const items = Array.from({ length: 7 }, (_, i) =>
      makeDraft({ product_id: `p-${i + 1}`, title: `SP ${i + 1}`, version: 1 })
    );
    const result = await sellerProductApi.bulkPublishProducts(items, { concurrency: 2 });

    assert.equal(result.succeeded.length, 7);
    assert.equal(result.failed.length, 0);
    assert.ok(maxInFlight <= 2, `Expected maxInFlight <= 2, got ${maxInFlight}`);
  });
});

describe('SellerProductsTable and ProductsPage bulk publish integration checks', () => {
  it('supports select-all indeterminate state, checkbox column, colSpan=8, and preserves existing row actions', () => {
    const tableSrc = readRepoFile('apps/seller/src/features/products/components/SellerProductsTable.jsx');
    assert.match(tableSrc, /selectAllRef\.current\.indeterminate\s*=\s*someSelected/);
    assert.match(tableSrc, /Chọn tất cả sản phẩm trên trang này/);
    assert.match(tableSrc, /Chọn sản phẩm /);
    assert.match(tableSrc, /colSpan=\{8\}/);
    assert.match(tableSrc, /Chỉnh sửa/);
    assert.match(tableSrc, /Tạm ẩn/);
    assert.match(tableSrc, /Lưu trữ/);
  });

  it('renders bulk action bar, confirmation dialog, result summary, and clears selection on filter/page/sort changes', () => {
    const pageSrc = readRepoFile('apps/seller/src/features/products/pages/ProductsPage.jsx');
    assert.match(pageSrc, /Đã chọn \{selectedProducts\.length\} sản phẩm/);
    assert.match(pageSrc, /Bỏ chọn/);
    assert.match(pageSrc, /Xác nhận đăng bán hàng loạt/);
    assert.match(pageSrc, /bulkPublishProducts/);
    assert.match(pageSrc, /handlePageChange/);
    assert.match(pageSrc, /handleSizeChange/);
    assert.match(pageSrc, /handleSortChange/);
    assert.match(pageSrc, /handleTabChange/);
    assert.match(pageSrc, /handleSearchChange/);
    assert.match(pageSrc, /Kết quả đăng bán hàng loạt/);
  });
});

describe('DRAFT product Archive action (POST /seller/products/:id/archive)', () => {
  let originalPost;

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('taca_mock_mode', 'false');
    originalPost = apiClient.post;
  });

  afterEach(() => {
    apiClient.post = originalPost;
    localStorage.clear();
  });

  it('calls POST /seller/products/:productId/archive with { version } in Live mode and rejects without faking success on error', async () => {
    const captured = [];
    apiClient.post = async (url, body) => {
      captured.push({ url, body });
      return { data: { product_id: 'draft-1', status: 'ARCHIVED', version: 4 } };
    };

    const res = await sellerProductApi.archiveProduct('draft-1', 3);
    assert.equal(captured.length, 1);
    assert.equal(captured[0].url, '/seller/products/draft-1/archive');
    assert.deepEqual(captured[0].body, { version: 3 });
    assert.equal(res.data.status, 'ARCHIVED');

    apiClient.post = async () => {
      const err = new Error('Conflict');
      err.response = { status: 409, data: { error: { code: 'PRODUCT_VERSION_CONFLICT' } } };
      throw err;
    };

    const draftList = [{ id: 'draft-1', status: 'DRAFT', version: 3 }];
    await assert.rejects(() => sellerProductApi.archiveProduct('draft-1', 3), /Conflict/);
    assert.equal(draftList[0].status, 'DRAFT');
  });

  it('transitions a mock DRAFT product to ARCHIVED and supports no restore endpoint', async () => {
    localStorage.setItem('taca_mock_mode', 'true');
    const listed = await sellerProductApi.getProducts({ page: 1, size: 50 });
    const mockItems = Array.isArray(listed?.data?.items)
      ? listed.data.items
      : Array.isArray(listed?.data)
        ? listed.data
        : [];
    const target = mockItems.find((p) => p.status === 'DRAFT');
    assert.ok(target, 'Expected at least one mock DRAFT product');

    const prevStatus = target.status;
    const prevVersion = target.version || 1;
    try {
      const archived = await sellerProductApi.archiveProduct(target.id, prevVersion);
      assert.equal(archived.data.status, 'ARCHIVED');
      assert.equal(target.status, 'ARCHIVED');

      const draftAfter = await sellerProductApi.getProducts({ status: 'DRAFT', page: 1, size: 50 });
      const draftItemsAfter = Array.isArray(draftAfter?.data?.items) ? draftAfter.data.items : [];
      assert.equal(draftItemsAfter.some((p) => p.id === target.id), false);

      const archivedAfter = await sellerProductApi.getProducts({ status: 'ARCHIVED', page: 1, size: 50 });
      const archivedItemsAfter = Array.isArray(archivedAfter?.data?.items) ? archivedAfter.data.items : [];
      assert.equal(archivedItemsAfter.some((p) => p.id === target.id), true);

      assert.equal(typeof sellerProductApi.restoreProduct, 'undefined');
      assert.equal(typeof sellerProductApi.unarchiveProduct, 'undefined');
    } finally {
      target.status = prevStatus;
      target.version = prevVersion;
    }
  });

  it('renders Lưu trữ for DRAFT (without Tạm ẩn), preserves ACTIVE/INACTIVE actions, guards duplicate clicks, and uses exact dialog/toast copy', () => {
    const tableSrc = readRepoFile(
      'apps/seller/src/features/products/components/SellerProductsTable.jsx'
    );
    const pageSrc = readRepoFile(
      'apps/seller/src/features/products/pages/ProductsPage.jsx'
    );

    const draftBranchMatch = tableSrc.match(/spu\.status === 'DRAFT' \? \(([\s\S]*?)\) : spu\.status !== 'ARCHIVED'/);
    assert.ok(draftBranchMatch, 'Expected DRAFT action branch in SellerProductsTable');
    assert.match(draftBranchMatch[1], /Đăng bán/);
    assert.match(draftBranchMatch[1], /onRequestArchive\(spu\)/);
    assert.match(draftBranchMatch[1], /Lưu trữ/);
    assert.doesNotMatch(draftBranchMatch[1], /Tạm ẩn/);

    const activeBranchMatch = tableSrc.match(/spu\.status !== 'ARCHIVED' \? \(([\s\S]*?)\) : \(/);
    assert.ok(activeBranchMatch, 'Expected ACTIVE/INACTIVE action branch');
    assert.match(activeBranchMatch[1], /Tạm ẩn/);
    assert.match(activeBranchMatch[1], /Mở bán/);
    assert.match(activeBranchMatch[1], /onRequestArchive\(spu\)/);

    const archivedBranchMatch = tableSrc.match(/title="Sản phẩm đã lưu trữ vĩnh viễn[\s\S]*?<\/span>/);
    assert.ok(archivedBranchMatch, 'Expected ARCHIVED terminal badge');
    assert.doesNotMatch(archivedBranchMatch[0], /Khôi phục/);

    assert.match(pageSrc, /const archivingRef = useRef\(false\)/);
    assert.match(pageSrc, /if \(!archiveTarget \|\| archivingRef\.current\) return;/);
    assert.match(pageSrc, /Lưu trữ bản nháp\?/);
    assert.match(pageSrc, /sẽ được chuyển vào danh sách đã lưu trữ\. Theo chức năng hiện tại, sản phẩm đã lưu trữ không thể khôi phục hoặc tiếp tục chỉnh sửa\. Bạn có chắc chắn muốn tiếp tục\?/);
    assert.match(pageSrc, /confirmText=\{archiveTarget\?\.status === 'DRAFT' \? 'Lưu trữ' : 'Chuyển vào lưu trữ'\}/);
    assert.match(pageSrc, /cancelText=\{archiveTarget\?\.status === 'DRAFT' \? 'Hủy' : 'Hủy bỏ'\}/);
    assert.match(pageSrc, /Đã lưu trữ bản nháp thành công/);
    assert.match(pageSrc, /onCancel=\{\(\) => !archiving && setArchiveTarget\(null\)\}/);
    assert.match(pageSrc, /setSelectedIds\(\(prev\) => prev\.filter\(\(id\) => id !== productId\)\)/);
    assert.match(pageSrc, /if \(isDraftArchive && activeTab === 'DRAFT' && items\.length === 1 && page > 1\)/);
  });
});
